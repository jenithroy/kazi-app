/** The outline of a shape sewn down its middle: a pen stroke, a letter or a twig drawn as an area becomes the lines it was drawn with. */
import { strokeCenterlines } from "../geometry/skeleton.js";
import { islandsOf } from "../geometry/poly.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const SHORT = 0.6; // mm: a middle line shorter than this is a dot, not a line

/** The middle lines (mm) of these rings, each run on to the tip of its stroke. A piece without one (a dot) gives its longest way across, so that nothing of the shape is lost. */
export function middleLines(rings) {
  const out = [];
  for (const { outer, holes } of islandsOf(rings)) {
    let sk = null;
    try { sk = strokeCenterlines([outer, ...holes], { stairs: true }); } catch { /* too small for a grid: see below */ }
    const lines = [];
    for (const c of sk ? sk.chains : []) {
      if (c.pts.length < 2 || c.pts.reduce((s, p, i) => s + (i ? dist(p, c.pts[i - 1]) : 0), 0) < SHORT) continue;
      const pts = c.pts.map((p) => [p[0], p[1]]);
      if (c.closed) { lines.push([...pts, pts[0].slice()]); continue; }
      const on = (a, b, by) => { const d = dist(a, b) || 1; return [a[0] + ((a[0] - b[0]) / d) * by, a[1] + ((a[1] - b[1]) / d) * by]; }, half = c.half || [];
      // (it stops half a stroke's width before a free tip; where lines meet it is left as it is)
      const free = (node) => !sk.chains.some((q) => q !== c && (q.a === node || q.b === node));
      if (free(c.a)) pts.unshift(on(pts[0], pts[1], Math.max(0, (half[0] || 0) - 0.2)));
      if (free(c.b)) pts.push(on(pts[pts.length - 1], pts[pts.length - 2], Math.max(0, (half[half.length - 1] || 0) - 0.2)));
      lines.push(pts);
    }
    if (!lines.length) {
      let far = null;
      for (const p of outer) for (const q of outer) if (!far || dist(p, q) > far.d) far = { d: dist(p, q), p, q };
      if (far && far.d > 0.3) lines.push([far.p.slice(), far.q.slice()]);
    }
    out.push(...lines);
  }
  return out;
}
