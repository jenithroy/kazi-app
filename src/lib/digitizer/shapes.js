/**
 * Making new shapes from old ones: joining, cutting out, the knife, borders and backing, a background round the design. Everything works in the hoop's frame (millimetres) on
 * whole objects and gives new ones back; nothing here knows the page. The exact polygon sums are Clipper's (embroidery/geometry/clip.js).
 */
import { differenceRings, intersectRings, offsetRings, unionShapes } from "../embroidery/geometry/clip.js";
import { bboxOf, invertMatrix, islandsOf, pointInRings, ringArea, simplifyRing, transformRings } from "../embroidery/geometry/poly.js";
import { DEFAULT_FILL, DEFAULT_STROKE, localBox, makeObject, newId, objectBox, objectMatrix, worldRings } from "./model.js";
import { sewMoved } from "./sewing.js";

const CRUMB = 0.15; // mm²: a piece smaller than this is nothing but the rounding of a cut
const HAIR = 0.01; // mm: how much cloth the knife takes

/** What an object's shape covers, in the hoop. */
export const area = (rings) => islandsOf(rings).reduce((s, is) => s + ringArea(is.outer) - is.holes.reduce((h, r) => h + ringArea(r), 0), 0);

/** Pieces that are too small or too thin to be anything are dropped (what is left of two edges that were nearly the same). */
function tidy(rings, thin = 0.06) {
  const out = [];
  for (const is of islandsOf(rings)) {
    const a = ringArea(is.outer);
    if (a < CRUMB) continue;
    if (thin && a < 40) { // a sliver: nothing is left of it when it is made a little smaller
      if (!offsetRings([is.outer, ...is.holes], -thin / 2, { join: "miter" }).length) continue;
    }
    out.push(is.outer, ...is.holes.filter((h) => ringArea(h) >= CRUMB / 3));
  }
  return out;
}

/** The object with its own frame put back on the middle of its shape, so it turns and grows about its middle. Nothing moves on the cloth. */
export function recentre(obj) {
  const [x0, y0, x1, y1] = localBox(obj), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  if (Math.abs(cx) < 1e-9 && Math.abs(cy) < 1e-9) return obj;
  const m = objectMatrix(obj), by = (p) => [p[0] - cx, p[1] - cy];
  const fill = obj.fill && (obj.fill.guides || obj.fill.centre || obj.fill.carve) ? { ...obj.fill, ...(obj.fill.guides ? { guides: obj.fill.guides.map((g) => g.map(by)) } : {}), ...(obj.fill.centre ? { centre: by(obj.fill.centre) } : {}), ...(obj.fill.carve ? { carve: obj.fill.carve.map((c) => ({ ...c, x: c.x - cx, y: c.y - cy })) } : {}) } : obj.fill;
  return { ...obj, ...(obj.sew ? { sew: sewMoved(obj.sew, -cx, -cy) } : {}), fill, rings: obj.rings.map((r) => r.map(by)), transform: { ...obj.transform, x: m[0] * cx + m[2] * cy + m[4], y: m[1] * cx + m[3] * cy + m[5] } };
}

/** The object with another shape, given in the hoop's frame. It keeps its look, its turn and its direction lines; words become a plain shape. */
export function withShape(obj, rings) {
  const inv = invertMatrix(objectMatrix(obj));
  const next = { ...obj, kind: "shape", rings: inv ? transformRings(rings, inv) : rings };
  if (next.text) next.text = undefined;
  if (!inv) next.transform = { x: 0, y: 0, sx: 1, sy: 1, rot: 0 };
  return recentre(next);
}

const closed = (o) => !o.open && !o.photo;
const biggest = (objs) => objs.map((o) => [area(worldRings(o)), o]).sort((a, b) => b[0] - a[0])[0][1];

/* ── two shapes or more ───────────────────────────────────────────────── */

/** Lines put end to end where their ends meet (within `reach` mm), and the ones that come back to their start. */
function linkLines(lines, reach = 0.35) {
  const left = lines.map((l) => l.slice()), out = [];
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= reach;
  while (left.length) {
    let line = left.shift(), more = true;
    while (more) {
      more = false;
      for (let i = 0; i < left.length; i++) {
        const l = left[i], a = line[0], b = line[line.length - 1];
        if (near(b, l[0])) line = [...line, ...l.slice(1)];
        else if (near(b, l[l.length - 1])) line = [...line, ...l.slice(0, -1).reverse()];
        else if (near(a, l[l.length - 1])) line = [...l, ...line.slice(1)];
        else if (near(a, l[0])) line = [...l.slice(1).reverse(), ...line];
        else continue;
        left.splice(i, 1);
        more = true;
        break;
      }
    }
    out.push(line);
  }
  return out;
}

/**
 * Shapes joined into one, with the look of the biggest: the object, or null when there is nothing to join. Lines are joined with lines: ends that meet become one line.
 */
export function joinShapes(objs) {
  const whole = objs.filter(closed);
  if (whole.length > 1) {
    const rings = tidy(unionShapes(whole.map(worldRings)), 0);
    return rings.length ? { ...withShape(biggest(whole), rings), letters: undefined, id: newId() } : null;
  }
  const lines = objs.filter((o) => o.open);
  if (lines.length < 2 && !(lines.length === 1 && lines[0].rings.length > 1)) return null;
  return { ...withShape(lines[0], linkLines(lines.flatMap(worldRings))), id: newId() };
}

/** What all the shapes have in common, with the look of the last one (it lies on top); null when they do not all meet. */
export function commonShape(objs) {
  const list = objs.filter(closed);
  if (list.length < 2) return null;
  let rings = worldRings(list[0]);
  for (const o of list.slice(1)) { rings = intersectRings(rings, worldRings(o)); if (!rings.length) return null; }
  rings = tidy(rings);
  return rings.length ? { ...withShape(list[list.length - 1], rings), letters: undefined, id: newId() } : null;
}

/** Does anything of the second lie on the first? */
function meets(a, b) {
  const p = objectBox(a), q = objectBox(b);
  return p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
}

/**
 * One shape cut out of the others, like a cookie cutter: a Map from an object to what is left of it (null when nothing is), only for those it touches.
 */
export function cutOut(cutter, others) {
  const out = new Map(), hole = worldRings(cutter);
  if (!closed(cutter)) return out;
  for (const o of others) {
    if (o === cutter || o.photo || !meets(cutter, o)) continue;
    if (o.open) {
      const lines = clipLines(worldRings(o), hole, false);
      if (lines) out.set(o, lines.length ? withShape(o, lines) : null);
      continue;
    }
    const before = worldRings(o), rings = tidy(differenceRings(before, hole));
    if (area(before) - area(rings) < 1e-3) continue; // (they only touch)
    out.set(o, rings.length ? withShape(o, rings) : null);
  }
  return out;
}

/** The parts of open lines outside (or inside) a shape; null when all of every line is wanted. */
function clipLines(lines, rings, inside) {
  const out = [];
  let cut = false;
  for (const line of lines) {
    let now = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1], at = [0, ...crossings(a, b, rings).map((c) => c.t), 1];
      for (let k = 0; k + 1 < at.length; k++) {
        if (at[k + 1] - at[k] < 1e-9) continue;
        const m = (at[k] + at[k + 1]) / 2, p = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], q = p(m);
        if (pointInRings(q[0], q[1], rings) === inside) { if (!now.length) now.push(p(at[k])); now.push(p(at[k + 1])); } else { cut = true; if (now.length > 1) out.push(now); now = []; }
      }
    }
    if (now.length > 1) out.push(now);
  }
  return cut ? out.filter((l) => l.reduce((s, p, i) => s + (i ? Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0) > 0.3) : null;
}

/**
 * Shapes that lie on each other cut along each other's edges, so that nothing overlaps any more: every overlap becomes a shape of its own, with the look of the one on top. A list
 * for each object, in the order given (what is left of it, then the overlaps cut from it).
 */
export function divideShapes(objs) {
  const list = objs.filter(closed), pieces = []; // pieces: { from, rings }, none on another
  for (const o of list) {
    let mine = worldRings(o);
    const next = [];
    for (const p of pieces) {
      const both = tidy(intersectRings(p.rings, mine));
      if (!both.length) { next.push(p); continue; }
      const rest = tidy(differenceRings(p.rings, mine));
      if (rest.length) next.push({ from: p.from, rings: rest });
      next.push({ from: o, rings: both });
      mine = differenceRings(mine, p.rings);
    }
    mine = tidy(mine);
    if (mine.length) next.push({ from: o, rings: mine });
    pieces.splice(0, pieces.length, ...next);
  }
  const used = new Set();
  return pieces.map(({ from, rings }) => { const first = !used.has(from); used.add(from); return { from, object: { ...withShape(from, rings), id: first ? from.id : newId(), name: first ? from.name : `${from.name} overlap` } }; });
}

/**
 * What lies hidden under other shapes taken away, so the thread does not pile up. Of every shape in `objects` (sewing order) that lies under one of `tops`, only what is not covered
 * stays, and `keep` mm of it reaches under the edge of the one on top (without it a gap opens when the cloth pulls). A Map from an object to what is left of it (null: nothing).
 */
export function removeHidden(objects, tops, keep = 1) {
  const out = new Map(), want = new Set(tops);
  for (let i = objects.length - 2; i >= 0; i--) {
    const low = objects[i];
    if (!low.visible || low.locked || low.photo || low.open || low.fill.type === "none") continue;
    const cover = [];
    for (let j = i + 1; j < objects.length; j++) {
      const top = objects[j];
      if (!want.has(top) || !top.visible || !closed(top) || top.fill.type === "none" || !coversCloth(top) || !meets(low, top)) continue;
      cover.push(worldRings(top));
    }
    if (!cover.length) continue;
    // Covered by all the shapes on top together: two that lie side by side hide what is under the line where they meet.
    const smaller = offsetRings(unionShapes(cover), -keep);
    if (!smaller.length) continue;
    const before = worldRings(low), rings = tidy(differenceRings(before, smaller), 0.3);
    if (area(before) - area(rings) < 0.5) continue;
    out.set(low, rings.length ? withShape(low, rings) : null);
  }
  return out;
}

/** Does a fill hide what is under it? The open ones (a net, a stipple, a fading fill) do not. */
const OPEN_FILLS = new Set(["fading", "zigzag", "ripple", "net", "linework", "cross", "stipple", "motif", "knots", "none"]);
const coversCloth = (o) => !OPEN_FILLS.has(o.fill.type) && !((o.fill.spacing || 0) > 0.8);

/* ── the knife ────────────────────────────────────────────────────────── */

/** Where the line a-b crosses the edges of a shape (or open lines): [{ t (along a-b), ring, k, u }] in order. */
function crossings(a, b, rings, open = false) {
  const out = [], rx = b[0] - a[0], ry = b[1] - a[1];
  rings.forEach((r, ring) => {
    for (let k = 0; k < r.length - (open ? 1 : 0); k++) {
      const p = r[k], q = r[(k + 1) % r.length], sx = q[0] - p[0], sy = q[1] - p[1], d = rx * sy - ry * sx;
      if (Math.abs(d) < 1e-12) continue;
      const t = ((p[0] - a[0]) * sy - (p[1] - a[1]) * sx) / d, u = ((p[0] - a[0]) * ry - (p[1] - a[1]) * rx) / d;
      if (t >= 0 && t <= 1 && u >= 0 && u < 1) out.push({ t, ring, k, u });
    }
  });
  return out.sort((x, y) => x.t - y.t);
}

/** The parts of a drawn line that go right through a shape, from edge to edge (what only goes in and stops there cuts nothing). */
function cutsThrough(line, rings) {
  const out = [];
  let now = null; // the part inside the shape that is being followed, from the edge on
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1], at = crossings(a, b, rings).map((c) => c.t), stops = [0, ...at, 1], p = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (let k = 0; k + 1 < stops.length; k++) {
      const u = stops[k], v = stops[k + 1], m = p((u + v) / 2);
      if (v - u < 1e-12) continue;
      if (!pointInRings(m[0], m[1], rings)) { now = null; continue; }
      if (k > 0) now = [p(u)]; // came in over the edge
      if (now) now.push(p(v));
      if (now && k + 2 < stops.length) { out.push(now); now = null; } // and out again
    }
  }
  return out;
}

/** A line made into a strip a hair wide, a little longer at both ends. */
function hairline(line, w = HAIR) {
  const out = [], back = [], n = line.length;
  for (let i = 0; i < n; i++) {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const e = i === 0 ? -0.02 : i === n - 1 ? 0.02 : 0, p = [line[i][0] + d[0] * e, line[i][1] + d[1] * e];
    out.push([p[0] - (d[1] * w) / 2, p[1] + (d[0] * w) / 2]);
    back.push([p[0] + (d[1] * w) / 2, p[1] - (d[0] * w) / 2]);
  }
  return [...out, ...back.reverse()];
}

/** A line drawn with the mouse, made fit to cut with: straight when it nearly is, else without its shaking. */
export function knifeLine(pts) {
  const a = pts[0], b = pts[pts.length - 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!l) return [a, b];
  const off = Math.max(...pts.map((p) => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l));
  if (off < Math.max(0.6, l * 0.025)) return [a, b];
  const out = [a];
  for (const p of pts.slice(1, -1)) if (Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 0.8) out.push(p);
  out.push(b);
  for (let k = 0; k < 2; k++) for (let i = 1, q = out.slice(); i + 1 < out.length; i++) out[i] = [(q[i - 1][0] + 2 * q[i][0] + q[i + 1][0]) / 4, (q[i - 1][1] + 2 * q[i][1] + q[i + 1][1]) / 4];
  return out;
}

/**
 * An object cut along a line (hoop millimetres): the pieces, or null when the line does not go through it. Every piece of a part that was cut is an object of its own; the parts the
 * line did not touch (the other letters of a word) stay together. Lines are cut where the knife crosses them, and so is a shape that is only an outline: it comes open there.
 */
export function cutWithKnife(obj, line) {
  if (obj.photo) return null;
  const outline = !obj.open && obj.fill.type === "none", whole = [], pieces = [];
  let world = worldRings(obj);
  if (outline) { // (an open line is sewn on its middle: put it where the outline was sewn)
    const half = obj.stroke.type === "satin" ? (obj.stroke.width || 1.5) / 2 : 0, by = obj.stroke.position === "outside" ? half : obj.stroke.position === "inside" ? -half : 0;
    if (by) world = offsetRings(world, by, { join: "miter" });
    let hit = false;
    for (const r of world) {
      const at = [];
      for (let i = 0; i + 1 < line.length; i++) for (const c of crossings(line[i], line[i + 1], [r])) at.push(c.k + c.u);
      at.sort((x, y) => x - y);
      const cuts = at.filter((v, i) => !i || v - at[i - 1] > 1e-6), n = r.length, p = (v) => { const k = Math.floor(v) % n, f = v - Math.floor(v), a = r[k], b = r[(k + 1) % n]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
      if (!cuts.length) { pieces.push([[...r, r[0]]]); continue; }
      hit = true;
      cuts.forEach((from, i) => {
        const to = i + 1 < cuts.length ? cuts[i + 1] : cuts[0] + n, part = [p(from)];
        for (let k = Math.floor(from) + 1; k < to; k++) part.push(r[k % n]);
        part.push(p(to));
        pieces.push([part]);
      });
    }
    if (!hit) return null;
  } else if (obj.open) {
    for (const l of world) {
      const at = [];
      for (let i = 0; i + 1 < line.length; i++) for (const c of crossings(line[i], line[i + 1], [l], true)) at.push(c.k + c.u);
      at.sort((x, y) => x - y);
      const p = (v) => { const k = Math.floor(v), f = v - k, a = l[k], b = l[Math.min(l.length - 1, k + 1)]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
      const cuts = at.filter((v, i) => v > 0.001 && v < l.length - 1.001 && (!i || v - at[i - 1] > 1e-6));
      if (!cuts.length) { whole.push(l); continue; }
      let from = 0;
      for (const v of [...cuts, l.length - 1]) {
        const part = [p(from)];
        for (let k = Math.floor(from) + 1; k < v; k++) part.push(l[k]);
        part.push(p(v));
        pieces.push([part]);
        from = v;
      }
    }
  } else {
    for (const is of islandsOf(world)) {
      const rings = [is.outer, ...is.holes], through = cutsThrough(line, rings);
      if (!through.length) { whole.push(...rings); continue; }
      const parts = islandsOf(differenceRings(rings, unionShapes(through.map((l) => [hairline(l)])))).filter((q) => ringArea(q.outer) >= CRUMB);
      if (parts.length < 2) { whole.push(...rings); continue; } // (a ring opened at one place is still one piece)
      for (const q of parts) pieces.push([q.outer, ...q.holes]);
    }
  }
  if (!pieces.length) return null;
  const all = whole.length ? [whole, ...pieces] : pieces;
  return all.map((rings, i) => ({ ...withShape(obj, rings), ...(outline ? { open: true } : {}), id: i ? newId() : obj.id, name: all.length > 1 ? `${obj.name} ${i + 1}` : obj.name }));
}

/* ── borders, backing, background ─────────────────────────────────────── */

export const CORNERS = { round: { join: "round" }, sharp: { join: "miter", miterLimit: 6 }, flat: { join: "square" } };

/** Rings with a point at least every so often taken out of round corners, so the edge is easy to edit and quick to sew. */
const light = (rings) => rings.map((r) => simplifyRing(r, 0.02)).filter((r) => r.length >= 3);

/**
 * The outline of an object as it is sewn: its shape and, when it is sewn with a line round it, half of that line's width too; an open line as the strip it covers.
 */
export function sewnShape(obj) {
  const world = worldRings(obj), w = obj.stroke.type === "satin" ? obj.stroke.width || 1.5 : obj.stroke.type === "none" ? 0 : 0.4;
  if (obj.open) return unionShapes(world.filter((l) => l.length > 1).map((l) => stripOf(l, Math.max(0.2, w / 2))));
  if (!w || obj.stroke.position === "inside") return world;
  return offsetRings(world, obj.stroke.position === "outside" ? w : w / 2);
}
function stripOf(line, half) {
  // a round-ended strip: the union of a box per step and a disc per point is exact but slow for long lines; an outline there and back, grown, is the same
  const thin = hairline(line, 0.004);
  return offsetRings([thin], half);
}

/**
 * Borders: outlines at a distance round (or, with a distance below 0, inside) shapes. Options:
 *   distance  mm from the edge to the first one      count, gap   how many, and how far from one to the next
 *   corners   "round" | "sharp" | "flat"              together     one border round everything (else one round each shape)
 *   holes     follow the holes too                    bridge       with `together`: shapes nearer than this (mm) share one border without a dent between them
 * Gives the shapes, innermost first: [rings].
 */
export function borderShapes(objs, { distance = 2, count = 1, gap = 2, corners = "round", together = true, holes = false, bridge = 0 } = {}) {
  const list = objs.filter((o) => !o.photo || o.rings.length), groups = together ? [unionShapes(list.map(sewnShape))] : list.map(sewnShape), out = [];
  const style = { ...(CORNERS[corners] || CORNERS.round), arcTolerance: 0.02 };
  for (let g of groups) {
    if (!holes) g = islandsOf(g).map((is) => is.outer);
    if (together && bridge > 0) { g = offsetRings(offsetRings(g, bridge / 2), -bridge / 2); if (!holes) g = islandsOf(g).map((is) => is.outer); }
    for (let i = 0; i < Math.max(1, Math.round(count)); i++) {
      const d = distance < 0 ? distance - i * gap : distance + i * gap;
      let rings = d ? offsetRings(g, d, style) : g;
      if (!holes && d > 0) rings = islandsOf(rings).map((is) => is.outer);
      rings = light(tidy(rings, 0));
      if (rings.length) out.push({ rings, step: i });
    }
  }
  return out.sort((a, b) => a.step - b.step).map((x) => x.rings);
}

/** The parts of a closed outline that lie inside a box, as lines: the whole outline, closed, when all of it does. */
function insideBox(ring, [x0, y0, x1, y1]) {
  const out = [], n = ring.length;
  let now = null;
  for (let i = 0; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1];
    let a = 0, b = 1, there = true;
    for (const [d, e] of [[-dx, p[0] - x0], [dx, x1 - p[0]], [-dy, p[1] - y0], [dy, y1 - p[1]]]) { if (Math.abs(d) < 1e-12) { if (e < 0) there = false; continue; } const t = e / d; if (d < 0) a = Math.max(a, t); else b = Math.min(b, t); }
    if (!there || a > b) { now = null; continue; }
    const from = [p[0] + a * dx, p[1] + a * dy], to = [p[0] + b * dx, p[1] + b * dy];
    if (now && a === 0) now.push(to); else { now = [from, to]; out.push(now); }
    if (b < 1) now = null;
  }
  // (the outline begins somewhere in the middle of a part: its two halves are one line)
  if (out.length > 1 && now && out[0][0][0] === ring[0][0] && out[0][0][1] === ring[0][1]) { const first = out.shift(); now.push(...first.slice(1)); }
  return out;
}

/** Quilting lines: lines round shapes at even distances, out to the edge of the hoop, or to a box `out` mm round the shapes. Gives lines, cut off where they leave the field. */
export function echoLines(objs, { distance = 3, gap = 6, size = "hoop", margin = 5, out = 25, bridge = 4 } = {}, hoop) {
  const b = bboxOf(objs.flatMap(sewnShape)), step = Math.max(1, gap);
  if (!b) return [];
  const field = size === "hoop" ? [margin - hoop.w / 2, margin - hoop.h / 2, hoop.w / 2 - margin, hoop.h / 2 - margin] : [b[0] - out, b[1] - out, b[2] + out, b[3] + out];
  const far = Math.hypot(Math.max(b[0] - field[0], field[2] - b[2], 0), Math.max(b[1] - field[1], field[3] - b[3], 0)), count = Math.min(120, Math.floor((far - distance) / step) + 1);
  if (count < 1 || field[2] - field[0] < 1 || field[3] - field[1] < 1) return [];
  return borderShapes(objs, { distance: Math.max(0.3, distance), count, gap: step, corners: "round", together: true, bridge }).flatMap((rings) => rings.flatMap((r) => insideBox(r, field)))
    .filter((l) => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0) >= 3);
}

/** A loose line round everything, sewn first, that holds the cloth and what lies under it: a box, or the outline of the shapes from `margin` mm away. It stays inside the hoop. */
export function holdingLine(objs, { form = "box", margin = 6 } = {}, hoop) {
  const b = bboxOf(objs.flatMap(sewnShape)), w = hoop.w / 2 - 2, h = hoop.h / 2 - 2;
  if (!b) return [];
  const box = roundRect(Math.max(-w, b[0] - margin), Math.max(-h, b[1] - margin), Math.min(w, b[2] + margin), Math.min(h, b[3] + margin), 0);
  if (form === "box") return [[...box, box[0]]];
  return (borderShapes(objs, { distance: margin, corners: "round", together: true, bridge: 30 })[0] || []).flatMap((r) => insideBox(r, [-w, -h, w, h]));
}

const plainFill = (color, extra) => ({ ...DEFAULT_FILL, color, ...extra });

/** A border as an object: a line (`stitch`: "run" | "bean" | "satin" or a line stitch), or a filled piece to lie under the shapes ("fill"). */
export function borderObject(rings, { name = "Border", stitch = "satin", color = "#ffffff", width = 2 } = {}) {
  return stitch === "fill"
    ? makeObject({ name, rings, fill: plainFill(color, { type: "tatami" }) })
    : makeObject({ name, rings, fill: plainFill(color, { type: "none" }), stroke: { ...DEFAULT_STROKE, type: stitch, color, width, ...(stitch === "satin" ? { corner: "mitre" } : {}) } });
}

/** A rectangle (hoop frame) with round corners. */
export function roundRect(x0, y0, x1, y1, r = 0) {
  r = Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2));
  if (r < 0.05) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const out = [], n = Math.max(3, Math.ceil(r * 1.2) + 3);
  for (const [cx, cy, a] of [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]]) for (let i = 0; i <= n; i++) { const t = ((a + (90 * i) / n) * Math.PI) / 180; out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); }
  return out;
}

/**
 * The space round a design, for a background that does not go under it. `size`: { w, h } mm about the middle of the hoop, or "box": `margin` mm round the design. `gap` mm are left
 * free round the shapes; `shape` "rect" | "round" | "oval" | "follow" (the design's own outline, `margin` mm out). Rings, or [] when nothing is left.
 */
export function backgroundShape(objs, { size = "box", margin = 10, gap = 1, shape = "round", radius = 8 } = {}) {
  const inner = unionShapes(objs.map(sewnShape)), b = bboxOf(inner);
  if (!b) return [];
  const solid = islandsOf(inner).map((is) => is.outer);
  let outer;
  if (shape === "follow") outer = islandsOf(offsetRings(solid, margin)).map((is) => is.outer);
  else {
    const [x0, y0, x1, y1] = size === "box" || !size ? [b[0] - margin, b[1] - margin, b[2] + margin, b[3] + margin] : [-size.w / 2, -size.h / 2, size.w / 2, size.h / 2];
    if (shape === "oval") {
      const box = size === "box" || !size, w = ((x1 - x0) / 2) * (box ? 1.2 : 1), h = ((y1 - y0) / 2) * (box ? 1.2 : 1), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, n = 96;
      outer = [Array.from({ length: n }, (_, i) => [cx + w * Math.cos((i / n) * 2 * Math.PI), cy + h * Math.sin((i / n) * 2 * Math.PI)])];
    } else outer = [roundRect(x0, y0, x1, y1, shape === "rect" ? 0 : radius)];
  }
  const hole = offsetRings(inner, gap);
  return light(tidy(differenceRings(outer, hole), 0.4));
}

