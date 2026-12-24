/**
 * A design that is bigger than the hoop of the machine, sewn in parts: where the hoop goes, what is sewn in each place, and the crosses that show where to put it the next time.
 *
 * A shape (or a letter of a text) that fits one place of the hoop is sewn there whole. One that does not is cut where two places meet: they are the same stitches, some of them sewn here and
 * the rest there, a millimetre over each other (stitch/window.js). What lies on top is never sewn before what lies beneath it.
 *
 * Two places next to each other share a strip of cloth, and in it two crosses: sewn last in the first of them, and first in the second, where the machine then stands still for a look.
 */
import { bboxOf, islandsOf } from "../embroidery/geometry/poly.js";
import { intersectRings, offsetRings } from "../embroidery/geometry/clip.js";
import { CMD } from "../embroidery/pattern.js";
import { footprint, generateSteps, outlineWidth } from "../embroidery/stitch/engine.js";
import { overlappingPairs } from "../embroidery/stitch/overlap.js";
import { REACH } from "../embroidery/stitch/window.js";
import { toEnd, within } from "../embroidery/steps.js";
import { flatten } from "./flat.js";
import { worldRings } from "./model.js";

export const SPLIT = {
  share: 14, // mm of cloth two places next to each other have in common, at the least ...
  best: 20, // ... and this much where there is room for it
  lap: 1, // mm the two parts of a cut shape lie over each other
  arm: 4, // mm from the middle of a cross to its end
  air: 6, // mm of hoop left free round the outside of the design, where there is room for it
};
/** The thread of the crosses: a colour of its own, so that the machine asks for a thread that is easy to see and to pull out again. */
export const CROSS_COLOR = "#e6007e";

const EPS = 0.05;
const tenth = (v) => Math.round(v * 10) / 10;
const join = (a, b) => (a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b);
const common = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const holds = (a, b) => b[0] >= a[0] - EPS && b[1] >= a[1] - EPS && b[2] <= a[2] + EPS && b[3] <= a[3] + EPS;
const meets = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** The middles of as few hoops as it takes to cover lo..hi, next to each other and spread evenly. What is left over goes to the strips they share up to `best`, then to the `air` round the outside, then to the strips again. */
export function spread(lo, hi, size, share, best = share, air = 0) {
  const len = hi - lo;
  if (len <= size + 1e-6) return [tenth((lo + hi) / 2)];
  const n = Math.ceil((len - share) / (size - share) - 1e-6), free = Math.max(0, Math.min(air, (n * size - (n - 1) * best - len) / 2)), step = (len + 2 * free - size) / (n - 1);
  return Array.from({ length: n }, (_, i) => tenth(lo - free + size / 2 + i * step));
}

/** The least two hoops beside each other must have in common: room for the crosses and for the seam. */
export const leastShare = (size) => Math.min(SPLIT.share, size / 3);
/** Can these middles be used: in order, near enough to each other, and with nothing of lo..hi outside them? */
export function holdsUp(at, lo, hi, size) {
  if (!Array.isArray(at) || !at.length || at.length > 12 || !at.every((v) => Number.isFinite(v))) return false;
  return at[0] - size / 2 <= lo + EPS && at[at.length - 1] + size / 2 >= hi - EPS && at.every((v, i) => !i || (v > at[i - 1] && v - at[i - 1] <= size - leastShare(size) + EPS));
}
/** The middles after one of them was moved to `v`, as far as it can go: the ones beside it are taken along when it would leave them behind. */
export function movedHoop(at, i, v, lo, hi, size) {
  const step = size - leastShare(size), out = at.slice(), last = at.length - 1, min = 4;
  // how far each can go: the first must hold the one edge, the last the other, and the rest are strung between them
  const low = (k) => hi - size / 2 - (last - k) * step, high = (k) => lo + size / 2 + k * step;
  out[i] = Math.min(high(i), Math.max(low(i), v));
  for (let k = i + 1; k <= last; k++) out[k] = Math.max(low(k), Math.min(high(k), Math.min(out[k - 1] + step, Math.max(out[k - 1] + min, out[k]))));
  for (let k = i - 1; k >= 0; k--) out[k] = Math.max(low(k), Math.min(high(k), Math.max(out[k + 1] - step, Math.min(out[k + 1] - min, out[k]))));
  return out.map(tenth);
}
/** `n` hoops spread evenly over lo..hi (as many as it takes, when n is too few). */
export function evenly(n, lo, hi, size) {
  const need = spread(lo, hi, size, leastShare(size)).length, m = Math.max(need, Math.min(12, Math.round(n)));
  if (m === 1) return [tenth((lo + hi) / 2)];
  const len = hi - lo, reach = Math.max(len, Math.min(size + (m - 1) * 4, size + 1)), a = (lo + hi) / 2 - reach / 2 + size / 2, b = (lo + hi) / 2 + reach / 2 - size / 2;
  return Array.from({ length: m }, (_, i) => tenth(a + ((b - a) * i) / (m - 1)));
}

/** What is sewn as one: a whole object, or each separate piece of an object that fits nowhere in one. */
function piecesOf(objects, fits) {
  const out = [];
  objects.forEach((o, k) => {
    const add = (rings) => {
      const world = worldRings({ ...o, rings }), wide = o.stroke && o.stroke.type && o.stroke.type !== "none" ? outlineWidth(o.stroke) : 0;
      const area = o.open ? world.map((l) => footprint(l, wide / 2 + 0.1)) : wide ? offsetRings(world, o.stroke.position === "inside" ? 0 : o.stroke.position === "outside" ? wide : wide / 2) : world, b = bboxOf(area.length ? area : world);
      return { k, rings, area: area.length ? area : world, box: [b[0] - 0.4, b[1] - 0.4, b[2] + 0.4, b[3] + 0.4] }; // (stitches reach a little past the edge)
    };
    const whole = add(o.rings), parts = o.photo || fits(whole.box) ? [] : o.open ? o.rings.map((r) => [r]) : islandsOf(o.rings).map((is) => [is.outer, ...is.holes]);
    if (parts.length > 1) out.push(...parts.map(add)); else out.push(whole);
  });
  return out.map((e, i) => ({ ...e, i }));
}

/** How much of the pieces a straight line cuts through: `axis` 0 for a line x = v, 1 for y = v. */
function chord(pieces, axis, v) {
  let sum = 0;
  for (const { area, box } of pieces) {
    if (v <= box[axis] || v >= box[axis + 2]) continue;
    const hits = [];
    for (const r of area) for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; if ((p[axis] <= v) !== (q[axis] <= v)) hits.push(p[1 - axis] + ((q[1 - axis] - p[1 - axis]) * (v - p[axis])) / (q[axis] - p[axis])); }
    hits.sort((a, b) => a - b);
    for (let i = 0; i + 1 < hits.length; i += 2) sum += hits[i + 1] - hits[i];
  }
  return sum;
}

/**
 * Where to cut between two hoops next to each other: where the least of the shapes that must be cut is in the way (`pieces`), and of those that lie on them or under them (`near`: a letter on a
 * background would be cut with it), and near the middle of what the hoops share.
 */
function cutLines(middles, size, axis, pieces, near, lap) {
  const out = [];
  for (let i = 0; i + 1 < middles.length; i++) {
    const lo = middles[i + 1] - size / 2 + REACH + lap, hi = middles[i] + size / 2 - REACH - lap, mid = (lo + hi) / 2;
    let best = mid, cost = Infinity;
    for (let v = lo; v <= hi; v += 1) { const c = chord(pieces, axis, v) + 0.7 * chord(near, axis, v) + 0.05 * Math.abs(v - mid); if (c < cost - 1e-9) { cost = c; best = v; } }
    out.push(pieces.length ? best : mid);
  }
  return out;
}

/** Which place each piece is sewn in: [places], one for a piece that stays whole, in the order they are sewn. */
function settle(pieces, places, pairs) {
  const below = pieces.map(() => []);
  for (const [a, b] of pairs) below[b].push(a);
  const can = pieces.map((p) => places.map((q, i) => i).filter((i) => holds(places[i].box, p.box)));
  // Shapes that lie on each other stay together where one place has room for all of them (that place first, then the others each of them fits).
  const head = pieces.map((_, i) => i), find = (i) => { while (head[i] !== i) { head[i] = head[head[i]]; i = head[i]; } return i; };
  below.forEach((list, j) => { if (can[j].length) for (const i of list) if (can[i].length) head[find(i)] = find(j); });
  const boxes = new Map();
  pieces.forEach((p, i) => { if (can[i].length) boxes.set(find(i), join(boxes.get(find(i)), p.box)); });
  pieces.forEach((p, i) => { if (!can[i].length) return; const all = places.map((q, k) => k).filter((k) => holds(places[k].box, boxes.get(find(i)))); can[i] = [...all, ...can[i].filter((k) => !all.includes(k))]; });

  const cut = new Set(pieces.filter((p, i) => !can[i].length).map((p) => p.i));
  for (;;) {
    const put = [];
    let again = false;
    for (const p of pieces) {
      if (!cut.has(p.i)) {
        // Not before anything beneath it (a part of a cut shape counts where it reaches under this one).
        let from = 0;
        for (const b of below[p.i]) for (const q of put[b]) if (q > from && (!cut.has(b) || meets(places[q].part, common(p.box, pieces[b].box)))) from = q;
        const q = can[p.i].find((k) => k >= from);
        if (q !== undefined) { put.push([q]); continue; }
        cut.add(p.i);
      }
      const mine = places.map((q, k) => k).filter((k) => meets(places[k].part, p.box));
      put.push(mine);
      for (const b of below[p.i]) if (!cut.has(b) && mine.some((k) => k < put[b][0] && meets(places[k].part, common(p.box, pieces[b].box)))) { cut.add(b); again = true; }
    }
    if (!again) return { put, cut };
  }
}

/** Two places for the crosses in what two hoops share: off the design and far apart, or, where there is no such room, at the two ends (`over`: they come to lie on the design). */
function crossesIn(shared, pieces, arm) {
  const [x0, y0, x1, y1] = shared, W = Math.ceil(x1 - x0), H = Math.ceil(y1 - y0), full = new Uint8Array(W * H);
  for (const { area, box } of pieces) {
    if (!meets(box, shared)) continue;
    for (let j = Math.max(0, Math.floor(box[1] - y0) - 1); j < Math.min(H, box[3] - y0 + 1); j++) {
      const y = y0 + j + 0.5, hits = [];
      for (const r of area) for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; if ((p[1] <= y) !== (q[1] <= y)) hits.push(p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1])); }
      hits.sort((a, b) => a - b);
      for (let i = 0; i + 1 < hits.length; i += 2) for (let k = Math.max(0, Math.floor(hits[i] - x0)); k < Math.min(W, hits[i + 1] - x0); k++) full[j * W + k] = 1;
    }
  }
  const bare = (i, j) => i >= 0 && j >= 0 && i < W && j < H && !full[j * W + i];
  /** Is there room for a cross with its middle in this cell, with a little cloth between it and the design? */
  const room = (i, j) => { for (let v = -arm; v <= arm; v++) for (let u = -1; u <= 1; u++) if (!bare(i + v, j + u) || !bare(i + u, j + v)) return false; return true; };
  const reach = arm + 0.5, free = [];
  for (let j = arm; j < H - arm; j++) for (let i = arm; i < W - arm; i++) if (room(i, j)) free.push([x0 + i + 0.5, y0 + j + 0.5]);
  const axis = H >= W ? 1 : 0, long = axis ? y1 - y0 : x1 - x0, mid = [(x0 + x1) / 2, (y0 + y1) / 2], off = (p) => Math.abs(p[1 - axis] - mid[1 - axis]);
  let a = null, b = null;
  for (const p of free) {
    if (!a || p[axis] < a[axis] || (p[axis] === a[axis] && off(p) < off(a))) a = p;
    if (!b || p[axis] > b[axis] || (p[axis] === b[axis] && off(p) < off(b))) b = p;
  }
  if (a && b[axis] - a[axis] >= Math.min(40, 0.4 * long)) return { at: [a, b].map((p) => p.map(tenth)), over: false };
  const end = (e) => { const p = mid.slice(); p[axis] = e ? shared[axis + 2] - reach : shared[axis] + reach; return p.map(tenth); };
  return { at: [end(0), end(1)], over: true };
}

const crosses = (list, arm, last) => ({
  id: last ? "crosses-for-the-next" : "crosses", name: "Crosses", kind: "shape", open: true, visible: true, transform: { x: 0, y: 0, sx: 1, sy: 1, rot: 0 },
  rings: list.flatMap(([x, y]) => [[[x - arm, y], [x + arm, y]], [[x, y - arm], [x, y + arm]]]),
  fill: { type: "none", color: CROSS_COLOR }, stroke: { type: "run", color: CROSS_COLOR, len: 2 },
  ...(last ? { layer: "detail" } : {}), // (after all the rest)
});

/**
 * Where the hoop goes and what is sewn there.
 * @param {object[]} objects  the design's objects as the engine reads them (model.js engineDesign), bottom first
 * @param {{ w: number, h: number }} hoop  how much the machine can sew in one hooping, mm
 * @returns {{ places: { x: number, y: number, box: number[], objects: object[], cut: number, from: number|null, over: boolean }[], cut: string[], crosses: number[][] }}  the places in the order they are sewn
 *   (`x`, `y`: the middle of the hoop in the design; `cut`: how many of its shapes are parts of one; `from`: the place whose crosses it is put by), and the ids of the shapes that are cut
 */
export function planHoopings(objects, hoop, own = {}) {
  // (`hoop.xs`, `hoop.ys`: the middles of the columns and rows of hoops where a person put them. They hold as long as they cover the design and the ones beside each other share enough cloth.)
  const o = { ...SPLIT, ...own }, share = Math.min(o.share, hoop.w / 3, hoop.h / 3), best = Math.max(share, Math.min(o.best, hoop.w / 3, hoop.h / 3)), list = objects.filter((x) => x.visible !== false && x.rings.length);
  let all = null;
  for (const p of piecesOf(list, () => true)) all = join(all, p.box);
  if (!all) return { places: [], cut: [], crosses: [] };
  const xs = holdsUp(hoop.xs, all[0], all[2], hoop.w) ? hoop.xs : spread(all[0], all[2], hoop.w, share, best, o.air), ys = holdsUp(hoop.ys, all[1], all[3], hoop.h) ? hoop.ys : spread(all[1], all[3], hoop.h, share, best, o.air);
  if (xs.length * ys.length === 1) return { box: all, xs, ys, places: [{ x: xs[0], y: ys[0], box: [xs[0] - hoop.w / 2, ys[0] - hoop.h / 2, xs[0] + hoop.w / 2, ys[0] + hoop.h / 2], objects: list, cut: 0, from: null, over: false }], cut: [], crosses: [] };
  const fields = ys.flatMap((y) => xs.map((x) => [x - hoop.w / 2, y - hoop.h / 2, x + hoop.w / 2, y + hoop.h / 2])), fits = (b) => fields.some((f) => holds(f, b));
  const pieces = piecesOf(list, fits), pairs = overlappingPairs(pieces.map((p) => p.area), 0.05), big = new Set(pieces.filter((p) => !fits(p.box))), near = new Set();
  for (const [a, b] of pairs) { if (big.has(pieces[a]) && !big.has(pieces[b])) near.add(pieces[b]); if (big.has(pieces[b]) && !big.has(pieces[a])) near.add(pieces[a]); }
  const cx = cutLines(xs, hoop.w, 0, [...big], [...near], o.lap), cy = cutLines(ys, hoop.h, 1, [...big], [...near], o.lap);
  const side = (v) => v ?? null, places = fields.map((box, n) => {
    const i = n % xs.length, j = Math.floor(n / xs.length);
    return { box, x: xs[i], y: ys[j], i, j, win: [side(cx[i - 1]), side(cy[j - 1]), side(cx[i]), side(cy[j])], part: [cx[i - 1] ?? -Infinity, cy[j - 1] ?? -Infinity, cx[i] ?? Infinity, cy[j] ?? Infinity] };
  });
  const { put, cut } = settle(pieces, places, pairs), lap = (v, d) => (v === null ? null : v + d * (o.lap / 2));

  const used = places.map((q, n) => {
    const { win } = q, clip = { x0: lap(win[0], -1), y0: lap(win[1], -1), x1: lap(win[2], 1), y1: lap(win[3], 1) }, far = [clip.x0 ?? -1e4, clip.y0 ?? -1e4, clip.x1 ?? 1e4, clip.y1 ?? 1e4], frame = [[[far[0], far[1]], [far[2], far[1]], [far[2], far[3]], [far[0], far[3]]]], out = [];
    let parts = 0;
    for (const p of pieces) {
      if (!put[p.i].includes(n)) continue;
      const mine = cut.has(p.i), before = out[out.length - 1], src = list[p.k];
      if (mine && !intersectRings(p.area, frame).length) continue; // (its box reaches in here, the shape does not)
      if (mine) parts++;
      if (before && before.k === p.k && before.mine === mine) before.o.rings.push(...p.rings);
      else out.push({ k: p.k, mine, o: { ...src, rings: p.rings.slice(), ...(mine ? { clip } : {}) } });
    }
    return { ...q, objects: out.map((e) => (!e.mine && e.o.rings.length === list[e.k].rings.length ? list[e.k] : e.o)), cut: parts };
  }).filter((q) => q.objects.length);

  // Each place after the first is put by the crosses it shares with one that is sewn already: the one it has most cloth in common with.
  const seen = [], arm = o.arm, before = used.map(() => []), after = used.map(() => []);
  used.forEach((q, n) => {
    q.from = null;
    q.over = false;
    let best = null;
    for (let m = 0; m < n; m++) { const s = common(used[m].box, q.box), w = s[2] - s[0], h = s[3] - s[1]; if (Math.min(w, h) >= 2 * arm + 3 && (!best || w * h > best.area + 1)) best = { m, s, area: w * h }; }
    if (!best) return;
    const c = crossesIn(best.s, pieces, arm);
    q.from = best.m;
    q.over = c.over;
    after[best.m].push(...c.at);
    before[n].push(...c.at);
    seen.push(...c.at);
  });
  used.forEach((q, n) => { q.objects = [...(before[n].length ? [crosses(before[n], arm, false)] : []), ...q.objects, ...(after[n].length ? [crosses(after[n], arm, true)] : [])]; });
  return { box: all, xs, ys, places: used.map(({ x, y, box, objects: list2, cut: parts, from, over }) => ({ x, y, box, objects: list2, cut: parts, from, over })), cut: [...new Set([...cut].map((i) => list[pieces[i].k].id))], crosses: seen };
}

/** A stop after the first thread of a pattern (the crosses), for a look whether the needle comes down on the ones that are there. */
function lookAfterFirst(stitches, stops) {
  const i = stitches.findIndex((s) => s[2] === CMD.COLOR_CHANGE);
  if (i < 0) return { stitches, stops };
  const out = stitches.slice();
  out.splice(i, 0, [stitches[i][0], stitches[i][1], CMD.STOP]);
  return { stitches: out, stops: [{ at: i, jobs: [{ id: "crosses", name: "", what: "look" }] }, ...stops.map((s) => (s.at >= i ? { ...s, at: s.at + 1 } : s))] };
}

/**
 * The parts of a design, sewn.
 * @param {{ objects: object[], name?: string, settings?: object }} design  as the engine reads it
 * @returns {{ hoop: { w, h }, cut: string[], crosses: number[][], places: { x, y, from, over, cut, flat: Int32Array, threads: object[], stops: object[] }[] }}  the stitches lie where the design has them
 */
export const sewHoopings = (design, hoop, options = {}, memory = null) => toEnd(hoopingSteps(design, hoop, options, memory));

/** The same in steps (../embroidery/steps.js). */
export function* hoopingSteps(design, hoop, options = {}, memory = null) {
  const plan = planHoopings(design.objects, hoop), n = plan.places.length, places = [];
  for (const [i, q] of plan.places.entries()) {
    const res = yield* within(i / n, (i + 1) / n, generateSteps({ ...design, objects: q.objects }, options, memory)), { stitches, stops } = q.from === null ? { stitches: res.pattern.stitches, stops: res.stops } : lookAfterFirst(res.pattern.stitches, res.stops);
    places.push({ x: q.x, y: q.y, from: q.from, over: q.over, cut: q.cut, flat: flatten(stitches), threads: res.pattern.threads, stops });
  }
  return { hoop: { w: hoop.w, h: hoop.h }, box: plan.box, xs: plan.xs, ys: plan.ys, cut: plan.cut, crosses: plan.crosses, places };
}
