/**
 * Satin between two sides. A person puts pairs of points, one on each side of a shape; the stitches go across from pair to pair. The pairs are the direction lines of the shape, so they can be
 * moved, added and taken away like those of any other stitch. Between two pairs the stitches are spread evenly along both sides of the outline: a bend opens like a fan.
 */
import { satinSplit } from "./rows.js";
import { turning } from "./flow.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const between = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];

/** An outline as one way round: the point at a distance along it, and the place on it nearest to a point. */
class Round {
  constructor(ring) {
    this.pts = [...ring, ring[0]];
    this.cum = [0];
    for (let i = 1; i < this.pts.length; i++) this.cum.push(this.cum[i - 1] + dist(this.pts[i - 1], this.pts[i]));
    this.length = this.cum[this.cum.length - 1];
  }
  at(s) {
    const d = ((s % this.length) + this.length) % this.length;
    let lo = 0, hi = this.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= d) lo = m; else hi = m; }
    return between(this.pts[lo], this.pts[hi], (d - this.cum[lo]) / Math.max(1e-9, this.cum[hi] - this.cum[lo]));
  }
  near(p) {
    let best = { s: 0, d: Infinity };
    for (let i = 0; i + 1 < this.pts.length; i++) {
      const a = this.pts[i], b = this.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))), d = dist(p, [a[0] + dx * t, a[1] + dy * t]);
      if (d < best.d) best = { s: this.cum[i] + (this.cum[i + 1] - this.cum[i]) * t, d };
    }
    return best;
  }
}

/**
 * The pairs in the order they follow each other along the shape: [{ a, b }], distances from the first pair on. `a` grows along one side, `b` shrinks along the other. A pair that crosses
 * another has no place in that order and is left out. Null when fewer than two are left.
 */
function ladder(round, lines) {
  const L = round.length, mod = (v) => ((v % L) + L) % L, rungs = [];
  for (const l of lines) {
    const p = l[0], q = l[l.length - 1], a = round.near(p), b = round.near(q), far = Math.max(2, dist(p, q) * 0.3);
    if (a.d <= far && b.d <= far) rungs.push([a.s, b.s]);
  }
  if (rungs.length < 2) return null;
  // The first one: all the others lie on one side of it. `zero` is where its side A begins; the empty stretch runs from its other end to there.
  let best = null;
  rungs.forEach(([u, v], i) => {
    for (const [a, b] of [[u, v], [v, u]]) {
      const cap = mod(a - b), others = rungs.filter((_, k) => k !== i), empty = others.every((r) => r.every((s) => { const d = mod(s - b); return d > cap + 1e-6 || d < 1e-6 || Math.abs(d - cap) < 1e-6; }));
      if (empty && (!best || i < best.i || (i === best.i && cap < best.cap))) best = { i, a, b, cap };
    }
  });
  if (!best) return null;
  const zero = best.a, order = rungs.map(([u, v], i) => { const p = mod(u - zero), q = mod(v - zero); return i === best.i ? { a: 0, b: mod(best.b - zero) || L } : { a: Math.min(p, q), b: Math.max(p, q) }; }).sort((p, q) => p.a - q.a || q.b - p.b), out = [order[0]];
  for (const r of order.slice(1)) { const last = out[out.length - 1]; if (r.b <= last.b + 1e-6 && (r.a > last.a + 0.05 || r.b < last.b - 0.05)) out.push(r); }
  return out.length > 1 ? { zero, rungs: out } : null;
}

/** Rows beside the first or last pair, to the end of the shape: as long as the outline allows, all the way the pair lies. `cap`: the outline from one end of the pair to the other. */
function beyond(cap, a, b, step) {
  const l = dist(a, b);
  if (l < 0.3 || cap.length < 3) return [];
  const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, off = cap.map((p) => (p[0] - a[0]) * -uy + (p[1] - a[1]) * ux), along = cap.map((p) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy);
  const far = off.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0), n = Math.floor(Math.abs(far) / step - 0.35), rows = [];
  for (let k = 1; k <= n; k++) {
    const o = Math.sign(far) * k * step;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i + 1 < cap.length; i++) if (off[i] !== off[i + 1] && off[i] <= o !== off[i + 1] <= o) { const t = along[i] + ((along[i + 1] - along[i]) * (o - off[i])) / (off[i + 1] - off[i]); lo = Math.min(lo, t); hi = Math.max(hi, t); }
    if (hi - lo > 0.3) rows.push([[a[0] + ux * lo - uy * o, a[1] + uy * lo + ux * o], [a[0] + ux * hi - uy * o, a[1] + uy * hi + ux * o]]);
  }
  return rows;
}

/** Where the holes on the inside of a bend come closer than this (mm, and than three quarters of what the density gives on a straight edge), some of the stitches stop short of the edge. */
const CLOSE = 0.27, CLOSER = 0.15;

export function betweenSides(region, s, ctx) {
  const outer = region.rings.reduce((m, r) => { const w = new Round(r); return !m || w.length > m.length ? w : m; }, null), found = outer && region.rings.length === 1 ? ladder(outer, ctx.guides || []) : null;
  if (!found) return turning(region, { ...s, turn: 0 }, ctx);
  const { zero, rungs } = found, L = outer.length, P = (d) => outer.at(zero + d);
  const stretch = (from, to) => { const n = Math.max(2, Math.ceil(Math.abs(to - from) / 0.2)); return Array.from({ length: n + 1 }, (_, i) => P(from + ((to - from) * i) / n)); };
  const first = rungs[0], last = rungs[rungs.length - 1], rows = [];
  rows.push(...beyond(stretch(first.b, L), P(first.a), P(first.b), s.density).reverse());
  for (let i = 0; i + 1 < rungs.length; i++) {
    const u = rungs[i], v = rungs[i + 1], n = Math.max(1, Math.ceil(Math.max(v.a - u.a, u.b - v.b) / s.density - 0.05));
    for (let k = i ? 1 : 0; k <= n; k++) rows.push([P(u.a + ((v.a - u.a) * k) / n), P(u.b + ((v.b - u.b) * k) / n)]);
  }
  rows.push(...beyond(stretch(last.a, last.b), P(last.a), P(last.b), s.density));
  // From the end that is nearer to the needle, or else the one that ends nearer to where it goes next.
  const ends = (list) => [between(...list[0], 0.5), between(...list[list.length - 1], 0.5)], [e0, e1] = ends(rows), miss = (p, q) => (ctx.start ? dist(ctx.start, p) : 0) + (ctx.goal ? dist(ctx.goal, q) : 0);
  if (miss(e1, e0) < miss(e0, e1) - 1e-9) rows.reverse();
  // The pull of the thread makes the rows shorter; on the inside of a bend every second (or two of three) stops short.
  const pull = (ctx.pullComp || 0) / 2, split = satinSplit(region, s, ctx), path = [], count = [0, 0], close = Math.min(CLOSE, s.density * 1.5);
  rows.forEach((row, k) => {
    const side = k % 2, l = dist(...row), p = row[side], q = row[1 - side], prev = rows[k - 2]?.[side], next = rows[k + 2]?.[side], gap = Math.min(prev ? dist(prev, p) : 9, next ? dist(next, p) : 9);
    let out = l > 0.2 ? pull / l : 0;
    if (gap < close && l > 1.6) { const n = count[side]++ % (gap < CLOSER ? 3 : 2); if (n) out = -Math.min(1.4 / l, n === 2 ? 0.32 : 0.18); } else count[side] = 0;
    const hole = between(p, q, -out), was = path[path.length - 1];
    if (was) path.push(...split(was, hole, k));
    if (!was || dist(was, hole) > 0.25) path.push(hole);
  });
  return path.length > 1 ? [path] : [];
}
