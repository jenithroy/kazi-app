/**
 * The ways a photograph is sewn. Like the stitches in types/index.js, each one brings the list of what can be set, and the panel, the gallery and the tests are
 * drawn from that list.
 *
 * An object made from a photograph carries `photo: { w, h, rgb, bare?, style, look, params: { [style]: {...} }, colours: ["#rrggbb"], ink: "#rrggbb" }` (see
 * picture.js for the first four). `colours` are the threads of the styles in colour, `ink` the thread of the styles in one.
 */
import { bboxOf, pointInRings, ringArea } from "../../geometry/poly.js";
import { settingsFor } from "../types/index.js";
import { crossPicture } from "./cross.js";
import { lightLines } from "./lines.js";
import { oneThread } from "./oneline.js";
import { Picture, pictureColours } from "./picture.js";
import { Rows } from "./rows.js";
import { colourThreads } from "./threads.js";
import { createPlan } from "../plan.js";
import { threadPicture } from "../threadPicture.js";
import { toEnd } from "../../steps.js";

export { packPicture } from "./picture.js";

const mm = (key, label, min, max, value, step = 0.1, hint) => ({ key, label, kind: "number", min, max, value, step, digits: step < 0.1 ? 2 : step < 1 ? 1 : 0, unit: "mm", hint });
const num = (key, label, min, max, value, unit = "", hint) => ({ key, label, kind: "number", min, max, value, step: 1, digits: 0, unit, hint });
const pick = (key, label, value, options, hint) => ({ key, label, kind: "choice", value, options: options.map(([v, l]) => ({ value: v, label: l })), hint });
const tick = (key, label, value, hint) => ({ key, label, kind: "toggle", value, hint });
const WEIGHT = num("weight", "Heavier", -100, 100, 0, "", "More thread everywhere, or less.");
const LEAVE = (v) => num("leave", "Leave light parts out", 0, 80, v, "%", "Nothing is sewn where the picture is lighter than this.");
const INVERT = tick("invert", "Light thread on dark cloth", false, "Sew the light parts, not the dark ones.");

/** What can be set for the picture itself, before it is sewn (all styles). */
export const LOOK = { id: "look", params: [num("light", "Brightness", -100, 100, 0), num("contrast", "Contrast", -100, 100, 0), num("colour", "Colour strength", 0, 200, 100, "%"), num("sharp", "Sharper edges", 0, 100, 40, "%"), tick("whole", "Sew the background too", false)] };

export const PHOTO_STYLES = [
  { id: "threads", label: "Coloured threads", hint: "Close rows in a few thread colours that mix to the picture's own. For portraits and landscapes.", colours: { value: 10, min: 2, max: 15 }, params: [
    num("angle", "Row direction", 0, 179, 0, "°"), mm("spacing", "Row spacing", 0.3, 1, 0.4, 0.05), mm("length", "Stitch length", 2, 7, 4, 0.5), mm("shortest", "Shortest piece", 1, 6, 2, 0.5, "How short a piece of colour may be: short for detail, long for a smoother, faster sew-out."),
    num("blend", "Blending", 0, 100, 85, "%", "How much neighbouring rows mix colours. 0 gives clean areas of one colour."), mm("crumb", "Smallest spot", 0, 40, 10, 1, "A faint spot with less thread than this takes the colour beside it, which saves a thread cut. A spot that stands out stays."),
    num("clean", "Cleaner", 0, 100, 50, "%", "Less thread lies across the picture on its way to the next place, for more thread cuts."), tick("cloth", "Let the cloth show", false, "Nothing is sewn where the cloth already has the picture's colour."), tick("underlay", "Underlay", true)] },
  { id: "oneline", label: "One line", hint: "A single thread that wanders without a cut, close where the picture is dark. Light and quick.", params: [
    mm("close", "Darkest distance", 0.5, 2, 0.7, 0.05, "How close the line runs to itself in black."), WEIGHT, LEAVE(6), mm("far", "Cut the thread over", 4, 60, 14, 1), INVERT] },
  { id: "lines", label: "Satin rows", hint: "Rows that swell where the picture is dark. Reads well from far away.", params: [
    pick("way", "Rows", "straight", [["straight", "Straight"], ["waves", "Waves"], ["spiral", "Spiral"]]), num("angle", "Row direction", 0, 179, 0, "°"), mm("gap", "Row distance", 1.2, 6, 2.5), num("widest", "Widest", 50, 130, 100, "%", "How much of the row distance is filled in black."),
    mm("step", "Stitch spacing", 0.35, 1.2, 0.55, 0.05), WEIGHT, LEAVE(4), pick("pale", "In the light parts", "thread", [["thread", "One thread"], ["nothing", "Nothing"]]), INVERT] },
  { id: "cross", label: "Cross stitch", hint: "Every square one colour, like a counted pattern.", colours: { value: 10, min: 2, max: 15 }, params: [
    mm("size", "Cross size", 1, 6, 2), num("strands", "Strands", 1, 4, 2), pick("style", "Stitch", "cross", [["cross", "Full cross"], ["half", "Half cross"]]), num("blend", "Blending", 0, 100, 0, "%", "How much neighbouring crosses mix colours. More blending needs many more thread cuts."), num("group", "Smallest group", 1, 30, 4, "", "Fewer crosses of a colour together than this take the colour round them."), LEAVE(0)] },
];
const STYLES = new Map(PHOTO_STYLES.map((s) => [s.id, s]));
export const photoStyle = (id) => STYLES.get(id) || PHOTO_STYLES[0];

const HEX = /^#[0-9a-f]{6}$/i;

/** Everything set for a photograph, checked: { style, s (the settings of the style and of the picture), colours, ink }. */
export function photoSettings(photo) {
  const style = photoStyle(photo.style), own = photo.params && photo.params[style.id];
  const colours = Array.isArray(photo.colours) ? [...new Set(photo.colours.filter((c) => HEX.test(c)).map((c) => c.toLowerCase()))].slice(0, 24) : [];
  return { style, s: { ...settingsFor(LOOK, photo.look), ...settingsFor(style, own) }, colours, ink: HEX.test(photo.ink) ? photo.ink.toLowerCase() : "#222222" };
}

/** Is the picture an object carries whole? */
export const wholePhoto = (p) => !!p && p.w > 1 && p.h > 1 && p.w * p.h <= 4e6 && typeof p.rgb === "string" && p.rgb.length === Math.ceil(p.w * p.h) * 4 && (p.bare == null || (typeof p.bare === "string" && p.bare.length === Math.ceil(Math.ceil((p.w * p.h) / 8) / 3) * 4));

/** Does the cloth take part in this photograph's colours (so it must be sewn again when the cloth changes)? */
export const letsClothShow = (photo) => { const { style, s } = photoSettings(photo); return style.id === "threads" && s.cloth === true; };

/** The threads that suit a photograph: as many as asked for, dark to light. `from`: only out of these ("#rrggbb"). */
export const coloursFor = (photo, n, from = null) => pictureColours(new Picture(photo, [[[0, 0], [photo.w, 0], [photo.w, photo.h], [0, photo.h]]], null, settingsFor(LOOK, photo.look)), n, from);

/** Settings that suit a sample of a few centimetres. */
const SMALL = { threads: { crumb: 3, underlay: false }, oneline: { close: 0.75 }, lines: { gap: 1.7, step: 0.6 }, cross: { size: 1.6, group: 1 } };

/** The photograph sewn small in every style, for the buttons: [{ id, width, height, data (RGBA, clear where there is no thread) }]. */
export const photoLooks = (photo, options) => toEnd(lookSteps(photo, options));

/** The same in steps (../../steps.js), one for each style. */
export function* lookSteps(photo, { mm = 46, pxPerMm = 3.4 } = {}) {
  const k = mm / Math.max(photo.w, photo.h), W = (photo.w * k) / 2, H = (photo.h * k) / 2, rings = [[[-W, -H], [W, -H], [W, H], [-W, H]]], out = [];
  for (const style of PHOTO_STYLES) {
    yield out.length / PHOTO_STYLES.length;
    const own = (photo.params && photo.params[style.id]) || {}, plan = createPlan({ lock: false });
    for (const { color, pts } of sewPhoto({ photo: { ...photo, style: style.id, params: { [style.id]: { ...own, ...SMALL[style.id] } } }, rings, transform: null }, rings)) {
      const n = parseInt(color.slice(1), 16);
      plan.colour({ r: n >> 16, g: (n >> 8) & 255, b: n & 255 });
      plan.run(pts, { join: false, connectMax: 1 });
    }
    const pic = threadPicture(plan.finish("look"), { pxPerMm, marginMm: 0, box: [-W, -H, W, H], threadMm: 0.42 });
    out.push({ id: style.id, width: pic.width, height: pic.height, data: pic.data });
  }
  return out;
}

/** About how many stitches a photograph will need. */
export function guessPhoto(photo, rings) {
  const { style, s } = photoSettings(photo), area = rings.reduce((n, r) => n + ringArea(r), 0);
  return style.id === "threads" ? (area / (s.spacing * Math.min(s.length, 3.2))) * 1.3 : style.id === "oneline" ? (area / (s.close * s.close)) * 0.5 : style.id === "lines" ? (area / (s.gap * s.step)) * 2 : (area / (s.size * s.size)) * 4 * s.strands;
}

/** Whether a place lies in a shape, asked very often: the shape as rows of 0.2 mm. */
function insideOf(rings) {
  if (rings.length === 1 && rings[0].length <= 6) return (x, y) => pointInRings(x, y, rings);
  const rows = new Rows(rings, 0, 0.2, 1);
  return (x, y) => {
    const row = Math.round((y - rows.v0) / rows.gap - 0.5);
    if (row < 0 || row >= rows.count) return false;
    let n = 0;
    for (const u of rows.spans[row]) { if (u > x) break; n++; }
    return (n & 1) === 1;
  };
}

/**
 * A photograph sewn: [{ color: "#rrggbb", pts }] in sewing order, one colour after the other.
 * @param {object} obj the object (its photo, its own outline and its place) @param {number[][][]} rings its outline on the cloth @param {{ cloth?: string }} [o] the colour of the cloth
 */
export function sewPhoto(obj, rings, { cloth } = {}) {
  const { style, s, colours, ink } = photoSettings(obj.photo), pic = new Picture(obj.photo, obj.rings, obj.transform, s), box = bboxOf(rings), inside = insideOf(rings);
  const threads = !style.colours ? null : colours.length ? colours : pictureColours(pic, style.colours.value);
  const one = (list) => list.map((pts) => ({ color: ink, pts }));
  if (style.id === "oneline") return one(oneThread(pic, rings, s, inside, box));
  if (style.id === "lines") return one(lightLines(pic, rings, s, inside, box));
  if (style.id === "cross") return crossPicture(pic, rings, threads, s, inside, box);
  return colourThreads(pic, rings, threads, { ...s, tidy: 2, bare: s.cloth && HEX.test(cloth || "") ? cloth : null });
}
