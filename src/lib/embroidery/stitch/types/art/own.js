/**
 * Drawings a person makes themselves. One small tile is drawn once and serves for everything: laid side by side it is a pattern, and one of it, sewn as a single line, is a motif.
 *
 *   { id: "my-…", label, w, h, shift: 0 | 0.5, lines: [[[x, y], …], …] }     millimetres from the tile's top left corner, y down
 *
 * An object's settings hold only the name ("my-…"); the drawing itself is kept in the design (design.art). The engine is given the drawing in place of the name (engineDesign in
 * lib/digitizer/model.js), so what it remembers of a shape is out of date as soon as the drawing changes.
 */
import { oneLine } from "../graph.js";

/** As much as a drawing may hold: more could not be sewn in a tile this small, and would make every stitching slow. */
export const OWN_LIMITS = { lines: 300, points: 4000, min: 1, max: 100 };

export const isOwn = (id) => typeof id === "string" && /^my-[a-z0-9-]{1,40}$/.test(id);

const checked = new WeakMap(), motifs = new WeakMap();
const num = (v) => typeof v === "number" && Number.isFinite(v);

/** A drawing that is whole, whatever a file says: every part there, of its sort and in a sane range. Null when there is nothing to draw. */
export function wholeArt(a) {
  if (!a || typeof a !== "object" || Array.isArray(a)) return null;
  if (checked.has(a)) return checked.get(a);
  const { min, max } = OWN_LIMITS, side = (v) => (num(v) ? Math.min(max, Math.max(min, v)) : 10);
  let left = OWN_LIMITS.points;
  const lines = [];
  for (const l of Array.isArray(a.lines) ? a.lines : []) {
    if (!Array.isArray(l) || lines.length >= OWN_LIMITS.lines) continue;
    const pts = l.filter((p) => Array.isArray(p) && num(p[0]) && num(p[1]) && Math.abs(p[0]) <= 3 * max && Math.abs(p[1]) <= 3 * max).map((p) => [p[0], p[1]]);
    if (pts.length < 2 || pts.length > left) continue;
    left -= pts.length;
    lines.push(pts);
  }
  const out = isOwn(a.id) && lines.length ? { id: a.id, label: typeof a.label === "string" && a.label.trim() ? a.label.trim().slice(0, 40) : "My pattern", w: side(a.w), h: side(a.h), shift: a.shift === 0.5 ? 0.5 : 0, lines } : null;
  checked.set(a, out);
  if (out) checked.set(out, out);
  return out;
}

/** Where a drawing meets both sides of its tile at the same height, so that a row of them is one line: [left, right], or null. */
export function joinsUp(a) {
  const near = 0.03 * a.w, ends = [[], []];
  for (const l of a.lines) for (const p of l) { if (Math.abs(p[0]) <= near) ends[0].push(p); if (Math.abs(p[0] - a.w) <= near) ends[1].push(p); }
  let best = null, bd = 0.03 * a.h + 0.05;
  for (const p of ends[0]) for (const q of ends[1]) { const d = Math.abs(p[1] - q[1]); if (d < bd) { bd = d; best = [p, q]; } }
  return best;
}

/** The drawing as a motif: about 1 wide round (0, 0), as one unbroken line. One that joins up is as wide as its tile and goes on into the next. */
export function asMotif(a) {
  if (a.pts) return a; // (one of ours)
  let m = motifs.get(a);
  if (m) return m;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of a.lines) for (const [x, y] of l) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const ends = joinsUp(a), k = 1 / Math.max(0.01, ends ? a.w : Math.max(x1 - x0, y1 - y0)), cx = ends ? a.w / 2 : (x0 + x1) / 2, cy = (y0 + y1) / 2, at = ([x, y]) => [(x - cx) * k, (y - cy) * k];
  const lines = a.lines.map((l) => l.map(at));
  m = { id: a.id, label: a.label, lines, pts: oneLine(lines, ends ? ends.map(at) : false), ...(ends ? { in: 1 } : {}) };
  motifs.set(a, m);
  return m;
}
