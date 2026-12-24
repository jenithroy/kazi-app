/** Fills whose rows change direction: rays from a point, rows that turn from one angle to another, rows that all follow one curve. */
import { cumulativeLength } from "../../geometry/poly.js";
import { centreOf } from "./rings.js";
import { noise } from "./region.js";
import { layRows, parallelRows, Row, TURN, weave } from "./sweep.js";
import { cutLong, satinSplit } from "./rows.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const zeros = (j) => { if (!j) return 12; let n = 0; while (!(j & 1)) { j >>= 1; n++; } return n; };

/**
 * Where rows run together their stitches would pile up, so there only every second one goes all the way, further in every fourth, and so on. Pair number j of
 * the rows may go on while the rows are at least this far apart (as a share of the wanted distance); a little scatter hides the line where rows end.
 * So the rows are between 0.7 and 1.4 times the wanted distance apart, and as close as was asked on the whole.
 */
const closest = (j) => (1.4 * (0.86 + 0.28 * noise(j, 21))) / 2 ** (zeros(j) + 1);

/**
 * A row cut back to s0..s1, or false when less than `least` is left of it: a stitch of half a millimetre at the edge covers nothing that the rows beside it do not.
 * A row that was as short as that already stays (the tip of a shape).
 */
function shorter(piece, s0, s1, least) {
  const a = Math.max(piece.s0, s0), b = Math.min(piece.s1, s1);
  if (a === piece.s0 && b === piece.s1) return b > a ? piece : false;
  if (b - a < Math.min(1.5, least)) return false;
  piece.s0 = a; piece.s1 = b;
  return piece;
}

const MIDDLE = 1.15; // mm: so near the point where they meet only a few of the rays begin, or their needle holes would lie on top of each other

/** Rays from a point to the edge. */
export function radial(region, s, ctx) {
  const c = centreOf(region, s, ctx);
  let R = 0;
  for (const ring of region.rings) for (const p of ring) R = Math.max(R, dist(p, c));
  const n = 2 * Math.max(3, Math.ceil((Math.PI * R) / s.density)), r0 = Math.max(s.hole, 0.5);
  if (r0 >= R) return [];
  const rows = Array.from({ length: n }, (_, k) => {
    const a = (k / n) * 2 * Math.PI, x = Math.cos(a), y = Math.sin(a);
    return new Row([[c[0] + x * r0, c[1] + y * r0], [c[0] + x * (R + 1), c[1] + y * (R + 1)]], r0);
  });
  let few = 1;
  while (n / 2 / 2 ** few > 9) few++; // (every 2^few-th pair of rays goes all the way in: nine at most)
  const begins = (j) => Math.max(R * closest(j), zeros(j) >= few ? 0 : MIDDLE + 0.35 * noise(j, 4));
  const shape = (piece, k) => { const from = begins(k >> 1); return shorter(piece, from - r0, piece.s1, from * 0.15); }; // (without it the rays beside it are at most 15% further apart than they may be)
  return layRows(region, rows, { zigzag: true, split: satinSplit(region, s, ctx), shape, wrap: true, pullComp: ctx.pullComp, start: ctx.start, goal: ctx.goal, hidden: true, uneven: true, travelMax: 2.5 });
}

/** Lines { p, a (radians) } from a drawn set, or two made from the row angle and how far it should turn. */
function guideLines(region, s, ctx) {
  const drawn = (ctx.guides || []).filter((g) => g.length >= 2 && dist(g[0], g[g.length - 1]) > 0.5);
  if (drawn.length >= 2) {
    const lines = drawn.map((g) => { const a = g[0], b = g[g.length - 1]; return { p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], a: Math.atan2(b[1] - a[1], b[0] - a[0]) }; });
    // in order along the way from the first to the one farthest from it
    let far = lines[0];
    for (const l of lines) if (dist(l.p, lines[0].p) > dist(far.p, lines[0].p)) far = l;
    let start = far;
    for (const l of lines) if (dist(l.p, far.p) > dist(start.p, far.p)) start = l;
    lines.sort((u, v) => dist(u.p, start.p) - dist(v.p, start.p));
    for (let i = 1; i < lines.length; i++) { while (lines[i].a - lines[i - 1].a > Math.PI / 2) lines[i].a -= Math.PI; while (lines[i].a - lines[i - 1].a < -Math.PI / 2) lines[i].a += Math.PI; }
    return lines;
  }
  const g = parallelRows(region, { angle: ctx.angle, spacing: 1 });
  // two lines may not meet inside the shape: the turn is held to what its height and width allow
  const most = 2 * Math.atan(g.height / Math.max(0.1, g.width * 1.12));
  const turn = Math.max(-most, Math.min(most, (s.turn * Math.PI) / 180)), a = (ctx.angle * Math.PI) / 180;
  return [{ p: g.to(g.u0 + g.width / 2, g.v0), a: a - turn / 2 }, { p: g.to(g.u0 + g.width / 2, g.v0 + g.height), a: a + turn / 2 }];
}

/**
 * The lines that steer a turning or a curved fill when none are drawn, so that a person can take hold of them: the first and the last row of a turning satin, or the curve
 * that curved rows follow (through the middle of the shape).
 */
export function steering(id, region, s, ctx) {
  if (id === "turning") {
    const size = Math.max(3, 0.22 * Math.max(region.box[2] - region.box[0], region.box[3] - region.box[1]));
    return guideLines(region, s, { ...ctx, guides: [] }).map(({ p, a }) => [[p[0] - size * Math.cos(a), p[1] - size * Math.sin(a)], [p[0] + size * Math.cos(a), p[1] + size * Math.sin(a)]]);
  }
  const g = parallelRows(region, { angle: ctx.angle, spacing: 1 });
  if (!(g.width > 0)) return [];
  const steps = Math.max(8, Math.min(60, Math.ceil(g.width / 1.5))), amp = waveHeight(s, g.width);
  return [Array.from({ length: steps + 1 }, (_, i) => g.to(g.u0 + (i / steps) * g.width, g.v0 + g.height / 2 - amp * Math.sin((2 * Math.PI * s.waves * i) / steps)))];
}

/** Satin rows that turn from one line to the next. */
export function turning(region, s, ctx) {
  const lines = guideLines(region, s, ctx);
  const E = Math.hypot(region.box[2] - region.box[0], region.box[3] - region.box[1]) + 2;
  const all = [];
  const reach = (p, a) => { let lo = 0, hi = 0; const c = Math.cos(a), sn = Math.sin(a); for (const r of region.rings) for (const q of r) { const t = (q[0] - p[0]) * c + (q[1] - p[1]) * sn; lo = Math.min(lo, t); hi = Math.max(hi, t); } return [lo, hi]; };
  const push = (p, a) => all.push({ p, d: [Math.cos(a), Math.sin(a)] });
  // straight on beyond the first and the last line, to the end of the shape
  const beyond = (l, other, before) => {
    let n = [-Math.sin(l.a), Math.cos(l.a)];
    if ((other.p[0] - l.p[0]) * n[0] + (other.p[1] - l.p[1]) * n[1] > 0) n = [-n[0], -n[1]];
    let far = 0;
    for (const r of region.rings) for (const q of r) far = Math.max(far, (q[0] - l.p[0]) * n[0] + (q[1] - l.p[1]) * n[1]);
    const list = [];
    for (let t = s.density; t < far; t += s.density) list.push([l.p[0] + n[0] * t, l.p[1] + n[1] * t]);
    for (const p of before ? list.reverse() : list) push(p, l.a);
  };
  beyond(lines[0], lines[1], true);
  for (let i = 0; i + 1 < lines.length; i++) {
    const u = lines[i], v = lines[i + 1], mid = [(u.p[0] + v.p[0]) / 2, (u.p[1] + v.p[1]) / 2];
    const [lo, hi] = reach(mid, (u.a + v.a) / 2);
    const end = (l, t) => [l.p[0] + t * Math.cos(l.a), l.p[1] + t * Math.sin(l.a)];
    const n = Math.max(1, Math.ceil(Math.max(dist(end(u, lo), end(v, lo)), dist(end(u, hi), end(v, hi))) / s.density));
    for (let k = i ? 1 : 0; k <= n; k++) { const t = k / n; push([u.p[0] + (v.p[0] - u.p[0]) * t, u.p[1] + (v.p[1] - u.p[1]) * t], u.a + (v.a - u.a) * t); }
  }
  beyond(lines[lines.length - 1], lines[lines.length - 2], false);
  const rows = all.map(({ p, d }) => new Row([[p[0] - d[0] * E, p[1] - d[1] * E], [p[0] + d[0] * E, p[1] + d[1] * E]], -E));
  // the way to the next row, at distance t along this one, is a + b * t
  const sign = lines.length > 1 && (lines[1].p[0] - lines[0].p[0]) * -Math.sin(lines[0].a) + (lines[1].p[1] - lines[0].p[1]) * Math.cos(lines[0].a) < 0 ? -1 : 1;
  const shape = (piece, k) => {
    const i = Math.min(k, all.length - 2);
    if (i < 0) return piece;
    const { p, d } = all[i], q = all[i + 1];
    const a = sign * (d[0] * (q.p[1] - p[1]) - d[1] * (q.p[0] - p[0])), b = sign * (d[0] * q.d[1] - d[1] * q.d[0]);
    const need = s.density * closest(k >> 1);
    if (Math.abs(b) < 1e-9) return a >= need * 0.98 || a > s.density * 0.4 ? piece : false;
    const t = (need - a) / b + E;
    const least = (0.15 * need) / Math.abs(b);
    return b > 0 ? shorter(piece, t, piece.s1, least) : shorter(piece, piece.s0, t, least);
  };
  return layRows(region, rows, { zigzag: true, split: satinSplit(region, s, ctx), shape, pullComp: ctx.pullComp, start: ctx.start, goal: ctx.goal, hidden: true, uneven: true, travelMax: 2.5 });
}

/** How high the wave of curved rows is. (Steeper than about 50 degrees the rows would close up on the slopes.) */
const waveHeight = (s, W) => Math.sign(s.bend) * Math.min((Math.abs(s.bend) / 100) * W * 0.5, (1.2 * W) / (2 * Math.PI * s.waves));

/** Rows that are all the same curve: an arc, a wave, or a line the person drew. */
export function curved(region, s, ctx) {
  const g = parallelRows(region, { angle: ctx.angle, spacing: 1 });
  if (!(g.width > 0)) return [];
  let base, n; // the curve in the design's frame, and the way the rows step
  const drawn = (ctx.guides || []).find((l) => l.length >= 3);
  if (drawn) {
    const a = drawn[0], b = drawn[drawn.length - 1], l = dist(a, b) || 1, d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    n = [-d[1], d[0]];
    const E = Math.hypot(region.box[2] - region.box[0], region.box[3] - region.box[1]) + 2;
    base = [[a[0] - d[0] * E, a[1] - d[1] * E], ...drawn, [b[0] + d[0] * E, b[1] + d[1] * E]];
  } else {
    const waves = s.waves, W = g.width;
    const amp = waveHeight(s, W);
    const steps = Math.max(12, Math.ceil(W / 0.7));
    base = Array.from({ length: steps + 5 }, (_, i) => { const t = (i - 2) / steps; return g.to(g.u0 + t * W, g.v0 - amp * Math.sin(2 * Math.PI * waves * t)); });
    const o = g.to(0, 0), v = g.to(0, 1);
    n = [v[0] - o[0], v[1] - o[1]];
  }
  // how far the curve has to be moved to meet every corner of the shape
  const d = [n[1], -n[0]];
  const along = base.map((p) => p[0] * d[0] + p[1] * d[1]), across = base.map((p) => p[0] * n[0] + p[1] * n[1]);
  let lo = Infinity, hi = -Infinity;
  for (const r of region.rings) for (const q of r) {
    const u = q[0] * d[0] + q[1] * d[1], v = q[0] * n[0] + q[1] * n[1];
    let i = 1;
    while (i < along.length - 1 && along[i] < u) i++;
    const t = along[i] === along[i - 1] ? 0 : (u - along[i - 1]) / (along[i] - along[i - 1]);
    const off = v - (across[i - 1] + (across[i] - across[i - 1]) * Math.max(0, Math.min(1, t)));
    lo = Math.min(lo, off);
    hi = Math.max(hi, off);
  }
  if (!(hi > lo)) return [];
  const count = Math.max(1, Math.round((hi - lo) / ctx.spacing));
  const rows = Array.from({ length: count }, (_, k) => { const t = lo + ((k + 0.5) * (hi - lo)) / count; return new Row(base.map((p) => [p[0] + n[0] * t, p[1] + n[1] * t])); });
  // the sharper the curve, the shorter its stitches
  const cum = cumulativeLength(base);
  let bent = 0;
  for (let i = 1; i + 1 < base.length; i++) {
    const a = Math.atan2(base[i][1] - base[i - 1][1], base[i][0] - base[i - 1][0]), b = Math.atan2(base[i + 1][1] - base[i][1], base[i + 1][0] - base[i][0]);
    let t = Math.abs(b - a);
    if (t > Math.PI) t = 2 * Math.PI - t;
    bent = Math.max(bent, t / Math.max(0.3, (cum[i + 1] - cum[i - 1]) / 2));
  }
  const len = Math.max(1, Math.min(ctx.stitchLen, bent > 1e-4 ? Math.sqrt((8 * 0.12) / bent) : ctx.stitchLen));
  return cutLong(layRows(region, rows, { needles: weave(len), turn: TURN, pullComp: ctx.pullComp, start: ctx.start, goal: ctx.goal, hidden: true }), Math.max(4, len * 1.4));
}
