/**
 * Two designs to sew before the first real order. What a machine, its thread and a cloth do to stitches is only seen on real cloth, so the first sheet tries the settings
 * (under each piece stands the number to type in), and the second has a piece of every stitch that needs no hands, with a number that is its name in the Objects list.
 *
 * `word(text)` gives the outlines of some words for the settings of a text ({ value, size, ... }): the page draws them with the browser's fonts.
 */
import { DEFAULT_FABRIC, FABRICS, fabricValues } from "../embroidery/stitch/presets.js";
import { FILL_STITCHES, LINE_STITCHES } from "../embroidery/stitch/types/index.js";
import { bboxOf } from "../embroidery/geometry/poly.js";
import { DEFAULT_TEXT } from "./text.js";
import { TEST_SHEETS } from "./testSheetList.js";
import { SEWING, makeObject, newDesign } from "./model.js";
import { roundRect } from "./shapes.js";

const INK = "#1d3b8a", MARK = "#c8102e"; // what is tried, and the words and numbers beside it
const HOOP = { w: 150, h: 150 };

const box = (x, y, w, h = w, r = 0) => [roundRect(x - w / 2, y - h / 2, x + w / 2, y + h / 2, r)];
const disc = (x, y, r) => [Array.from({ length: 90 }, (_, i) => [x + r * Math.cos((i / 45) * Math.PI), y + r * Math.sin((i / 45) * Math.PI)])];
/** A wide arch, for the stitch whose rows turn with the shape. */
const arch = (x, y, r) => { const at = (q, i) => { const a = Math.PI * (1 + i / 40); return [x + q * Math.cos(a), y + r * 0.45 + q * Math.sin(a)]; }; return [[...Array.from({ length: 41 }, (_, i) => at(r, i)), ...Array.from({ length: 41 }, (_, i) => at(r * 0.42, 40 - i))]]; };

/** Words with their left end, or their middle, at x, and the middle of their capitals at y. */
async function words(word, value, x, y, size, { color = MARK, left = false, name = value } = {}) {
  const text = { ...DEFAULT_TEXT, value, size }, rings = await word(text), b = bboxOf(rings), w = b[2] - b[0];
  return makeObject({ name, kind: "text", rings, text, fill: { color, type: "auto" }, transform: { x: left ? x + w / 2 : x, y, sx: 1, sy: 1, rot: 0 } });
}

/** What is tried first, then everything in the other colour: one change of thread. */
const inOrder = (list) => [...list.filter((o) => o.fill.color === INK), ...list.filter((o) => o.fill.color !== INK)];

async function settingsSheet(word, fabric) {
  const own = fabricValues(fabric, SEWING), out = [], left = -61, say = async (...a) => { out.push(await words(word, ...a)); };
  const row = async (title, y) => say(title, left, y, 3.6, { left: true });

  await row("AMOUNT OF THREAD %", -66);
  for (const [i, percent] of [80, 90, 100, 110, 125].entries()) {
    const x = (i - 2) * 25;
    out.push(makeObject({ name: `Amount of thread ${percent}%`, rings: box(x, -53, 18), fill: { type: "tatami", color: INK, spacing: Math.round((own.fill.spacing * 100000) / percent) / 1000 } }));
    await say(String(percent), x, -40, 4);
  }

  await row("SATIN mm", -31.5);
  let x = -57;
  for (const w of [1, 1.5, 2, 3, 4, 5, 6, 7, 8]) {
    out.push(makeObject({ name: `Satin ${w} mm wide`, rings: box(x + w / 2, -20, w, 14), fill: { type: "satin", color: INK } }));
    await say(String(w), x + w / 2, -9, 4);
    x += w + 9.2;
  }

  await row("PULL mm", 0);
  for (const [i, pull] of [0, 0.1, 0.2, 0.3, 0.4, 0.6].entries()) {
    const at = (i - 2.5) * 21;
    out.push(makeObject({ name: `Pull compensation ${pull} mm`, rings: disc(at, 11, 6.5), fill: { type: "tatami", color: INK, angle: 0, pullComp: pull }, stroke: { type: "run", color: MARK } }));
    await say(String(pull), at, 22, 4);
  }

  await row("LETTERS mm", 31);
  for (const [size, at, y] of [[4, left, 39.5], [5, -23, 39.5], [6, 20, 39.5], [8, left, 50.5], [10, 0, 50.5]]) {
    await say(String(size), at, y, 4, { left: true });
    await say("Kazi 285", at + (size < 10 ? 6 : 10), y, size, { left: true, color: INK, name: `Letters of ${size} mm` });
  }
  return newDesign({ name: "Sewing test: settings", hoop: HOOP, fabric, objects: inOrder(out) });
}

/** Not the ones that wait for something to be laid on the cloth, nor the ones whose needle holes a person puts one by one. */
const needsNoHands = (t) => !t.steps && !t.hidden;
const ACROSS = 8; // pieces beside each other: three rows of them leave room for five rows of lines
async function stitchesSheet(word, fabric) {
  const out = [], own = { colour2: MARK };
  const fills = [{ id: "tatami", label: "Rows" }, { id: "satin", label: "Satin" }, ...FILL_STITCHES.filter(needsNoHands)];
  const lines = [{ id: "run", label: "Running stitch" }, { id: "bean", label: "Triple stitch" }, { id: "satin", label: "Satin line" }, ...LINE_STITCHES.filter(needsNoHands)];
  let n = 0;
  const numbered = async (name, x, y) => out.push(await words(word, String(n), x, y, 4, { name: `${name}, number` }));
  for (const [i, t] of fills.entries()) {
    const x = ((i % ACROSS) - (ACROSS - 1) / 2) * 18.2, y = -61 + 25.5 * Math.floor(i / ACROSS), name = `${++n} ${t.label}`;
    const rings = ["radial", "ripple", "contour"].includes(t.id) ? disc(x, y, 7.3) : t.id === "turning" ? arch(x, y, 7.7) : t.id === "satin" ? box(x, y, 6, 16) : box(x, y, 14.6, 16, 1.5);
    out.push(makeObject({ name, rings, fill: { type: t.id, color: INK, params: t.params && t.params.some((p) => p.key === "colour2") ? { [t.id]: { colour2: own.colour2 } } : undefined } }));
    await numbered(name, x, y + 12.5);
  }
  const top = -61 + 25.5 * Math.ceil(fills.length / ACROSS) - 3;
  for (const [i, t] of lines.entries()) {
    const x = ((i % 4) - 1.5) * 36, y = top + 13.5 * Math.floor(i / 4), name = `${++n} ${t.label}`;
    const line = Array.from({ length: 41 }, (_, k) => [x - 9 + (25 * k) / 40, y + 3 * Math.sin((k / 20) * Math.PI)]);
    out.push({ ...makeObject({ name, rings: [line], fill: { type: "none", color: INK }, stroke: { type: t.id, color: INK, width: t.id === "satin" ? 2 : undefined } }), open: true });
    await numbered(name, x - 14, y);
  }
  return newDesign({ name: "Sewing test: every stitch", hoop: HOOP, fabric, objects: inOrder(out) });
}

const fine = (v) => Math.round(v * 1000) / 1000;
const MAKERS = { settings: settingsSheet, stitches: stitchesSheet };

/** One of the two (testSheetList.js), for a fabric: the density of the first sheet's patches is a share of what that fabric asks for. */
export async function testSheet(id, word, fabric = DEFAULT_FABRIC) {
  const d = await (MAKERS[id] || MAKERS[TEST_SHEETS[0].id])(word, FABRICS[fabric] ? fabric : DEFAULT_FABRIC);
  // (in the thousandths of a millimetre a saved file has, so that the file gives exactly the stitches that are seen)
  return { ...d, objects: d.objects.map((o) => ({ ...o, rings: o.rings.map((r) => r.map(([x, y]) => [fine(x), fine(y)])), transform: { ...o.transform, x: fine(o.transform.x), y: fine(o.transform.y) } })) };
}
