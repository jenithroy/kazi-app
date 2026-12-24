/**
 * Alphabets a person makes out of shapes: a logo's own lettering, letters drawn by hand or read from a picture. They are kept on this computer; a design that uses one carries the letters it
 * uses (design.alphabets), so that its words can still be changed on another computer.
 *
 * An alphabet: { id: "mine:…", label, glyphs: { [letter]: { w, rings } } }: outlines on the baseline (y = 0, y down), a capital 100 high, `w` how wide the letter is.
 */
import { bboxOf } from "../embroidery/geometry/poly.js";
import { seenLetters } from "./lettering.js";

const KEY = "kazi.digitizer.letters", MOST = 60, CAP = 100;
let list = null; // newest first
const watching = new Set();
export const isMine = (font) => String(font).startsWith("mine:");

const isPoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) < 5000 && Math.abs(p[1]) < 5000;
/** An alphabet as storage or a file gives it back: whole, or null. */
export function wholeAlphabet(a) {
  if (!a || typeof a !== "object" || !isMine(a.id) || !a.glyphs || typeof a.glyphs !== "object") return null;
  const glyphs = {};
  for (const [ch, g] of Object.entries(a.glyphs).slice(0, 400)) {
    if (!ch || ch.length > 12 || !g || !Array.isArray(g.rings)) continue;
    const rings = g.rings.filter((r) => Array.isArray(r) && r.length > 2 && r.length < 4000 && r.every(isPoint)).slice(0, 60).map((r) => r.map(([x, y]) => [x, y]));
    if (rings.length) glyphs[ch] = { w: Number.isFinite(g.w) && g.w > 0 && g.w < 3000 ? g.w : 60, rings };
  }
  return Object.keys(glyphs).length ? { id: String(a.id).slice(0, 60), label: String(a.label || "My letters").slice(0, 60), glyphs } : null;
}

function load() {
  if (list) return list;
  try { list = JSON.parse(localStorage.getItem(KEY) || "[]").map(wholeAlphabet).filter(Boolean).slice(0, MOST); } catch { list = []; }
  return list;
}
function keep(next) {
  list = next;
  let ok = true;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { ok = false; }
  for (const fn of watching) fn();
  return ok;
}
export const allAlphabets = () => load();
/** An alphabet by its id: the design's own copy first. */
export const alphabetOf = (id, carried) => (carried && carried[id]) || load().find((a) => a.id === id) || null;
export function watchAlphabets(fn) {
  const other = (e) => { if (e.key === KEY) { list = null; fn(); } };
  watching.add(fn);
  if (typeof window !== "undefined") window.addEventListener("storage", other);
  return () => { watching.delete(fn); if (typeof window !== "undefined") window.removeEventListener("storage", other); };
}
export const newAlphabetId = () => `mine:${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`;
/** Keep letters in an alphabet: a new one, or more of one that is there (a letter it has already is replaced). Gives { alphabet, kept }. */
export function saveAlphabet({ id, label, glyphs }) {
  const now = load(), old = id && now.find((a) => a.id === id), whole = wholeAlphabet({ id: old ? id : newAlphabetId(), label: label || (old && old.label), glyphs: { ...(old && old.glyphs), ...glyphs } });
  if (!whole) return null;
  return { alphabet: whole, kept: keep(old ? now.map((a) => (a.id === whole.id ? whole : a)) : [whole, ...now].slice(0, MOST)) };
}
export const removeAlphabet = (id) => keep(load().filter((a) => a.id !== id));

/* ── letters out of shapes ──────────────────────────────────────────── */

const HANGS = /^[gjpqyQ,;Çç]$/, SMALL = /^[acegmnopqrsuvwxyz]$/;
/**
 * Shapes put together as the letters of lines, in the order they are read: [{ rings, box, line }]. `shapes`: each { rings } in the hoop's frame. What stands over or in another one (the dot of
 * an i, an accent) belongs to it.
 */
export function letterPieces(shapes) {
  const list = shapes.filter((s) => s.rings.length).map((s) => ({ rings: s.rings, box: bboxOf(s.rings) })), high = list.map((s) => s.box[3] - s.box[1]).sort((a, b) => b - a)[Math.floor(list.length / 4)] || 1;
  const lines = [];
  for (const s of list.slice().sort((a, b) => (b.box[3] - b.box[1]) - (a.box[3] - a.box[1]))) {
    const mid = (s.box[1] + s.box[3]) / 2, at = lines.find((l) => mid > l.y0 - high * 0.45 && mid < l.y1 + high * 0.3);
    if (at) { at.list.push(s); if (s.box[3] - s.box[1] > high * 0.5) { at.y0 = Math.min(at.y0, s.box[1]); at.y1 = Math.max(at.y1, s.box[3]); } } else lines.push({ y0: s.box[1], y1: s.box[3], list: [s] });
  }
  lines.sort((a, b) => a.y0 - b.y0);
  return lines.flatMap((l, line) => {
    const out = [];
    for (const s of l.list.sort((a, b) => a.box[0] - b.box[0])) {
      const w = s.box[2] - s.box[0], host = out.find((o) => { const over = Math.min(o.box[2], s.box[2]) - Math.max(o.box[0], s.box[0]); return over > 0.55 * Math.min(w, o.box[2] - o.box[0]); });
      if (host) { host.rings = [...host.rings, ...s.rings]; host.box = [Math.min(host.box[0], s.box[0]), Math.min(host.box[1], s.box[1]), Math.max(host.box[2], s.box[2]), Math.max(host.box[3], s.box[3])]; } else out.push({ ...s, line });
    }
    return out.sort((a, b) => a.box[0] - b.box[0]);
  });
}
/**
 * The letters of an alphabet out of pieces, one for each (`letters`; an empty one is left out, and of one that comes twice the first is taken): { glyphs: { [letter]: { w, rings } }, cap (how
 * high a capital is on the cloth, mm) }. Where they stand and how big they are is taken from the letters of their line that say it: the foot from those that do not hang down, the height from
 * the capitals and figures.
 */
export function glyphsFrom(from, named) {
  const seen = new Set(), use = from.map((p, i) => [p, String(named[i] || "").trim()]).filter(([, ch]) => ch && !seen.has(ch) && seen.add(ch)), pieces = use.map(([p]) => p), letters = use.map(([, ch]) => ch);
  const out = {}, mid = (list) => list.slice().sort((a, b) => a - b)[list.length >> 1], all = [];
  const lines = new Map();
  pieces.forEach((p, i) => { const l = lines.get(p.line) || []; l.push({ ...p, ch: letters[i] }); lines.set(p.line, l); });
  for (const l of lines.values()) {
    const feet = l.filter((p) => !HANGS.test(p.ch) && /[\p{L}\p{N}]/u.test(p.ch)), foot = feet.length ? mid(feet.map((p) => p.box[3])) : null, h = (p, y) => y - p.box[1];
    for (const p of l) { const high = p.box[3] - p.box[1]; all.push({ p, foot: foot ?? (HANGS.test(p.ch) ? p.box[3] - high * 0.28 : p.box[3]), h }); }
  }
  const tall = all.filter(({ p }) => /[\p{Lu}\p{N}bdfhklt]/u.test(p.ch)), low = all.filter(({ p }) => SMALL.test(p.ch)), cap = tall.length ? mid(tall.map(({ p, foot }) => foot - p.box[1])) : low.length ? mid(low.map(({ p, foot }) => foot - p.box[1])) / 0.7 : mid(all.map(({ p }) => p.box[3] - p.box[1])), k = CAP / (cap || 1);
  const round = (v) => Math.round(v * 100) / 100;
  for (const { p, foot } of all) out[p.ch] = { w: round((p.box[2] - p.box[0]) * k), rings: p.rings.map((r) => r.map(([x, y]) => [round((x - p.box[0]) * k), round((y - foot) * k)])) };
  return { glyphs: out, cap: CAP / k };
}

/** A text as lines of letters of an alphabet, as layText (lettering.js) takes them. */
export function myLines(text, letters, carried) {
  const a = alphabetOf(text.font, carried), k = text.size / CAP, missing = new Set(), gap = 0.14 * text.size;
  const find = (ch) => (a && (a.glyphs[ch] || a.glyphs[ch.toUpperCase()] || a.glyphs[ch.toLowerCase()])) || null;
  const lines = String(text.value || "").split("\n").map((line) => ({ parts: letters(line).flatMap((ch) => {
    if (!ch.trim()) return [{ space: true, adv: 0.4 * text.size, rings: [] }];
    const g = find(ch);
    if (!g) { missing.add(ch); return []; }
    return [{ adv: g.w * k + gap, rings: g.rings.map((r) => r.map(([x, y]) => [x * k + gap / 2, y * k])) }];
  }) }));
  return { lines, missing: [...missing] };
}

/* ── in a design ────────────────────────────────────────────────────── */

/** The design with a copy of every alphabet its words use (only the letters that are used), or as it is. */
export function bringLetters(design) {
  const need = new Map();
  for (const o of design.objects) if (o.text && isMine(o.text.font)) { const s = need.get(o.text.font) || new Set(); seenLetters(o.text).forEach((ch) => { s.add(ch); s.add(ch.toUpperCase()); s.add(ch.toLowerCase()); }); need.set(o.text.font, s); }
  if (!need.size) { if (!design.alphabets) return design; const { alphabets: _none, ...rest } = design; return rest; }
  const out = {};
  for (const [id, used] of need) { const a = alphabetOf(id, design.alphabets), more = design.alphabets && design.alphabets[id], glyphs = { ...(more && more.glyphs), ...(a && a.glyphs) }; const mine = Object.fromEntries(Object.entries(glyphs).filter(([ch]) => used.has(ch))); if (a && Object.keys(mine).length) out[id] = { ...a, glyphs: mine }; }
  return Object.keys(out).length ? { ...design, alphabets: out } : design;
}
/** The alphabets of a design from a file, each one whole. */
export function cleanAlphabets(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const whole = Object.values(v).slice(0, MOST).map(wholeAlphabet).filter(Boolean);
  return whole.length ? Object.fromEntries(whole.map((a) => [a.id, a])) : undefined;
}
