/** Fills made of a drawing: nets, line patterns and cross stitch. */
import { patternLines, patternOf, lens } from "./art/patterns.js";
import { sewLines } from "./graph.js";
import { setOut } from "./rows.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** The parts of a line inside the shape, as lines. */
export function cutTo(region, line) {
  const out = [];
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + dist(line[i - 1], line[i]));
  const at = (s) => { let i = 1; while (i < cum.length - 1 && cum[i] < s) i++; const l = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / l; return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]; };
  for (const [a, b] of region.clip(line)) { if (b - a < 0.3) continue; const pts = [at(a)]; for (let i = 0; i < line.length; i++) if (cum[i] > a + 1e-6 && cum[i] < b - 1e-6) pts.push(line[i]); pts.push(at(b)); out.push(pts); }
  return out;
}

const NETS = { square: [0, 90], diamond: [30, -30], triangle: [0, 60, 120], lines: [0] };

/** Straight lines in two or three directions, all through the same points. */
export function net(region, s, ctx) {
  const box = region.box, c = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], R = Math.hypot(box[2] - box[0], box[3] - box[1]) / 2 + 1;
  const warp = lens(c, R, (s.bulge / 100) * 0.45), reach = s.bulge < 0 ? R * 1.5 : R;
  const lines = [];
  for (const deg of NETS[s.style] || NETS.square) {
    const a = ((deg + s.turn) * Math.PI) / 180, d = [Math.cos(a), Math.sin(a)], n = [-d[1], d[0]];
    const parts = s.bulge ? Math.ceil((2 * reach) / 1.5) : 1;
    for (let k = -Math.floor(reach / s.gap); k * s.gap <= reach; k++) {
      const line = Array.from({ length: parts + 1 }, (_, i) => { const t = -reach + (2 * reach * i) / parts; return warp([c[0] + n[0] * k * s.gap + d[0] * t, c[1] + n[1] * k * s.gap + d[1] * t]); });
      lines.push(...cutTo(region, line));
    }
  }
  return sewLines(lines, { len: s.len, thread: s.thread, start: ctx.start });
}

/** The lines of one of our patterns, sewn as lines. */
export function linePattern(region, s, ctx) {
  const lines = patternLines(patternOf(s.art), setOut(s, region.box)).flatMap((l) => cutTo(region, l));
  return sewLines(lines, { len: s.len, thread: s.thread, start: ctx.start });
}

/**
 * Cross stitch on a grid. All the first legs are sewn, then all the second ones over them, so every cross has the same leg on top. The first legs run through
 * the squares in long slanting lines, and the way from one line to the next goes along a leg that is still to be sewn, where it will not be seen.
 */
export function crossStitch(region, s, ctx) {
  const g = s.cell, gy = (s.cell * (s.tall ?? 100)) / 100, box = region.box;
  const nx = Math.ceil((box[2] - box[0]) / g - 1e-6), ny = Math.ceil((box[3] - box[1]) / gy - 1e-6);
  if (nx < 1 || ny < 1 || nx * ny > 400000) return [];
  const x0 = (box[0] + box[2] - nx * g) / 2, y0 = (box[1] + box[3] - ny * gy) / 2;
  const full = new Uint8Array(nx * ny);
  const spots = [[0.5, 0.5], [0.22, 0.22], [0.78, 0.22], [0.22, 0.78], [0.78, 0.78]];
  let any = false;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let n = 0; for (const [u, v] of spots) if (region.inside(x0 + (i + u) * g, y0 + (j + v) * gy)) n++; if (n >= 3) { full[j * nx + i] = 1; any = true; } }
  if (!any) return [];
  const grid = { full, nx, ny, x0, y0, g, gy };
  if (s.style === "upright") return uprightCells(grid, s, ctx.start);
  const paths = crossCells(grid, s, ctx.start);
  if (s.style !== "star" || !paths.length) return paths;
  return [...paths, ...uprightCells(grid, s, paths[paths.length - 1].slice(-1)[0])]; // (the upright legs lie on top of the slanting ones)
}

/** Upright crosses: first every leg that lies, row after row, then every leg that stands. A row of them is one line through the middle of its squares. */
function uprightCells({ full, nx, ny, x0, y0, g, gy }, { strands }, start) {
  const has = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && full[j * nx + i] === 1, paths = [];
  let path = null, at = start;
  for (const lying of [true, false]) {
    const parts = [], [n, m] = lying ? [ny, nx] : [nx, ny];
    for (let r = 0; r < n; r++) for (let c = 0; c < m; c++) {
      const here = (k) => (lying ? has(k, r) : has(r, k));
      if (!here(c) || here(c - 1)) continue;
      const line = [];
      let e = c;
      for (; here(e); e++) line.push(lying ? [x0 + e * g, y0 + (r + 0.5) * gy] : [x0 + (r + 0.5) * g, y0 + e * gy]);
      line.push(lying ? [x0 + e * g, y0 + (r + 0.5) * gy] : [x0 + (r + 0.5) * g, y0 + e * gy]);
      parts.push({ line, r });
    }
    // to the nearest end of the rows not sewn yet, which keeps to the edge of the shape
    const near = (lying ? gy : g) * 1.6;
    while (parts.length) {
      let best = 0, turned = false, bd = Infinity;
      parts.forEach(({ line }, k) => [line[0], line[line.length - 1]].forEach((p, end) => { const d = at ? dist(at, p) : p[0] + p[1]; if (d < bd - 1e-9) { bd = d; best = k; turned = end === 1; } }));
      let { line } = parts.splice(best, 1)[0];
      if (turned) line = line.slice().reverse();
      if (path && dist(at, line[0]) <= near) path.push(line[0]); else { path = [line[0]]; paths.push(path); }
      for (let t = 0; t < strands; t++) { for (let i = 1; i < line.length; i++) path.push(line[i]); line = line.slice().reverse(); }
      at = path[path.length - 1];
    }
  }
  return paths;
}

/** The stitches for a grid of filled squares (also used for a picture turned into cross stitch). */
export function crossCells({ full, nx, ny, x0, y0, g, gy = g }, { strands = 2, style = "cross" }, start) {
  const has = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && full[j * nx + i] === 1;
  const W = nx + 1, id = (i, j) => j * W + i, pos = (n) => [x0 + (n % W) * g, y0 + Math.floor(n / W) * gy];
  // the lines of one leg: from corner to corner through squares that touch at their corners
  const chains = (down) => {
    const out = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!has(i, j) || (down ? has(i - 1, j - 1) : has(i - 1, j + 1))) continue;
      const line = [down ? id(i, j) : id(i, j + 1)];
      for (let a = i, b = j; has(a, b); a++, b += down ? 1 : -1) line.push(down ? id(a + 1, b + 1) : id(a + 1, b));
      out.push(line);
    }
    return out;
  };
  const paths = [];
  let path = null, here = -1, from = start;
  const sewLeg = (down) => {
    const topped = new Uint8Array(nx * ny); // squares whose leg of this pass is sewn: in the second pass no first leg may be laid over them any more
    const cellOf = (m, n) => Math.min(Math.floor(m / W), Math.floor(n / W)) * nx + Math.min(m % W, n % W);
    const lines = chains(down);
    const ends = new Map();
    lines.forEach((l, k) => { for (const n of [l[0], l[l.length - 1]]) { if (!ends.has(n)) ends.set(n, []); ends.get(n).push(k); } });
    const open = new Set(lines.map((_, k) => k));
    const live = (n) => (ends.get(n) || []).find((k) => open.has(k));
    while (open.size) {
      let k = here >= 0 ? live(here) : undefined;
      if (k === undefined && here >= 0 && path) {
        // through the squares, corner to corner, to the nearest line not sewn yet; now and then along the side of one, which shows as a short stitch but saves a cut
        const cost = new Map([[here, 0]]), via = new Map(), waiting = new Map([[here, 0]]);
        let goal = -1;
        while (waiting.size && cost.size < 600) {
          let n = -1, c = Infinity;
          for (const [m, d] of waiting) if (d < c) { c = d; n = m; }
          waiting.delete(n);
          if (live(n) !== undefined) { goal = n; break; }
          const i = n % W, j = Math.floor(n / W), step = (m, d) => { if (c + d <= 20 && !(cost.get(m) <= c + d)) { cost.set(m, c + d); via.set(m, n); waiting.set(m, c + d); } };
          // (legs still to be sewn: they will be covered)
          for (const [dx, dy, ci, cj] of [[1, -1, i, j - 1], [-1, 1, i - 1, j], [1, 1, i, j], [-1, -1, i - 1, j - 1]]) if (has(ci, cj) && (down || dx !== dy || !topped[cj * nx + ci])) step(id(i + dx, j + dy), 1);
          for (const [dx, dy, one, two] of [[1, 0, [i, j - 1], [i, j]], [-1, 0, [i - 1, j - 1], [i - 1, j]], [0, 1, [i - 1, j], [i, j]], [0, -1, [i - 1, j - 1], [i, j - 1]]]) if (has(...one) || has(...two)) step(id(i + dx, j + dy), 4);
        }
        if (goal >= 0) { const way = []; for (let n = goal; n !== here; n = via.get(n)) way.push(n); for (const n of way.reverse()) path.push(pos(n)); here = goal; k = live(here); }
      }
      if (k === undefined) {
        const p = here >= 0 ? pos(here) : from;
        let bd = Infinity;
        for (const q of open) for (const n of [lines[q][0], lines[q][lines[q].length - 1]]) { const w = pos(n), d = p ? dist(p, w) : w[0] + 2 * w[1]; if (d < bd) { bd = d; k = q; here = n; } }
        const w = pos(here);
        if (path && p && dist(p, w) <= Math.max(g, gy) * 1.05) path.push(w); // a square further along the edge: one short stitch, not a cut
        else { path = [w]; paths.push(path); }
      }
      open.delete(k);
      let line = lines[k][0] === here ? lines[k] : lines[k].slice().reverse();
      for (let i = 1; i < line.length; i++) topped[cellOf(line[i - 1], line[i])] = 1;
      for (let t = 0; t < strands; t++) { for (let i = 1; i < line.length; i++) path.push(pos(line[i])); here = line[line.length - 1]; line = line.slice().reverse(); }
    }
  };
  if (style !== "half") sewLeg(true);
  if (style !== "back") sewLeg(false);
  // a leg longer than a needle should go in one step gets a hole half way
  return paths.filter((p) => p.length > 1).map((p) => p.flatMap((q, i) => { if (!i) return [q]; const a = p[i - 1], n = Math.ceil(dist(a, q) / 7); return Array.from({ length: n }, (_, k) => [a[0] + ((q[0] - a[0]) * (k + 1)) / n, a[1] + ((q[1] - a[1]) * (k + 1)) / n]); }));
}
