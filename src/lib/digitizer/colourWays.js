/**
 * What becomes of a colour of the picture: its shapes are filled, sewn as lines, or left out. "Line" follows the middle of a thin shape (a pen stroke) and the edge of a wide one. The choices
 * are kept by colour, so that they are still there when the picture is read again with other settings.
 */
import { meanStrokeWidth } from "../embroidery/geometry/thin.js";
import { hexToRgb, toLab } from "../embroidery/thread/chart.js";

const THIN = 2.6; // mm: a shape whose strokes are thinner than this is drawn with a pen; its line is the middle of them

export const isLined = (o) => !o.open && o.fill.type === "none" && o.stroke.type !== "none";

/** One shape sewn as a line, in the colour it was filled with. */
export function asLine(o) {
  if (o.open || o.photo || isLined(o)) return o;
  const k = Math.sqrt(Math.abs(o.transform.sx * o.transform.sy)) || 1, thin = meanStrokeWidth(o.rings) * k < THIN;
  return { ...o, was: { fill: o.fill.type, stroke: o.stroke }, fill: { ...o.fill, type: "none" }, stroke: { ...o.stroke, type: "bean", len: 2.2, color: o.fill.color, position: thin ? "middle" : "center" } };
}

/** ... and filled again, the way it was. */
export function asFill(o) {
  if (!isLined(o)) return o;
  const { was, ...rest } = o;
  return { ...rest, fill: { ...o.fill, type: was ? was.fill : "auto" }, stroke: was ? was.stroke : { ...o.stroke, type: "none" } };
}

const ofPicture = (o) => o.source === "image" && !o.photo && o.layer !== "detail";
/** "fill" or "line" for every colour of the picture (by its place in the list). */
export function waysNow(objects) {
  const seen = new Map();
  for (const o of objects) if (ofPicture(o) && !o.open) { const s = seen.get(o.pal) || { lines: 0, all: 0 }; s.all++; if (isLined(o)) s.lines++; seen.set(o.pal, s); }
  return new Map([...seen].map(([pal, s]) => [pal, s.lines === s.all ? "line" : "fill"]));
}
export const sewColourAs = (objects, pal, way) => objects.map((o) => (ofPicture(o) && o.pal === pal && !o.locked ? (way === "line" ? asLine(o) : asFill(o)) : o));

/* ── kept when the picture is read again ────────────────────────────── */

const NEAR = 14; // CIELAB: the sliders move the colours of a reading a little
const labOf = (hex) => { const c = hexToRgb(hex); return toLab(c.r, c.g, c.b); };

/** The choices as colours: { off, on, line }, each a list of "#rrggbb" as the picture has them. */
export function choicesOf(palette, skip, include, objects) {
  const ways = waysNow(objects), pick = (test) => palette.filter((p) => !p.background && p.own && test(p.index)).map((p) => p.own);
  return { off: pick((i) => skip.has(i)), on: pick((i) => include.has(i)), line: pick((i) => ways.get(i) === "line") };
}
/** The places in a new list of colours ({ r, g, b, background }) that these colours have now. */
export function placesOf(list, colours) {
  const out = new Set();
  for (const hex of colours) {
    const lab = labOf(hex);
    let best = -1, bd = NEAR;
    list.forEach((p, i) => { if (p.background) return; const q = toLab(p.r, p.g, p.b), d = Math.hypot(q[0] - lab[0], q[1] - lab[1], q[2] - lab[2]); if (d < bd) { bd = d; best = i; } });
    if (best >= 0) out.add(best);
  }
  return out;
}
