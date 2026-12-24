/**
 * The Digitizer's design, as plain data, and the small pure questions the editor asks of it (where is this object, what is
 * under the pointer, what happens to its numbers when it is moved, scaled or turned). Nothing here touches the screen.
 *
 * A design:  { name, hoop: { w, h }, fabric, objects: [object], reference: null | {...}, settings: {...}, art?: { "my-…": drawing } (the person's own patterns it uses, see myArt.js), alphabets?: { "mine:…": alphabet } (the letters of their own its words use, see myLetters.js), ways?: { now, list } (its colour versions, see ways.js) }
 *
 * An object keeps its shape in its OWN frame (rings in millimetres, centred on (0, 0)) and a transform that puts it in
 * the hoop: { x, y, sx, sy, rot } = centre in the hoop, scale, rotation in degrees (clockwise on screen). So moving, scaling
 * and turning change four numbers, never the shape; the engine bakes the transform in when it makes stitches.
 *
 *   { id, name, kind: "shape" | "text" | "rect" | "ellipse", visible, locked,
 *     rings, transform,
 *     open?:  true when the rings are OPEN lines (two points or more, no fill), sewn along their stroke: the fine lines of a picture
 *     layer?: "detail" for the fine lines and dots found on a picture: they are sewn after every object that comes before them,
 *     fill:   { type: "auto" | "tatami" | "satin" | "none", color: "#rrggbb", angle, spacing, stitchLen, pullComp, underlay },
 *     stroke: { type: "none" | "run" | "bean" | "satin", color, width, len, position },
 *     text?:  { value, font, size, bold, italic, spacing, lineHeight, align },
 *     source?: "image" | "hand" }   "image": made from the picture by the converter; "hand": traced over the picture by a person
 *
 * "image" and "hand" shapes move and scale WITH the picture. Only "image" shapes are replaced when the picture is converted again.
 *
 * Objects are never changed in place: every edit returns new objects, so undo is just keeping the old design.
 */
import { bboxOf, composeMatrix, invertMatrix, multiplyMatrix, transformRings, pointInRings, distanceToRings, islandsOf, ringArea } from "../embroidery/geometry/poly.js";
import { letsClothShow, wholePhoto } from "../embroidery/stitch/photo/index.js";
import { READING } from "../embroidery/stitch/reading.js";
import { cleanArt, usedArt, withDrawings } from "./myArt.js";
import { bringLetters, cleanAlphabets } from "./myLetters.js";
import { cleanWays, waysToSave } from "./ways.js";
import { carveMoved, cleanCarve, withCarving } from "./carve.js";
import { cleanSew, sewOfPiece } from "./sewing.js";

let counter = 0;
/** A short id that is unique within a session and across reloads of a saved design. */
export const newId = () => `o${Date.now().toString(36)}${(counter++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

/**
 * The hoops on offer, smallest to biggest (a hoop is the space the design can fill: pictures are made as big as it allows, and a
 * bigger design keeps more detail). Any other size is the "Custom size" boxes. The ids of the first six are the old ones.
 */
export const HOOPS = [
  { id: "cap", label: "Cap · 150 × 60 mm", w: 150, h: 60 },
  { id: "chest", label: "Left chest · 100 × 100 mm", w: 100, h: 100 },
  { id: "h120", label: "120 × 120 mm", w: 120, h: 120 },
  { id: "small", label: "Small · 130 × 180 mm", w: 130, h: 180 },
  { id: "h150", label: "150 × 150 mm", w: 150, h: 150 },
  { id: "h180", label: "180 × 180 mm", w: 180, h: 180 },
  { id: "medium", label: "Medium · 200 × 200 mm", w: 200, h: 200 },
  { id: "h240", label: "240 × 240 mm", w: 240, h: 240 },
  { id: "large", label: "Large · 260 × 260 mm", w: 260, h: 260 },
  { id: "h300", label: "300 × 300 mm", w: 300, h: 300 },
  { id: "back", label: "Back · 300 × 350 mm", w: 300, h: 350 },
  { id: "h350", label: "350 × 350 mm", w: 350, h: 350 },
  { id: "h400", label: "400 × 400 mm", w: 400, h: 400 },
  { id: "h450", label: "Biggest · 400 × 450 mm", w: 400, h: 450 },
];

/** The cloth a new design is drawn on until the picture or the person says otherwise (a pale cream). */
export const DEFAULT_CLOTH = "#f4f1ea";

/** The rules new designs are sewn by (`sewing` in stitch/engine.js). A design from a file keeps the ones it was made with, so it gives the same stitches again. */
export const SEWING = 2;

export function newDesign(partial = {}) {
  return { name: "Untitled design", hoop: { w: 100, h: 100 }, fabric: "woven", fabricColor: DEFAULT_CLOTH, objects: [], reference: null, settings: { sewing: SEWING }, ...partial };
}

// No underlay here on purpose: until one is chosen the fabric's own (leather: none, knit: more) is used.
export const DEFAULT_FILL = { type: "auto", color: "#1d3b8a", angle: 45 };
export const DEFAULT_STROKE = { type: "none", color: "#ffffff", width: 1.5, len: 2.5, position: "center" };

/**
 * Centre a set of rings on (0, 0) and return the centre they had, so a shape made anywhere becomes an object with its own
 * frame: { rings (centred), cx, cy }.
 */
export function centreRings(rings) {
  const box = bboxOf(rings);
  if (!box) return { rings, cx: 0, cy: 0 };
  const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
  return { rings: rings.map((r) => r.map((p) => [p[0] - cx, p[1] - cy])), cx, cy };
}

/** An object from a shape given in the hoop's frame (millimetres). */
export function makeObject({ name = "Shape", kind = "shape", rings, fill, stroke, text, source, transform } = {}) {
  const { rings: local, cx, cy } = centreRings(rings);
  return {
    id: newId(),
    name,
    kind,
    visible: true,
    locked: false,
    rings: local,
    transform: transform || { x: cx, y: cy, sx: 1, sy: 1, rot: 0 },
    fill: { ...DEFAULT_FILL, ...(fill || {}) },
    stroke: { ...DEFAULT_STROKE, ...(stroke || {}) },
    ...(text ? { text } : {}),
    ...(source ? { source } : {}),
  };
}

/** Is this shape tied to the picture (made from it, or traced over it by hand)? Such shapes follow the picture when it moves or is resized. */
export const followsPicture = (obj) => obj.source === "image" || obj.source === "hand";

export const objectMatrix = (obj) => composeMatrix(obj.transform);

/** How far a point is from the nearest of some OPEN lines (no closing edge from the last point back to the first). */
function distanceToLines(x, y, lines) {
  let best = Infinity;
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i++) {
      const p = line[i], q = line[i + 1];
      const dx = q[0] - p[0], dy = q[1] - p[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / l2));
      const d = Math.hypot(x - (p[0] + t * dx), y - (p[1] + t * dy));
      if (d < best) best = d;
    }
  }
  return best;
}

/** The object's rings in the hoop's frame. */
export function worldRings(obj) {
  return transformRings(obj.rings, objectMatrix(obj));
}

const boxCache = new WeakMap();
/** [x0, y0, x1, y1] of the object's shape in its own frame (cached per rings array, since objects are immutable). */
export function localBox(obj) {
  let b = boxCache.get(obj.rings);
  if (!b) { b = bboxOf(obj.rings) || [0, 0, 0, 0]; boxCache.set(obj.rings, b); }
  return b;
}

/** The four corners of the object's local box in the hoop's frame, clockwise from top-left, plus its centre. */
export function objectCorners(obj) {
  const [x0, y0, x1, y1] = localBox(obj);
  const m = objectMatrix(obj);
  const map = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  return { c: [map(x0, y0), map(x1, y0), map(x1, y1), map(x0, y1)], centre: map((x0 + x1) / 2, (y0 + y1) / 2) };
}

/** The axis-aligned box of the object in the hoop's frame. */
export function objectBox(obj) {
  const { c } = objectCorners(obj);
  const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function boxOfObjects(objs) {
  let b = null;
  for (const o of objs) {
    const ob = objectBox(o);
    b = b ? [Math.min(b[0], ob[0]), Math.min(b[1], ob[1]), Math.max(b[2], ob[2]), Math.max(b[3], ob[3])] : ob;
  }
  return b;
}

/** Width and height of an object in millimetres (its local box scaled, ignoring rotation). */
export function objectSize(obj) {
  const [x0, y0, x1, y1] = localBox(obj);
  return { w: (x1 - x0) * Math.abs(obj.transform.sx), h: (y1 - y0) * Math.abs(obj.transform.sy) };
}

/**
 * The topmost visible, unlocked object under a point (hoop millimetres). `tolMm` is how close counts for thin shapes, so a
 * 1 mm letter stroke can still be picked at a low zoom. Objects later in the list are on top.
 */
export function hitObject(design, x, y, tolMm = 0) {
  for (let i = design.objects.length - 1; i >= 0; i--) {
    const o = design.objects[i];
    if (!o.visible || o.locked) continue;
    const ob = objectBox(o);
    if (x < ob[0] - tolMm || x > ob[2] + tolMm || y < ob[1] - tolMm || y > ob[3] + tolMm) continue;
    const inv = invertMatrix(objectMatrix(o));
    if (!inv) continue;
    const lx = inv[0] * x + inv[2] * y + inv[4], ly = inv[1] * x + inv[3] * y + inv[5];
    if ((o.fill.type !== "none" || o.photo) && !o.open && pointInRings(lx, ly, o.rings)) return o.id;
    const scale = Math.max(Math.abs(o.transform.sx), Math.abs(o.transform.sy)) || 1;
    // (a fine line is thinner than any pointer, but it must not take the clicks meant for the shape under it: it is picked from half as far)
    const reach = o.open ? tolMm * 0.5 : tolMm;
    if (reach > 0 && (o.open ? distanceToLines(lx, ly, o.rings) : distanceToRings(lx, ly, o.rings)) * scale <= reach) return o.id;
  }
  return null;
}

/** Objects whose box is inside (`inside`) or touches (`!inside`) the rectangle. */
export function objectsInRect(design, rect, inside) {
  const [rx0, ry0, rx1, ry1] = rect;
  return design.objects.filter((o) => {
    if (!o.visible || o.locked) return false;
    const [x0, y0, x1, y1] = objectBox(o);
    if (inside) return x0 >= rx0 && x1 <= rx1 && y0 >= ry0 && y1 <= ry1;
    return x0 <= rx1 && x1 >= rx0 && y0 <= ry1 && y1 >= ry0;
  }).map((o) => o.id);
}

/* ── changing an object's numbers ─────────────────────────────────────── */

export const withTransform = (obj, patch) => ({ ...obj, transform: { ...obj.transform, ...patch } });

/**
 * Mirror an object across the screen ("h") or down it ("v") about the middle of its box. A turned object is mirrored too: it
 * is turned the other way, so what you see is a true mirror image and not the shape flipped inside its own turn.
 */
export function flipObject(obj, axis) {
  const t = obj.transform;
  const before = objectCorners(obj).centre;
  const next = withTransform(obj, axis === "h" ? { sx: -t.sx, rot: -t.rot } : { sy: -t.sy, rot: -t.rot });
  const after = objectCorners(next).centre;
  return moveObject(next, before[0] - after[0], before[1] - after[1]);
}

/** Move by (dx, dy) millimetres. */
export const moveObject = (obj, dx, dy) => withTransform(obj, { x: obj.transform.x + dx, y: obj.transform.y + dy });

/** Rotate `deg` degrees about a point of the hoop. */
export function rotateObjectAbout(obj, deg, cx, cy) {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const dx = obj.transform.x - cx, dy = obj.transform.y - cy;
  return withTransform(obj, { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c, rot: obj.transform.rot + deg });
}

/**
 * Scale about a point of the hoop by (a, b) along the hoop's axes. Where the object goes follows (a, b) exactly. Its own shape
 * is scaled exactly when it is turned by a multiple of 90 degrees; for any other turn the scale is made uniform (the geometric
 * mean), because a turned object scaled unevenly would shear. A negative factor mirrors it (properly, even when turned).
 */
export function scaleObjectAbout(obj, a, b, ax, ay) {
  const t = obj.transform;
  const q = (((t.rot % 180) + 180) % 180);
  const quarter = Math.abs(q) < 1e-6 || Math.abs(q - 90) < 1e-6;
  const x = ax + (t.x - ax) * a, y = ay + (t.y - ay) * b;
  if (quarter) {
    const swap = Math.abs(q - 90) < 1e-6;
    return withTransform(obj, { x, y, sx: t.sx * (swap ? b : a), sy: t.sy * (swap ? a : b) });
  }
  const u = Math.sqrt(Math.abs(a * b));
  let next = withTransform(obj, { x, y, sx: t.sx * u, sy: t.sy * u });
  if (a < 0) next = flipObject(next, "h");
  if (b < 0) next = flipObject(next, "v");
  return next;
}

/**
 * Drag a handle of a single object's box. `handle` is "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"; (px, py) is the
 * pointer in the hoop; `keepAspect` scales both ways together. The opposite side stays where it is.
 */
export function resizeByHandle(obj, handle, px, py, keepAspect) {
  const [x0, y0, x1, y1] = localBox(obj);
  const hx = handle.includes("w") ? -1 : handle.includes("e") ? 1 : 0;
  const hy = handle.includes("n") ? -1 : handle.includes("s") ? 1 : 0;
  // The anchor is the opposite side (or the middle line for an edge handle's free axis).
  const ax = hx > 0 ? x0 : hx < 0 ? x1 : (x0 + x1) / 2, ay = hy > 0 ? y0 : hy < 0 ? y1 : (y0 + y1) / 2;
  const hxL = hx > 0 ? x1 : hx < 0 ? x0 : (x0 + x1) / 2, hyL = hy > 0 ? y1 : hy < 0 ? y0 : (y0 + y1) / 2;
  const t = obj.transform;
  const m = objectMatrix(obj);
  const aw = [m[0] * ax + m[2] * ay + m[4], m[1] * ax + m[3] * ay + m[5]];
  // The pointer, relative to the anchor, in the object's turned (but not scaled) axes.
  const r = (-t.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const dx = px - aw[0], dy = py - aw[1];
  const ux = dx * c - dy * s, uy = dx * s + dy * c;
  let sx = hx ? ux / (hxL - ax) : t.sx, sy = hy ? uy / (hyL - ay) : t.sy;
  if (keepAspect && hx && hy) {
    // Both ways by the same factor (the larger the pointer asks for), flipping only the way the pointer has crossed over.
    const kx = sx / t.sx, ky = sy / t.sy;
    const k = Math.max(Math.abs(kx), Math.abs(ky));
    sx = t.sx * k * (kx < 0 ? -1 : 1);
    sy = t.sy * k * (ky < 0 ? -1 : 1);
  }
  const MIN = 0.02;
  if (Math.abs(sx) < MIN) sx = MIN * (sx < 0 ? -1 : 1);
  if (Math.abs(sy) < MIN) sy = MIN * (sy < 0 ? -1 : 1);
  // Keep the anchor where it was in the hoop.
  const m2 = composeMatrix({ x: 0, y: 0, sx, sy, rot: t.rot });
  const ax2 = m2[0] * ax + m2[2] * ay, ay2 = m2[1] * ax + m2[3] * ay;
  return withTransform(obj, { sx, sy, x: aw[0] - ax2, y: aw[1] - ay2 });
}

/** Set an object's size in millimetres (its box), growing from its centre. */
export function setObjectSize(obj, w, h, keepAspect) {
  const [x0, y0, x1, y1] = localBox(obj);
  const lw = x1 - x0 || 1, lh = y1 - y0 || 1;
  const cur = objectSize(obj);
  let nw = w ?? cur.w, nh = h ?? cur.h;
  if (keepAspect) {
    if (w != null && h == null) nh = (cur.h / (cur.w || 1)) * nw;
    else if (h != null && w == null) nw = (cur.w / (cur.h || 1)) * nh;
  }
  const sx = Math.sign(obj.transform.sx || 1) * Math.max(0.0001, nw) / lw, sy = Math.sign(obj.transform.sy || 1) * Math.max(0.0001, nh) / lh;
  // Grow about the centre of the local box, not the origin, so the box stays where it is.
  const before = objectCorners(obj).centre;
  const next = withTransform(obj, { sx, sy });
  const after = objectCorners(next).centre;
  return moveObject(next, before[0] - after[0], before[1] - after[1]);
}

/**
 * Move an object's centre of box to (x, y) in the hoop. Used by the inspector's X and Y boxes, which show the box's
 * centre rather than the object's own origin.
 */
export function setObjectCentre(obj, x, y) {
  const c = objectCorners(obj).centre;
  return moveObject(obj, x - c[0], y - c[1]);
}

/* ── breaking an object into pieces ───────────────────────────────────── */

/** One object per island of a shape (letters of a word, the parts of a logo), each keeping the parent's look and place. */
export function breakApart(obj) {
  if (obj.open) {
    // an object of open lines: one object per line
    if (obj.rings.length < 2) return [obj];
    return worldRings(obj).map((line, i) => {
      const { rings, cx, cy } = centreRings([line]);
      return { ...obj, sew: sewOfPiece(obj.sew), id: newId(), name: `${obj.name} ${i + 1}`, rings, transform: { x: cx, y: cy, sx: 1, sy: 1, rot: 0 } };
    });
  }
  const world = worldRings(obj);
  const islands = islandsOf(world).filter((is) => ringArea(is.outer) > 0.05);
  if (islands.length < 2) return [obj];
  return islands.map((is, i) => {
    const { rings, cx, cy } = centreRings([is.outer, ...is.holes]);
    return {
      ...obj,
      id: newId(),
      name: `${obj.name} ${i + 1}`,
      kind: "shape",
      rings,
      fill: carveMoved(obj, cx, cy),
      sew: sewOfPiece(obj.sew),
      transform: { x: cx, y: cy, sx: 1, sy: 1, rot: 0 },
      text: undefined,
    };
  });
}

/** Remove the holes of a shape (so a shape lying on top of it is sewn over a solid base). */
export function fillHoles(obj) {
  if (obj.open) return obj;
  const kept = [];
  for (const is of islandsOf(obj.rings)) kept.push(is.outer);
  return { ...obj, rings: kept };
}

/** Copy objects (new ids), nudged by (dx, dy) mm. A copy is shown and free to move, whatever its original was. */
export function cloneObjects(objs, dx = 4, dy = 4) {
  const ids = new Map(objs.map((o) => [o.id, newId()])), sets = new Map(), groups = new Map();
  // (copies of a group are a group of their own; a copy of one shape out of it is on its own)
  const together = (g) => { if (!g || objs.filter((o) => o.group === g).length < 2) return undefined; if (!groups.has(g)) groups.set(g, newId()); return groups.get(g); };
  // A frame (around.js) copied together with its letters belongs to the copy of the letters. Copied without them, or not whole, it is a shape like any other.
  const around = (a) => {
    if (!a || objs.filter((o) => o.around && o.around.set === a.set).length !== a.n || !a.from.every((id) => ids.has(id))) return undefined;
    if (!sets.has(a.set)) sets.set(a.set, newId());
    return { ...a, set: sets.get(a.set), from: a.from.map((id) => ids.get(id)), src: a.src && { ...a.src, id: ids.get(a.src.id) } };
  };
  return objs.map((o) => moveObject({ ...o, id: ids.get(o.id), name: `${o.name} copy`, visible: true, locked: false, around: around(o.around), group: together(o.group) }, dx, dy));
}

/* ── saving ───────────────────────────────────────────────────────────── */

/** The design as JSON text (rings rounded to a micrometre-ish 0.001 mm so a file stays small). */
export function serializeDesign(design) {
  const round = (v) => Math.round(v * 1000) / 1000;
  const objects = design.objects.map((o) => ({ ...o, rings: o.rings.map((r) => r.map((p) => [round(p[0]), round(p[1])])) }));
  return JSON.stringify({ v: 1, ...design, objects, art: usedArt(design), alphabets: bringLetters(design).alphabets, ways: waysToSave(design), reference: null }); // the picture itself is not kept, so neither is a pointer to it
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const numOr = (v, d) => (isNum(v) ? v : d);
const plain = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

/**
 * A design from a file. A file can be damaged or written by hand, so everything the page draws from is checked: an object
 * without a position, a hoop that is not a number or a ring with a missing point must not be able to break the page.
 */
export function parseDesign(text) {
  const d = JSON.parse(text);
  if (!d || d.v !== 1 || !Array.isArray(d.objects)) throw new Error("This is not a Digitizer design file.");
  const hoop = plain(d.hoop);
  const seen = new Set();
  return newDesign({
    ...d,
    name: typeof d.name === "string" && d.name.trim() ? d.name.slice(0, 120) : "Untitled design",
    hoop: { w: Math.min(1000, Math.max(20, numOr(hoop.w, 100))), h: Math.min(1000, Math.max(20, numOr(hoop.h, 100))) },
    fabricColor: /^#[0-9a-f]{6}$/i.test(String(d.fabricColor)) ? d.fabricColor : "#f4f1ea",
    settings: plain(d.settings),
    art: cleanArt(d.art),
    alphabets: cleanAlphabets(d.alphabets),
    ways: cleanWays(d.ways),
    objects: d.objects.filter((o) => o && typeof o === "object").map((o, i) => {
      const obj = makeObjectDefaults(o, i);
      while (seen.has(obj.id)) obj.id = newId(); // two objects with one id would be selected, moved and deleted together
      seen.add(obj.id);
      return obj;
    }),
    reference: null, // the picture a design was made from is not stored in its file, so there is nothing to point at
  });
}

/** Rings made only of points with two numbers in them, and at least three of those (two for an open line). */
function cleanRings(rings, open = false) {
  if (!Array.isArray(rings)) return [];
  return rings
    .map((r) => (Array.isArray(r) ? r.filter((p) => Array.isArray(p) && isNum(p[0]) && isNum(p[1])).map((p) => [p[0], p[1]]) : []))
    .filter((r) => r.length >= (open ? 2 : 3));
}

function makeObjectDefaults(o, i = 0) {
  const t = plain(o.transform);
  return {
    visible: true, locked: false, kind: "shape", ...o,
    id: typeof o.id === "string" && o.id ? o.id : newId(),
    name: typeof o.name === "string" ? o.name : `Shape ${i + 1}`,
    rings: cleanRings(o.rings, o.open === true),
    open: o.open === true ? true : undefined,
    layer: o.layer === "detail" ? "detail" : undefined,
    transform: { x: numOr(t.x, 0), y: numOr(t.y, 0), sx: numOr(t.sx, 1) || 1, sy: numOr(t.sy, 1) || 1, rot: numOr(t.rot, 0) },
    fill: { ...DEFAULT_FILL, ...plain(o.fill), ...(plain(o.fill).carve === undefined ? {} : { carve: cleanCarve(o.fill.carve) }) },
    stroke: { ...DEFAULT_STROKE, ...plain(o.stroke) },
    // A file does not keep the picture, so a shape traced over it has nothing to follow any more.
    source: o.source === "image" ? "image" : undefined,
    flat: o.flat === true ? true : undefined, // (from a flat picture, a logo)
    letters: validLetters(o.letters),
    photo: wholePhoto(o.photo) ? o.photo : undefined,
    around: wholeAround(o.around) ? o.around : undefined,
    sew: cleanSew(o.sew),
    group: typeof o.group === "string" && o.group ? o.group : undefined, // (shapes that are chosen and moved as one: handle.js)
  };
}

/** What a frame or a border was made from (around.js), as a file gives it back: all there and of the right sort? */
function wholeAround(a) {
  const nums = (list, n) => Array.isArray(list) && list.length === n && list.every(isNum);
  return !!a && typeof a === "object" && typeof a.set === "string" && typeof a.kind === "string" && Array.isArray(a.from) && a.from.every((id) => typeof id === "string") && !!a.opts && typeof a.opts === "object"
    && Number.isInteger(a.n) && Number.isInteger(a.i) && nums(a.mark, 7) && nums(a.at, 2) && (a.src === null || (!!a.src && typeof a.src.id === "string" && isNum(a.src.x) && isNum(a.src.y)));
}

/** The mark of a letter found in a picture (convert.js `tagLettering`) as a file gives it back: numbers in a sane range, or nothing. */
function validLetters(l) {
  if (!l || typeof l !== "object") return undefined;
  const stroke = Number(l.stroke), cap = Number(l.cap);
  if (!(stroke > 0 && stroke <= 10)) return undefined;
  const n = Number(l.n), size = Number(l.size);
  return { block: Number.isFinite(Number(l.block)) ? Number(l.block) : 0, stroke, cap: cap > 0 && cap <= 200 ? cap : 0, ...(n > 0 && n <= 5000 ? { n } : {}), ...(l.refined ? { refined: 1 } : {}), ...(size > 0 && size <= 200 ? { size } : {}) };
}

/** Stitches need the object's rings in the hoop: the design in the shape the engine reads. */
export function engineDesign(design) {
  const { split: _split, centre: _centre, hoopOut: _hoopOut, ...settings } = design.settings || {}; // (these are about the files, not the stitches: a change to them must not sew everything again)
  return {
    name: design.name,
    settings: { ...settings, fabric: design.fabric, ...(design.objects.some((o) => o.photo && letsClothShow(o.photo)) ? { cloth: design.fabricColor } : {}) },
    objects: design.objects
      .filter((o) => o.visible)
      .map((o) => withCarving(withDrawings(o, design.art)))
      .map((o) => ({ id: o.id, name: o.name, kind: o.kind, visible: true, rings: o.rings, transform: o.transform, fill: o.fill, stroke: o.stroke, open: o.open, layer: o.layer, source: o.source, ...(o.sew ? { sew: o.sew } : {}), ...(o.flat ? { flat: true } : {}), letters: o.letters, ...(o.text && READING.includes(o.text.order) ? { read: o.text.order } : {}), ...(o.text && o.text.size > 0 ? { cap: o.text.size } : {}), ...(o.photo ? { photo: o.photo } : {}) })), // (kind: the engine sews typed lettering with its own satin limit; open and layer: the fine lines of a picture; source: only shapes made from a picture get the wider thin-line limit; letters: a letter of a run of lettering found in a picture is sewn like typed lettering)
  };
}

export { multiplyMatrix };
