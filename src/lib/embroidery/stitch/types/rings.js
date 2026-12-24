/** Fills made of rings: lines that follow the outline inwards, and rings or a spiral round a point. */
import { differenceRings, offsetRings } from "../../geometry/clip.js";
import { bboxOf, interiorPoint, nearestOnRing, pointInRing, pointInRings, ringArea, ringPerimeter, simplifyRing, walkRing } from "../../geometry/poly.js";
import { curveRun, dedupe, densify, runAlong } from "../path.js";
import { noise } from "./region.js";
import { layRows, Row } from "./sweep.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/**
 * Needle holes along a line: `len` mm apart at most, closer on a curve so no stitch cuts across it by more than `dev`. `first` makes the first stitch shorter,
 * so the holes of lines that begin next to each other do not line up.
 */
export function follow(line, { len = 2.5, dev = 0.08, first = len } = {}) {
  const pts = densify(dedupe(line, 1e-4), 0.25);
  if (pts.length < 3 || first >= len - 0.2) return curveRun(pts, { len, dev });
  let run = 0, i = 1;
  for (; i < pts.length - 1; i++) { run += dist(pts[i - 1], pts[i]); if (run >= first) break; }
  if (i >= pts.length - 1) return curveRun(pts, { len, dev });
  return [...curveRun(pts.slice(0, i + 1), { len, dev }).slice(0, -1), ...curveRun(pts.slice(i), { len, dev })];
}

/** A ring as an open line that begins and ends at its point nearest `from`. */
function openAt(ring, from) {
  const at = nearestOnRing(from[0], from[1], ring);
  const e = [at.x, at.y];
  return [e, ...ring.slice(at.i + 1), ...ring.slice(0, at.i + 1), e];
}

/**
 * The line of a full turn and a little more. Every turn begins with a needle hole; ending a different way past the start each time spreads those holes, which would
 * otherwise lie in a row from the edge to the middle and show as a dark line.
 */
function andOn(turn, more) {
  const out = turn.slice();
  let left = more;
  for (let i = 1; i < turn.length && left > 0; i++) {
    const p = turn[i - 1], q = turn[i], d = dist(p, q);
    if (d < 1e-9) continue;
    out.push(d <= left ? q : [p[0] + ((q[0] - p[0]) * left) / d, p[1] + ((q[1] - p[1]) * left) / d]);
    left -= d;
  }
  return out;
}

/**
 * The nearest point of a ring to one point after another along a line beside it: looked for round the last answer first, and all along the ring only when
 * that is further off than `far`. Returns [x, y, distance].
 */
function beside(ring, far) {
  const n = ring.length;
  let at = 0;
  return (x, y) => {
    let bx = 0, by = 0, bd = Infinity, bi = 0;
    const look = (i) => {
      const p = ring[i], q = ring[i + 1 === n ? 0 : i + 1], dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy;
      let t = l2 === 0 ? 0 : ((x - p[0]) * dx + (y - p[1]) * dy) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = p[0] + t * dx, ey = p[1] + t * dy, d = (x - ex) * (x - ex) + (y - ey) * (y - ey);
      if (d < bd) { bd = d; bx = ex; by = ey; bi = i; }
    };
    const w = 24;
    if (n > 3 * w) for (let k = -w; k <= w; k++) look((at + k + n) % n);
    if (!(bd <= far * far)) for (let i = 0; i < n; i++) look(i);
    at = bi;
    return [bx, by, Math.sqrt(bd)];
  };
}

/**
 * Rings that get smaller and smaller crowd their needle holes: the last millimetre had thirty of them. A middle no wider than this (mm) is closed with a few rows of satin
 * from side to side instead, whose holes all lie on its edge.
 */
const EYE = 2.2;

/** Is this ring round such a middle? (Not when it goes round a hole of the shape, or has one in it.) */
function isEye(ring, level) {
  const b = bboxOf([ring]);
  if (Math.max(b[2] - b[0], b[3] - b[1]) > EYE || level.some((r) => r !== ring && pointInRing(r[0][0], r[0][1], ring))) return false;
  const m = interiorPoint(ring);
  return !!m && pointInRings(m[0], m[1], level);
}

/** The satin across a small middle: rows `step` apart, begun on the side the needle is on. A middle that is only a sliver gets one stitch along it. */
function eyeRows(ring, at, step) {
  let from = ring[0], to = ring[0], long = 0; // the two points farthest from each other
  for (const p of ring) for (const q of ring) if (dist(p, q) > long) { long = dist(p, q); from = p; to = q; }
  if (dist(at, from) > dist(at, to)) [from, to] = [to, from];
  let u = [(to[0] - from[0]) / long, (to[1] - from[1]) / long], lo = Infinity, hi = -Infinity;
  const along = (p) => p[0] * u[0] + p[1] * u[1], across = (p) => p[1] * u[0] - p[0] * u[1];
  for (const p of ring) { lo = Math.min(lo, across(p)); hi = Math.max(hi, across(p)); }
  if (hi - lo < 0.6) return [from, to];
  if (hi - lo > long * 0.75) { // (as good as round: straight away from the needle)
    const b = bboxOf([ring]), c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], l = dist(at, c);
    if (l > 0.1) u = [(c[0] - at[0]) / l, (c[1] - at[1]) / l];
  }
  lo = Infinity; hi = -Infinity;
  for (const p of ring) { lo = Math.min(lo, along(p)); hi = Math.max(hi, along(p)); }
  const n = Math.max(2, Math.round((hi - lo) / step)), out = [];
  for (let k = 0; k < n; k++) {
    const t = lo + ((k + 0.5) * (hi - lo)) / n;
    let a = Infinity, z = -Infinity;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length], tp = along(p), tq = along(q);
      if (tp > t === tq > t) continue;
      const v = across(p) + ((across(q) - across(p)) * (t - tp)) / (tq - tp);
      a = Math.min(a, v); z = Math.max(z, v);
    }
    if (a > z) continue;
    const v = k % 2 ? z : a;
    out.push([t * u[0] - v * u[1], t * u[1] + v * u[0]]);
  }
  return out;
}

/** The rings inside a shape, `step` apart, and which of them lie next to each other. */
function nest(region, first, step, join) {
  const nodes = [], levels = [], eyes = [];
  const o = { join, arcTolerance: 0.03 };
  const add = (pts, level, eye = false) => {
    const size = ringPerimeter(pts);
    if (size <= 1.2 || eyes.some((e) => pointInRing(pts[0][0], pts[0][1], e))) return;
    if (eye) eyes.push(pts);
    nodes.push({ id: nodes.length, pts, level, eye, near: new Map(), kids: [], size, own: size, dots: densify(pts, gap, true), bare: 0 });
  };
  const reach = step * 2.1, gap = Math.max(0.3, step * 0.7), box = region.box;
  let rings = first > 1e-6 ? offsetRings(region.rings, -first, o) : region.rings;
  for (let level = 0; rings.length && level < 4000; level++) {
    rings = rings.map((r) => simplifyRing(r, 0.012)).filter((r) => r.length >= 3);
    levels.push(rings);
    for (const r of rings) add(r, level, isEye(r, rings));
    rings = offsetRings(rings, -step, o);
  }
  // points along every ring in a grid; two rings are neighbours where their points are within about two steps
  const nx = Math.ceil((box[2] - box[0]) / reach) + 4;
  const cells = new Map(), px = [], py = [], of = [];
  const place = (n) => { for (const p of n.dots) { const key = (Math.floor((p[1] - box[1]) / reach) + 1) * nx + Math.floor((p[0] - box[0]) / reach) + 1; let list = cells.get(key); if (!list) cells.set(key, (list = [])); list.push(px.length); px.push(p[0]); py.push(p[1]); of.push(n.id); } };
  const meet = (n) => {
    let run = 0;
    for (const p of n.dots) {
      const c = Math.floor((p[0] - box[0]) / reach) + 1, r = Math.floor((p[1] - box[1]) / reach) + 1;
      let led = false;
      const best = new Map();
      for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) {
        const list = cells.get(y * nx + x);
        if (!list) continue;
        for (const k of list) {
          if (of[k] === n.id) continue;
          const dx = p[0] - px[k], dy = p[1] - py[k], d = Math.sqrt(dx * dx + dy * dy);
          if (d > reach) continue;
          const b = best.get(of[k]);
          if (!b || d < b.d) best.set(of[k], { d, k });
          if (d < step * 1.45 && nodes[of[k]].level > n.level) led = true;
        }
      }
      for (const [other, b] of best) for (const [a, z, spot] of [[n, other, p], [nodes[other], n.id, [px[b.k], py[b.k]]]]) {
        let link = a.near.get(z);
        if (!link) a.near.set(z, (link = { d: Infinity, at: [] }));
        if (b.d < link.d) link.d = b.d;
        if (b.d < step * 1.5 || !link.at.length) link.at.push(spot);
      }
      run = led ? 0 : run + gap;
      if (run > n.bare) n.bare = run;
    }
  };
  nodes.forEach(place);
  nodes.forEach(meet);
  // Where the lines from two sides meet, up to two steps can be left between the last of them: too wide to leave bare, too narrow for another ring. A thin loop
  // goes there. (`bare`: how far a ring runs with nothing inside it; at a corner that is short)
  const lone = new Set(nodes.filter((n) => !n.eye && n.bare > step * 7 && n.size > step * 8).map((n) => n.level));
  const loops = nodes.length;
  for (const level of lone) {
    const inner = levels[level + 1] ? offsetRings(levels[level + 1], step * 0.56, { join: "round", arcTolerance: 0.03 }) : [];
    const half = offsetRings(levels[level], -step * 0.5, o);
    const rest = inner.length ? differenceRings(half, inner) : half;
    for (const r of offsetRings(offsetRings(rest, -step * 0.05, o), step * 0.05, o)) if (ringPerimeter(r) > step * 5) add(simplifyRing(r, 0.012), level + 0.5);
  }
  for (const n of nodes.slice(loops)) place(n);
  for (const n of nodes.slice(loops)) meet(n);
  return nodes;
}

/** Whether ring b is simply the next one inside (or round) ring a all the way: only then can a turn glide from one to the other. */
function nextIn(a, b, step) {
  if (Math.abs(a.level - b.level) !== 1) return false;
  const A = ringArea(a.pts), B = ringArea(b.pts), [big, small] = A > B ? [a, b] : [b, a];
  return Math.abs(A - B) < step * 1.35 * ringPerimeter(big.pts) && pointInRing(small.pts[0][0], small.pts[0][1], big.pts);
}

/**
 * Lines that follow the outline, one inside the other. The rings are walked as a tree: into every side branch first by a run that the rings sewn on the way
 * back will cover, and down the biggest one last, so a whole shape is normally one thread.
 */
export function contour(region, s, ctx) {
  const step = s.gap, join = s.corners === "sharp" ? "miter" : "round";
  const nodes = nest(region, Math.max(0, step / 2 - ctx.pullComp / 2), step, join);
  if (!nodes.length) return [];
  const paths = [];
  const done = new Set();
  let at = ctx.start || nodes[0].pts[0], path = null;
  const add = (pts) => { for (const p of pts) if (!path.length || dist(path[path.length - 1], p) > 0.05) path.push(p); at = path[path.length - 1]; };
  const ringOf = (n) => { if (n.eye) add(eyeRows(n.pts, at, step)); else add(follow(andOn(openAt(n.pts, at), n.own > s.len * 4 ? s.len * (0.3 + 0.5 * noise(n.level, 5)) : 0), { len: s.len, dev: n.level < 2 ? 0.08 : 0.12, first: s.len * (((Math.floor(n.level) * 3) % 4) + 1) * 0.25 })); };
  /** From where the needle is (on ring a) to ring b: straight across when it is near, else along a to a place where it is. */
  const cross = (a, b) => {
    let to = nearestOnRing(at[0], at[1], b.pts);
    if (to.d > step * 1.8) {
      const link = a.near.get(b.id);
      let best = null;
      if (link) {
        const some = Math.max(1, Math.floor(link.at.length / 24));
        for (let i = 0; i < link.at.length; i += some) { const w = walkRing(a.pts, at, link.at[i]); if (!best || w.length < best.length) best = w; }
      }
      if (best) { add(runAlong(best.points, { len: 2 })); to = nearestOnRing(at[0], at[1], b.pts); }
    }
    add([[to.x, to.y]]);
  };
  /** One turn that starts on ring a and ends on ring b, so there is no step from one to the other. */
  const glide = (a, b) => {
    const turn = densify(openAt(a.pts, at), 0.4), line = andOn(turn, Math.min(a.own / 3, s.len * (0.45 + 0.5 * noise(b.level, 5))));
    const n = turn.length - 1, onto = beside(b.pts, step * 1.6);
    const moved = line.map((p, i) => {
      const [x, y] = onto(p[0], p[1]), w = Math.min(1, i / n);
      return [p[0] + (x - p[0]) * w, p[1] + (y - p[1]) * w];
    });
    add(follow(moved, { len: s.len, dev: b.level < 2 ? 0.08 : 0.12, first: s.len * (((b.level * 3) % 4) + 1) * 0.25 }));
  };

  for (const root of nodes) {
    if (done.has(root.id)) continue;
    // a tree of the rings that can be reached from this one, always to the nearest ring not taken yet
    const stack = [root];
    done.add(root.id);
    const seen = [];
    while (stack.length) {
      const n = stack[stack.length - 1];
      if (!n.order) n.order = [...n.near].sort((u, v) => u[1].d - v[1].d).map(([id]) => id);
      let kid = null;
      while (n.order.length && !kid) { const id = n.order.shift(); if (!done.has(id)) kid = nodes[id]; }
      if (!kid) { stack.pop(); seen.push(n); continue; }
      done.add(kid.id);
      n.kids.push(kid);
      stack.push(kid);
    }
    for (const n of seen) { n.kids.sort((u, v) => u.size - v.size); for (const k of n.kids) n.size += k.size; } // (children come before their parents in `seen`)
    path = [];
    paths.push(path);
    add([openAt(root.pts, at)[0]]);
    const back = (n) => { // everything under n, ending on n itself
      const todo = [{ n, i: 0 }];
      while (todo.length) {
        const f = todo[todo.length - 1];
        if (f.i < f.n.kids.length) { const kid = f.n.kids[f.i++]; cross(f.n, kid); todo.push({ n: kid, i: 0 }); continue; }
        ringOf(f.n);
        todo.pop();
        if (todo.length) cross(f.n, todo[todo.length - 1].n);
      }
    };
    let n = root, sewn = false;
    for (;;) {
      if (!sewn) ringOf(n);
      const last = n.kids[n.kids.length - 1];
      for (let i = 0; i < n.kids.length - 1; i++) { cross(n, n.kids[i]); back(n.kids[i]); cross(n.kids[i], n); }
      if (!last) { if (sewn) ringOf(n); break; }
      if (s.style === "spiral" && n.kids.length === 1 && nextIn(n, last, step)) { glide(n, last); sewn = true; }
      else { if (sewn) ringOf(n); cross(n, last); sewn = false; } // (the last glide began a row further out: a full turn on this ring closes the wedge it left)
      n = last;
    }
  }
  const out = paths.filter((p) => p.length > 1);
  return s.from === "inside" ? out.reverse().map((p) => p.reverse()) : out;
}

/** The point a round fill is built about: the middle of the shape moved by a share of its size. */
export function centreOf(region, s, ctx) {
  if (ctx.centre) return ctx.centre;
  const m = region.middle(), b = region.box;
  return [m[0] + ((s.cx || 0) / 100) * (b[2] - b[0]), m[1] + ((s.cy || 0) / 100) * (b[3] - b[1])];
}

const farthest = (region, c) => { let r = 0; for (const ring of region.rings) for (const p of ring) r = Math.max(r, dist(p, c)); return r; };

/** Rings, or one spiral, round a point, cut to the shape. */
export function ripple(region, s, ctx) {
  const c = centreOf(region, s, ctx), R = farthest(region, c), gap = s.gap, T = 2 * Math.PI;
  const rows = [];
  const points = (r) => Math.max(16, Math.ceil(T / (2 * Math.acos(Math.max(0, 1 - 0.02 / Math.max(r, 0.05))))));
  if (s.style === "spiral") {
    for (let k = 0; k * gap <= R + gap; k++) {
      const n = points((k + 0.5) * gap);
      const pts = [];
      for (let i = k ? 0 : Math.ceil(n * 0.3); i <= n; i++) { const a = (i / n) * T, r = (k + i / n) * gap; pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); }
      const row = new Row(pts);
      row.du = T / row.length;
      rows.push(row);
    }
  } else {
    // Every ring ends a little further round than it began, where the next one begins: the short steps from ring to ring are spread and do not make a spoke.
    let begin = 0;
    for (let r = gap * 0.5; r <= R; r += gap) {
      const n = points(r), extra = Math.min(1.2, (2.2 * gap) / r);
      const turn = (a0, more = 0) => { const m = Math.ceil((n * (T + more)) / T); return new Row(Array.from({ length: m + 1 }, (_, i) => { const a = a0 + (i / m) * (T + more); return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]; }), a0); };
      let row = turn(begin, extra);
      // a ring that leaves the shape begins outside it, so none of its arcs is cut in two where the ring closes
      const cut = region.clip(row.pts);
      const whole = cut.length === 1 && cut[0][0] < 1e-6 && cut[0][1] > row.length - 1e-6;
      if (cut.length && !whole) {
        const outside = cut[0][0] > 1e-6 ? cut[0][0] / 2 : cut[0][1] + ((cut[1] ? cut[1][0] : row.length) - cut[0][1]) / 2;
        row = turn(begin + (outside / row.length) * (T + extra));
        row.du = T / row.length;
      } else { row.du = (T + extra) / row.length; begin += extra; }
      row.closed = whole;
      rows.push(row);
    }
  }
  const beside = (p, q) => {
    for (const t of [0, T, -T]) if (Math.min(p.u1, q.u1 + t) - Math.max(p.u0, q.u0 + t) > 1e-3) return true;
    return false;
  };
  const needles = (p, k) => {
    const r = Math.max(gap * 0.4, p.row.length / T), len = Math.min(s.len, Math.sqrt(8 * r * 0.09));
    const n = Math.max(1, Math.round((p.s1 - p.s0) / len)), step = (p.s1 - p.s0) / n, slip = n > 2 ? ((k % 3) - 1) * 0.3 * step : 0;
    return Array.from({ length: n - 1 }, (_, i) => p.s0 + (i + 1) * step + slip);
  };
  return layRows(region, rows, { needles, beside, follow: s.style === "spiral", start: ctx.start, travelMax: gap * 1.7 + 0.4, travelRun: Math.max(14, gap * 6) });
}
