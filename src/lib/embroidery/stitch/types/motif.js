/** Fills made of small motifs or knots set out in rows. */
import { MOTIFS, motifOf } from "./art/motifs.js";
import { follow } from "./rings.js";
import { cutTo } from "./lattice.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** Places in rows over the shape, every other row half a step aside when asked, the rows alternately left to right and back. */
function places(region, dx, dy, turn, shift) {
  const b = region.box, c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], R = Math.hypot(b[2] - b[0], b[3] - b[1]) / 2;
  const a = (turn * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
  const nx = Math.ceil(R / dx) + 1, ny = Math.ceil(R / dy) + 1;
  const rows = [];
  if ((2 * nx + 1) * (2 * ny + 1) > 250000) return rows;
  for (let j = -ny; j <= ny; j++) {
    const row = [];
    for (let i = -nx; i <= nx; i++) { const u = (i + (shift && j & 1 ? 0.5 : 0)) * dx, v = j * dy; row.push({ p: [c[0] + u * co - v * si, c[1] + u * si + v * co], i, j }); }
    rows.push(row);
  }
  return rows;
}

const boldly = (pts) => pts.flatMap((p, i) => (i ? [p, pts[i - 1], p] : [p]));

/** Stitches from p to q along a straight line (not p itself). */
const hop = (p, q, len) => { const n = Math.max(1, Math.ceil(dist(p, q) / len)); return Array.from({ length: n }, (_, k) => [p[0] + ((q[0] - p[0]) * (k + 1)) / n, p[1] + ((q[1] - p[1]) * (k + 1)) / n]); };

/** Join pieces of sewing into paths: straight on when the way is short and inside the shape, else a new path. */
function chain(region, parts, { reach, len, start }) {
  const paths = [];
  let path = null, at = start;
  for (let pts of parts) {
    if (at && dist(at, pts[pts.length - 1]) < dist(at, pts[0]) - 1e-6) pts = pts.slice().reverse();
    if (path && dist(at, pts[0]) <= reach && region.straight(at, pts[0], 0.3)) path.push(...hop(at, pts[0], len));
    else { path = [pts[0]]; paths.push(path); }
    for (let i = 1; i < pts.length; i++) path.push(pts[i]);
    at = pts[pts.length - 1];
  }
  return paths.filter((p) => p.length > 1);
}

export function motifFill(region, s, ctx) {
  const m = motifOf(s.art), k = s.size, turns = s.two ? [m, motifOf(s.art2)] : [m];
  const xs = turns.flatMap((q) => q.pts.map((p) => p[0])), ys = turns.flatMap((q) => q.pts.map((p) => p[1]));
  const w = (Math.max(...xs) - Math.min(...xs)) * k, h = (Math.max(...ys) - Math.min(...ys)) * k;
  const dx = Math.max(w * 0.4, 1, w + s.gapX), dy = Math.max(h * 0.35, 1, h + s.gapY);
  const a = (s.turn * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
  const parts = [];
  places(region, dx, dy, s.turn, s.shift).forEach((row, r) => {
    const here = [];
    for (const { p, i, j } of row) {
      const flip = s.mirror && (i + j) & 1 ? -1 : 1;
      const one = turns[(((i + j) % turns.length) + turns.length) % turns.length]; // (two in turn: like the squares of a chess board)
      const line = one.pts.map(([x, y]) => [p[0] + x * k * co - y * k * flip * si, p[1] + x * k * si + y * k * flip * co]);
      const pieces = s.edge === "cut" ? cutTo(region, line).filter((l) => l.length > 1) : line.every((q) => region.inside(q[0], q[1]) && !region.near(q[0], q[1], 0.25)) ? [line] : [];
      for (const piece of pieces) here.push(piece);
    }
    if (r % 2) here.reverse();
    for (const l of here) { const pts = follow(l, { len: s.len, dev: 0.07 }); if (pts.length > 1) parts.push(s.bold ? boldly(pts) : pts); }
  });
  return chain(region, parts, { reach: s.join === "run" || (s.join === "auto" && turns.every((q) => q.in === 1)) ? Math.max(dx, dy) * 1.6 : 0.6, len: s.len, start: ctx.start });
}

/** A raised dot. A small one is a star of stitches that all cross in the middle; in a big one those would heap up there, so it is satin one way and then the other. */
export function knot([x, y], d) {
  const out = [], r = d / 2;
  if (d <= 2.4) {
    const m = Math.max(3, Math.round((Math.PI * d) / 0.9)) * 2 + 1; // (odd, so every stitch goes just past the middle and no hole is used twice)
    for (let i = 0; i <= m; i++) { const a = (i * (m - 1) * Math.PI) / m; out.push([x + r * Math.cos(a), y + r * Math.sin(a)]); }
    return out;
  }
  const n = Math.max(5, Math.round(d / 0.36));
  for (const flip of [false, true]) for (let i = 0; i <= n; i++) {
    const v = -r + (2 * r * i) / n, half = Math.sqrt(Math.max(0, r * r - v * v)) || r * 0.25, u = i % 2 ? half : -half;
    out.push(flip ? [x + v, y + u] : [x + u, y + v]);
  }
  return out;
}

export function knotFill(region, s, ctx) {
  const parts = [];
  places(region, s.gap, s.gap * 0.87, s.turn, true).forEach((row, r) => {
    const here = row.filter(({ p }) => region.inside(p[0], p[1]) && !region.near(p[0], p[1], s.size / 2)).map(({ p }) => knot(p, s.size));
    parts.push(...(r % 2 ? here.reverse() : here));
  });
  return chain(region, parts, { reach: s.gap * 2.2, len: 2.5, start: ctx.start });
}

export { MOTIFS };
