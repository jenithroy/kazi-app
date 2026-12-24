/**
 * A list of names: the same design once for each of them, with the chosen words changed. What is worked out here needs no browser: the letters are drawn by the function that is handed in
 * (text.js ringsOf), the stitches and the files are made by useNames.js.
 */
import { bboxOf } from "../embroidery/geometry/poly.js";
import { follow } from "./around.js";
import { fileSafe } from "./image.js";
import { keepLetters, openLetters } from "./lettering.js";
import { adviceForTextObject } from "./legible.js";
import { centreRings, objectMatrix } from "./model.js";
import { bringLetters } from "./myLetters.js";
import { dressed } from "./words.js";

export const MOST_NAMES = 300;

/**
 * The rows of a list, one for each file: { rows: [[the first words, the second words, …]], left }. With one text chosen a whole line is its words. With more, a line is cut at tabs (a list
 * copied out of a spreadsheet), else at semicolons, else at commas: "Ram Thapa, 10".
 */
export function rowsFrom(list, columns = 1) {
  const rows = [];
  for (const line of String(list || "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cut = columns > 1 ? line.split(line.includes("\t") ? "\t" : line.includes(";") ? ";" : ",") : [line.replace(/\t+/g, " ")];
    const row = Array.from({ length: columns }, (_, i) => (cut[i] || "").trim());
    if (row.some(Boolean)) rows.push(row);
  }
  return { rows: rows.slice(0, MOST_NAMES), left: Math.max(0, rows.length - MOST_NAMES) };
}

const TAKEN = /^(con|prn|aux|nul|com\d|lpt\d)$/i; // names Windows keeps for itself
/** What the files are called: the words of the row, every one different (also for a computer that takes A and a for the same letter). */
export function fileNames(rows) {
  const used = new Set();
  return rows.map((row, i) => {
    let base = fileSafe(row.filter(Boolean).join(" "), `name ${i + 1}`).slice(0, 40).replace(/[. ]+$/, "") || `name ${i + 1}`;
    if (TAKEN.test(base)) base += "_";
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    used.add(name.toLowerCase());
    return name;
  });
}

/** How wide words lie in the hoop before they are turned (mm). */
const wide = (rings, o) => { const b = bboxOf(rings); return b ? (b[2] - b[0]) * Math.abs(o.transform.sx) : 0; };

/**
 * An object with other words: { object, small (1 = as high as before), missing: [letters its font does not have] }. Wider than `most` mm (0 = any width): the letters are made smaller until
 * they fit. `stay`: what does not move, the "left" edge, the "middle" or the "right" edge.
 */
export async function reworded(o, value, { lay, most = 0, stay = "middle", alphabets } = {}) {
  let text = { ...o.text, value, ...(o.text.letters ? { letters: keepLetters(o.text, { ...o.text, value }) } : {}) }, laid = await lay(text, alphabets), before = null;
  // The room between letters has a part in millimetres that does not shrink with them, so the width is no plain share of the height: from the second try on, the line through the last two is followed.
  for (let i = 0; i < 6 && most > 0 && wide(laid.rings, o) > most; i++) {
    const w = wide(laid.rings, o), slope = before && before.size !== text.size ? (before.w - w) / (before.size - text.size) : 0, aim = most * 0.998, share = text.size * (aim / w);
    const size = slope > 0 ? Math.min(share, Math.max(share * 0.4, text.size + (aim - w) / slope)) : share;
    before = { size: text.size, w };
    text = { ...text, size: Math.max(0.5, Math.round(size * 1000) / 1000) };
    laid = await lay(text, alphabets);
  }
  const small = text.size / o.text.size;
  const rings = laid.fixed ? laid.rings : centreRings(laid.rings).rings, was = bboxOf(o.rings), now = bboxOf(rings);
  let transform = o.transform;
  if (!laid.fixed && stay !== "middle" && was && now) {
    const by = stay === "left" ? was[0] - now[0] : was[2] - now[2], m = objectMatrix(o);
    transform = { ...transform, x: transform.x + m[0] * by, y: transform.y + m[1] * by };
  }
  return { object: dressed({ ...o, text, rings, transform, name: value.split("\n")[0].slice(0, 24) || o.name }), small, missing: laid.missing || [] };
}

/** Too small to read once it is sewn? Thread letters can be sewn smaller than those of a font. */
const tooSmall = (o) => (openLetters(o.text) ? o.text.size * Math.abs(o.transform.sy) < 2.8 : adviceForTextObject(o).level === "small");

/**
 * The design for one row of the list: { design, small, tiny (a text is too small to read), missing }. `ids`: the texts that take the words of the row, in the same order; one whose words are empty is left out. `only`: nothing but
 * those words and what is made round them (a border, a frame).
 */
export async function designFor(design, ids, row, { only = false, ...how } = {}) {
  const made = new Map(), missing = new Set();
  let small = 1, tiny = false;
  for (let i = 0; i < ids.length; i++) {
    const o = design.objects.find((q) => q.id === ids[i]);
    if (!o || !o.text) continue;
    if (!row[i]) { made.set(o.id, null); continue; }
    const r = await reworded(o, row[i], { ...how, alphabets: design.alphabets });
    made.set(o.id, r.object);
    small = Math.min(small, r.small);
    tiny = tiny || tooSmall(r.object);
    r.missing.forEach((ch) => missing.add(ch));
  }
  const objects = design.objects.flatMap((o) => (made.has(o.id) ? (made.get(o.id) ? [made.get(o.id)] : []) : [o])), there = ids.filter((id) => made.get(id));
  let next = follow(bringLetters({ ...design, objects }), there);
  if (only) next = { ...next, objects: next.objects.filter((o) => there.includes(o.id) || (o.around && Array.isArray(o.around.from) && o.around.from.length > 0 && o.around.from.every((id) => there.includes(id)))) };
  return { design: next, small, tiny, missing: [...missing] };
}

const cell = (v) => (/[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
/** The list that goes into the zip with the files, as a spreadsheet opens it: [{ file, words, width, height, stitches, colours, note }]. (It begins with the mark that tells Excel it is UTF-8.) */
export const listFile = (lines) => new TextEncoder().encode(`\ufeff${[["File", "Words", "Width mm", "Height mm", "Stitches", "Colours", "Note"], ...lines.map((l) => [l.file, l.words, l.width, l.height, l.stitches, l.colours, l.note || ""])].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`);
