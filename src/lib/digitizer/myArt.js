/**
 * The patterns and small drawings a person has made (art/own.js says what one is), kept on this computer. A design that uses one carries a copy of it (design.art), so it looks the
 * same on another computer, and also after the drawing here was changed or deleted.
 */
import { isOwn, wholeArt } from "../embroidery/stitch/types/art/own.js";

const KEY = "kazi.digitizer.art", MOST = 300;
let list = null; // newest first
const watching = new Set();

function load() {
  if (list) return list;
  try { list = JSON.parse(localStorage.getItem(KEY) || "[]").map(wholeArt).filter(Boolean).slice(0, MOST); } catch { list = []; }
  return list;
}
/** Keep the list. False when the browser has no room for it, or keeps nothing (it is there until the page is closed). */
function keep(next) {
  list = next;
  let ok = true;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { ok = false; }
  for (const fn of watching) fn();
  return ok;
}

export const allArt = () => load();
export const artById = (id) => load().find((a) => a.id === id) || null;
/** Be told when the list changes; gives back what ends it. (Another tab of the page may change it as well.) */
export function watchArt(fn) {
  const other = (e) => { if (e.key === KEY) { list = null; fn(); } };
  watching.add(fn);
  if (typeof window !== "undefined") window.addEventListener("storage", other);
  return () => { watching.delete(fn); if (typeof window !== "undefined") window.removeEventListener("storage", other); };
}

export const newArtId = () => `my-${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`;

const round = (v) => Math.round(v * 1000) / 1000;
/** Save a drawing: a new one comes first, a changed one stays where it is. Gives back { art, kept }, or null when there is nothing in it. */
export function saveArt(art) {
  const whole = wholeArt({ ...art, id: isOwn(art.id) ? art.id : newArtId(), lines: (art.lines || []).map((l) => l.map(([x, y]) => [round(x), round(y)])) });
  if (!whole) return null;
  const now = load(), at = now.findIndex((a) => a.id === whole.id);
  return { art: whole, kept: keep(at < 0 ? [whole, ...now].slice(0, MOST) : now.map((a, i) => (i === at ? whole : a))) };
}
export const removeArt = (id) => keep(load().filter((a) => a.id !== id));

/* ── in a design ──────────────────────────────────────────────────────── */

/** The names of the own drawings some objects use: in the settings of their stitches, as an ornament, or pressed into a fill. */
export function artIn(objects) {
  const out = new Set(), add = (v) => { if (isOwn(v)) out.add(v); };
  for (const o of objects) {
    for (const part of [o.fill, o.stroke]) if (part && part.params) for (const own of Object.values(part.params)) if (own && typeof own === "object") Object.values(own).forEach(add);
    if (o.fill && Array.isArray(o.fill.carve)) for (const c of o.fill.carve) add(c && c.art);
    if (o.around && o.around.opts) add(o.around.opts.art);
  }
  return out;
}

/** The design with a copy of every own drawing that these objects use and it does not have yet. */
export function bringArt(design, objects) {
  const have = design.art || {}, more = {};
  for (const id of artIn(objects)) if (!have[id]) { const a = artById(id); if (a) more[id] = a; }
  return Object.keys(more).length ? { ...design, art: { ...have, ...more } } : design;
}

/** Only what the design's shapes use, or undefined. */
export function usedArt(design) {
  const have = design.art;
  if (!have) return undefined;
  const list2 = [...artIn(design.objects)].filter((id) => have[id]);
  return list2.length ? Object.fromEntries(list2.map((id) => [id, have[id]])) : undefined;
}

/** The drawings of a design from a file: each one whole, under its own name. */
export function cleanArt(art) {
  if (!art || typeof art !== "object" || Array.isArray(art)) return undefined;
  const whole = Object.values(art).slice(0, MOST).map(wholeArt).filter(Boolean);
  return whole.length ? Object.fromEntries(whole.map((a) => [a.id, a])) : undefined;
}

/** A pattern or motif as the drawing itself when it is a person's own (the design's copy first), else its name as it is. */
export const drawingOf = (id, art) => (isOwn(id) ? (art && art[id]) || artById(id) || id : id);

/** An object with its own drawings in place of their names, for the engine. The same object when it has none. */
export function withDrawings(o, art) {
  if (!artIn([o]).size) return o;
  const part = (p) => {
    if (!p || !p.params) return p;
    const params = Object.fromEntries(Object.entries(p.params).map(([type, own]) => [type, own && typeof own === "object" ? Object.fromEntries(Object.entries(own).map(([k, v]) => [k, drawingOf(v, art)])) : own]));
    return { ...p, params };
  };
  const fill = part(o.fill);
  return { ...o, fill: fill && Array.isArray(fill.carve) ? { ...fill, carve: fill.carve.map((c) => ({ ...c, art: drawingOf(c.art, art) })) } : fill, stroke: part(o.stroke) };
}
