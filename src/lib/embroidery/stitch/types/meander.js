/**
 * Stipple: one line that wanders all over the shape and never crosses itself. The shape is cut into squares, a random tree joins them, and the line goes once
 * round the whole tree, which brings it back to where it began. Rounded and shaken a little it looks drawn by hand.
 */
import { randomFrom } from "./region.js";
import { follow } from "./rings.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** Closed lines (more than one when a narrow neck cuts the shape apart). */
export function wander(region, gap, { seed = 1, margin = Math.min(0.9, gap * 0.22) } = {}) {
  const rnd = randomFrom(seed);
  // the squares are laid several ways and the way that fits most of them into the shape is taken: a narrow arm may hold none in one and a whole row in another
  const C = gap * 2, mid0 = [(region.box[0] + region.box[2]) / 2, (region.box[1] + region.box[3]) / 2];
  let best = null;
  const small = region.area < 90 * C * C;
  for (let t = 0; t < (small ? 24 : 4); t++) {
    const angle = 12 + 15 * t + 8 * rnd(), a = (angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), o = [mid0[0] + (rnd() - 0.5) * C, mid0[1] + (rnd() - 0.5) * C];
    const R = Math.hypot(region.box[2] - region.box[0], region.box[3] - region.box[1]) / 2 + C, n = Math.ceil(R / C);
    let fit = 0;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const x = o[0] + (i * c - j * s) * C, y = o[1] + (i * s + j * c) * C; if (region.inside(x, y) && !region.near(x, y, margin + gap * 0.15)) fit++; }
    if (!best || fit > best.fit) best = { fit, c, s, o };
  }
  const { c, s, o } = best;
  const R = Math.hypot(region.box[2] - region.box[0], region.box[3] - region.box[1]) / 2 + C;
  const n = 2 * Math.ceil(R / C) + 1;
  if (n * n > 400000) return [];
  const to = (u, v) => [o[0] + u * c - v * s, o[1] + u * s + v * c];
  const clear = (p) => region.inside(p[0], p[1]) && !region.near(p[0], p[1], margin);
  const mid = (i, j) => to((i - n / 2 + 0.5) * C, (j - n / 2 + 0.5) * C);
  const cells = new Array(n * n).fill(null);
  const free = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const m = mid(i, j); if (clear(m) && !region.near(m[0], m[1], margin + gap * 0.15)) free[j * n + i] = 1; }
  const has = (i, j) => i >= 0 && j >= 0 && i < n && j < n && free[j * n + i] === 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const m = mid(i, j);
    if (!has(i, j)) continue;
    const pts = [];
    for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const shake = () => (rnd() - 0.5) * gap * 0.62;
      const want = to((i - n / 2 + 0.25 + x / 2) * C + shake(), (j - n / 2 + 0.25 + y / 2) * C + shake());
      let p = want;
      if (!clear(p)) for (let k = 1; k <= 7 && !clear(p); k++) { const t = k / 8; p = [want[0] + (m[0] - want[0]) * t, want[1] + (m[1] - want[1]) * t]; }
      else {
        // no square on that side: the line may go out towards the edge
        const ox = has(i + (x ? 1 : -1), j) ? 0 : x ? 1 : -1, oy = has(i, j + (y ? 1 : -1)) ? 0 : y ? 1 : -1;
        if (ox || oy) { const out = rnd(), d = to(ox, oy), z = to(0, 0), l = Math.hypot(ox, oy); for (let k = 1; k <= 8; k++) { const g = (gap * (0.55 + 0.5 * out) * k) / 8 / l, q = [want[0] + (d[0] - z[0]) * g, want[1] + (d[1] - z[1]) * g]; if (!clear(q)) break; p = q; } }
      }
      pts.push(p);
    }
    cells[j * n + i] = { pts, open: [false, false, false, false] }; // open: up, right, down, left
  }
  // a random tree: every pair of neighbours in a random order, joined when they are not joined yet
  const links = [];
  for (let k = 0; k < cells.length; k++) { if (!cells[k]) continue; if ((k + 1) % n && cells[k + 1]) links.push([rnd(), k, k + 1, 1]); if (k + n < cells.length && cells[k + n]) links.push([rnd(), k, k + n, 2]); }
  links.sort((p, q) => p[0] - q[0]);
  const top = Int32Array.from({ length: cells.length }, (_, i) => i);
  const root = (k) => { while (top[k] !== k) { top[k] = top[top[k]]; k = top[k]; } return k; };
  for (const [, k, m, way] of links) {
    const p = root(k), q = root(m);
    if (p === q) continue;
    const A = cells[k].pts, B = cells[m].pts;
    const [u, v] = way === 1 ? [[A[1], B[0]], [A[2], B[3]]] : [[A[3], B[0]], [A[2], B[1]]];
    if (!region.straight(u[0], u[1], 0) || !region.straight(v[0], v[1], 0)) continue;
    top[p] = q;
    cells[k].open[way] = true;
    cells[m].open[way === 1 ? 3 : 0] = true;
  }
  // round the tree, keeping it on one side
  const step = [-n, 1, n, -1];
  const seen = new Uint8Array(cells.length * 4);
  const loops = [];
  for (let k0 = 0; k0 < cells.length; k0++) {
    if (!cells[k0] || seen[k0 * 4]) continue;
    const line = [];
    let k = k0, q = 0; // corner q of cell k; the side after corner q is side q (0 up, 1 right, 2 down, 3 left)
    while (!seen[k * 4 + q]) {
      seen[k * 4 + q] = 1;
      line.push(cells[k].pts[q]);
      if (cells[k].open[q]) { k += step[q]; q = (q + 3) % 4; } else q = (q + 1) % 4;
    }
    if (line.length >= 4) loops.push(line);
  }
  return loops.map((l) => round(l, 3));
}

/** Corners cut again and again until the line is a smooth curve. */
function round(line, times) {
  for (let t = 0; t < times; t++) {
    const out = [];
    for (let i = 0, n = line.length; i < n; i++) { const p = line[i], q = line[(i + 1) % n]; out.push([p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25], [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]); }
    line = out;
  }
  return line;
}

export function stipple(region, s, ctx) {
  const loops = wander(region, s.gap, { seed: ctx.seed + s.variant * 101 });
  const paths = [];
  let at = ctx.start;
  while (loops.length) {
    let bi = 0, bp = 0, bd = Infinity;
    if (at) loops.forEach((l, i) => l.forEach((p, j) => { const d = dist(p, at); if (d < bd) { bd = d; bi = i; bp = j; } }));
    const [l] = loops.splice(bi, 1);
    const line = [...l.slice(bp), ...l.slice(0, bp + 1)];
    const made = ctx.sewLine ? ctx.sewLine(s.line, line, s.len) : follow(line, { len: s.len, dev: 0.12 });
    if (made.length > 1) { paths.push(made); at = made[made.length - 1]; }
  }
  return paths;
}
