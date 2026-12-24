/**
 * What is drawn on the cloth by hand: a line or a shape in one stroke, satin by pairs of points, a line that is gone on with, and stitches kept as they are, one point for each needle hole.
 * Only sums; the tools are in components/digitizer/useDraw.js and Stage.js.
 */
import { steadier } from "./drawArt.js";
import { tracePolyline, traceRing } from "./trace.js";
import { makeObject } from "./model.js";
import { setNodes } from "./points.js";
import { CMD } from "../embroidery/pattern.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/* ── drawn in one stroke ────────────────────────────────────────────── */

/** How much a stroke is smoothed: screen pixels, so that a small thing drawn close up keeps its detail. */
export const STEADY = { little: 1.2, usual: 3.2, much: 8 };
const CORNER = Math.cos((62 * Math.PI) / 180); // a turn sharper than this stays a corner

/** The points a stroke is drawn again from, each marked as a corner (0) or a curve (1). */
export function strokePoints(raw, eps, closed = false) {
  let pts = steadier(raw, eps);
  if (closed && pts.length > 3 && dist(pts[0], pts[pts.length - 1]) < eps * 3) pts = pts.slice(0, -1);
  const n = pts.length;
  return pts.map((p, i) => {
    if (!closed && (i === 0 || i === n - 1)) return [p[0], p[1], 0];
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]], l = Math.hypot(...u) * Math.hypot(...v);
    return [p[0], p[1], l && (u[0] * v[0] + u[1] * v[1]) / l < CORNER ? 0 : 1];
  });
}

/** A stroke as a line, or, closed, as an outline. `k`: pixels for a millimetre. Null when it is too small to sew. */
export function freehand(raw, { steady = "usual", closed = false, k = 4 } = {}) {
  const pts = strokePoints(raw, (STEADY[steady] || STEADY.usual) / k, closed);
  if (closed) return traceRing(pts);
  const line = tracePolyline(pts, false);
  return line.length > 1 && line.reduce((s, p, i) => s + (i ? dist(p, line[i - 1]) : 0), 0) >= 0.8 ? line : null;
}

/* ── satin by pairs ─────────────────────────────────────────────────── */

/**
 * The points as they were clicked, one on each side by turns, as a shape with its pairs. A person may click across, back and across, or always from left to right: a pair that would twist the
 * column is turned round. An odd last point is a tip, where both sides meet.
 * @returns {{ ring: number[][], guides: number[][][] } | null}
 */
export function column(points) {
  if (points.length < 3) return null;
  const a = [], b = [];
  for (let i = 0; i < points.length; i += 2) {
    let p = points[i], q = points[i + 1] || points[i];
    if (a.length) { const u = a[a.length - 1], v = b[b.length - 1]; if (dist(u, q) + dist(v, p) < dist(u, p) + dist(v, q) - 1e-9) [p, q] = [q, p]; }
    a.push(p); b.push(q);
  }
  const ring = [...tracePolyline(a, false), ...tracePolyline(b, false).reverse()].filter((p, i, all) => dist(p, all[(i + all.length - 1) % all.length]) > 1e-6);
  return ring.length < 3 ? null : { ring, guides: a.map((p, i) => [[p[0], p[1]], [b[i][0], b[i][1]]]).filter(([p, q]) => dist(p, q) > 0.05) };
}

/* ── going on with a line ───────────────────────────────────────────── */

/** A line with more of it: `more` begins at that end ("last" or "first"). */
export const goOn = (line, end, more) => (end === "first" ? [...more.slice(1).reverse(), ...line] : [...line, ...more.slice(1)]);

/** The end of one of these lines (in the hoop's frame) that lies within `reach` of a place, or null. */
export function endNear(lines, p, reach) {
  let best = null;
  lines.forEach((l, line) => { for (const [end, q] of [["last", l[l.length - 1]], ["first", l[0]]]) { const d = dist(p, q); if (d <= reach && (!best || d < best.d)) best = { line, end, d, at: q }; } });
  return best;
}

/* ── stitches as they are ───────────────────────────────────────────── */

/** Stitches (x, y in 0.1 mm and a command, one after the other) as lines whose points are the needle holes: one set of lines for every thread. */
export function stitchRuns(flat) {
  const out = [];
  let runs = [], run = [], thread = 0;
  const cut = () => { if (run.length > 1) runs.push(run); run = []; };
  const next = () => { cut(); if (runs.length) out.push({ thread, runs }); runs = []; };
  for (let i = 0; i < flat.length; i += 3) {
    const c = flat[i + 2];
    if (c === CMD.STITCH) { const p = [flat[i] / 10, flat[i + 1] / 10]; if (!run.length || dist(p, run[run.length - 1]) > 1e-6) run.push(p); }
    else if (c === CMD.COLOR_CHANGE) { next(); thread++; }
    else if (c !== CMD.STOP) cut();
  }
  next();
  return out;
}

const hex = (t) => (t ? `#${[t.r, t.g, t.b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}` : "#444444");

/** Those lines as shapes. Every needle hole can be moved with the Edit points tool. They bring their own ties, so none are added. */
export function stitchShapes(flat, threads, name = "Stitches") {
  const list = stitchRuns(flat);
  return list.map(({ thread, runs }, i) => ({
    ...makeObject({ name: list.length > 1 ? `${name} ${i + 1}` : name, rings: runs, fill: { type: "none", color: hex(threads[thread]) }, stroke: { type: "single", color: hex(threads[thread]) } }),
    open: true, sew: { tieIn: "none", tieOff: "none" },
  }));
}

export const isStitches = (o) => !!o.open && o.stroke.type === "single";
const marked = new WeakSet();
/** Lines of single stitches: every point is one that can be taken hold of. */
export function holesAsPoints(o) {
  if (isStitches(o)) for (const l of o.rings) if (!marked.has(l)) { marked.add(l); setNodes(l, l.map((_, i) => ({ i, smooth: false, weight: 1, hand: false }))); }
}
