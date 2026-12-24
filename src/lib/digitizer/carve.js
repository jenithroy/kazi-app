/**
 * Drawings pressed into a fill: the needle goes down along their lines, so they show in the stitches without a thread of their own. An object keeps them as
 * fill.carve = [{ art, x, y, size, turn, flip }], in its own frame (they move, grow and turn with it); the engine gets the lines, in the hoop's frame.
 */
import { composeMatrix, invertMatrix } from "../embroidery/geometry/poly.js";
import { isOwn } from "../embroidery/stitch/types/art/own.js";
import { MOTIFS, motifOf } from "../embroidery/stitch/types/art/motifs.js";

/** Fills made of rows whose needle holes can be moved: the flat ones, and the satins that go right across a shape. */
const ROWS = new Set(["auto", "tatami", "patterned", "wide", "raised", "turning", "radial"]), FLAT = new Set(["auto", "tatami"]);
export const CARVE_MAX = 200;
export const canCarve = (o) => !!o && !o.open && !o.photo && ROWS.has(o.fill.type);

const num = (v) => typeof v === "number" && Number.isFinite(v);
/** The list as it may be used, whatever a file says; undefined when nothing is left of it. */
export function cleanCarve(list) {
  if (!Array.isArray(list)) return undefined;
  const ok = list.filter((c) => c && typeof c === "object" && (isOwn(c.art) || MOTIFS.some((m) => m.id === c.art)) && num(c.x) && num(c.y) && num(c.size) && c.size > 0 && c.size <= 1000)
    .slice(0, CARVE_MAX).map((c) => ({ art: c.art, x: c.x, y: c.y, size: c.size, turn: num(c.turn) ? c.turn : 0, ...(c.flip ? { flip: 1 } : {}) }));
  return ok.length ? ok : undefined;
}

/** The lines of one of them, in the object's frame. */
export function carveLines({ art, x, y, size, turn, flip }) {
  const a = (turn * Math.PI) / 180, c = Math.cos(a) * size, s = Math.sin(a) * size;
  return motifOf(art).lines.map((l) => l.map(([u, v]) => { const w = flip ? -u : u; return [x + w * c - v * s, y + w * s + v * c]; }));
}

/** One of them as it lies in the hoop, or (`back`) one from the hoop in the frame of an object. An object that is stretched one way only stretches its lines (withCarving), not these figures. */
export function carveIn(c, t, back = false) {
  const f = composeMatrix(t), m = back ? invertMatrix(f) : f;
  if (!m) return c;
  const k = Math.sqrt(Math.abs((t.sx ?? 1) * (t.sy ?? 1))) || 1, mirrored = (t.sx ?? 1) * (t.sy ?? 1) < 0, half = (t.sy ?? 1) < 0 ? 180 : 0;
  // (turned after it is mirrored: what is mirrored left to right turns the other way round)
  const turn = back ? (mirrored ? -(c.turn - (t.rot ?? 0) - half) : c.turn - (t.rot ?? 0) - half) : (mirrored ? -c.turn : c.turn) + (t.rot ?? 0) + half;
  const flip = mirrored ? !c.flip : !!c.flip;
  return { art: c.art, x: m[0] * c.x + m[2] * c.y + m[4], y: m[1] * c.x + m[3] * c.y + m[5], size: back ? c.size / k : c.size * k, turn, ...(flip ? { flip: 1 } : {}) };
}

/** The fill of a piece that was cut from an object and has its middle at (x, y) of the hoop: the drawings stay where they were on the cloth. */
export const carveMoved = (obj, x, y) => (obj.fill.carve ? { ...obj.fill, carve: obj.fill.carve.map((c) => { const w = carveIn(c, obj.transform); return { ...w, x: w.x - x, y: w.y - y }; }) } : obj.fill);

/** An object as the engine sews it: with drawings in it, a plain fill becomes one whose holes follow them. */
export function withCarving(o) {
  const list = o.fill && o.fill.carve;
  if (!list) return o;
  const { carve: _own, ...fill } = o.fill;
  if (!canCarve(o)) return { ...o, fill };
  const m = composeMatrix(o.transform), lines = list.flatMap(carveLines).map((l) => l.map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]));
  return { ...o, fill: { ...fill, ...(FLAT.has(fill.type) ? { type: "patterned" } : {}), carve: { lines, plain: FLAT.has(fill.type) } } };
}
