/** Stitches that decorate a line: an outline or a drawn line comes in, needle holes come out. */
import { offsetRings } from "../../geometry/clip.js";
import { cumulativeLength } from "../../geometry/poly.js";
import { dedupe, densify, satinAlong } from "../path.js";
import { follow } from "./rings.js";
import { motifOf } from "./art/motifs.js";
import { knot } from "./motif.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** How far a corner of a satin line may reach out: less for a wide one, whose stitches are long already. */
const mitre = (width) => Math.max(1, Math.min(1.5, 10.5 / width));

/**
 * A line to measure along: at(s, side) is the point s mm along it, `side` mm to the left. The direction is averaged over `ease` mm, so a stitch pattern turns with
 * a curve and does not jump. Sharp corners are kept apart: `parts` are the stretches between them, and a pattern that fits each one has a whole unit at every corner.
 */
class Track {
  constructor(line, closed, ease = 0.6) {
    this.closed = closed;
    let pts = dedupe(closed ? [...line, line[0]] : line, 1e-4);
    const sharp = (p, q, r) => { const ax = q[0] - p[0], ay = q[1] - p[1], bx = r[0] - q[0], by = r[1] - q[1], l = Math.hypot(ax, ay) * Math.hypot(bx, by); return l > 1e-9 && (ax * bx + ay * by) / l < 0.72; }; // (about 44 degrees)
    if (closed && pts.length > 3) { // a closed line begins at a corner when it has one
      const ring = pts.slice(0, -1), n = ring.length, k = ring.findIndex((q, i) => sharp(ring[(i - 1 + n) % n], q, ring[(i + 1) % n]));
      if (k > 0) pts = [...ring.slice(k), ...ring.slice(0, k + 1)];
    }
    const cum = cumulativeLength(pts), marks = [];
    for (let i = 1; i + 1 < pts.length; i++) if (sharp(pts[i - 1], pts[i], pts[i + 1])) marks.push(cum[i]);
    this.pts = densify(pts, 0.3);
    this.cum = cumulativeLength(this.pts);
    this.length = this.cum[this.cum.length - 1] || 0;
    this.ease = Math.max(0.15, ease);
    this.looped = closed && pts.length > 3 && !sharp(pts[pts.length - 2], pts[0], pts[1]); // no corner where it closes
    this.stops = [0];
    for (const m of marks) if (m - this.stops[this.stops.length - 1] > 0.6 && this.length - m > 0.6) this.stops.push(m);
    this.stops.push(this.length);
  }

  /** The stretch s lies in; at a corner (or an end) both limits are s itself. */
  span(s) {
    for (let i = 1; i < this.stops.length; i++) {
      if (Math.abs(s - this.stops[i]) < 1e-6 && i < this.stops.length - 1) return [s, s];
      if (s < this.stops[i]) return [this.stops[i - 1], this.stops[i]];
    }
    return [this.stops[this.stops.length - 2], this.length];
  }

  /** Every `step` mm, the step changed a little in each stretch so that whole ones fit: [s0, s1, ...], corners included. `even`: an even number in each. */
  marks(step, even = false) {
    const out = [0];
    for (let i = 1; i < this.stops.length; i++) {
      const a = this.stops[i - 1], b = this.stops[i];
      let n = Math.max(1, Math.round((b - a) / step));
      if (even && n % 2) n = Math.max(2, (b - a) / step > n ? n + 1 : n - 1);
      for (let k = 1; k <= n; k++) out.push(a + ((b - a) * k) / n);
    }
    return out;
  }

  point(s) {
    const L = this.length;
    if (this.closed && L > 0) s = ((s % L) + L) % L;
    s = Math.max(0, Math.min(L, s));
    const { cum, pts } = this;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = hi === lo ? 0 : (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
    return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t];
  }

  dir(s) {
    const e = this.ease;
    const [lo, hi] = this.stops.length > 2 ? this.span(s) : [0, this.length];
    let a = lo === hi || (this.looped && lo === 0) ? s - e : Math.max(lo, s - e), b = lo === hi || (this.looped && hi === this.length) ? s + e : Math.min(hi, s + e);
    if (!this.closed) { a = Math.max(0, a); b = Math.min(this.length, b); }
    else if (!this.looped && (s < 1e-6 || s > this.length - 1e-6)) { a = this.length - e; b = this.length + e; } // the corner where the line closes
    if (b - a < 1e-6) { a = 0; b = this.length; }
    const p = this.point(a), q = this.point(b), l = dist(p, q);
    return l < 1e-6 ? [1, 0] : [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
  }

  at(s, side = 0) {
    const p = this.point(s);
    if (!side) return p;
    const d = this.dir(s);
    // at a corner the way out is longer (a mitre), but not so long that it makes a spike
    if (this.stops.length > 2 || (this.closed && !this.looped)) {
      const [lo, hi] = this.span(s), ends = this.closed && !this.looped && (s < 1e-6 || s > this.length - 1e-6);
      if (lo === hi || ends) { const q = this.point(ends ? 0.4 : s + 0.4), o = this.point(ends ? 0 : s), l = dist(q, o) || 1; side *= Math.min(Math.max(1, Math.min(1.5, 4.5 / Math.max(0.1, Math.abs(side)))), 1 / Math.max(0.3, ((q[0] - o[0]) * d[0] + (q[1] - o[1]) * d[1]) / l)); }
    }
    return [p[0] + d[1] * side, p[1] - d[0] * side];
  }

  /**
   * The corner at s for something that goes `into` mm beside the line up to it and `from` mm beside it after it: { p, into, from }, the point where the two ways meet, and how much earlier than s the
   * first one is there (0 or less) and how much later the second one leaves (0 or more): inside a corner both are cut short. Null where there is hardly a corner.
   */
  meet(s, into, from) {
    const p = this.point(s), a = this.dir(s - 0.01), b = this.dir(s > this.length - 0.02 ? 0.01 : s + 0.01), turn = a[0] * b[1] - a[1] * b[0];
    const q = [p[0] + a[1] * into, p[1] - a[0] * into], r = [p[0] + b[1] * from, p[1] - b[0] * from], u = ((r[0] - q[0]) * b[1] - (r[1] - q[1]) * b[0]) / turn, v = ((r[0] - q[0]) * a[1] - (r[1] - q[1]) * a[0]) / turn;
    return Math.abs(turn) > 0.2 && Math.abs(u) <= 2 * Math.max(Math.abs(into), Math.abs(from)) + 1e-9 ? { p: [q[0] + a[0] * u, q[1] + a[1] * u], into: Math.min(0, u), from: Math.max(0, v) } : null;
  }
}

const SIDE = { left: [0, 1], centre: [-0.5, 0.5], right: [-1, 0] };

export function zigzagLine(line, closed, s) {
  const t = new Track(line, closed, s.width * 0.4), [lo, hi] = SIDE[s.side] || SIDE.centre;
  // (an even number of points between corners, so every corner has its point on the outside)
  return [t.marks(s.gap / 2, true).map((x, i) => t.at(x, (i % 2 ? lo : hi) * s.width))];
}

export function squareLine(line, closed, s) {
  const t = new Track(line, closed, s.width * 0.3), [lo, hi] = SIDE[s.side] || SIDE.centre;
  // the teeth begin and end half a tooth from a corner, and the corner itself lies on the outer line
  const out = [];
  for (let i = 1; i < t.stops.length; i++) {
    const a = t.stops[i - 1], b = t.stops[i], n = Math.max(1, Math.round((b - a) / (2 * s.gap))), w = (b - a) / (2 * n);
    out.push(t.at(a, hi * s.width));
    for (let k = 0; k < n; k++) { const x = a + (2 * k + 0.5) * w; out.push(t.at(x, hi * s.width), t.at(x, lo * s.width), t.at(x + w, lo * s.width), t.at(x + w, hi * s.width)); }
  }
  out.push(t.at(t.length, hi * s.width));
  return [out];
}

/** A line with a tooth to one side at every step. */
export function blanketLine(line, closed, s) {
  const t = new Track(line, closed, 0.5), at = t.marks(s.gap), n = at.length - 1, side = (s.side === "right" ? -1 : 1) * s.width;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const x = at[i], step = i ? x - at[i - 1] : at[1];
    if (i) { const k = Math.max(1, Math.ceil(step / 3)); for (let j = 1; j <= k; j++) out.push(t.at(x - step + (step * j) / k)); } else out.push(t.at(0));
    if (i === n && closed) break;
    if (s.shape === "vee") { const w = Math.min(step * 0.35, s.width * 0.5), a = t.at(x), tip = t.at(x, side), q = t.at(Math.min(t.length, x + w)); out.push(tip, q, tip, a); } else out.push(t.at(x, side), t.at(x));
  }
  return [out];
}

/** Heavy separate strokes end to end, as in hand back stitch: each is sewn there and back, swelling in the middle. */
export function backLine(line, closed, s) {
  const t = new Track(line, closed, 0.5), at = t.marks(s.len), n = at.length - 1, strokes = s.strokes;
  const out = [t.at(0)];
  for (let i = 0; i < n; i++) {
    const lap = (at[i + 1] - at[i]) * (s.overlap / 100), a = Math.max(0, at[i] - lap), b = at[i + 1];
    if (i && lap > 0.2) out.push(t.at(a));
    for (let k = 0; k < strokes; k++) {
      const off = strokes > 1 ? (k / (strokes - 1) - 0.5) * s.width : 0, back = k % 2 === 1;
      const inner = [0.3, 0.7].map((f) => t.at(a + (b - a) * (back ? 1 - f : f), off));
      if (b - a > 1.6) out.push(...inner); else out.push(t.at((a + b) / 2, off));
      out.push(back ? t.at(a) : t.at(b));
    }
  }
  return [out];
}

/** Slanting strokes that overlap like the strands of a rope. */
export function stemLine(line, closed, s) {
  const t = new Track(line, closed, 0.6), w = s.width / 2, slant = Math.max(0.3, Math.min(s.width / Math.tan((s.angle * Math.PI) / 180) / 2, Math.sqrt(Math.max(0, 90 - s.width * s.width)) / 2)); // (no stroke over 9.5 mm)
  const out = [];
  for (const x of t.marks(s.gap)) {
    const a = t.looped ? x - slant : Math.max(0, x - slant), b = t.looped ? x + slant : Math.min(t.length, x + slant);
    for (let k = 0; k < s.strands; k += 2) { const d = k * 0.12; out.push(t.at(a + d, -w), t.at(b + d, w)); }
  }
  return [out];
}

/** Links of a chain: each a loop from one hole round to the next and back. */
export function chainLine(line, closed, s) {
  const t = new Track(line, closed, 0.5), at = t.marks(s.len), n = at.length - 1, w = s.width / 2;
  const out = [t.at(0)];
  for (let i = 0; i < n; i++) {
    const a = at[i], step = at[i + 1] - a, bow = (side, back) => [0.25, 0.5, 0.75].map((f) => t.at(a + step * (back ? 1 - f : f), side * w * Math.sin(Math.PI * Math.min(1, (back ? 1 - f : f) * 0.9 + 0.12))));
    const end = t.at(a + step), from = t.at(a);
    out.push(...bow(1, false), end, ...bow(-1, true), from, ...bow(1, false), end);
  }
  return [out];
}

/** Two, three or four lines side by side. */
export function parallelLine(line, closed, s) {
  const out = [];
  if (closed) {
    let from = line[0];
    for (let k = s.count - 1; k >= 0; k--) {
      const d = (k - (s.count - 1) / 2) * s.gap;
      for (const r of Math.abs(d) < 1e-6 ? [line] : offsetRings([line], d, { join: "miter" })) {
        if (r.length < 3) continue;
        let b = 0;
        r.forEach((p, i) => { if (dist(p, from) < dist(r[b], from)) b = i; });
        const pts = follow([...r.slice(b), ...r.slice(0, b + 1)], { len: s.len, dev: 0.08 });
        out.push(pts);
        from = pts[pts.length - 1];
      }
    }
    return out;
  }
  const t = new Track(line, closed, 0.5);
  for (let k = 0; k < s.count; k++) {
    const side = (k - (s.count - 1) / 2) * s.gap;
    const pts = t.marks(0.4).map((x) => t.at(x, side));
    if (k % 2) pts.reverse();
    out.push(follow(pts, { len: s.len, dev: 0.08 }));
  }
  // (the way from one line to the next is a stitch or two across)
  return [out.reduce((a, b) => a.concat(b), [])];
}

/** Do the motifs of these settings run into one another, so that a row of them is one line? */
export const inOneLine = (s) => [s.art, ...(s.two ? [s.art2] : [])].every((id) => motifOf(id).in === 1);

export function motifLine(line, closed, s) {
  const first = motifOf(s.art), turns = s.two ? [first, motifOf(s.art2)] : [first], t = new Track(line, closed, s.size * 0.3), flow = inOneLine(s), gap = flow ? s.apart : s.gap;
  const at = t.marks(s.size + gap), n = at.length - 1;
  const out = [];
  // Motifs that run into one another stay one line when they stand apart: it goes on along the way between them. A place is [mm along the line, mm beside it].
  const on = flow && gap > 0;
  const put = (p) => {
    const a = out[out.length - 1], k = Math.max(1, Math.ceil(dist(a, p) / s.len - 0.3));
    for (let j = 1; j <= k; j++) { const q = out[out.length - 1], r = j === k ? p : [a[0] + ((p[0] - a[0]) * j) / k, a[1] + ((p[1] - a[1]) * j) / k]; out.push(r); if (s.bold) out.push(q, r); }
  };
  const walk = (a, b, last) => {
    const k = Math.max(1, Math.ceil((b[0] - a[0]) / s.len - 0.05));
    for (let j = 1; j <= k; j++) put(last && j === k ? last : t.at(a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k));
  };
  // Over the mark `m` between two motifs; where the line closes, the next one lies `round` mm back. A corner gets a hole of its own, so that it is not cut off.
  const pass = (a, b, m, round = 0) => {
    const bend = round ? !t.looped : t.stops.includes(m), corner = bend && t.meet(m, a[1], b[1]);
    if (corner && m + corner.into - a[0] >= 0.4 && b[0] + round - m - corner.from >= 0.4) { walk(a, [m + corner.into, a[1]], corner.p); walk([m - round + corner.from, b[1]], b); }
    else if (bend || (round && Math.min(m - a[0], b[0]) < 0.5)) put(t.at(...b)); // (no room before the corner, or after it: straight on)
    else if (round) { walk(a, [m, (a[1] + b[1]) / 2]); walk([0, (a[1] + b[1]) / 2], b); }
    else walk(a, b);
  };
  let begin = null, end = null;
  for (let i = 0; i < n; i++) {
    const step = at[i + 1] - at[i], w = on ? (step * s.size) / (s.size + gap) : flow ? step : Math.min(s.size, step), mid = at[i] + step / 2, flip = (s.flip ? -1 : 1) * (s.mirror && i % 2 ? -1 : 1);
    const shape = turns[i % turns.length].pts, pts = shape.map(([x, y]) => t.at(mid + x * w, -y * w * flip));
    if (on) {
      const place = ([x, y]) => [mid + x * w, -y * w * flip], from = place(shape[0]);
      if (end) pass(end, from, at[i]);
      else { begin = from; if (!closed) { out.push(t.at(0, from[1])); walk([0, from[1]], from); } }
      end = place(shape[shape.length - 1]);
    }
    const holes = follow(pts, { len: s.len, dev: 0.07 });
    if (out.length && dist(out[out.length - 1], holes[0]) > 0.3) { const a = out[out.length - 1], b = holes[0], k = Math.ceil(dist(a, b) / 3); for (let j = 1; j < k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]); }
    for (let j = out.length && dist(out[out.length - 1], holes[0]) < 0.05 ? 1 : 0; j < holes.length; j++) { out.push(holes[j]); if (s.bold && j) out.push(holes[j - 1], holes[j]); }
  }
  if (end && closed) pass(end, begin, t.length, t.length); // (on to where it began)
  else if (end) walk(end, [t.length, end[1]]);
  return [out];
}

export function knotLine(line, closed, s) {
  const t = new Track(line, closed), at = t.marks(Math.max(s.gap, s.size * 1.02)), n = at.length - 1, out = [];
  for (let i = 0; i < (closed ? n : n + 1); i++) {
    const c = t.at(at[i]);
    if (out.length) { const step = at[i] - at[i - 1], k = Math.ceil(step / 3); for (let j = 1; j < k; j++) out.push(t.at(at[i - 1] + (step * j) / k)); }
    out.push(...knot(c, s.size));
  }
  return [out];
}

/** A satin line that is thick and thin: like a broad pen held at an angle, or swelling along its length. */
export function penLine(line, closed, s) {
  const pen = (s.pen * Math.PI) / 180, thin = Math.min(s.thin, s.width), L = new Track(line, closed).length;
  const waves = Math.max(1, Math.round(L / s.wave));
  const widthAt = (x, base, nx, ny) => {
    const k = s.mode === "swell" ? 0.5 - 0.5 * Math.cos((x / L) * 2 * Math.PI * waves) : Math.abs(Math.sin(Math.atan2(-nx, ny) - pen));
    const w = (thin + (s.width - thin) * k) / 2;
    return [w, w];
  };
  return [satinAlong(line, { spacing: s.density, closed, widthAt, pullComp: 0.15, maxMiter: mitre(s.width) })];
}

/** A satin line on a padding of narrower ones. */
export function raisedLine(line, closed, s) {
  const out = [];
  let there = line; // (on an open line every layer begins where the last one ended)
  for (let k = s.layers; k >= 0; k--) {
    const layer = satinAlong(there, k ? { spacing: 0.6, closed, half: Math.max(0.3, (s.width / 2) * (1 - 0.28 * k)), pullComp: 0, maxMiter: mitre(s.width) } : { spacing: s.density, closed, half: s.width / 2, pullComp: 0.25, maxMiter: mitre(s.width) });
    for (const p of layer) out.push(p);
    if (!closed) there = there.slice().reverse();
  }
  return [out];
}
