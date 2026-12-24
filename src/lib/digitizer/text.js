/**
 * Lettering: draw some text on a canvas, big, and find the outline of every letter on it (glyphs.js).
 * The browser's own fonts are used, so any font on the computer works and the shapes are exactly what the person sees. The
 * text is kept as words on the object (`obj.text`), so it can be edited again: changing a word draws and traces it again.
 */
import { centreRings } from "./model.js";
import { drawnOutlines } from "./glyphs.js";
import { graphemes, joinsLetters, layText, openLetters, ownGlyphs, plainText, readingRings } from "./lettering.js";
import { THREAD, threadLines } from "./threadLetters.js";
import { alphabetOf, myLines } from "./myLetters.js";

// A font name from the visitor's own device comes first; "Kazi ..." are small look-alikes the page carries itself (public/fonts/digitizer, SIL Open Font License, see digitizer.css),
// used only where the first is missing. Without them a phone or a Linux computer drew Arial Black, Impact, Brush Script and Comic Sans all as the same plain sans.
export const FONTS = [
  { id: "sans", label: "Sans", css: "Arial, Helvetica, sans-serif" },
  { id: "black", label: "Sans heavy", css: '"Arial Black", "Kazi Heavy", Arial, sans-serif' },
  { id: "condensed", label: "Condensed", css: 'Impact, "Kazi Condensed", "Arial Narrow", sans-serif' },
  { id: "humanist", label: "Humanist", css: '"Trebuchet MS", "Segoe UI", sans-serif' },
  { id: "serif", label: "Serif", css: 'Georgia, "Times New Roman", serif' },
  { id: "times", label: "Times", css: '"Times New Roman", Times, serif' },
  { id: "mono", label: "Typewriter", css: '"Courier New", Courier, monospace' },
  { id: "script", label: "Script", css: '"Brush Script MT", "Segoe Script", "Kazi Script", cursive' },
  { id: "round", label: "Rounded", css: '"Comic Sans MS", "Chalkboard SE", "Kazi Round", sans-serif' },
];

/** Letters made for thread: lines, not outlines. */
export const THREAD_FONT = { id: THREAD, label: "Thread letters" };

export const DEFAULT_TEXT = { value: "Text", font: "sans", size: 12, bold: true, italic: false, spacing: 0, lineHeight: 1.15, align: "center" };

/**
 * A font that is not on the list above: one installed on this computer ("own:Family name", see fontsOfComputer) or one opened from a file (the same, after addFontFile). A design
 * keeps only its name; where the font is missing the letters stay as they were drawn, until the words are changed.
 */
export const OWN = "own:";
const ownFamily = (id) => String(id).slice(OWN.length).replace(/["\\]/g, "");
export const fontCss = (id) => (String(id).startsWith(OWN) ? `"${ownFamily(id)}", Arial, sans-serif` : (FONTS.find((f) => f.id === id) || FONTS[0]).css);
export const fontLabel = (id) => (id === THREAD ? THREAD_FONT.label : ownGlyphs(id) ? alphabetOf(id)?.label || "My letters" : String(id).startsWith(OWN) ? ownFamily(id) : (FONTS.find((f) => f.id === id) || FONTS[0]).label);

/** The fonts installed on this computer: their family names. The browser asks the person first; Chrome and Edge can, others give null. */
export async function fontsOfComputer() {
  if (typeof window === "undefined" || !window.queryLocalFonts) return null;
  const all = await window.queryLocalFonts();
  return [...new Set(all.map((f) => f.family))].sort((a, b) => a.localeCompare(b));
}

/** A font from a file (.ttf, .otf, .woff, .woff2) made ready for use on this page; gives its id. */
export async function addFontFile(file) {
  const family = file.name.replace(/\.[^.]+$/, "").replace(/["\\]/g, "").slice(0, 60) || "My font";
  const face = new FontFace(family, await file.arrayBuffer());
  await face.load();
  document.fonts.add(face);
  return OWN + family;
}

/** The longest side, in pixels, a text is drawn on. */
const MAX_CANVAS = 4096;

/** A letter's height as a share of the font size (capitals of the usual fonts are about 0.72 of the em). */
export const CAP_HEIGHT = 0.72;

/**
 * Draw the text. `size` is the height of a capital in millimetres. Returns a canvas (black text, clear background) and the
 * pixels per millimetre it was drawn at, so shapes found in it can be turned back into millimetres.
 */
export async function drawText(text, pxPerMm = 14) {
  const t = { ...DEFAULT_TEXT, ...text };
  const emMm = Math.max(0.5, t.size) / CAP_HEIGHT;
  const emPx = emMm * pxPerMm;
  const family = fontCss(t.font);
  const spec = `${t.italic ? "italic " : ""}${t.bold ? "700" : "400"} ${emPx}px ${family}`;
  try { await document.fonts.load(spec, t.value || "A"); } catch { /* the browser falls back */ }
  const lines = String(t.value || "").split("\n");
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = spec;
  const gap = t.spacing * pxPerMm;
  // With no extra gap a line is drawn whole, so the browser kerns it and joins the letters of scripts like Devanagari itself.
  // With a gap it is drawn one letter (one grapheme: a letter with its marks) at a time.
  const widths = lines.map((line) => {
    if (!gap) return probe.measureText(line).width;
    let w = 0;
    for (const ch of graphemes(line)) w += probe.measureText(ch).width + gap;
    return Math.max(0, w - gap);
  });
  const lineH = emPx * t.lineHeight;
  const pad = Math.ceil(emPx * 0.3);
  const width = Math.max(8, Math.ceil(Math.max(...widths, 1)) + 2 * pad);
  const height = Math.max(8, Math.ceil(lineH * lines.length + emPx * 0.4) + 2 * pad);
  // Big lettering is drawn at fewer pixels to the millimetre: a canvas of tens of thousands of pixels comes out blank.
  if (Math.max(width, height) > MAX_CANVAS && pxPerMm > 0.5) return drawText(text, Math.max(0.5, (pxPerMm * MAX_CANVAS) / Math.max(width, height) * 0.97));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.font = spec;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000";
  lines.forEach((line, i) => {
    let x = pad + (t.align === "left" ? 0 : t.align === "right" ? Math.max(...widths) - widths[i] : (Math.max(...widths) - widths[i]) / 2);
    const y = pad + emPx * 0.15 + lineH * i + emPx * 0.8;
    if (!gap) { ctx.fillText(line, x, y); return; }
    for (const ch of graphemes(line)) { ctx.fillText(ch, x, y); x += ctx.measureText(ch).width + gap; }
  });
  return { canvas, pxPerMm, width, height };
}

const SHEET = 3000; // px: the widest sheet the letters are drawn on
const SHEET_AREA = 5e6; // px: and the most of them, so that tracing stays quick

/**
 * The letters of a text drawn one by one on a sheet, well apart, for a text whose letters are placed by lettering.js. Letters that join are drawn as whole lines.
 * Gives { canvas, pxPerMm, width, height, cells, lines }: a cell per different letter, and for each line its letters (which cell, and how far the next one is, kerning included).
 */
export async function drawLetters(text, pxPerMm = 14) {
  const t = { ...DEFAULT_TEXT, ...text }, emPx = (Math.max(0.5, t.size) / CAP_HEIGHT) * pxPerMm;
  const spec = `${t.italic ? "italic " : ""}${t.bold ? "700" : "400"} ${emPx}px ${fontCss(t.font)}`;
  try { await document.fonts.load(spec, t.value || "A"); } catch { /* the browser falls back */ }
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = spec;
  const wide = (s) => probe.measureText(s).width, joined = joinsLetters(t), cells = new Map(), pad = Math.ceil(emPx * 0.45);
  const cellOf = (ch) => { if (!cells.has(ch)) cells.set(ch, { ch, w: Math.ceil(wide(ch)) + 2 * pad, h: Math.ceil(emPx * 1.9), x: 0, y: 0 }); return ch; };
  const lines = String(t.value || "").split("\n").map((line) => {
    if (joined) return line.trim() ? [{ cell: cellOf(line), adv: wide(line) / pxPerMm, joined: true }] : [];
    let before = "";
    return graphemes(line).map((ch) => { const from = wide(before); before += ch; return { cell: ch.trim() ? cellOf(ch) : null, space: !ch.trim(), adv: (wide(before) - from) / pxPerMm }; });
  });
  let x = 0, y = 0, high = 0, width = 8;
  for (const c of cells.values()) {
    if (x && x + c.w > SHEET) { x = 0; y += high; high = 0; }
    c.x = x; c.y = y; x += c.w; high = Math.max(high, c.h); width = Math.max(width, x);
  }
  const height = Math.max(8, y + high), much = Math.max(Math.sqrt((width * height) / SHEET_AREA), width / MAX_CANVAS, height / MAX_CANVAS);
  if (much > 1.001 && pxPerMm > 0.5) return drawLetters(text, Math.max(0.5, (pxPerMm / much) * 0.97));
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.font = spec;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000";
  for (const c of cells.values()) ctx.fillText(c.ch, c.x + pad, c.y + Math.round(emPx * 1.25));
  return { canvas, pxPerMm, width, height, cells, lines, pad, base: Math.round(emPx * 1.25) };
}

/** The lines of a drawn sheet with the outlines found on it (glyphs.js): what layText (lettering.js) takes. */
export function lettersFrom(outlines, sheet) {
  const list = [...sheet.cells.values()], k = sheet.pxPerMm, found = new Map(list.map((c) => [c.ch, []]));
  for (const ring of outlines) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, cell = list.find((c) => mx >= c.x && mx < c.x + c.w && my >= c.y && my < c.y + c.h);
    if (cell) found.get(cell.ch).push(ring.map(([x, y]) => [(x - cell.x - sheet.pad) / k, (y - cell.y - sheet.base) / k]));
  }
  return sheet.lines.map((parts) => ({ parts: parts.map((p) => ({ adv: p.adv, space: p.space, joined: p.joined, rings: p.cell ? found.get(p.cell) : [] })) }));
}

/** The outlines of a text, and the sheet it was drawn on (`lettersFrom` or `textRings` puts them in place). */
export async function outlineText(text) {
  const drawn = plainText(text) ? await drawText(text, 14) : await drawLetters(text, 14), img = drawn.canvas.getContext("2d").getImageData(0, 0, drawn.width, drawn.height);
  return { drawn, found: drawnOutlines(img, { simplify: 0.02 * drawn.pxPerMm, least: 0.05 * drawn.pxPerMm ** 2 }) };
}

/** The settings the letters themselves depend on: everything else only places them. */
export const lettersKey = (t) => JSON.stringify([t.value, t.font, t.size, t.bold, t.italic, joinsLetters(t), ...(openLetters(t) ? [t.weight || 0] : [])]);

/**
 * The lines of letters a text is laid from (layText): { lines, missing }. Thread letters and a person's own are at hand; the letters of a font are drawn and their outlines found.
 * `art`: the alphabets the design carries itself.
 */
export async function linesOf(text, alphabets) {
  const t = { ...DEFAULT_TEXT, ...text };
  if (openLetters(t)) return threadLines(t, graphemes);
  if (ownGlyphs(t.font)) return myLines(t, graphemes, alphabets);
  const drawn = await drawLetters(t, 14), img = drawn.canvas.getContext("2d").getImageData(0, 0, drawn.width, drawn.height);
  return { lines: lettersFrom(drawnOutlines(img, { simplify: 0.02 * drawn.pxPerMm, least: 0.05 * drawn.pxPerMm ** 2 }), drawn), missing: [] };
}

/** A text laid out, whatever its font: { rings, fixed (they are placed already, do not centre them), missing (the letters its font does not have), lines (the letters it was laid from, if it was) }. */
export async function ringsOf(text, alphabets) {
  if (plainText(text)) { const { drawn, found } = await outlineText(text); return { rings: textRings(found, drawn.pxPerMm, text), fixed: false, missing: [] }; }
  const { lines, missing } = await linesOf(text, alphabets);
  return { ...layText(lines, text), missing, lines };
}

/** The outlines found on a drawn text (glyphs.js, pixels) as rings in millimetres, centred on (0, 0), in the order they are read. */
export function textRings(outlines, pxPerMm, text) {
  return readingRings(centreRings(outlines.map((r) => r.map((p) => [p[0] / pxPerMm, p[1] / pxPerMm]))).rings, { ...DEFAULT_TEXT, ...text });
}
