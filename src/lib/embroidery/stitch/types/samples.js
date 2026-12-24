/**
 * Small sewn samples of every stitch, for the gallery in the panel. They are made by the engine itself the first time the gallery is opened, so a picture can never
 * show something else than what is sewn, and a new stitch has its picture as soon as it is listed.
 */
import { generate } from "../engine.js";
import { toEnd } from "../../steps.js";
import { threadPicture } from "../threadPicture.js";
import { offsetRings } from "../../geometry/clip.js";
import { FILL_STITCHES, LINE_STITCHES } from "./index.js";

const W = 21, H = 14;
/** A pebble: round enough to show rings and rays, flat enough to show rows. */
const PEBBLE = Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), k = (Math.abs(c) ** 2.7 + Math.abs(s) ** 2.7) ** (-1 / 2.7); return [W / 2 + ((W - 1) / 2) * k * c, H / 2 + ((H - 1) / 2) * k * s]; });
const WAVE = Array.from({ length: 60 }, (_, i) => { const t = i / 59; return [1.5 + (W - 3) * t, H / 2 - 2.6 * Math.sin(2 * Math.PI * t)]; });

/** Settings that suit a sample this small. */
const SMALL = { motif: { size: 5.5, gapX: 1, gapY: 0.6 }, knots: { gap: 2.8 }, net: { gap: 2.6 }, linework: { size: 90 }, stipple: { gap: 1.7 }, ripple: { gap: 1.3 }, feathered: { depth: 3 }, patterned: { art: "scales", size: 90 }, fading: { far: 2 }, zigzag: { gap: 1.8 } };
const SMALL_LINE = { motif: { size: 5 }, pen: { width: 3.2 }, cord: { width: 2.2, gap: 2 }, buttonhole: { style: "keyhole", leg: 1.6, open: 1.2, bar: 1.4, eye: 3 } };

/** Shapes sewn as they would be in a design, as small pictures: { objects, box } of each, in millimetres. */
export function* swatchSteps({ list, pxPerMm = 8 }) {
  const out = [];
  for (const [i, { objects, box }] of list.entries()) {
    yield i / list.length;
    const { pattern } = generate({ settings: { sewing: 2 }, objects }), pic = threadPicture(pattern, { pxPerMm, marginMm: 0.3, box });
    out.push({ width: pic.width, height: pic.height, data: pic.data, stitches: pattern.stitches.length });
  }
  return out;
}

/** Every sample: { kind: "fill" | "line", id, width, height, data (RGBA, clear where there is no thread) }. */
export const stitchSamples = (options) => toEnd(sampleSteps(options));

/** The same in steps (../../steps.js), one for each sample. */
export function* sampleSteps({ color = "#2f7a5b", color2 = "#d9a441", pxPerMm = 9 } = {}) {
  const out = [], box = [0, 0, W, H], todo = [];
  const draw = (kind, id, object, laid) => todo.push(() => {
    const { pattern, stops } = generate({ settings: { sewing: 2 }, objects: [{ id: "s", ...object }] });
    const pic = threadPicture(pattern, { pxPerMm, marginMm: 0.3, box, patches: laid && laid(stops) });
    out.push({ kind, id, width: pic.width, height: pic.height, data: pic.data });
  });
  const fill = (id, params) => draw("fill", id, { rings: [PEBBLE], fill: { type: id, color, angle: id === "satin" ? 90 : 45, params: { [id]: params } } });
  for (const id of ["auto", "tatami"]) fill(id, {});
  // (satin is for strokes: its sample is one)
  draw("fill", "satin", { rings: [[...WAVE.map(([x, y]) => [x, y - 2]), ...WAVE.slice().reverse().map(([x, y]) => [x, y + 2])]], fill: { type: "satin", color } });
  for (const t of FILL_STITCHES) if (!t.steps) fill(t.id, { ...(SMALL[t.id] || {}), ...(t.params.some((p) => p.key === "colour2") ? { colour2: color2 } : {}) });
  // (cloth and holes: with the cloth, and the outline that covers its edge)
  const inner = offsetRings([PEBBLE], -0.9), edged = (id, params) => ({ rings: inner, fill: { type: id, color, params: { [id]: params } }, stroke: { type: "satin", color, width: 1.8, corner: "mitre" } });
  draw("fill", "applique", edged("applique", {}), (stops) => [{ at: stops[0].at, rings: inner, rgb: [232, 205, 152] }]);
  draw("fill", "cutwork", edged("cutwork", { bars: "bars", gap: 5, bar: 1, turn: 90 }), () => [{ at: 0, rings: [[[-1, -1], [W + 1, -1], [W + 1, H + 1], [-1, H + 1]], ...inner], rgb: [226, 219, 203] }]);
  const line = (id, more, laid) => draw("line", id, { open: true, rings: [id === "buttonhole" ? [[3.5, H / 2], [W - 5.5, H / 2]] : WAVE], fill: { type: "none" }, stroke: { type: id, color, ...more } }, laid);
  line("run", { len: 2.5 });
  line("bean", { len: 2.5 });
  line("satin", { width: 2.4 });
  const cord = offsetRings([[...WAVE, ...WAVE.slice().reverse().map(([x, y]) => [x, y + 0.01])]], 1.1);
  for (const t of LINE_STITCHES) line(t.id, { params: { [t.id]: SMALL_LINE[t.id] || {} } }, t.id === "cord" ? (stops) => [{ at: stops[0].at, rings: cord, rgb: [217, 164, 65] }] : null);
  for (const [i, make] of todo.entries()) { yield i / todo.length; make(); }
  return out;
}
