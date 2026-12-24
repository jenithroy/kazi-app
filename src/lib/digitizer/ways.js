/**
 * The colours of a whole design: versions of it in other threads and on other cloth, and changes to all its colours at once.
 *
 * design.ways = { now: id, list: [{ id, name, cloth, by: { [object id]: [its colours, always in the same order] } }] }. The design itself is always in the version `now`: what is changed belongs to
 * that one, and is written into the list when another is chosen. Colours of photographs are the picture's own and stay.
 */
import { hexToRgb, rgbToHex } from "../embroidery/thread/chart.js";
import { newId } from "./model.js";
import { nearestOf } from "./threadCharts.js";

export const MOST_WAYS = 24;
const HEX = /^#[0-9a-f]{6}$/i;

/** An object with other colours: `to(colour, i)` gives the one to have instead of each (thread, second thread, cloth of an appliqué …). The same object when nothing changes. */
export function recoloured(o, to) {
  let i = 0;
  const walk = (v) => {
    if (typeof v === "string" && HEX.test(v)) { const was = v.toLowerCase(), next = to(was, i++); return next && next !== was ? next : v; }
    if (!v || typeof v !== "object" || Array.isArray(v)) return v;
    let out = v;
    for (const k of Object.keys(v).sort()) { const n = walk(v[k]); if (n !== v[k]) { if (out === v) out = { ...v }; out[k] = n; } }
    return out;
  };
  const fill = walk(o.fill), stroke = walk(o.stroke);
  return fill === o.fill && stroke === o.stroke ? o : { ...o, fill, stroke };
}
export function coloursOf(o) { const out = []; recoloured(o, (c) => { out.push(c); return c; }); return out; }

/** The colours that are sewn, in the order the shapes have them. */
export function threadsIn(design, ids = null) {
  const seen = new Set();
  for (const o of design.objects) if (o.visible !== false && !o.photo && (!ids || ids.includes(o.id))) { if (o.fill.type !== "none" && !o.open) seen.add(o.fill.color.toLowerCase()); if (o.stroke.type !== "none") seen.add(o.stroke.color.toLowerCase()); }
  return [...seen];
}
const over = (design, ids, to) => ({ ...design, objects: design.objects.map((o) => (o.photo || o.locked || (ids && !ids.includes(o.id)) ? o : recoloured(o, to))) });

/* ── versions ─────────────────────────────────────────────────────────── */

const look = (design) => ({ cloth: design.fabricColor, by: Object.fromEntries(design.objects.filter((o) => !o.photo).map((o) => [o.id, coloursOf(o)])) });
/** The versions with the design as it is now written into the one it is in. */
export const waysNow = (design) => (design.ways ? { now: design.ways.now, list: design.ways.list.map((w) => (w.id === design.ways.now ? { ...w, ...look(design) } : w)) } : null);

/** One more version, with the colours there are now, and the design in it. The first time there are two after it: the design as it was, and the new one. */
export function addWay(design, name) {
  const ways = waysNow(design), list = ways ? ways.list : [{ id: newId(), name: "Version 1", ...look(design) }];
  if (list.length >= MOST_WAYS) return design;
  let n = list.length + 1;
  while (list.some((w) => w.name === `Version ${n}`)) n++;
  const id = newId();
  return { ...design, ways: { now: id, list: [...list, { id, name: name || `Version ${n}`, ...look(design) }] } };
}

/** The design in another of its versions. A shape made since then takes the colour that version has where this one has the shape's. */
export function chooseWay(design, id) {
  const ways = waysNow(design), way = ways && ways.list.find((w) => w.id === id);
  if (!way || id === ways.now) return design;
  const pairs = new Map(), learn = (by) => { for (const [key, was] of Object.entries(by || {})) { const then = way.by[key]; if (then && then.length === was.length) was.forEach((c, i) => { if (!pairs.has(c)) pairs.set(c, then[i]); }); } };
  learn(ways.list.find((w) => w.id === ways.now).by);
  learn(design.ways.list.find((w) => w.id === ways.now).by); // (as it was when it was left last: also of shapes that are gone)
  const objects = design.objects.map((o) => {
    if (o.photo) return o;
    const then = way.by[o.id];
    return then && then.length === coloursOf(o).length ? recoloured(o, (c, i) => then[i]) : recoloured(o, (c) => pairs.get(c));
  });
  return { ...design, objects, fabricColor: way.cloth, ways: { now: id, list: ways.list } };
}
export const renameWay = (design, id, name) => (design.ways ? { ...design, ways: { ...design.ways, list: design.ways.list.map((w) => (w.id === id ? { ...w, name: String(name).slice(0, 40) } : w)) } } : design);
/** Without one of them. When the design is in it, it goes to the one beside it; the last that is left is the design itself. */
export function removeWay(design, id) {
  if (!design.ways) return design;
  const at = design.ways.list.findIndex((w) => w.id === id);
  if (at < 0) return design;
  const beside = design.ways.list[at + 1] || design.ways.list[at - 1], d = id === design.ways.now && beside ? chooseWay(design, beside.id) : design, list = waysNow(d).list.filter((w) => w.id !== id), { ways: _ways, ...rest } = d;
  return list.length > 1 ? { ...d, ways: { now: d.ways.now, list } } : rest;
}
/** The versions as they go into a file: without shapes that are not in the design. */
export function waysToSave(design) {
  const ways = waysNow(design), there = new Set(design.objects.map((o) => o.id));
  return ways ? { now: ways.now, list: ways.list.map((w) => ({ ...w, by: Object.fromEntries(Object.entries(w.by).filter(([id]) => there.has(id))) })) } : undefined;
}
/** The versions of a file: all of the right sort, or none. */
export function cleanWays(v) {
  if (!v || typeof v !== "object" || !Array.isArray(v.list)) return undefined;
  const list = v.list.slice(0, MOST_WAYS).filter((w) => w && typeof w === "object" && typeof w.id === "string" && HEX.test(w.cloth) && w.by && typeof w.by === "object").map((w) => ({
    id: w.id, name: String(w.name || "Version").slice(0, 40), cloth: w.cloth.toLowerCase(), by: Object.fromEntries(Object.entries(w.by).filter(([, c]) => Array.isArray(c) && c.every((x) => HEX.test(x)))),
  }));
  return list.length > 1 && list.some((w) => w.id === v.now) ? { now: v.now, list } : undefined;
}

/* ── all colours at once ──────────────────────────────────────────────── */

const clamp = (v) => Math.min(1, Math.max(0, v));
/** A colour turned round the colour wheel (`hue`, degrees), stronger or paler (`strong`, -100 to 100) and lighter or darker (`light`, -100 to 100). */
export function toned(hex, { hue = 0, strong = 0, light = 0 } = {}) {
  const c = hexToRgb(hex), r = c.r / 255, g = c.g / 255, b = c.b / 255, hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo;
  let l = (hi + lo) / 2, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (((h * 60 + hue) % 360) + 360) % 360;
  s = clamp(s * (1 + strong / 100));
  l = clamp(light >= 0 ? l + (1 - l) * (light / 100) : l * (1 + light / 100));
  const f = (n) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255);
}
export const tonedDesign = (design, ids, by) => over(design, ids, (c) => toned(c, by));
/** The threads handed on: each colour becomes the next one of the design, the last the first. */
export function swappedRound(design, ids) {
  const list = threadsIn(design, ids);
  return list.length < 2 ? design : over(design, ids, (c) => { const i = list.indexOf(c); return i < 0 ? c : list[(i + 1) % list.length]; });
}
/** One thread changed for another wherever it is used. */
export const replaced = (design, was, next) => over(design, null, (c) => (c === was.toLowerCase() ? next.toLowerCase() : c));
/** Every colour made the nearest thread of a chart. */
export const matched = (design, threads) => over(design, null, (c) => nearestOf(threads, c).hex);
