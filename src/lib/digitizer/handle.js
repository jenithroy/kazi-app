/**
 * Handling shapes as a whole: copying them (also into another design), giving the stitching of one to others, keeping some together as a group, and putting another design into
 * this one. Only sums on the design; the keys, the clipboard and the messages are in components/digitizer/useHandle.js.
 */
import { boxOfObjects, cloneObjects, moveObject, newId, parseDesign } from "./model.js";
import { artIn } from "./myArt.js";
import { cleanSew } from "./sewing.js";

/* ── copy and paste ─────────────────────────────────────────────────── */

export const CLIP_TYPE = "application/x-kazi-shapes";

/** What is kept of the chosen shapes: themselves, in their order, and the person's own patterns that they use. Null when nothing is chosen. */
export function takeCopy(design, ids) {
  const objects = design.objects.filter((o) => ids.includes(o.id));
  if (!objects.length) return null;
  const used = new Set(artIn(objects)), art = Object.fromEntries(Object.entries(design.art || {}).filter(([id]) => used.has(id)));
  return { v: 1, objects, ...(Object.keys(art).length ? { art } : {}) };
}

/** A copy that came as text (from another window): checked the way a design file is. Null when it is not one of ours. */
export function readCopy(text) {
  try {
    const d = JSON.parse(text);
    if (!d || d.v !== 1 || !Array.isArray(d.objects)) return null;
    const { objects, art } = parseDesign(JSON.stringify({ v: 1, objects: d.objects, art: d.art }));
    return objects.length ? { v: 1, objects, ...(art ? { art } : {}) } : null;
  } catch { return null; }
}

/** New shapes from a copy, moved by (dx, dy). They keep their names: they are not beside what they were copied from. */
export function shapesOf(clip, dx = 0, dy = 0) {
  return cloneObjects(clip.objects, dx, dy).map((o, i) => ({ ...o, name: clip.objects[i].name }));
}

/* ── the stitching of one shape given to others ─────────────────────── */

/** Everything about how a shape is stitched: its thread, stitch and settings, its outline, its ties. Not its place, its form, or the drawings pressed into it. */
export function lookOf(o) {
  const { carve: _own, ...fill } = o.fill;
  return { open: !!o.open, fill, stroke: { ...o.stroke }, sew: cleanSew(o.sew && { ...o.sew, start: null, end: null }) };
}

/** A shape stitched the way `look` says. A line takes only the line of a shape (or, when that has none, its thread); a photograph keeps its own stitching. */
export function withLook(o, look) {
  if (o.photo) return o;
  const sew = cleanSew({ start: o.sew?.start, end: o.sew?.end, ...look.sew }), { sew: _was, ...rest } = o, next = sew ? { ...rest, sew } : rest;
  if (o.open) return { ...next, stroke: look.stroke.type === "none" ? { ...o.stroke, color: look.fill.color } : { ...look.stroke } };
  if (look.open) return { ...next, stroke: { ...look.stroke } }; // (a line has nothing to say about an inside)
  return { ...next, fill: { ...look.fill, ...(o.fill.carve ? { carve: o.fill.carve } : {}) }, stroke: { ...look.stroke } };
}

/* ── groups ─────────────────────────────────────────────────────────── */

/** The ids with everything that belongs with them: a group is chosen and moved as one. */
export function withGroups(objects, ids) {
  const groups = new Set(objects.filter((o) => o.group && ids.includes(o.id)).map((o) => o.group));
  if (!groups.size) return ids;
  const all = new Set(ids);
  for (const o of objects) if (o.group && groups.has(o.group) && !o.locked) all.add(o.id);
  return [...all];
}

/** Are these shapes one whole group? */
export function isGroup(objects, ids) {
  const g = objects.find((o) => o.id === ids[0])?.group;
  return !!g && ids.length > 1 && ids.every((id) => objects.find((o) => o.id === id)?.group === g);
}

export function group(objects, ids) {
  const name = newId(), set = new Set(ids);
  return single(objects.map((o) => (set.has(o.id) ? { ...o, group: name } : o)));
}

export function ungroup(objects, ids) {
  const set = new Set(ids);
  return single(objects.map((o) => { if (!set.has(o.id) || !o.group) return o; const { group: _was, ...rest } = o; return rest; }));
}

/** A group of one is no group. */
function single(objects) {
  const n = new Map();
  for (const o of objects) if (o.group) n.set(o.group, (n.get(o.group) || 0) + 1);
  return objects.map((o) => { if (!o.group || n.get(o.group) > 1) return o; const { group: _was, ...rest } = o; return rest; });
}

/** The shapes as things that move on their own: each group whole, each other shape alone. */
export function units(objects) {
  const out = new Map();
  for (const o of objects) { const k = o.group || o.id; if (!out.has(k)) out.set(k, []); out.get(k).push(o); }
  return [...out.values()];
}

/* ── another design put into this one ───────────────────────────────── */

/**
 * The shapes of `other` as new shapes for `design`: as they lie to each other, in the middle of the hoop when they would hang out of it, sewn last, and held together as a group.
 * @returns {{ objects: object[], art?: object }}
 */
export function bringIn(design, other) {
  let objects = cloneObjects(other.objects.map((o) => ({ ...o, source: undefined })), 0, 0).map((o, i) => ({ ...o, name: other.objects[i].name, visible: other.objects[i].visible }));
  if (!objects.length) return { objects };
  const [x0, y0, x1, y1] = boxOfObjects(objects), { w, h } = design.hoop;
  if (x0 < -w / 2 || y0 < -h / 2 || x1 > w / 2 || y1 > h / 2) objects = objects.map((o) => moveObject(o, -(x0 + x1) / 2, -(y0 + y1) / 2));
  if (objects.length > 1) { const name = newId(); objects = objects.map((o) => ({ ...o, group: name })); }
  return { objects, ...(other.art ? { art: other.art } : {}) };
}
