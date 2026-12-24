/** What the kind of letters asks of the object they are on: thread letters are lines with a line stitch, all other letters are filled shapes. */
import { graphemes, layText, openLetters } from "./lettering.js";
import { threadLines, threadStitch } from "./threadLetters.js";
import { centreRings, DEFAULT_STROKE } from "./model.js";

const AUTO = ["column", "linked"]; // the stitches thread letters are given; any other one was chosen by a person and stays
const NONE = { dx: 0, dy: 0, turn: 0, size: 100 };
const r2 = (v) => Math.round(v * 100) / 100;

/** What was changed on one letter by hand, without what is as it was; null when nothing is left of it. */
export function tidy(c) {
  const out = {};
  for (const [k, v] of Object.entries(NONE)) if (Number.isFinite(c[k]) && Math.abs(c[k] - v) > 0.004) out[k] = r2(c[k]);
  return Object.keys(out).length ? out : null;
}

/** An object made ready for the letters it has now. */
export function dressed(o) {
  if (!openLetters(o.text)) return o.open ? { ...o, open: undefined, fill: { ...o.fill, type: "auto", color: o.stroke.color }, stroke: { ...o.stroke, type: "none" } } : o;
  if (o.open && !AUTO.includes(o.stroke.type)) return o;
  const st = threadStitch(o.text.size, o.text.weight), own = (o.stroke.params && o.stroke.params[st.type]) || {}, params = { ...own, ...st.params[st.type], ...(own.density ? { density: own.density } : {}) };
  return { ...o, open: true, fill: { ...o.fill, type: "none" }, stroke: { ...DEFAULT_STROKE, ...o.stroke, ...st, params: { ...(o.stroke.params || {}), [st.type]: params }, color: o.open ? o.stroke.color : o.fill.color } };
}

/** Thread letters that were pulled bigger or smaller: the height of the letters is changed instead, so their strokes and the room between them follow. */
export function foldText(o) {
  const t = o.transform;
  if (!o.text || !openLetters(o.text) || (Math.abs(Math.abs(t.sx) - 1) < 1e-4 && Math.abs(Math.abs(t.sy) - 1) < 1e-4)) return o;
  const k = Math.abs(t.sy) || 1, size = Math.max(2, Math.min(400, Math.round(o.text.size * k * 100) / 100)), width = Math.max(30, Math.min(300, Math.round((o.text.width ?? 100) * (Math.abs(t.sx) / k))));
  const letters = o.text.letters && Object.fromEntries(Object.entries(o.text.letters).map(([n, c]) => [n, { ...c, ...(c.dx ? { dx: r2(c.dx * k) } : {}), ...(c.dy ? { dy: r2(c.dy * k) } : {}) }]));
  const text = { ...o.text, size, width, ...(letters ? { letters } : {}) }, laid = layText(threadLines(text, graphemes).lines, text);
  return dressed({ ...o, text, rings: laid.fixed ? laid.rings : centreRings(laid.rings).rings, transform: { ...t, sx: Math.sign(t.sx) || 1, sy: Math.sign(t.sy) || 1 } });
}
