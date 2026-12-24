/**
 * A satin line with clean corners. The rows of a satin line stand square on it, so at a sharp corner two sets of rows meet: laid without care they leave the tip hollow and pile up on
 * the inside. Here the line is sewn leg by leg, from corner to corner, and the rows of two legs meet on the line that halves the corner:
 *
 *   "mitre"  every leg runs on to the tip, its rows cut off where the other leg begins (a picture frame)
 *   "lap"    one leg runs through to the outer edge, the next one starts against it (a door frame); for corners that are about square, the others are mitred
 *
 * On a bend the rows keep their distance on the outside, where a gap shows, and every other stitch stops short on the inside when the needle holes would come too close.
 */
import { cumulativeLength } from "../geometry/poly.js";
import { dedupe } from "./path.js";

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const LAP = 0.18; // mm: how far a row reaches past the line where two legs meet, so no gap opens there
const LEAST = 0.55; // mm: a row shorter than this is left out (the tip of a corner)

/** A line that can be asked for the point at a distance along it, before its start and past its end too (straight on). */
function walker(pts) {
  const cum = cumulativeLength(pts), L = cum[cum.length - 1];
  const unit = (a, b) => { const l = dist(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const inside = (s) => {
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
    return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t];
  };
  const reach = Math.min(0.45, L / 3), first = unit(pts[0], inside(reach)), last = unit(inside(L - reach), pts[pts.length - 1]);
  const point = (s) => (s < 0 ? [pts[0][0] + first[0] * s, pts[0][1] + first[1] * s] : s > L ? [pts[pts.length - 1][0] + last[0] * (s - L), pts[pts.length - 1][1] + last[1] * (s - L)] : inside(s));
  return { L, point, first, last };
}

/**
 * The corners of a line: [{ i, turn }] with `turn` in radians, above 0 to the right (the outside is then on the left). A corner turns as much when it is looked at closely as from
 * further away; a bend does not, so a small circle has none.
 */
export function cornersOf(pts, closed, arc = 1) {
  const n = pts.length, out = [];
  if (n < 3) return out;
  const loop = closed ? [...pts, pts[0]] : pts, cum = cumulativeLength(loop), L = cum[cum.length - 1];
  const at = (s) => {
    if (closed) s = ((s % L) + L) % L; else s = Math.max(0, Math.min(L, s));
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
    return [loop[lo][0] + (loop[hi][0] - loop[lo][0]) * t, loop[lo][1] + (loop[hi][1] - loop[lo][1]) * t];
  };
  const turnAt = (i, r) => {
    const s = cum[i], a = at(s - r), b = pts[i], c = at(s + r), ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  };
  arc = Math.min(arc, L / (closed ? 6 : 4));
  const turns = pts.map((_, i) => (!closed && (cum[i] < 0.3 || L - cum[i] < 0.3) ? 0 : turnAt(i, arc)));
  for (let i = 0; i < n; i++) {
    const t = Math.abs(turns[i]);
    if (t < 0.7) continue; // (40 degrees)
    let best = true;
    for (let k = 1; k < n && best; k++) {
      let any = false;
      for (const j of [i - k, i + k]) {
        if (!closed && (j < 0 || j >= n)) continue;
        const q = (j + n) % n, gap = Math.abs(cum[q] - cum[i]), d = closed ? Math.min(gap, L - gap) : gap;
        if (d > arc) continue;
        any = true;
        if (Math.abs(turns[q]) > t + 1e-9 || (Math.abs(turns[q]) > t - 1e-9 && q < i)) best = false;
      }
      if (!any) break;
    }
    if (best && Math.abs(turnAt(i, arc * 0.4)) > 0.72 * t) out.push({ i, turn: turns[i] });
  }
  return out;
}

/** A ring turned so that it begins at the corner nearest to a point (or as it is, when it has none): a satin line starts there. */
export function fromCorner(ring, near, width) {
  const found = cornersOf(ring, true, Math.max(0.6, Math.min(1.6, width * 0.45)));
  if (!found.length) return ring;
  const at = near || ring[0], best = found.reduce((a, b) => (dist(ring[b.i], at) < dist(ring[a.i], at) - 1e-9 ? b : a));
  return best.i ? [...ring.slice(best.i), ...ring.slice(0, best.i)] : ring;
}

/** The part of a row a-b (as [from, to], 0 at a and 1 at b) on the near side of a line through c: (p - c) . m <= most. */
function cutRow(a, b, c, m, most, part) {
  const u = (a[0] - c[0]) * m[0] + (a[1] - c[1]) * m[1] - most, v = (b[0] - c[0]) * m[0] + (b[1] - c[1]) * m[1] - most;
  if (u <= 0 && v <= 0) return part;
  if (u > 0 && v > 0) return null;
  const t = u / (u - v);
  const next = u > 0 ? [Math.max(part[0], t), part[1]] : [part[0], Math.min(part[1], t)];
  return next[1] > next[0] ? next : null;
}

/**
 * @param {number[][]} line  the middle of the satin line
 * @param {object} o  closed, half (mm), spacing (mm from one needle hole to the next, across the line and back), pullComp (mm on the whole width), corner "mitre" | "lap",
 *   limit (how far a tip may stand out, in half widths), marks (an array that is given, for every leg, the place in the result where it begins)
 * @returns {number[][]} the needle points, from edge to edge
 */
export function satinCorners(line, { closed = false, half = 1, spacing = 0.3, pullComp = 0.25, corner = "mitre", limit = 2.2, marks = null } = {}) {
  let pts = dedupe(closed ? [...line, line[0]] : line, 1e-3);
  if (closed && pts.length > 1 && dist(pts[0], pts[pts.length - 1]) < 1e-3) pts = pts.slice(0, -1);
  if (pts.length < 2) return [];
  if (pts.length === 2) closed = false;
  const h = Math.max(0.1, half + pullComp / 2), found = cornersOf(pts, closed, Math.max(0.6, Math.min(1.6, half * 0.9)));
  // The legs: from corner to corner. A loop without a corner is one leg that ends where it began.
  const legs = [];
  if (closed) {
    const n = pts.length, starts = found.length ? found : [{ i: 0, turn: 0 }];
    starts.forEach((c, k) => {
      const e = starts[(k + 1) % starts.length], run = [pts[c.i]];
      for (let j = c.i + 1; ; j++) { run.push(pts[j % n]); if (j % n === e.i) break; }
      legs.push({ pts: run, from: found.length ? c.turn : 0, to: found.length ? e.turn : 0 });
    });
  } else {
    const stops = [{ i: 0, turn: 0 }, ...found, { i: pts.length - 1, turn: 0 }];
    for (let k = 0; k + 1 < stops.length; k++) legs.push({ pts: pts.slice(stops[k].i, stops[k + 1].i + 1), from: stops[k].turn, to: stops[k + 1].turn });
  }
  const walks = legs.map((l) => walker(l.pts)), out = [], round = closed && !found.length;
  /** What a corner does to a leg that ends (or starts) there: how far it runs on, and where its rows are cut. */
  const meeting = (k, ends) => {
    const leg = legs[k], turn = ends ? leg.to : leg.from;
    if (!turn) return null;
    const other = walks[(k + (ends ? 1 : legs.length - 1)) % legs.length], mine = walks[k], t1 = ends ? mine.last : other.last, t2 = ends ? other.first : mine.first, c = ends ? leg.pts[leg.pts.length - 1] : leg.pts[0];
    const deg = (Math.abs(turn) * 180) / Math.PI, away = turn > 0 ? 1 : -1; // (outside: on the left when it turns right)
    if (corner === "lap" && deg > 55 && deg < 125) {
      const out2 = [t2[1] * away, -t2[0] * away], in1 = [-t1[1] * away, t1[0] * away];
      return ends ? { c, m: out2, most: h, run: h / Math.sin(Math.abs(turn)) + h * Math.max(0, 1 / Math.tan(Math.abs(turn))), zone: 3 * h, lap: true, side: away } : { c, m: [-in1[0], -in1[1]], most: -h + LAP, run: 0, zone: 3 * h, lap: true, side: away };
    }
    const ml = Math.hypot(t1[0] + t2[0], t1[1] + t2[1]), m = ml > 1e-6 ? [(t1[0] + t2[0]) / ml, (t1[1] + t2[1]) / ml] : t1, tan = Math.tan(Math.min(1.5, Math.abs(turn) / 2));
    // a very sharp corner is cut off, the sooner the sharper it is: its tip would stand out like a tail
    const most = Math.min(limit, limit - ((deg - 126) / 34) * 0.6), run = Math.min(h * tan, h * Math.sqrt(Math.max(0.2, most * most - 1)));
    return { c, m: ends ? m : [-m[0], -m[1]], most: LAP, run, zone: h * tan * 1.15 + 0.4, side: away };
  };
  let side = 1; // +1: the next point is on the left of the line, -1: on the right
  legs.forEach((leg, k) => {
    if (marks) marks.push(out.length);
    const w = walks[k], a = meeting(k, false), b = meeting(k, true), s0 = a ? -a.run : 0, s1 = w.L + (b ? b.run : 0);
    const normal = (s) => {
      if (!round && s <= 0) return [w.first[1], -w.first[0]];
      if (!round && s >= w.L) return [w.last[1], -w.last[0]];
      const e = Math.min(0.5, w.L / 4), wrap = (x) => (round ? ((x % w.L) + w.L) % w.L : Math.max(0, Math.min(w.L, x)));
      const p = w.point(wrap(s - e)), q = w.point(wrap(s + e)), l = dist(p, q) || 1;
      return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
    };
    // Where the rows stand: closer together on a bend, so that they are not too far apart on its outside.
    const stations = [s0];
    for (let s = s0, guard = 0; s < s1 && guard < 200000; guard++) {
      const e = 0.6, n1 = normal(s - e / 2), n2 = normal(s + e / 2), bend = Math.abs(Math.atan2(n1[0] * n2[1] - n1[1] * n2[0], n1[0] * n2[0] + n1[1] * n2[1])) / e; // (1 / radius)
      s += spacing / (1 + 0.6 * h * Math.min(bend, 1.5 / h));
      if (s < s1) stations.push(s);
    }
    if (round && stations.length % 2) { // a loop closes on the side it began, so it has an even number of rows
      const n = stations.length + 1;
      stations.splice(0, stations.length, ...Array.from({ length: n }, (_, i) => { const v = (i * (stations.length - 1)) / n, j = Math.floor(v); return stations[j] + ((stations[j + 1] ?? s1) - stations[j]) * (v - j); }));
    }
    const fit = stations.length > 1 ? (s1 - s0) / (stations[stations.length - 1] + spacing - s0) : 1; // (the last row stands on the end)
    const rows = [...stations.map((s) => s0 + (s - s0) * fit), ...(round ? [] : [s1])];
    if (a) side = a.side; // a leg starts on the outside of its corner: at the tip, or against the leg that ran through
    let short = false, row = null; // the last row laid: { l, r, part, on }
    const lastOn = { 1: null, "-1": null }; // the last hole on each side
    for (const s of rows) {
      const p = w.point(round ? Math.min(s, w.L) : s), n = normal(s), l = [p[0] + n[0] * h, p[1] + n[1] * h], r = [p[0] - n[0] * h, p[1] - n[1] * h], on = (t) => [l[0] + (r[0] - l[0]) * t, l[1] + (r[1] - l[1]) * t];
      let part = [0, 1];
      if (a && s < a.zone) part = cutRow(l, r, a.c, a.m, a.most, part);
      if (part && b && s > w.L - b.zone) part = cutRow(l, r, b.c, b.m, b.most, part);
      const wide = part ? (part[1] - part[0]) * 2 * h : 0;
      if (wide < LEAST) continue;
      let t = side > 0 ? part[0] : part[1], q = on(t);
      const old = lastOn[side];
      // The holes on the inside of a bend come too close: every other stitch stops short of it.
      if (old && !short && wide > 1.4 && dist(old, q) < Math.min(0.27, spacing * 0.9)) { t += side * Math.min(0.3, 0.8 / wide) * (part[1] - part[0]); q = on(t); short = true; }
      else { short = false; lastOn[side] = q; }
      out.push(q);
      row = { on, part, side };
      side = -side;
    }
    // A leg that runs through ends on the inside: there the next one starts, against it.
    if (b && b.lap && row && row.side === b.side) { out.push(row.on(row.side > 0 ? row.part[1] : row.part[0])); side = row.side; }
  });
  if (round && out.length > 2) out.push(out[0]);
  return out;
}
