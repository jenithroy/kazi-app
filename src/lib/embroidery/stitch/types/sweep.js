/**
 * Laying rows in a shape. A row is any line, straight or curved; its parts inside the shape are its PIECES. The pieces are sewn in an order that
 * keeps the needle in the cloth: on to the next row, back when a hole or a notch cut the rows in two, and from one to the next by a short stitch,
 * by a run along the inside of the outline, or (when neither will do) by a new path, which the machine jumps to.
 *
 * Nearly every fill is this with different rows: parallel ones, rays from a point, rings, curves, lines that turn. What differs is given as options.
 */
import { cumulativeLength } from "../../geometry/poly.js";
import { planPieces } from "../sections.js";
import { pointOn } from "./region.js";

/** Where a row's end is nearer than this (mm) to the end of the row before it, the thread turns round in one needle hole: a stitch from one to the other would be too short to sew. */
export const TURN = 0.7;

/** One row. `u0` and `du` turn a distance along it into a position that can be compared with its neighbours' (u = u0 + s * du). */
export class Row {
  constructor(pts, u0 = 0, du = 1) {
    this.pts = pts;
    this.cum = pts.length > 2 ? cumulativeLength(pts) : null;
    this.length = this.cum ? this.cum[pts.length - 1] : Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
    this.u0 = u0;
    this.du = du;
  }

  at(s) { return pointOn(this.pts, this.cum, s); }
}

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/**
 * Parallel rows over the whole shape. Their distances are measured from the shape's own corner in the turned frame, so the same shape always gets the
 * same rows. `ys` places them by hand (distances from the first edge), else they are `spacing` apart, half a step in from both edges.
 */
export function parallelRows(region, { angle = 0, spacing = 0.4, ys = null, over = 0 }) {
  const th = (angle * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const r of region.rings) for (const p of r) {
    const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c;
    if (u < u0) u0 = u;
    if (u > u1) u1 = u;
    if (v < v0) v0 = v;
    if (v > v1) v1 = v;
  }
  const height = v1 - v0;
  if (!(height > 0)) return { rows: [], vs: [], u0: 0, v0: 0, width: 0, height: 0, to: (u, v) => [u, v] };
  const list = typeof ys === "function" ? ys(height) : ys || Array.from({ length: Math.max(1, Math.round(height / spacing)) }, (_, k, n = Math.max(1, Math.round(height / spacing))) => ((k + 0.5) * height) / n);
  const a = u0 - 1 - over, b = u1 + 1 + over;
  const to = (u, v) => [u * c - v * s, u * s + v * c];
  return { rows: list.map((y) => new Row([to(a, v0 + y), to(b, v0 + y)], a, 1)), vs: list.map((y) => v0 + y), u0, v0, width: u1 - u0, height, to };
}

/** Needle holes along a piece `len` mm apart, shifted from row to row so they do not line up (`stagger` different shifts, 0 = a steady scatter). */
export function weave(len, stagger = 4, minPiece = 0.9) {
  return (piece, k) => {
    const out = [];
    const shift = stagger > 0 ? ((k % stagger) / stagger) * len : frac(Math.sin(k * 127.1 + 311.7) * 43758.5453) * len;
    const a = piece.u0, b = piece.u1, du = piece.row.du;
    const lo = Math.min(a, b), hi = Math.max(a, b), step = len * Math.abs(du), edge = minPiece * Math.abs(du);
    for (let j = Math.floor((lo + edge - shift * Math.abs(du)) / step) + 1; ; j++) {
      const u = shift * Math.abs(du) + j * step;
      if (u >= hi - edge) break;
      if (u > lo + edge) out.push((u - piece.row.u0) / du);
    }
    if (du < 0) out.reverse();
    return out;
  };
}

const frac = (x) => x - Math.floor(x);

/**
 * @param {Region} region
 * @param {(Row|null)[]} rows  in order: rows next to each other in the list are neighbours in the shape
 * @param {object} o
 *   start       where the needle is
 *   zigzag      true: a row is entered at the end it is nearest to and that end gets no hole of its own, so the thread runs edge to edge (satin); false: every
 *               row has a hole at both ends (a woven fill)
 *   turn        (without zigzag) a row that is entered nearer than this to where the needle is gets no hole at that end: TURN for rows that lie close
 *   needles(piece, k)   distances along the row where the needle goes down between its ends (weave above)
 *   split(p, q, i)      zigzag only: holes to add between p and q, a stitch that crosses the shape
 *   shape(piece, k)     change a piece (s0, s1) before it is sewn, or return false to leave it out (no row is sewn there; its neighbours cover the cloth)
 *   move(point, piece, s)  move a finished hole
 *   pullComp    mm added to each piece, half at each end
 *   minRow      pieces shorter than this are left out
 *   follow      a piece that begins exactly where this one ends is always next (a spiral)
 *   wrap        the last row is next to the first (rays)
 *   beside(p, q)  do two pieces of neighbouring rows lie next to each other? (default: their u ranges overlap)
 *   travelMax   the longest direct stitch from one piece to the next
 *   travelRun   the longest run along the outline to the next piece
 *   runStep     its stitch length
 *   hidden      true for rows that cover the cloth: they are sewn in the order of sections.js, with every run from part to part lying under rows sewn later, so the thread is not cut
 *               (`goal`: where the needle goes afterwards, `uneven`: rows next to each other end at very different places by design)
 * @returns {number[][][]} paths
 */
export function layRows(region, rows, o = {}) {
  const pull = (o.pullComp ?? 0) / 2, minRow = o.minRow ?? 0.3, travelMax = o.travelMax ?? 2.5, travelRun = o.travelRun ?? 14;
  const n = rows.length;
  const byRow = Array.from({ length: n }, () => []);
  const all = [];
  for (let k = 0; k < n; k++) {
    const row = rows[k];
    if (!row) continue;
    const cut = region.clip(row.pts);
    for (let i = 0; i < cut.length; i++) {
      let [s0, s1] = cut[i];
      if (s1 - s0 < minRow) continue;
      const whole = row.closed && cut.length === 1 && s0 < 1e-6 && s1 > row.length - 1e-6;
      if (!whole && pull > 0) {
        s0 -= Math.min(pull, i ? Math.max(0, (s0 - cut[i - 1][1]) / 2 - 0.02) : pull);
        s1 += Math.min(pull, i + 1 < cut.length ? Math.max(0, (cut[i + 1][0] - s1) / 2 - 0.02) : pull);
      }
      let piece = { k, row, s0, s1, whole, used: false };
      if (o.shape) { const r = o.shape(piece, k); if (r === false) piece.ghost = true; else if (r) piece = r; }
      if (piece.s1 - piece.s0 < minRow) piece.ghost = true;
      if (piece.ghost) { if (!o.hidden) continue; piece.s0 = s0; piece.s1 = s1; } // (nothing is sewn there, but a run may pass)
      piece.u0 = row.u0 + piece.s0 * row.du;
      piece.u1 = row.u0 + piece.s1 * row.du;
      piece.a = row.at(piece.s0);
      piece.b = row.at(piece.s1);
      byRow[k].push(piece);
      all.push(piece);
    }
  }
  if (!all.some((p) => !p.ghost)) return [];

  if (o.hidden) {
    const lo = (p) => Math.min(p.u0, p.u1), hi = (p) => Math.max(p.u0, p.u1);
    for (const r of byRow) r.sort((p, q) => lo(p) - lo(q));
    const steps = planPieces(byRow, {
      lo, hi, at: (p, u) => p.row.at((u - p.row.u0) / p.row.du), beside: (p, q) => Math.min(hi(p), hi(q)) - Math.max(lo(p), lo(q)) > 0.05,
      start: o.start, goal: o.goal, wrap: o.wrap, zigzag: o.zigzag, run: travelMax, step: o.uneven ? Infinity : undefined, bend: o.wrap ? 0.3 : undefined, // (rays: the holes in the middle are many as it is)
    });
    if (steps) return sewSteps(steps, o, travelMax);
    for (let k = 0; k < n; k++) byRow[k] = byRow[k].filter((p) => !p.ghost);
    for (let i = all.length - 1; i >= 0; i--) if (all[i].ghost) all.splice(i, 1);
  }

  const beside = o.beside || ((p, q) => Math.min(Math.max(p.u0, p.u1), Math.max(q.u0, q.u1)) - Math.max(Math.min(p.u0, p.u1), Math.min(q.u0, q.u1)) > 1e-3);
  const nearest = (list, from) => {
    let best = null;
    for (const p of list) for (let side = 0; side < 2; side++) { const d = dist(side ? p.b : p.a, from); if (!best || d < best.d - 1e-9) best = { p, side, d }; }
    return best;
  };
  const rowAt = (k) => (o.wrap ? byRow[(k + n) % n] : k >= 0 && k < n ? byRow[k] : null);
  const free = (p, dir) => { const r = rowAt(p.k + dir); return r ? r.filter((q) => !q.used && q !== p && beside(p, q)) : []; };

  const firstK = all[0].k, lastK = all[all.length - 1].k;
  let pick = nearest(o.wrap ? all : all.filter((p) => p.k === firstK || p.k === lastK), o.start || all[0].a);
  let sweep = pick.p.k === firstK ? 1 : -1;
  const paths = [];
  let path = null, left = all.length, joined = false, turn = 0;
  let unused = all;
  while (pick) {
    const { p, side } = pick;
    p.used = true;
    left--;
    if (!path) { path = []; paths.push(path); joined = false; }
    const inner = o.zigzag || !o.needles ? [] : o.needles(p, p.k);
    const seq = side ? [p.s1, ...inner.slice().reverse(), p.s0] : [p.s0, ...inner, p.s1];
    const round = joined && (o.zigzag || (o.turn > 0 && dist(path[path.length - 1], p.row.at(seq[0])) < o.turn));
    for (let i = round ? 1 : 0; i < seq.length; i++) {
      let pt = p.row.at(seq[i]);
      if (o.move) pt = o.move(pt, p, seq[i]) || pt;
      const last = path[path.length - 1];
      if (last && dist(last, pt) < 1e-6) continue;
      if (last && o.zigzag && o.split) for (const q of o.split(last, pt, turn)) path.push(q);
      path.push(pt);
      turn++;
    }
    let cur = side ? p.a : p.b;
    const near = (q) => q.d <= travelMax && (q.d < 0.5 || region.straight(cur, q.side ? q.p.b : q.p.a));

    // next: a neighbour in the next row of the sweep, else in the other direction, else the nearest piece anywhere
    let next = null, cand = [];
    for (const dir of left ? [sweep, -sweep] : []) {
      cand = free(p, dir);
      if (!cand.length) continue;
      next = nearest(cand, cur);
      sweep = dir;
      if (o.follow && next.d > 0.05) { // (a spiral cut where a turn begins: the piece that goes straight on comes before any other)
        const on = free(p, -dir), other = on.length ? nearest(on, cur) : null;
        if (other && other.d < 0.05) { next = other; cand = on; sweep = -dir; }
      }
      break;
    }
    // The thread of a zigzag runs from one row to the next, so beside the last row of a group a wedge of cloth would stay bare: that row is sewn from end to end.
    if (o.zigzag && joined && (!next || cand.length > 1 || !near(next))) {
      const q = side ? p.b : p.a, last = path[path.length - 1];
      if (dist(last, q) > 1e-6) { if (o.split) for (const w of o.split(last, q, turn++)) path.push(w); path.push(q); }
      cur = q;
      if (next) next = nearest(cand, cur);
    }
    if (!left) break;
    if (!next) {
      unused = unused.filter((q) => !q.used);
      next = nearest(unused, cur);
      const down = free(next.p, 1).length > 0, up = free(next.p, -1).length > 0;
      if (down !== up) sweep = down ? 1 : -1;
      else if (!o.wrap) sweep = next.p.k <= (n - 1) / 2 ? 1 : -1;
    }
    const to = next.side ? next.p.b : next.p.a;
    joined = false;
    if (near(next)) joined = next.p.k !== p.k;
    else {
      const via = region.edgeWay(cur, to, travelRun, o.runStep ?? 2.2);
      if (via) for (const q of via) path.push(q);
      else path = null;
    }
    pick = next;
  }
  return paths.filter((q) => q.length >= 2);
}

/** The needle holes of pieces that are sewn in a planned order (sections.js). */
function sewSteps(steps, o, travelMax) {
  const paths = [];
  let path = null, turn = 0;
  const put = (pt) => {
    const last = path[path.length - 1];
    if (last && dist(last, pt) < 1e-6) return;
    if (last && o.zigzag && o.split) for (const q of o.split(last, pt, turn)) path.push(q);
    path.push(pt);
    turn++;
  };
  for (const { p, side, way, back } of steps) {
    if (!way) paths.push((path = []));
    else for (const q of way) path.push(q);
    const right = side === (p.u0 <= p.u1 ? 0 : 1); // (from s0 to s1)
    const inner = o.zigzag || !o.needles ? [] : o.needles(p, p.k), seq = right ? [p.s0, ...inner, p.s1] : [p.s1, ...inner.slice().reverse(), p.s0], last = path[path.length - 1];
    const far = last ? dist(last, p.row.at(seq[0])) : Infinity;
    for (let i = way && !way.length && far < (o.zigzag ? travelMax : o.turn || 0) ? 1 : 0; i < seq.length; i++) { const pt = p.row.at(seq[i]); put((o.move && o.move(pt, p, seq[i])) || pt); }
    if (back) put(p.row.at(seq[0]));
  }
  return paths.filter((q) => q.length >= 2);
}

/** Holes for a long stitch p-q so no part of it is over `len` mm; the holes of the stitches next to each other are scattered, so they do not make a line. */
/**
 * Where straight stitches cross the lines of a drawing: a function (p, q) that gives the places along the stitch from p to q, as parts of it (0 to 1), in order.
 * The lines are looked up in squares of 2 mm, so that a thousand rows over a thousand lines take no time.
 */
export function crossings(lines) {
  const SIDE = 2, at = new Map(), all = [], key = (i, j) => i * 100003 + j;
  for (const l of lines) for (let k = 1; k < l.length; k++) {
    const a = l[k - 1], b = l[k], id = all.length;
    all.push([a, b]);
    for (let i = Math.floor(Math.min(a[0], b[0]) / SIDE); i <= Math.floor(Math.max(a[0], b[0]) / SIDE); i++) for (let j = Math.floor(Math.min(a[1], b[1]) / SIDE); j <= Math.floor(Math.max(a[1], b[1]) / SIDE); j++) { const c = key(i, j); if (at.has(c)) at.get(c).push(id); else at.set(c, [id]); }
  }
  const seen = new Int32Array(all.length);
  let round = 0;
  return (p, q) => {
    const out = [], dx = q[0] - p[0], dy = q[1] - p[1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (SIDE * 0.5)));
    round++;
    let was = null;
    for (let s = 0; s <= n; s++) {
      const i = Math.floor((p[0] + (dx * s) / n) / SIDE), j = Math.floor((p[1] + (dy * s) / n) / SIDE);
      if (was === key(i, j)) continue;
      was = key(i, j);
      // (a slanting stitch may cut the corner of a square between two steps: its neighbours are looked at too)
      for (const [u, v] of dx && dy ? [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] : [[0, 0]]) for (const id of at.get(key(i + u, j + v)) || []) {
        if (seen[id] === round) continue;
        seen[id] = round;
        const [a, b] = all[id], ex = b[0] - a[0], ey = b[1] - a[1], d = dx * ey - dy * ex;
        if (Math.abs(d) < 1e-12) continue;
        const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / d, w = ((a[0] - p[0]) * dy - (a[1] - p[1]) * dx) / d;
        if (t > 0 && t < 1 && w >= 0 && w < 1) out.push(t);
      }
    }
    return out.sort((x, y) => x - y);
  };
}

/** Like `splitter`, but the needle goes down first where the stitch crosses the lines of a drawing: it shows in the satin. What is left between two holes is split when it is too long. */
export function pressed(lines, len, seed = 0) {
  const cross = crossings(lines), plain = splitter(len, seed), tight = 0.9;
  return (p, q, i) => {
    const l = dist(p, q), out = [], at = (u) => [p[0] + ((q[0] - p[0]) * u) / l, p[1] + ((q[1] - p[1]) * u) / l];
    if (l < 2 * tight) return out;
    let last = 0;
    for (const t of cross(p, q)) {
      const u = t * l;
      if (u < last + tight) continue;
      if (u > l - tight) break;
      if (u - last > len) out.push(...plain(at(last), at(u), i));
      out.push(at(u));
      last = u;
    }
    if (l - last > len) out.push(...plain(at(last), q, i));
    return out;
  };
}

export function splitter(len, seed = 0) {
  return (p, q, i) => {
    const l = dist(p, q);
    if (l <= len) return [];
    const parts = Math.ceil(l / (len * 0.86));
    // (the first and the last part take up the shift: it is only as big as keeps both of them under `len`)
    const shift = (frac(i * 0.618034 + seed * 0.37) - 0.5) * 2 * Math.min(0.35, (len * parts) / l - 1);
    const out = [];
    for (let k = 1; k < parts; k++) { const t = (k + shift) / parts; out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    return out;
  };
}
