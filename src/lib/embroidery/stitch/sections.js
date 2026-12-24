/**
 * In which order the rows of a fill are sewn, so that the thread is not cut inside a shape and no run shows.
 *
 * Holes and notches cut the rows of a fill into pieces. Pieces that simply follow each other from row to row make a SECTION; where rows split or run together, sections meet, and all of them
 * hang together as a tree. The needle runs out to the far end of an outermost section, sews back to where it meets the next one, runs on, and the section everything hangs on comes last. So
 * every run lies under rows that are sewn later.
 *
 * `Inside` is the same map used to find a way from one place in a shape to another: for the runs of an underlay, which all lie under the fill.
 */
import { bboxOf, pointInRings } from "../geometry/poly.js";
import { bendRun, runAlong } from "./path.js";

const STEP = 5; // mm: a row that begins or ends this much further on than the row before it begins a new section
const RUN = 2.5; // mm: the stitches of a run
const BEND = 0.15; // mm: how far a stitch of a run may cut across the way it follows
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** The sections of a set of rows. `byRow[k]` are the pieces of row k from left to right; `lo` and `hi` give a piece's ends along the row. */
function sectionsOf(byRow, { lo, hi, beside, step = STEP, wrap = false }) {
  const up = new Map(), down = new Map(), of = new Map(), list = [], n = byRow.length;
  for (const row of byRow) for (const p of row) { up.set(p, []); down.set(p, []); }
  for (let k = 0; k < (wrap && n > 2 ? n : n - 1); k++) {
    const A = byRow[k], B = byRow[(k + 1) % n];
    for (let i = 0, from = 0; i < A.length; i++) {
      while (from < B.length && hi(B[from]) <= lo(A[i])) from++;
      for (let j = from; j < B.length && lo(B[j]) < hi(A[i]); j++) if (beside(A[i], B[j])) { down.get(A[i]).push(B[j]); up.get(B[j]).push(A[i]); }
    }
  }
  for (const row of byRow) for (const p of row) {
    const over = up.get(p), q = over.length === 1 ? over[0] : null;
    let s;
    if (q && of.has(q) && down.get(q).length === 1 && Math.abs(lo(p) - lo(q)) < step && Math.abs(hi(p) - hi(q)) < step) s = of.get(q);
    else { s = { id: list.length, rows: [], ends: null }; list.push(s); }
    p.place = s.rows.length;
    s.rows.push(p);
    of.set(p, s);
  }
  // `ends[0]`: the sections its first row meets, `ends[1]`: those its last row meets (each of them at its other end)
  for (const s of list) s.ends = [up.get(s.rows[0]).map((q) => of.get(q)), down.get(s.rows[s.rows.length - 1]).map((q) => of.get(q))];
  return { list, of };
}

/** The shortest line from x0 to x1 that passes every gate [from, to] on the way: where it is at each of them. */
function taut(x0, gates, x1) {
  const N = gates.length, xs = new Array(N);
  let i = -1, x = x0;
  while (i < N) {
    let most = Infinity, least = -Infinity, over = [N, x1], under = [N, x1], hit = null;
    for (let j = i + 1; j <= N; j++) {
      const a = j < N ? gates[j][0] : x1, b = j < N ? gates[j][1] : x1, sa = (a - x) / (j - i), sb = (b - x) / (j - i);
      if (sa > most) { hit = over; break; }
      if (sb < least) { hit = under; break; }
      if (sa > least) { least = sa; under = [j, a]; }
      if (sb < most) { most = sb; over = [j, b]; }
    }
    const [e, xe] = hit || [N, x1];
    for (let k = i + 1; k <= Math.min(e, N - 1); k++) xs[k] = x + ((xe - x) * (k - i)) / (e - i);
    i = e;
    x = xe;
    if (!hit) break;
  }
  return xs;
}

/** A way through pieces: from a place on one, through others that lie next to each other, to a place on the last. */
class Trail {
  constructor({ lo, hi, at, run = RUN, len = RUN, bend = BEND }) { Object.assign(this, { lo, hi, at, run, len, bend }); this.clear(null, 0); }

  clear(piece, u) { this.from = piece; this.u = u; this.gates = []; this.last = piece; }

  /** On to a piece next to the one before. Between two sections the line changes over only where both have cloth. */
  go(p, change) {
    if (p === this.last) return;
    const a = Math.max(this.lo(this.last), this.lo(p)), b = Math.min(this.hi(this.last), this.hi(p));
    if (change && b > a) { this.gate(this.last, a, b, true); this.gate(p, a, b, true); }
    else this.gate(p, this.lo(p), this.hi(p), false);
    this.last = p;
  }

  gate(p, a, b, keep) { const m = Math.min(0.6, (b - a) * 0.35); this.gates.push([a + m, b - m, p, keep]); }

  /** The needle holes on the way to the place `u` of the last piece, both ends left out. */
  holes(u) {
    const gates = this.gates.slice();
    while (gates.length && gates[gates.length - 1][2] === this.last && !gates[gates.length - 1][3]) gates.pop(); // (the end of the way is on that piece)
    const xs = taut(this.u, gates, u), line = [this.at(this.from, this.u), ...gates.map(([, , p], i) => this.at(p, xs[i])), this.at(this.last, u)];
    const clean = line.filter((p, i) => !i || dist(p, line[i - 1]) > 1e-6), a = clean[0], b = clean[clean.length - 1];
    if (clean.length < 2) return [];
    let long = 0, aside = 0;
    for (let i = 1; i < clean.length; i++) { long += dist(clean[i], clean[i - 1]); aside = Math.max(aside, Math.abs((clean[i][0] - a[0]) * (b[1] - a[1]) - (clean[i][1] - a[1]) * (b[0] - a[0])) / (dist(a, b) || 1)); }
    return long <= this.run && aside < this.bend ? [] : bendRun(clean, { len: this.len, dev: this.bend }).slice(1, -1);
  }
}

/**
 * @param {object[][]} byRow  the pieces of every row, each row from left to right (one with `ghost` is not sewn, but there is cloth: a run may pass over it)
 * @param {object} o  lo(p), hi(p) (a piece's ends along its row), at(p, u) (the point there), beside(p, q) (do two pieces of neighbouring rows lie next to each other?),
 *   start (where the needle is), goal (where it goes afterwards; both may be missing), wrap (the last row lies next to the first), run (the longest single stitch from one piece to the
 *   next), zigzag (satin: the thread runs from row to row, so the last row of a section is sewn there and back when no other row goes on from it), step (see STEP), most (more sections
 *   than this: null, the caller has another way), bend (how far a stitch of a run may cut across the way: BEND)
 * @returns {{ p: object, side: 0|1, way: number[][]|null, back: boolean }[] | null}  the pieces in sewing order. `side` 0: from lo to hi, `back`: and back again. `way`: needle holes on
 *   the way to it (none: straight on), or null when it is not reached from the piece before it and the thread has to jump
 */
export function planPieces(byRow, o) {
  const { lo, hi, at, start = null, goal = null, zigzag = false, most = 3000 } = o, { list } = sectionsOf(byRow, o);
  if (list.length > most) return null;
  const out = [], trail = new Trail(o);
  const door = (s, port) => s.rows[port ? s.rows.length - 1 : 0];
  const far = (p, q) => Math.min(...[lo(p), hi(p)].map((u) => dist(at(p, u), q)));
  /** How far the nearer end of a piece is from the piece next to it: that much has to be run along the sewn row. */
  const miss = (u, q) => Math.max(0, lo(q) - u, u - hi(q)), over = (p, q) => Math.min(miss(lo(p), q), miss(hi(p), q));
  const left = new Set(list);
  let needle = start;

  while (left.size) {
    // One piece of the shape that hangs together: a tree through all its sections.
    let seed = null, sd = Infinity;
    for (const s of left) for (const port of [0, 1]) { const d = needle ? far(door(s, port), needle) : s.id + port; if (d < sd) { sd = d; seed = s; } }
    const tree = [seed];
    for (const s of tree) left.delete(s);
    seed.links = [];
    for (let i = 0; i < tree.length; i++) for (const port of [0, 1]) for (const c of tree[i].ends[port]) {
      if (!left.has(c)) continue;
      left.delete(c);
      c.links = [{ s: tree[i], port: 1 - port, theirs: port }];
      tree[i].links.push({ s: c, port, theirs: 1 - port });
      tree.push(c);
    }
    // Which one comes last? The one that costs the least running along rows already sewn, and is near where the needle goes afterwards.
    const cost = (child, parent) => { const l = child.links.find((k) => k.s === parent); return over(door(child, l.port), door(parent, l.theirs)); };
    let sum = 0;
    const from = (s) => { const list = [[s, null]]; for (let i = 0; i < list.length; i++) for (const l of list[i][0].links) if (l.s !== list[i][1]) list.push([l.s, list[i][0]]); return list; };
    const order = from(seed);
    for (const [s, up] of order) if (up) sum += cost(s, up);
    seed.sum = sum;
    for (const [s, up] of order) if (up) s.sum = up.sum - cost(s, up) + cost(up, s);
    let root = null, best = Infinity;
    const edges = tree.some((t) => !t.ends[0].length || !t.ends[1].length);
    for (const s of tree) for (const port of [0, 1]) {
      if (edges && s.ends[port].length) continue; // (it ends at an edge of the shape, where there is one)
      const v = 2 * s.sum + (goal ? far(door(s, port), goal) : needle ? -0.05 * far(door(s, port), needle) : 0);
      if (v < best) { best = v; root = { s, port }; }
    }

    // (a branch with nothing to sew in it is left alone)
    const live = new Set();
    for (const [s, up] of from(root.s).reverse()) if (live.has(s) || s.rows.some((p) => !p.ghost)) { live.add(s); if (up) live.add(up); }
    if (!live.size) continue;

    let cur = false; // (the needle is in this part of the shape)
    /** Sew the rows of a section from one end to the other; `toward`: the piece its last row should end beside. */
    const sew = (all, toward) => {
      const rows = all.filter((p) => !p.ghost);
      if (!rows.length) { if (cur) all.forEach((p, i) => trail.go(p, !i)); return; }
      const first = rows[0], last = rows[rows.length - 1], odd = rows.length % 2 === 1, end = (side) => ((side === 0) === odd ? hi(last) : lo(last));
      /** How far from the end of a row the next piece begins: when it is near, the thread simply goes on. */
      const gap = (e) => (toward ? Math.min(Math.abs(e - lo(toward)), Math.abs(e - hi(toward))) : Infinity);
      const turns = (side) => zigzag && rows.length > 1 && !(gap(end(side)) < 1), leaves = (side) => (turns(side) ? end(1 - side) : end(side));
      // (rows that end at different depths by turns are joined where they end alike)
      const steps = [0, 0];
      for (let i = 0; i + 1 < rows.length; i++) { const p = rows[i], q = rows[i + 1]; steps[i % 2] += dist(at(p, hi(p)), at(q, hi(q))); steps[1 - (i % 2)] += dist(at(p, lo(p)), at(q, lo(q))); }
      const come = cur ? trail.u : null, price = (side) => {
        const u = side ? hi(first) : lo(first), e = leaves(side);
        return (come !== null ? 0.3 * Math.abs(u - come) : needle ? 0.3 * dist(at(first, u), needle) : 0) + (toward ? 2 * miss(e, toward) + 0.3 * gap(e) : goal ? 0.5 * dist(at(last, e), goal) : 0) + steps[side];
      };
      let side = price(1) < price(0) - 1e-9 ? 1 : 0;
      const back = turns(side);
      all.forEach((p, i) => {
        const u = side ? hi(p) : lo(p);
        let way = null;
        if (cur) trail.go(p, !i);
        if (p.ghost) return;
        if (cur) way = trail.holes(u);
        cur = true;
        side = 1 - side;
        out.push({ p, side: 1 - side, way, back: back && p === last });
        trail.clear(p, side !== (back && p === last ? 1 : 0) ? hi(p) : lo(p));
      });
    };
    /** Everything that hangs on a section beyond `port`, and then the section itself, so that it ends at `port`. */
    const visit = (s, port, up, toward) => {
      const kids = (at0) => {
        const todo = s.links.filter((l) => l.s !== up && l.port === at0 && live.has(l.s)), here = door(s, at0);
        while (todo.length) {
          let k = 0;
          if (cur) todo.forEach((l, i) => { if (miss(trail.u, door(l.s, l.theirs)) < miss(trail.u, door(todo[k].s, todo[k].theirs))) k = i; });
          const [l] = todo.splice(k, 1);
          if (cur) trail.go(here, true);
          visit(l.s, l.theirs, s, here);
        }
      };
      const inward = port ? s.rows.slice().reverse() : s.rows;
      kids(port);
      if (cur) inward.forEach((p, i) => trail.go(p, i === 0));
      kids(1 - port);
      sew(inward.slice().reverse(), toward);
    };
    visit(root.s, root.port, null, null);
    if (cur) needle = at(trail.from, trail.u);
  }
  return out;
}

/** The inside of a shape, to find a way through it. */
export class Inside {
  constructor(rings, { step = 0.6, len = RUN } = {}) {
    this.rings = rings;
    this.len = len;
    const box = bboxOf(rings);
    this.box = box;
    this.step = step;
    if (!box) { this.rows = []; return; }
    const n = Math.max(1, Math.ceil((box[3] - box[1]) / step)), rows = Array.from({ length: n }, () => []);
    this.step = (box[3] - box[1]) / n || step;
    for (const ring of rings) for (let i = 0, m = ring.length; i < m; i++) {
      const p = ring[i], q = ring[(i + 1) % m];
      if (p[1] === q[1]) continue;
      const k0 = Math.max(0, Math.floor((Math.min(p[1], q[1]) - box[1]) / this.step - 0.5)), k1 = Math.min(n - 1, Math.ceil((Math.max(p[1], q[1]) - box[1]) / this.step));
      for (let k = k0; k <= k1; k++) { const y = this.y(k); if ((p[1] <= y) !== (q[1] <= y)) rows[k].push(p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1])); }
    }
    this.rows = rows.map((xs, k) => { xs.sort((a, b) => a - b); const row = []; for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 0.05) row.push({ k, a: xs[i], b: xs[i + 1] }); return row; });
    this.o = { lo: (p) => p.a, hi: (p) => p.b, at: (p, u) => [u, this.y(p.k)] };
    this.map = sectionsOf(this.rows, { ...this.o, beside: (p, q) => Math.min(p.b, q.b) - Math.max(p.a, q.a) > 0.05, step: Infinity });
  }

  y(k) { return this.box[1] + (k + 0.5) * this.step; }

  /** Can the needle go straight from a to b? No when an edge lies between them, a line through a corner of the shape included. */
  straight(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    for (const ring of this.rings) for (let i = 0, n = ring.length; i < n; i++) {
      const p = ring[i], q = ring[(i + 1) % n], sp = dx * (p[1] - a[1]) - dy * (p[0] - a[0]), sq = dx * (q[1] - a[1]) - dy * (q[0] - a[0]);
      if ((sp <= 0) === (sq <= 0)) continue;
      const v = sp / (sp - sq), t = ((p[0] + (q[0] - p[0]) * v - a[0]) * dx + (p[1] + (q[1] - p[1]) * v - a[1]) * dy) / (dx * dx + dy * dy);
      if (t > 1e-6 && t < 1 - 1e-6) return false;
    }
    return pointInRings((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, this.rings);
  }

  /** The piece a point lies on, or the one it is nearest to. */
  find(p) {
    const k = Math.round((p[1] - this.box[1]) / this.step - 0.5);
    let best = null, bd = 1.5;
    for (let j = k - 2; j <= k + 2; j++) for (const s of this.rows[j] || []) { const d = Math.hypot(Math.max(0, s.a - p[0], p[0] - s.b), this.y(j) - p[1]); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  /** Needle holes for a run from one point to another that does not leave the shape (the two ends left out), or null when there is none or it is longer than `most` mm. */
  way(from, to, most = 120) {
    const l = dist(from, to);
    if (l < 0.5 || this.straight(from, to)) return l > most ? null : l <= this.len ? [] : runAlong([from, to], { len: this.len, closed: false }).slice(1, -1);
    const a = this.find(from), b = this.find(to);
    if (!a || !b) return null;
    const { of } = this.map, A = of.get(a), B = of.get(b), trail = new Trail({ ...this.o, run: this.len, len: this.len }), clampTo = (p, u) => Math.min(p.b, Math.max(p.a, u));
    trail.clear(a, clampTo(a, from[0]));
    const pass = (s, i, j) => { for (let k = i; k !== j; k += Math.sign(j - i)) trail.go(s.rows[k], false); trail.go(s.rows[j], false); };
    if (A === B) pass(A, a.place, b.place);
    else {
      // From end to end of the sections, the shortest first. A place to stand is a section, one of its ends, and how far along the row there.
      const end = (s, port) => (port ? s.rows.length - 1 : 0), door = (s, port) => s.rows[end(s, port)], seen = new Set(), open = [];
      const put = (d, s, port, u, back) => { if (!seen.has(s.id * 2 + port)) open.push({ d, s, port, u, back }); };
      for (const port of [0, 1]) { const u = clampTo(door(A, port), from[0]); put(Math.abs(end(A, port) - a.place) * this.step + Math.abs(u - from[0]), A, port, u, null); }
      let goal = null, best = Infinity;
      while (open.length) {
        let k = 0;
        for (let i = 1; i < open.length; i++) if (open[i].d < open[k].d) k = i;
        const here = open.splice(k, 1)[0], { d, s, port, u } = here;
        if (d >= best || d > most) break;
        if (seen.has(s.id * 2 + port)) continue;
        seen.add(s.id * 2 + port);
        if (s === B) { const all = d + Math.abs(end(s, port) - b.place) * this.step + Math.abs(u - to[0]); if (all < best) { best = all; goal = here; } }
        const across = clampTo(door(s, 1 - port), u);
        put(d + s.rows.length * this.step + Math.abs(across - u), s, 1 - port, across, here);
        for (const c of s.ends[port]) { const v = clampTo(door(c, 1 - port), u); put(d + this.step + Math.abs(v - u), c, 1 - port, v, here); }
      }
      if (!goal) return null;
      const stops = [];
      for (let h = goal; h; h = h.back) stops.unshift(h);
      stops.forEach((h, i) => {
        const before = stops[i - 1];
        if (!before) pass(A, a.place, end(A, h.port));
        else if (before.s === h.s) pass(h.s, end(h.s, before.port), end(h.s, h.port));
        else trail.go(h.s.rows[end(h.s, h.port)], true);
      });
      const last = stops[stops.length - 1];
      pass(B, end(B, last.port), b.place);
    }
    const holes = trail.holes(clampTo(b, to[0]));
    let long = 0, at = from;
    for (const h of [...holes, to]) { long += dist(at, h); at = h; }
    return long > most ? null : holes;
  }
}
