/**
 * Getting a finished design out of the page: the machine files and a picture of the stitched design (the printed sheet is in sheet.js).
 * The file writers are fetched when a file is first made (they are not needed to edit).
 */
import { rasterizePattern } from "../embroidery/stitch/raster.js";
import { unflatten } from "./flat.js";
import { fileSafe, canvasToBlob } from "./image.js";
import { summarize } from "./stats.js";
import { CMD } from "../embroidery/pattern.js";
import { HOLE, patchesOf } from "./cloth.js";

export async function loadFormats() {
  return import("../embroidery/formats/index.js");
}

/** The formats with a stop of their own; in the others a stop is a change to the same thread (which is what makes those machines stand still). */
const OWN_STOP = new Set(["u01", "jef", "pes", "pec"]);

/**
 * The stitches as the pattern the writers read. For a file (`formatId`) the stops for a person's hands are put the way its machines know them: one that falls together with a colour change is
 * only that change (the machine stands still there anyway), and in a format without stops it is a change to the thread that is on already.
 */
export function toPattern(design, stitches, formatId = null) {
  const all = unflatten(stitches.flat), pattern = { name: fileSafe(design.name), threads: stitches.threads, stitches: all };
  if (!formatId || formatId === "u01" || !all.some((s) => s[2] === CMD.STOP)) return pattern;
  const threads = [], out = [];
  let k = 0;
  threads.push(stitches.threads[0]);
  all.forEach((s, i) => {
    if (s[2] === CMD.STOP) {
      if (all[i + 1] && all[i + 1][2] === CMD.COLOR_CHANGE) return;
      if (OWN_STOP.has(formatId)) { out.push(s); return; }
      threads.push(stitches.threads[k]);
      out.push([s[0], s[1], CMD.COLOR_CHANGE]);
      return;
    }
    if (s[2] === CMD.COLOR_CHANGE) { k++; threads.push(stitches.threads[k]); }
    out.push(s);
  });
  return { ...pattern, threads, stitches: out };
}

/**
 * The stitches moved so the middle of the design is the middle of the hoop (the machine's zero point), which is where most
 * machines and operators expect a design to be. The same stitches come back when they are already there.
 */
export function centreStitches(stitches) {
  const b = summarize(stitches.flat, stitches.threads).bounds;
  if (!b) return stitches;
  const dx = -Math.round(((b[0] + b[2]) / 2) * 10), dy = -Math.round(((b[1] + b[3]) / 2) * 10);
  if (!dx && !dy) return stitches;
  const flat = stitches.flat.slice();
  for (let i = 0; i < flat.length; i += 3) { flat[i] += dx; flat[i + 1] += dy; }
  return { ...stitches, flat, moved: [dx / 10, dy / 10] };
}

/** How far inside the hoop's back edge the needle stands while the hoop is at the front (mm). */
const FORWARD = 15;

/**
 * With the hoop brought to the front at every stop, so that hands and scissors reach the cloth: the thread is cut there and the hoop runs forward, which puts the needle over the middle of its
 * back edge. (After `centreStitches`: the place is the hoop's, not the design's.)
 */
export function bringForward(stitches, hoop) {
  const { flat } = stitches, n = flat.length / 3, x = 0, y = -Math.round((hoop.h / 2 - FORWARD) * 10), out = [], at = new Map();
  let sewn = false;
  for (let i = 0; i < n; i++) {
    const c = flat[i * 3 + 2];
    if (c === CMD.STITCH) sewn = true;
    if (c !== CMD.STOP || !sewn) { out.push(flat[i * 3], flat[i * 3 + 1], c); continue; }
    if (flat[i * 3 - 1] !== CMD.TRIM) out.push(flat[i * 3], flat[i * 3 + 1], CMD.TRIM);
    out.push(x, y, CMD.JUMP);
    at.set(i, out.length / 3);
    out.push(x, y, CMD.STOP);
    while (i + 1 < n && flat[(i + 1) * 3 + 2] === CMD.COLOR_CHANGE) { i++; out.push(x, y, CMD.COLOR_CHANGE); }
  }
  return at.size ? { ...stitches, flat: Int32Array.from(out), stops: (stitches.stops || []).map((s) => (at.has(s.at) ? { ...s, at: at.get(s.at) } : s)) } : stitches;
}

/**
 * One machine file.
 * @param {string} formatId  "dst", "pes", ...
 * @param {object} options  trimJumps (jump records that stand for a cut, in formats that have no cut command)
 * @returns {Promise<{ blob: Blob, filename: string, bytes: number }>}
 */
export async function buildFile(formatId, design, stitches, options = {}) {
  const { writePattern, FORMATS } = await loadFormats();
  const fmt = FORMATS.find((f) => f.id === formatId);
  if (!fmt || !fmt.write) throw new Error(`Cannot write ${formatId} files.`);
  const bytes = writePattern(formatId, toPattern(design, stitches, formatId), { title: fileSafe(design.name).slice(0, 16), ...options });
  return { blob: new Blob([bytes], { type: "application/octet-stream" }), filename: `${fileSafe(design.name)}.${fmt.ext}`, bytes: bytes.length };
}

/** A picture of the stitched design on its fabric colour (PNG). `box`: where it lies in the design, [x0, y0, x1, y1] mm. */
export async function buildPreview(design, stitches, { pxPerMm = 10, fabricColor = "#f4f1ea", marginMm = 4 } = {}) {
  const pattern = toPattern(design, stitches);
  const hex = fabricColor.replace("#", "");
  const n = parseInt(hex, 16);
  const [dx, dy] = stitches.moved || [0, 0], rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const patches = patchesOf(design, stitches.stops).map((p) => ({ at: p.at, rings: p.rings.map((r) => r.map(([x, y]) => [x + dx, y + dy])), rgb: rgb(p.color || HOLE) }));
  const img = rasterizePattern(pattern, { pxPerMm, marginMm, background: [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255], patches });
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext("2d").putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  const blob = await canvasToBlob(canvas, "image/png");
  const x0 = img.originX - dx, y0 = img.originY - dy;
  return { blob, canvas, filename: `${fileSafe(design.name)} preview.png`, box: [x0, y0, x0 + img.width / pxPerMm, y0 + img.height / pxPerMm] };
}

/**
 * A part of a design that is sewn in several places of a smaller hoop (hoopings.js), as a file of its own has it: the middle of the hoop is the machine's zero point.
 */
export function partStitches({ x, y, flat, threads, stops }) {
  const dx = -Math.round(x * 10), dy = -Math.round(y * 10), out = flat.slice();
  for (let i = 0; i < out.length; i += 3) { out[i] += dx; out[i + 1] += dy; }
  return { flat: out, threads, stops, moved: [dx / 10, dy / 10] };
}
