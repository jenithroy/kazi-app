/**
 * Copies of shapes set out in a pattern: mirrored, in a ring, in rows, or along a line. A copy is an object like any other.
 *
 * Where a copy is turned or mirrored, its rows are too: a row angle is an angle on the cloth, so it has to be changed along with it, or the light would lie differently on every leaf
 * of a wreath.
 */
import { bboxOf, islandsOf, ringArea } from "../embroidery/geometry/poly.js";
import { fillStitch, lineStitch, settingsFor } from "../embroidery/stitch/types/index.js";
import { elongationOf } from "./angles.js";
import { walkLine } from "./lettering.js";
import { followsPicture, moveObject, newId, rotateObjectAbout, withTransform, worldRings } from "./model.js";
import { joinShapes, sewnShape } from "./shapes.js";

/** At most this many copies are made at a time (shapes times copies). */
export const MOST = 1500;

const halfTurn = (a) => Math.round((((a % 180) + 180) % 180) * 100) / 100;
const fullTurn = (a) => { const v = (((a % 360) + 360) % 360); return Math.round((v > 180 ? v - 360 : v) * 100) / 100; };
/** The stitches whose own "turn" is an angle on the cloth. */
const TURNS = new Set(["patterned", "net", "linework", "motif", "knots", "cutwork"]);

/** A small, long shape at the usual 45 degrees gets rows across it from the engine (smallFill in engine.js), whichever way it lies: leave that to it. */
function ownRows(obj) {
  const f = obj.fill;
  if (f.angle != null && f.angle !== 45) return false;
  return worldRings(obj).every((r) => ringArea(r) < 40 && (elongationOf(r)?.ratio ?? 1) >= 1.6);
}

/** The fill of a shape that is turned by `deg`, or mirrored left to right. */
function turnedFill(obj, deg, mirror) {
  const f = obj.fill, type = fillStitch(f.type), own = f.params && f.params[f.type], change = (a) => (mirror ? -a : a + deg);
  if (f.type === "none") return f;
  const next = ownRows(obj) ? { ...f } : { ...f, angle: halfTurn(change(f.angle ?? 45)) };
  if (type && (TURNS.has(f.type) || (mirror && (f.type === "turning" || f.type === "curved")))) {
    const s = settingsFor(type, own), more = {};
    if (TURNS.has(f.type)) more.turn = fullTurn(change(s.turn));
    else if (f.type === "turning") more.turn = -s.turn;
    else more.bend = -s.bend;
    next.params = { ...f.params, [f.type]: { ...own, ...more } };
  }
  return next;
}

/** An object turned by `deg` degrees (clockwise, as seen) about a point of the hoop, its rows with it. */
export function turned(obj, deg, cx, cy) {
  return deg ? { ...rotateObjectAbout(obj, deg, cx, cy), fill: turnedFill(obj, deg, false) } : obj;
}

/** An object mirrored left to right about the upright line at x = `cx`, its rows with it. */
export function mirrored(obj, cx) {
  const t = obj.transform, out = { ...withTransform(obj, { x: 2 * cx - t.x, rot: -t.rot, sx: -t.sx }), fill: turnedFill(obj, 0, true) };
  const line = obj.open && lineStitch(obj.stroke.type), s = line && settingsFor(line, obj.stroke.params && obj.stroke.params[line.id]);
  // (what stood on the left of an open line stands on its right in the mirror; round a closed shape a side is "outside" or "inside" and stays)
  if (s && (s.side === "left" || s.side === "right")) out.stroke = { ...obj.stroke, params: { ...obj.stroke.params, [line.id]: { ...(obj.stroke.params && obj.stroke.params[line.id]), side: s.side === "left" ? "right" : "left" } } };
  return out;
}

/** The box round shapes as they are sewn, their outlines included. */
export function sewnBox(objs) {
  return bboxOf(objs.flatMap((o) => { const r = sewnShape(o); return r.length ? r : worldRings(o); }));
}

const midOf = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];

/** The line that copies are set along: the longest open line of the chosen shapes, or else the outline of the biggest one. { obj, line, closed } or null. */
export function pathOf(objs) {
  const length = (r, shut) => { let l = 0; for (let i = shut ? 0 : 1; i < r.length; i++) { const p = r[i], q = r[(i || r.length) - 1]; l += Math.hypot(p[0] - q[0], p[1] - q[1]); } return l; };
  let best = null;
  for (const obj of objs) if (!obj.photo) for (const r of worldRings(obj)) { const l = length(r, !obj.open), rank = (obj.open ? 1e6 : 0) + l; if (!best || rank > best.rank) best = { obj, line: r, closed: !obj.open, rank, length: l }; }
  return best && best.length > 1 ? best : null;
}

/** How many copies the settings ask for, the first one counted. */
export function howMany(kind, o, path) {
  if (kind === "mirror") return o.way === "both" ? 4 : 2;
  if (kind === "grid") return o.cols * o.rows;
  if (kind === "ring") return o.count;
  if (!path) return 1;
  const L = Math.max(0, path.length - (path.closed ? 0 : 2 * o.ends));
  return o.by === "count" ? o.count : Math.max(1, path.closed ? Math.round(L / o.step) : Math.floor(L / o.step + 1e-6) + 1);
}

/**
 * Copies of `objs`.
 * @param {"mirror"|"ring"|"grid"|"along"} kind
 * @param {object} o  the settings: see `REPEATS`
 * @param {object} [path]  what `pathOf` gave, for "along"
 * @returns {{ first: object[], copies: object[] }}  `first`: the shapes themselves (changed only where they are set on the line, or joined with their mirror images)
 */
export function repeat(kind, objs, o, path = null) {
  const box = sewnBox(objs), [cx, cy] = midOf(box), copies = [];
  let first = objs, n = 1;
  const add = (list) => {
    n++;
    // (a copy is a shape of its own: it does not follow the picture the first one was made from, nor the letters a frame was made for)
    for (const c of list) copies.push({ ...c, id: newId(), name: `${c.name} ${n}`, visible: true, locked: false, around: undefined, ...(followsPicture(c) ? { source: undefined } : {}) });
  };
  const flip = (list, x) => list.map((c) => mirrored(c, x)), move = (list, dx, dy) => list.map((c) => moveObject(c, dx, dy)), turn = (list, deg, x, y) => list.map((c) => turned(c, deg, x, y));

  if (kind === "mirror") {
    const ax = o.about === "hoop" ? 0 : o.side === "after" ? box[2] + o.gap / 2 : box[0] - o.gap / 2, ay = o.about === "hoop" ? 0 : o.side === "after" ? box[3] + o.gap / 2 : box[1] - o.gap / 2;
    const across = (list) => flip(list, ax), down = (list) => turn(flip(list, cx), 180, cx, ay); // (mirrored and turned upside down is mirrored top to bottom)
    if (o.way !== "down") add(across(objs));
    if (o.way !== "across") add(down(objs));
    if (o.way === "both") add(turn(objs, 180, ax, ay));
    if (o.join) {
      const k = objs.length, left = [];
      first = objs.map((obj, i) => {
        const mine = copies.filter((_, j) => j % k === i), all = [obj, ...mine], made = obj.photo ? null : joinShapes(all);
        const pieces = all.reduce((s, x) => s + islandCount(x), 0);
        if (!made || islandCount(made) >= pieces) { left.push(...mine); return obj; }
        return { ...made, id: obj.id, name: obj.name, fill: obj.fill, stroke: obj.stroke };
      });
      return { first, copies: onlyNew(first, left) };
    }
  } else if (kind === "grid") {
    const w = Math.max(0.5, box[2] - box[0] + o.gapX), h = Math.max(0.5, box[3] - box[1] + o.gapY);
    for (let r = 0; r < o.rows; r++) for (let c = 0; c < o.cols; c++) if (r || c) add(move(o.flip && (r + c) % 2 ? flip(objs, cx) : objs, c * w + (o.shift && r % 2 ? w / 2 : 0), r * h));
  } else if (kind === "ring") {
    const C = o.middle === "hoop" ? [0, 0] : [cx, cy + o.radius], step = o.sweep / (o.sweep >= 360 ? o.count : Math.max(1, o.count - 1)), from = (Math.atan2(cx - C[0], C[1] - cy) * 180) / Math.PI;
    for (let k = 1; k < o.count; k++) {
      const list = o.flip && k % 2 ? turn(flip(objs, cx), 2 * from, cx, cy) : objs, a = ((k * step) * Math.PI) / 180, dx = cx - C[0], dy = cy - C[1];
      add(o.turn ? turn(list, k * step, C[0], C[1]) : move(list, C[0] + dx * Math.cos(a) - dy * Math.sin(a) - cx, C[1] + dx * Math.sin(a) + dy * Math.cos(a) - cy));
    }
  } else if (path) {
    const count = howMany(kind, o, path), line = path.closed ? [...path.line, path.line[0]] : path.line, walk = walkLine(line), L = walk.length, ends = path.closed ? 0 : Math.min(o.ends, L / 2 - 0.01), room = L - 2 * ends;
    const gap = path.closed ? L / count : count > 1 ? (o.by === "count" ? room / (count - 1) : o.step) : 0, start = path.closed ? 0 : count > 1 ? ends + (room - gap * (count - 1)) / 2 : L / 2;
    for (let k = 0; k < count; k++) {
      const { p, d } = walk.at(start + k * gap), to = [p[0] + d[1] * o.beside, p[1] - d[0] * o.beside], list = o.flip && k % 2 ? flip(objs, cx) : objs;
      const put = move(o.turn ? turn(list, (Math.atan2(d[1], d[0]) * 180) / Math.PI, cx, cy) : list, to[0] - cx, to[1] - cy);
      if (k) add(put); else first = put;
    }
  }
  return { first, copies: onlyNew(first, copies) };
}

/** The copies that do not lie exactly on a shape that is there already (what stands on the mirror's line and is even on both sides): sewn twice, it would only be thick. */
function onlyNew(first, copies) {
  const seen = [], box = (o) => bboxOf(o.rings.length ? worldRings(o) : [[[0, 0]]]), close = (p, q) => p.every((v, i) => Math.abs(v - q[i]) < 0.05);
  const near = (p, ring, shut) => ring.some((q, i) => { const a = i ? ring[i - 1] : shut ? ring[ring.length - 1] : q, dx = q[0] - a[0], dy = q[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) < 0.05; });
  const on = (a, b) => { const from = worldRings(a), to = worldRings(b); return from.length === to.length && from.every((r) => r.every((p, i) => i % Math.ceil(r.length / 60) !== 0 || to.some((q) => near(p, q, !b.open)))); };
  for (const o of first) seen.push({ o, b: box(o) });
  return copies.filter((o) => {
    const b = box(o), twin = seen.some((s) => close(s.b, b) && s.o.fill.color === o.fill.color && !s.o.open === !o.open && on(o, s.o) && on(s.o, o));
    if (!twin) seen.push({ o, b });
    return !twin;
  });
}
const islandCount = (o) => (o.open ? o.rings.length : islandsOf(worldRings(o)).length);

const num = (key, label, value, min, max, step = 0.5, digits = 1, unit = "mm") => ({ key, label, kind: "number", value, min, max, step, digits, unit });
const pick = (key, label, ...options) => ({ key, label, kind: "choice", value: options[0][0], options: options.map(([value, text, title]) => ({ value, label: text, title })) });
const flag = (key, label, value = false) => ({ key, label, kind: "toggle", value });
const EVERY_OTHER = flag("flip", "Mirror every other one");

/** The settings of each kind, as the panel shows them (a function of the settings: what does not count is left out). */
export const REPEATS = {
  mirror: (o) => [
    pick("way", "Copy", ["across", "Left and right"], ["down", "Up and down"], ["both", "Both, four in all"]),
    pick("about", "Mirror stands", ["edge", "Beside the shape"], ["hoop", "In the middle of the hoop"]),
    ...(o.about === "edge" ? [pick("side", "On the", ["after", o.way === "down" ? "Lower side" : o.way === "both" ? "Right and below" : "Right"], ["before", o.way === "down" ? "Upper side" : o.way === "both" ? "Left and above" : "Left"]), num("gap", "Between them", 4, -100, 200)] : []),
    flag("join", "Join them where they touch"),
  ],
  ring: (o) => [
    num("count", "How many", 8, 2, 72, 1, 0, ""),
    pick("middle", "Middle of the ring", ["below", "Below the shape"], ["hoop", "Middle of the hoop"]),
    ...(o.middle === "below" ? [num("radius", "From there to the shape", 25, 1, 400)] : []),
    { ...num("sweep", "Goes round", 360, 10, 360, 5, 0, "°") },
    flag("turn", "Turn each one with the ring", true), EVERY_OTHER,
  ],
  grid: (o) => [
    num("cols", "Across", 3, 1, 40, 1, 0, ""), num("rows", "Down", 2, 1, 40, 1, 0, ""),
    num("gapX", "Gap across", 5, -100, 200), num("gapY", "Gap down", 5, -100, 200),
    ...(o.rows > 1 ? [flag("shift", "Every other row half a step aside")] : []), EVERY_OTHER,
  ],
  along: (o) => [
    pick("by", "Set out by", ["count", "Number"], ["step", "Distance"]),
    o.by === "count" ? num("count", "How many", 8, 1, 200, 1, 0, "") : num("step", "From one to the next", 15, 1, 300),
    num("beside", "Beside the line", 0, -100, 100), num("ends", "Free at the ends", 0, 0, 100),
    flag("turn", "Turn each one with the line", true), EVERY_OTHER,
  ],
};
/** The settings of a kind, whole and in range. */
export function repeatSettings(kind, own) {
  let o = { ...own };
  for (let i = 0; i < 2; i++) o = { ...o, ...settingsFor({ params: REPEATS[kind]({ about: "edge", middle: "below", by: "count", rows: 2, ...o }) }, o) };
  return o;
}
