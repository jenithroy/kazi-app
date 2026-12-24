/**
 * Self test of the tracer. Plain node, no browser, no files: every picture is drawn in code.
 *
 *   node src/lib/embroidery/trace/selftest.mjs            checks + the numbers
 *   node src/lib/embroidery/trace/selftest.mjs --perf     also times a 1500 x 1500 logo and a 4000 x 4000 photo-like picture
 *
 * Exit code 0 when every check passes, 1 otherwise.
 */
import { traceImage, renderTrace, quantize, detectBackground, normalizeOptions } from "./index.js";
import { detailLimits, limitsFor } from "./detail.js";
import { contentBox, fillScale, objectsFromTrace, mergeTraceObjects, changedColours, bleedUnder, clothFromTrace, clothMatch, CLOTH_MATCH, CLOTH_MATCH_PHOTO, CLOTH_FINE_MM, CLOTH_FIELD_MM, CLOTH_SKIPS } from "../../digitizer/convert.js";
import { REGION, REGION_COUNT, cutOutPerson, resampleClasses, importanceMap, DEFAULT_REGION_WEIGHTS } from "./regions.js";
import { buildRegionalPalette, classifyByRegion } from "./regionPalette.js";
import { rgbToLab } from "./color.js";
import { removeFrame } from "./frame.js";
import { findLettering, describePiece, summariseLettering } from "./lettering.js";
import { refineBoxes, confirmedBoxes } from "./refine.js";
import { HALO_RATIO } from "./details.js";
import { buildPalette, missingNeutral, NEUTRAL_FAR, NEUTRAL_MIN_SHARE } from "./quantize.js";
import { extractHairlines, HAIRLINE } from "./hairlines.js";
import { CARRY_DE, OVERFETCH } from "./fine.js";
import { serializeDesign, parseDesign, engineDesign, newDesign, breakApart, hitObject, objectBox } from "../../digitizer/model.js";
import { generate } from "../stitch/engine.js";
import { unionShapes, intersectRings, offsetRings } from "../geometry/clip.js";
import { bboxOf, islandsOf, ringArea } from "../geometry/poly.js";

// ---------------------------------------------------------------- tiny drawing kit (exact anti-aliasing)

function makeImage(w, h, bg = [255, 255, 255]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = bg[0]; data[i * 4 + 1] = bg[1]; data[i * 4 + 2] = bg[2]; data[i * 4 + 3] = 255; }
  return { width: w, height: h, data };
}

/** Paint closed contours (even-odd, so a second contour inside the first is a hole) with exact pixel coverage (8 x 8 samples). */
function paint(img, contours, color, ss = 8) {
  const { width: w, height: h, data } = img;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of contours) for (const p of c) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const ix0 = Math.max(0, Math.floor(x0)), ix1 = Math.min(w - 1, Math.ceil(x1));
  const iy0 = Math.max(0, Math.floor(y0)), iy1 = Math.min(h - 1, Math.ceil(y1));
  for (let y = iy0; y <= iy1; y++) {
    const cover = new Float64Array(ix1 - ix0 + 1);
    for (let sy = 0; sy < ss; sy++) {
      const yy = y + (sy + 0.5) / ss;
      const xs = [];
      for (const c of contours) {
        for (let i = 0; i < c.length; i++) {
          const a = c[i], b = c[(i + 1) % c.length];
          if ((a[1] <= yy && b[1] > yy) || (b[1] <= yy && a[1] > yy)) xs.push(a[0] + ((yy - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
        }
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.max(ix0, Math.floor(xs[k])); x <= Math.min(ix1, Math.ceil(xs[k + 1]) - 1); x++) {
          const l = Math.max(xs[k], x), r = Math.min(xs[k + 1], x + 1);
          if (r > l) cover[x - ix0] += (r - l) / ss;
        }
      }
    }
    for (let x = ix0; x <= ix1; x++) {
      const a = Math.min(1, cover[x - ix0]);
      if (a <= 0) continue;
      const o = (y * w + x) * 4;
      data[o] = data[o] * (1 - a) + color[0] * a;
      data[o + 1] = data[o + 1] * (1 - a) + color[1] * a;
      data[o + 2] = data[o + 2] * (1 - a) + color[2] * a;
    }
  }
}

const circle = (cx, cy, r, n = 720) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2)]);
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/** Deterministic Gaussian + 8 x 8 block noise: what a JPEG at quality 60 does to flat colour, roughly. */
function addNoise(img, sigma, blockSigma, seed = 5) {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const { width: w, height: h, data } = img;
  const bw = Math.ceil(w / 8), bh = Math.ceil(h / 8);
  const bn = new Float64Array(bw * bh * 3);
  for (let i = 0; i < bn.length; i++) bn[i] = gauss() * blockSigma;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    const b = ((y >> 3) * bw + (x >> 3)) * 3;
    for (let c = 0; c < 3; c++) data[o + c] += gauss() * sigma + bn[b + c];
  }
  return img;
}

// block letters drawn from polygons (each is a list of contours; a second contour is a hole)
const letterK = (x, y, s) => [[[x, y], [x + 0.28 * s, y], [x + 0.28 * s, y + 0.42 * s], [x + 0.62 * s, y], [x + 0.98 * s, y], [x + 0.56 * s, y + 0.5 * s], [x + 1.0 * s, y + s], [x + 0.62 * s, y + s], [x + 0.28 * s, y + 0.58 * s], [x + 0.28 * s, y + s], [x, y + s]]];
const letterA = (x, y, s) => [[[x + 0.5 * s, y], [x + 0.78 * s, y], [x + 1.12 * s, y + s], [x + 0.84 * s, y + s], [x + 0.77 * s, y + 0.78 * s], [x + 0.35 * s, y + 0.78 * s], [x + 0.28 * s, y + s], [x, y + s]], [[x + 0.43 * s, y + 0.56 * s], [x + 0.69 * s, y + 0.56 * s], [x + 0.56 * s, y + 0.2 * s]]];
const letterZ = (x, y, s) => [[[x, y], [x + 0.95 * s, y], [x + 0.95 * s, y + 0.2 * s], [x + 0.32 * s, y + 0.8 * s], [x + 0.95 * s, y + 0.8 * s], [x + 0.95 * s, y + s], [x, y + s], [x, y + 0.8 * s], [x + 0.63 * s, y + 0.2 * s], [x, y + 0.2 * s]]];
const letterI = (x, y, s) => [rect(x, y, 0.28 * s, s)];

// ---------------------------------------------------------------- checks

let failures = 0;
let checks = 0;
const log = (...a) => console.log(...a);
function check(name, ok, detail = "") {
  checks++;
  if (!ok) failures++;
  log(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? "  (" + detail + ")" : ""}`);
}

const area = (c) => { let s = 0; for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };

function segCross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b);
  return ((o1 > 1e-9 && o2 < -1e-9) || (o1 < -1e-9 && o2 > 1e-9)) && ((o3 > 1e-9 && o4 < -1e-9) || (o3 < -1e-9 && o4 > 1e-9));
}
const selfCrossings = (c) => {
  let n = 0;
  for (let i = 0; i < c.length; i++) for (let j = i + 2; j < c.length; j++) {
    if (i === 0 && j === c.length - 1) continue;
    if (segCross(c[i], c[(i + 1) % c.length], c[j], c[(j + 1) % c.length])) n++;
  }
  return n;
};
function inside(p, c) {
  let r = false;
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
    const a = c[i], b = c[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) r = !r;
  }
  return r;
}
const insideShape = (p, s) => inside(p, s.contours[0]) && !s.contours.slice(1).some((h) => inside(p, h));

/** Winding, bounds, no repeated points, no self-crossing, holes inside outers, palette indices, no background shape. */
function structure(name, res) {
  let bad = [];
  for (const s of res.shapes) {
    if (!res.palette[s.color]) bad.push(`shape ${s.id}: no palette entry`);
    else if (res.palette[s.color].background) bad.push(`shape ${s.id}: sits on a background colour`);
    s.contours.forEach((c, ci) => {
      if (c.length < 3) bad.push(`shape ${s.id}/${ci}: ${c.length} points`);
      const a = area(c);
      if (Math.abs(a) < 0.01) bad.push(`shape ${s.id}/${ci}: area ~0`);
      if (ci === 0 && !(a > 0)) bad.push(`shape ${s.id}: outer contour not clockwise`);
      if (ci > 0 && !(a < 0)) bad.push(`shape ${s.id}: hole not counter-clockwise`);
      for (let i = 0; i < c.length; i++) {
        const p = c[i], q = c[(i + 1) % c.length];
        if (!(p[0] >= 0 && p[0] <= res.width && p[1] >= 0 && p[1] <= res.height)) bad.push(`shape ${s.id}: point outside the picture`);
        if (p[0] === q[0] && p[1] === q[1]) bad.push(`shape ${s.id}: repeated point`);
      }
      if (selfCrossings(c)) bad.push(`shape ${s.id}/${ci}: crosses itself`);
      if (ci > 0 && !inside(c[0], s.contours[0])) bad.push(`shape ${s.id}: hole outside its outer contour`);
    });
  }
  check(`${name}: structure (winding, bounds, simple contours, holes inside)`, bad.length === 0, bad.slice(0, 2).join("; "));
}

/** How many pixels (at 2x) are claimed by two different shapes. */
function overlap(res) {
  const k = 2, W = res.width * k, H = res.height * k;
  const owner = new Int32Array(W * H).fill(-1);
  let n = 0;
  for (const s of res.shapes) {
    const edges = [];
    for (const c of s.contours) for (let i = 0; i < c.length; i++) { const a = c[i], b = c[(i + 1) % c.length]; edges.push([a[0] * k, a[1] * k, b[0] * k, b[1] * k]); }
    for (let y = 0; y < H; y++) {
      const yc = y + 0.5, xs = [];
      for (const e of edges) if ((e[1] <= yc && e[3] > yc) || (e[3] <= yc && e[1] > yc)) xs.push(e[0] + ((yc - e[1]) * (e[2] - e[0])) / (e[3] - e[1]));
      xs.sort((p, q) => p - q);
      for (let j = 0; j + 1 < xs.length; j += 2) for (let x = Math.max(0, Math.ceil(xs[j] - 0.5)); x <= Math.min(W - 1, Math.ceil(xs[j + 1] - 0.5) - 1); x++) {
        const o = y * W + x;
        if (owner[o] >= 0 && owner[o] !== s.id) n++;
        owner[o] = s.id;
      }
    }
  }
  return n;
}

const holes = (res, colorTest) => res.shapes.filter((s) => colorTest(res.palette[s.color])).reduce((a, s) => a + s.contours.length - 1, 0);
const nonBg = (res) => res.palette.filter((p) => !p.background);
const isWhite = (p) => p.r > 240 && p.g > 240 && p.b > 240;

/**
 * Share of the picture covered by shapes, and how well the render agrees with the source away from edges.
 * The truth: a pixel is "page" when it has the background colour and is connected to the picture edge through such
 * pixels; everything else (including page-coloured pixels that other colours enclose) is to be sewn.
 */
function coverage(img, res) {
  const r = renderTrace(res, 1);
  const w = img.width, h = img.height, n = w * h;
  const bg = res.palette.find((p) => p.background);
  const same = (i) => bg && img.data[i * 4 + 3] > 100 && Math.abs(img.data[i * 4] - bg.r) + Math.abs(img.data[i * 4 + 1] - bg.g) + Math.abs(img.data[i * 4 + 2] - bg.b) < 60;
  const page = new Uint8Array(n);
  const stack = [];
  const push = (i) => { if (!page[i] && (img.data[i * 4 + 3] < 100 || same(i))) { page[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop(), x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < n - w) push(i + w);
  }
  let painted = 0, ink = 0, agree = 0, compared = 0;
  for (let i = 0; i < n; i++) {
    const p = r.data[i * 4 + 3] > 0;
    if (p) painted++;
    if (!page[i]) ink++;
    const x = i % w, y = (i - x) / w;
    if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
    let flat = true;
    for (const d of [-2, -1, 1, 2]) if (page[i + d] !== page[i] || page[i + d * w] !== page[i]) flat = false;
    if (!flat) continue;
    compared++;
    if (p === !page[i]) agree++;
  }
  return { painted: painted / n, ink: ink / n, agreement: compared ? agree / compared : 1 };
}

function iou(a, b) {
  let both = 0, either = 0;
  for (let i = 0; i < a.width * a.height; i++) {
    const pa = a.data[i * 4 + 3] > 0, pb = b.data[i * 4 + 3] > 0;
    if (pa || pb) either++;
    if (pa && pb) both++;
  }
  return either ? both / either : 1;
}

// ---------------------------------------------------------------- the pictures

const NAVY = [20, 40, 110], BLACK = [0, 0, 0], RED = [200, 30, 40], WHITE = [255, 255, 255];
const numbers = [];

log("1. two-colour logo: black ring and black square on white");
{
  const img = makeImage(300, 160);
  paint(img, [circle(90.4, 80.6, 60, 720), circle(90.4, 80.6, 34, 720)], BLACK);
  paint(img, [rect(180.3, 40.7, 90.2, 80.4)], BLACK);
  const res = traceImage(img);
  structure("two-colour", res);
  const cov = coverage(img, res);
  const ink = nonBg(res);
  log(`     palette ${res.palette.length} entries (${ink.length} to sew), shapes ${res.shapes.length}, holes ${holes(res, () => true)}, shapes cover ${(cov.painted * 100).toFixed(1)} % of the picture (source ink ${(cov.ink * 100).toFixed(1)} %), agreement away from edges ${(cov.agreement * 100).toFixed(2)} %`);
  numbers.push(["two-colour logo", res.palette.length, res.shapes.length, cov.painted, cov.agreement]);
  check("one background entry (white) and the black", res.palette.filter((p) => p.background).length === 1 && res.palette.some((p) => !p.background && p.r < 10));
  const black = res.shapes.filter((s) => res.palette[s.color].r < 10);
  check("black: the ring (1 hole) and the square (no hole)", black.length === 2 && black.filter((s) => s.contours.length === 2).length === 1);
  const enclosed = res.shapes.filter((s) => res.palette[s.color].enclosedBackground);
  check("the white inside the ring comes back as a shape of the enclosed-white entry, the page does not", enclosed.length === 1 && !res.shapes.some((s) => insideShape([1, 1], s)), `${enclosed.length} enclosed shape(s)`);
  check("enclosed entry has the colour of the background entry", (() => { const b = res.palette.find((p) => p.background); const e = res.palette.find((p) => p.enclosedBackground); return b && e && b.r === e.r && b.g === e.g && b.b === e.b && e.background === false; })());
  check("no overlap between shapes", overlap(res) <= 2);
  check("shapes agree with the source away from edges (99 % or more)", cov.agreement >= 0.99);
  // geometry: roundness of the ring and the corners of the square
  const ringOuter = black.find((s) => s.contours.length === 2).contours[0];
  let dev = 0;
  for (let i = 0; i < ringOuter.length; i++) {
    const a = ringOuter[i], b = ringOuter[(i + 1) % ringOuter.length];
    for (let k = 0; k < 6; k++) dev = Math.max(dev, Math.abs(Math.hypot(a[0] + ((b[0] - a[0]) * k) / 6 - 90.4, a[1] + ((b[1] - a[1]) * k) / 6 - 80.6) - 60));
  }
  check("ring: outer edge within 0.15 px of the true circle", dev < 0.15, `max ${dev.toFixed(3)} px, ${ringOuter.length} points`);
  check("ring: sane number of points (40 to 200)", ringOuter.length >= 40 && ringOuter.length <= 200);
  const sq = black.find((s) => s.contours.length === 1).contours[0];
  const truth = [[180.3, 40.7], [270.5, 40.7], [270.5, 121.1], [180.3, 121.1]];
  const cornerErr = Math.max(...truth.map((t) => Math.min(...sq.map((p) => Math.hypot(p[0] - t[0], p[1] - t[1])))));
  check("square: 4 points, every corner within 0.5 px", sq.length === 4 && cornerErr < 0.5, `${sq.length} points, worst corner ${cornerErr.toFixed(3)} px`);
}

log("2. logo with text: K A Z I in black on white");
let textImg, textRes;
{
  const img = makeImage(300, 110);
  const s = 70;
  for (const [f, x] of [[letterK, 12.3], [letterA, 85.6], [letterZ, 165.2], [letterI, 242.4]]) for (const part of [f(x, 20.6, s)]) paint(img, part, BLACK);
  textImg = img;
  const res = traceImage(img);
  textRes = res;
  structure("text", res);
  const cov = coverage(img, res);
  const blackShapes = res.shapes.filter((q) => res.palette[q.color].r < 10);
  log(`     palette ${res.palette.length} entries (${nonBg(res).length} to sew), shapes ${res.shapes.length} (${blackShapes.length} black), holes ${holes(res, (p) => p.r < 10)}, shapes cover ${(cov.painted * 100).toFixed(1)} % of the picture (source ink ${(cov.ink * 100).toFixed(1)} %), agreement away from edges ${(cov.agreement * 100).toFixed(2)} %, ${res.stats.vertices} points`);
  numbers.push(["logo with text", res.palette.length, res.shapes.length, cov.painted, cov.agreement]);
  check("four black letters, only the A has a hole", blackShapes.length === 4 && holes(res, (p) => p.r < 10) === 1);
  check("the counter of the A is the only enclosed white shape", res.shapes.filter((q) => res.palette[q.color].enclosedBackground).length === 1);
  check("few points (straight sides stay straight): under 80 points for the whole word", res.stats.vertices < 80, `${res.stats.vertices}`);
  check("no overlap between shapes", overlap(res) <= 2);
  check("shapes agree with the source away from edges (99 % or more)", cov.agreement >= 0.99);
  const kShape = blackShapes.find((q) => q.bbox[0] < 40);
  {
    // every corner of the true K has a traced point close to it (the two notches where the arms meet the stem are acute,
    // so their corner can be off by up to about a pixel; the other nine are within a quarter of a pixel)
    const truthK = letterK(12.3, 20.6, s)[0];
    const pts = kShape.contours[0];
    const dist = truthK.map((t) => Math.min(...pts.map((p) => Math.hypot(p[0] - t[0], p[1] - t[1]))));
    check("K: every corner of the true K has a traced point within 1 px (nine of eleven within 0.25 px), at most 14 points", dist.every((d) => d < 1) && dist.filter((d) => d < 0.25).length >= 9 && pts.length <= 14, dist.map((d) => d.toFixed(2)).join(" ") + ", " + pts.length + " points");
  }
}

log("3. the same logo as a JPEG-like picture (noise, blocks, soft edges)");
{
  const img = makeImage(300, 110);
  const s = 70;
  for (const [f, x] of [[letterK, 12.3], [letterA, 85.6], [letterZ, 165.2], [letterI, 242.4]]) paint(img, f(x, 20.6, s), BLACK);
  addNoise(img, 3, 2.5);
  const res = traceImage(img);
  structure("jpeg-like", res);
  const cov = coverage(img, res);
  log(`     palette ${res.palette.length} entries (${nonBg(res).length} to sew), shapes ${res.shapes.length}, shapes cover ${(cov.painted * 100).toFixed(1)} % of the picture, agreement away from edges ${(cov.agreement * 100).toFixed(2)} %, noise seen ${(res.stats.noise.fraction * 100).toFixed(0)} % of neighbour pairs`);
  numbers.push(["jpeg-like logo", res.palette.length, res.shapes.length, cov.painted, cov.agreement]);
  check("same palette size and shape count as the clean picture", res.palette.length === textRes.palette.length && res.shapes.length === textRes.shapes.length, `${res.palette.length}/${textRes.palette.length} colours, ${res.shapes.length}/${textRes.shapes.length} shapes`);
  const a = renderTrace(res, 1), b = renderTrace(textRes, 1);
  const overlapIoU = iou(a, b);
  check("overlap with the clean trace is 97 % or more", overlapIoU >= 0.97, `${(overlapIoU * 100).toFixed(2)} %`);
  check("no sliver or speck shapes (smallest shape at least 50 px^2)", Math.min(...res.shapes.map((q) => q.area)) >= 50, `smallest ${Math.min(...res.shapes.map((q) => q.area)).toFixed(0)} px^2`);
  check("no overlap between shapes", overlap(res) <= 2);
  check("no colour of its own for the soft edge (no grey in a black and white logo)", nonBg(res).filter((p) => p.r > 20 && p.r < 235).length === 0);
}

log("4. navy disc on a white page with WHITE letters inside the disc (the enclosed-white rule)");
{
  const img = makeImage(300, 300);
  paint(img, [circle(150.2, 149.8, 130, 720)], NAVY);
  paint(img, [circle(150.2, 149.8, 110, 720), circle(150.2, 149.8, 100, 720)], WHITE);
  for (const [f, x] of [[letterK, 78.4], [letterA, 138.3]]) paint(img, f(x, 120.5, 50), WHITE);
  const res = traceImage(img);
  structure("navy disc", res);
  const cov = coverage(img, res);
  const outerWhite = res.palette.filter((p) => p.background && isWhite(p));
  const enclosed = res.shapes.filter((s) => res.palette[s.color].enclosedBackground);
  log(`     palette ${res.palette.length} entries, shapes ${res.shapes.length}, enclosed white shapes ${enclosed.length}`);
  numbers.push(["navy disc, white letters", res.palette.length, res.shapes.length, cov.painted, cov.agreement]);
  check("the outer white page is background and is not a shape", outerWhite.length === 1 && !res.shapes.some((s) => insideShape([2, 2], s) || insideShape([297, 297], s)));
  check("the white ring and both letters come back as shapes of the enclosed-white entry", enclosed.length === 3, `${enclosed.length} shapes`);
  check("shape.color of those shapes points at an entry with background false", enclosed.every((s) => res.palette[s.color].background === false && isWhite(res.palette[s.color])));
  check("the navy disc is one shape, the white ring is not merged with the page", res.shapes.filter((s) => res.palette[s.color].b > 80 && res.palette[s.color].r < 40).length >= 1);
  check("shapes agree with the source away from edges (99 % or more)", cov.agreement >= 0.99, `${(cov.agreement * 100).toFixed(2)} %`);
}

log("5. transparent picture: a ring with a see-through hole, soft alpha edge");
{
  const img = makeImage(200, 200, [0, 0, 0]);
  for (let i = 0; i < 200 * 200; i++) img.data[i * 4 + 3] = 0;
  const cx = 100.3, cy = 99.7;
  for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    const cover = Math.max(0, Math.min(1, 80.5 - d)) * Math.max(0, Math.min(1, d - 39.5)); // ring 40..80, one pixel soft edges
    const o = (y * 200 + x) * 4;
    img.data[o] = 240; img.data[o + 1] = 130; img.data[o + 2] = 20;
    img.data[o + 3] = Math.round(255 * cover);
  }
  const res = traceImage(img);
  structure("transparent ring", res);
  log(`     palette ${res.palette.length} entries, shapes ${res.shapes.length}, holes ${holes(res, () => true)}, background ${res.stats.background}`);
  check("see-through pixels are the background entry", res.stats.background === "transparent" && res.palette.some((p) => p.background && p.transparent));
  check("one shape (the ring) with one hole; the see-through hole is not a shape", res.shapes.length === 1 && res.shapes[0].contours.length === 2);
  const o = res.shapes[0].contours[0];
  const devOuter = Math.max(...o.map((p) => Math.abs(Math.hypot(p[0] - cx, p[1] - cy) - 80)));
  check("outer edge within 0.3 px of the true circle", devOuter < 0.3, `max ${devOuter.toFixed(3)} px`);
}

log("6. two touching regions share their boundary exactly");
{
  const img = makeImage(240, 140);
  paint(img, [rect(30.3, 30.2, 90, 80.6)], RED);
  paint(img, [rect(120.3, 30.2, 90, 80.6)], NAVY);
  const res = traceImage(img);
  structure("touching", res);
  const key = (p) => p[0].toFixed(9) + "," + p[1].toFixed(9);
  const edges = new Set();
  for (const s of res.shapes) for (const c of s.contours) for (let i = 0; i < c.length; i++) edges.add(key(c[i]) + ">" + key(c[(i + 1) % c.length]));
  let shared = 0;
  for (const e of edges) { const [a, b] = e.split(">"); if (edges.has(b + ">" + a)) shared++; }
  check("two shapes", res.shapes.length === 2);
  check("the line between them is made of identical points in both (traversed backwards)", shared >= 2, `${shared} shared edge(s)`);
  check("no overlap between shapes", overlap(res) <= 2);
}

log("7. options, previews, odd inputs");
{
  const img = makeImage(300, 160);
  paint(img, [circle(90.4, 80.6, 60, 360)], RED);
  paint(img, [circle(210.4, 80.6, 50, 360)], NAVY);
  const a = JSON.stringify(traceImage(img).shapes), b = JSON.stringify(traceImage(img).shapes);
  check("same input and options give identical shapes", a === b);
  const q = quantize(img);
  check("quantize gives palette, labels, width, height", q.palette.length >= 3 && q.labels instanceof Uint8Array && q.labels.length === q.width * q.height);
  const bgd = detectBackground(img);
  check("detectBackground finds the white page", bgd.type === "color" && bgd.color.every((v) => v > 250));
  const two = traceImage(img, { colors: 2 });
  check("colors: 2 keeps at most one colour besides the background", two.palette.filter((p) => !p.background && !p.enclosedBackground).length <= 1);
  const none = traceImage(img, { background: "none" });
  check('background: "none" stitches the page too', none.palette.every((p) => !p.background) && none.shapes.length >= 3);
  let ok = true;
  try {
    traceImage({ width: 1, height: 1, data: new Uint8ClampedArray([255, 255, 255, 255]) });
    traceImage({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) });
    traceImage({ width: 40, height: 40, data: new Uint8ClampedArray(40 * 40 * 4) });
  } catch (e) { ok = false; }
  check("tiny, solid and fully transparent pictures do not throw", ok);
  let threw = false;
  try { traceImage({ width: 10, height: 10 }); } catch (e) { threw = e instanceof TypeError; }
  check("a picture without data is a TypeError", threw);
  const big = makeImage(2400, 1200);
  paint(big, [rect(600.2, 300.4, 1200.8, 600.6)], RED, 2);
  const rb = traceImage(big);
  const bb = rb.shapes.find((s) => !rb.palette[s.color].background).bbox;
  check("pictures over 1600 px are traced smaller but coordinates stay in the original grid", Math.abs(bb[0] - 600.2) < 1.5 && Math.abs(bb[2] - 1801) < 1.5 && Math.abs(bb[3] - 901) < 1.5, bb.map((v) => v.toFixed(1)).join(","));
}

log("8. thin lines and lettering are kept, widened, and keep their colour; kinds of picture; fitting to the hoop");
{
  // what the page asks for (convert.js traceOptions): 0.2 mm a pixel, details down to 0.8 mm
  const page = { mode: "logo", thicken: true, mmPerPx: 0.2, minFeatureMm: 0.8, minAreaMm2: 1.2, simplifyMm: 0.05 };

  // two hairlines 0.4 mm wide on white (4 px at 0.1 mm a pixel): thinner than a line of thread. They are made as wide as one (about
  // 0.6 mm), no wider (not a millimetre, as they once were): the stitch engine sews anything that thin as a single line of stitches.
  for (const [name, ink] of [["black", BLACK], ["red", RED]]) {
    const img = makeImage(400, 400);
    paint(img, [rect(80, 198, 240, 4)], ink);
    paint(img, [rect(198, 80, 4, 240)], ink);
    const res = traceImage(img, { ...page, mmPerPx: 0.1 });
    const sew = res.palette.find((p) => !p.background && !p.enclosedBackground);
    const area = res.shapes.reduce((s, q) => s + q.area, 0);
    check(`thin ${name} lines are kept as shapes`, res.shapes.length >= 1 && res.stats.widenedPixels > 0, `${res.shapes.length} shapes, ${res.stats.widenedPixels} px widened`);
    check(`thin ${name} hairlines are widened to about a line of thread, not a millimetre (source ink 1904 px^2; a millimetre wide would be 4760)`, area > 1904 * 1.2 && area < 1904 * 1.9, `${area.toFixed(0)} px^2`);
    const far = sew ? Math.abs(sew.r - ink[0]) + Math.abs(sew.g - ink[1]) + Math.abs(sew.b - ink[2]) : 999;
    check(`thin ${name} lines keep their own colour, not a washed-out mix with the page`, far < 100, sew ? `${sew.hex} for [${ink}]` : "no colour");
  }
  // lines 0.6 mm wide (3 px) are already as wide as a line of thread: they are left as they are, not made a millimetre wide
  {
    const img = makeImage(200, 200);
    paint(img, [rect(40.3, 99.4, 120, 3)], BLACK);
    paint(img, [rect(98.6, 40.2, 3, 120)], BLACK);
    const res = traceImage(img, page);
    const area = res.shapes.reduce((s, q) => s + q.area, 0);
    check("lines 0.6 mm wide are not made wider (source ink 720 px^2)", res.shapes.length >= 1 && area < 720 * 1.25, `${area.toFixed(0)} px^2`);
  }

  // thin white lettering inside a dark disc (a bar of white 3 px wide each): the letters are not filled in
  {
    const img = makeImage(240, 240);
    paint(img, [circle(120.2, 120.4, 100, 720)], NAVY);
    for (let i = 0; i < 5; i++) paint(img, [rect(78.3 + i * 20, 100.2, 3, 40)], WHITE);
    const res = traceImage(img, page);
    const bars = res.shapes.filter((s) => res.palette[s.color].enclosedBackground);
    check("five thin white bars inside a navy disc all come back as shapes", bars.length >= 5, `${bars.length}`);
  }

  // the shapes made from widened strokes are as clean as any others (no crossing contour, holes inside, winding right)
  {
    const img = makeImage(240, 160);
    paint(img, [rect(30.3, 40.2, 180, 3)], BLACK);
    paint(img, [rect(100.6, 20.4, 3, 120)], BLACK);
    paint(img, [circle(60.2, 100.4, 22, 360), circle(60.2, 100.4, 20, 360)], RED);
    structure("thin lines and a thin ring, widened", traceImage(img, page));
  }

  // a photograph's patches of colour are not strokes: turning the widening on does not turn them into slivers
  {
    const photo = makeImage(420, 300);
    let seed = 9;
    const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let y = 0; y < 300; y++) for (let x = 0; x < 420; x++) {
      const o = (y * 420 + x) * 4;
      const v = Math.sin(x * 0.045 + y * 0.03) * 55 + Math.sin(x * 0.09 - y * 0.05) * 30 + (rnd() - 0.5) * 10;
      photo.data[o] = 128 + v; photo.data[o + 1] = 120 + v * 0.7; photo.data[o + 2] = 110 - v * 0.5;
    }
    const opts = { mode: "photo", mmPerPx: 0.2, minFeatureMm: 0.8, minAreaMm2: 1.2, simplifyMm: 0.05 };
    const plain = traceImage(photo, { ...opts, thicken: false }).shapes.length;
    const widened = traceImage(photo, { ...opts, thicken: true });
    check("widening strokes adds almost no shapes to a photograph", widened.shapes.length <= plain * 1.25 + 3, `${plain} -> ${widened.shapes.length}`);
    check("and none of them is a sliver (smallest shape at least 3 px^2 ... 0.12 mm^2)", Math.min(...widened.shapes.map((q) => q.area)) >= 3, `${Math.min(...widened.shapes.map((q) => q.area)).toFixed(1)} px^2`);
  }

  // the Detail slider: a portrait or a photograph is read half a step further up it than a logo (its small shapes are the eyes and wrinkles)
  {
    check("a logo at Balanced keeps the limits of Balanced", limitsFor("logo", 0.5).minAreaMm2 === detailLimits(0.5).minAreaMm2 && limitsFor("logo", 0.5).minFeatureMm === detailLimits(0.5).minFeatureMm);
    check("a photograph or artwork at Balanced gets the limits of Detailed, and never more than that", limitsFor("photo", 0.5).minAreaMm2 === detailLimits(1).minAreaMm2 && limitsFor("art", 0.5).minFeatureMm === detailLimits(1).minFeatureMm && limitsFor("photo", 1).minAreaMm2 === detailLimits(1).minAreaMm2);
    check("Simple stays simpler than Balanced for a photograph too", limitsFor("photo", 0).minAreaMm2 > limitsFor("photo", 0.5).minAreaMm2);
    const photo = makeImage(420, 300);
    let seed = 5;
    const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let y = 0; y < 300; y++) for (let x = 0; x < 420; x++) {
      const o = (y * 420 + x) * 4, v = Math.sin(x * 0.07 + y * 0.05) * 60 + Math.sin(x * 0.19 - y * 0.11) * 35 + (rnd() - 0.5) * 12;
      photo.data[o] = 128 + v; photo.data[o + 1] = 120 + v * 0.7; photo.data[o + 2] = 110 - v * 0.5;
    }
    const base = { mode: "photo", mmPerPx: 0.2 };
    const bySlider = traceImage(photo, { ...base, detail: 0.5 }).shapes.length;
    const detailed = traceImage(photo, { ...base, ...detailLimits(1) }).shapes.length;
    const balanced = traceImage(photo, { ...base, ...detailLimits(0.5) }).shapes.length;
    check("the tracer reads a photograph's slider setting half a step higher (the shapes of Detailed, not of Balanced)", bySlider === detailed && detailed > balanced, `slider ${bySlider}, Detailed ${detailed}, Balanced ${balanced}`);
    check("a logo is not given more detail by the slider", traceImage(makeImage(120, 80), { mode: "logo", detail: 0.5 }).shapes.length === traceImage(makeImage(120, 80), { mode: "logo", ...detailLimits(0.5) }).shapes.length);
  }

  // kinds of picture, found by looking
  {
    // ten flat colours (as many as a logo can have) with JPEG-like noise: still a logo, not "a photograph"
    const ten = makeImage(300, 200);
    const cols = [[200, 30, 40], [250, 140, 20], [250, 220, 40], [40, 160, 60], [20, 190, 190], [30, 90, 200], [120, 50, 160], [230, 90, 160], [20, 20, 20], [120, 120, 120]];
    cols.forEach((c, i) => paint(ten, [rect(10 + (i % 5) * 56, 15 + Math.floor(i / 5) * 90, 52, 80)], c));
    addNoise(ten, 2, 1.5, 21);
    check("ten flat colours with noise are a logo", traceImage(ten, { mode: "auto" }).stats.kind === "logo", traceImage(ten, { mode: "auto" }).stats.kind);
    const flat = makeImage(300, 200);
    paint(flat, [circle(100.4, 100.2, 70, 360)], NAVY);
    paint(flat, [rect(180.2, 50.3, 90, 100)], RED);
    check('a clean flat-colour logo is a "logo"', traceImage(flat, { mode: "auto" }).stats.kind === "logo");
    addNoise(flat, 3, 2, 11);
    check('the same logo with JPEG-like noise is still not taken for a photograph', traceImage(flat, { mode: "auto" }).stats.kind !== "photo");
    const grad = makeImage(300, 300);
    for (let y = 0; y < 300; y++) for (let x = 0; x < 300; x++) {
      const o = (y * 300 + x) * 4;
      grad.data[o] = 20 + (x / 300) * 220; grad.data[o + 1] = 40 + (y / 300) * 160; grad.data[o + 2] = 200 - ((x + y) / 600) * 150;
    }
    check('a smooth gradient is a "photo"', traceImage(grad, { mode: "auto" }).stats.kind === "photo");
  }

  // a picture with margins is made bigger so that what is stitched fills the hoop (the page does it once, when it is placed)
  {
    const hoop = { w: 100, h: 100 };
    check("a small box in a big hoop is scaled up to 92 % of it", Math.abs(fillScale({ x0: -20, y0: -5, x1: 20, y1: 5 }, hoop) - 2.3) < 0.001);
    check("a box that already fills the hoop is left alone", fillScale({ x0: -45, y0: -30, x1: 45, y1: 30 }, hoop) === 1);
    check("nothing to stitch changes nothing", fillScale(null, hoop) === 1);
    check("a tiny box is not scaled up more than 2.5 times", fillScale({ x0: -1, y0: -1, x1: 1, y1: 1 }, hoop) === 2.5);
    const img = makeImage(200, 100);
    paint(img, [rect(50.2, 30.3, 100, 40)], RED);
    const res = traceImage(img, page);
    const box = contentBox(res, { originX: -10, originY: -5, mmPerPx: 0.1, fabric: "#f4f1ea" });
    check("contentBox is the stitched part in hoop millimetres (not the page round it)", box && Math.abs(box.x0 - (-10 + 50.2 * 0.1)) < 0.2 && Math.abs(box.x1 - (-10 + 150.2 * 0.1)) < 0.2, JSON.stringify(box));
    const hidden = contentBox(res, { originX: 0, originY: 0, mmPerPx: 0.1, fabric: "#c82228" });
    if (CLOTH_SKIPS) check("a colour like the cloth is not part of it", hidden === null, JSON.stringify(hidden));
    else check("the cloth is only how the design is shown: a colour like it is part of what is stitched", !!hidden && Math.abs(hidden.x0 - 5.02) < 0.2 && Math.abs(hidden.x1 - 15.02) < 0.2, JSON.stringify(hidden));
  }

  // A narrow shape of the cloth's colour is stitched only where it is ink: in a hole of a WIDE shape (white lettering on a badge). The white inside a
  // letter (its counter: the hole of an o, a, e, B, D) sits in the hole of a narrow shape and is left as cloth, and so is a white outline round the
  // whole design, which sits in no hole at all (hatching the counters of every letter in white thread was a real mistake).
  // (These rules hold while CLOTH_SKIPS is on. With it off, as it is, nothing is "like the cloth": the white is a colour like any other, stitched
  // unless the colour list switches it off, and only the page round the design is left out.)
  {
    const opts = { originX: 0, originY: 0, mmPerPx: 0.2, fabric: "#f4f1ea" };
    const rings = makeImage(300, 120);
    for (let i = 0; i < 4; i++) { paint(rings, [circle(45.2 + i * 70, 60.4, 16, 360)], NAVY); paint(rings, [circle(45.2 + i * 70, 60.4, 6, 180)], WHITE); } // four letter Os, 2 mm strokes, 2.4 mm counters
    const tracedRings = traceImage(rings, { ...page, mmPerPx: 0.2 });
    const o = objectsFromTrace(tracedRings, opts);
    const white = o.palette.filter((p) => p.sameAsCloth && !p.background);
    if (CLOTH_SKIPS) {
      check(`the white inside four narrow letter Os (strokes under ${CLOTH_FIELD_MM} mm) is left as cloth: no white objects, the white is not stitched`, white.length >= 1 && white.every((p) => p.skipped && !p.fineOnly) && o.objects.every((ob) => !o.palette[ob.pal].sameAsCloth), JSON.stringify(white.map((p) => ({ skipped: p.skipped, fineOnly: p.fineOnly }))));
      check("and the four letters themselves are stitched", o.objects.length === 4, `${o.objects.length} objects`);
    } else {
      const inside = o.palette.filter((p) => p.enclosed && !p.background).map((p) => p.index);
      check("the cloth is only how the design is shown: the white inside four letter Os is stitched like any colour, the page round them is not", o.palette.every((p) => !p.sameAsCloth && !p.fineOnly) && inside.length === 1 && o.objects.length === 8 && o.palette.some((p) => p.background && p.skipped), JSON.stringify(o.palette.map((p) => [p.hex, p.background, p.enclosed, p.skipped])));
      const off = objectsFromTrace(tracedRings, { ...opts, skip: new Set(inside) });
      check("and unticked in the colour list the white is left out: the four letters remain", off.objects.length === 4 && off.palette[inside[0]].skipped, `${off.objects.length} objects`);
    }

    const halo = makeImage(300, 300);
    paint(halo, [circle(150.2, 150.4, 120, 720)], WHITE); // a thin white outline round a navy disc, on a see-through page
    paint(halo, [circle(150.2, 150.4, 114, 720)], NAVY);
    for (let y = 0; y < 300; y++) for (let x = 0; x < 300; x++) if (Math.hypot(x + 0.5 - 150.2, y + 0.5 - 150.4) > 121) halo.data[(y * 300 + x) * 4 + 3] = 0;
    const h = objectsFromTrace(traceImage(halo, { ...page, mmPerPx: 0.2 }), opts);
    if (CLOTH_SKIPS) {
      check("a thin white outline round the whole design (in no shape's hole) is the cloth: not stitched", h.palette.filter((p) => p.sameAsCloth && !p.background).every((p) => !p.fineOnly) && h.objects.every((ob) => !h.palette[ob.pal].sameAsCloth), JSON.stringify(h.palette.map((p) => [p.hex, p.sameAsCloth, p.skipped, p.fineOnly])));
    } else {
      check("a thin white outline round the whole design is part of the picture: stitched with the disc, the page round it is not", h.objects.length === 2 && h.objects.some((ob) => h.palette[ob.pal].hex === "#ffffff") && h.palette.every((p) => !p.sameAsCloth), JSON.stringify(h.palette.map((p) => [p.hex, p.sameAsCloth, p.skipped, p.background])));
    }
  }

  // The overlap under later shapes, done the fast way, comes out the same as the slow way (every later shape in reach united, then cut).
  {
    // a mosaic of touching tiles (they share their corner points, as traced shapes do), some round, some with a hole
    const tiles = [];
    for (let gy = 0; gy < 6; gy++) for (let gx = 0; gx < 6; gx++) {
      const x = gx * 4, y = gy * 4;
      const t = [[x, y], [x + 4, y], [x + 4, y + 4], [x, y + 4]];
      tiles.push((gx + gy) % 3 === 0 ? [t, [[x + 1.2, y + 1.2], [x + 1.2, y + 2.8], [x + 2.8, y + 2.8], [x + 2.8, y + 1.2]]] : [t]);
    }
    const slow = (list, bleed) => {
      const boxes = list.map((r) => bboxOf(r));
      return list.map((own, i) => {
        const near = [];
        for (let j = i + 1; j < list.length; j++) { const a = boxes[i], b = boxes[j]; if (b[0] > a[2] + bleed || b[2] < a[0] - bleed || b[1] > a[3] + bleed || b[3] < a[1] - bleed) continue; near.push(list[j]); }
        if (!near.length) return own;
        const extra = intersectRings(offsetRings(own, bleed), near.length === 1 ? near[0] : unionShapes(near));
        return extra.length ? unionShapes([own, extra]) : own;
      });
    };
    const area = (rings) => islandsOf(rings).reduce((a, is) => a + ringArea(is.outer) - is.holes.reduce((q, h) => q + ringArea(h), 0), 0);
    const a = slow(tiles, 0.4), b = bleedUnder(tiles, 0.4);
    let worst = 0;
    for (let i = 0; i < tiles.length; i++) worst = Math.max(worst, Math.abs(area(a[i]) - area(b[i])));
    const grew = b.filter((r, i) => area(r) > area(tiles[i]) + 0.5).length;
    check("the fast overlap under later shapes has the same area as the slow one (every tile, to 0.01 mm²)", worst < 0.01 && grew > 20, `worst ${worst.toFixed(4)}, ${grew} tiles grew`);
    const last = b[b.length - 1];
    check("and the last shape, which has nothing sewn after it, is left as it is", area(last) === area(tiles[tiles.length - 1]));
  }

  // White inside a navy disc, on a pale cloth: the white is "like the cloth". A wide white area is left as bare cloth, but narrow white
  // strokes (lettering, a thin ring) are stitched in white over the navy round them: a gap that narrow cannot be kept clean in a fill.
  // (While CLOTH_SKIPS is on. With it off all of the white is stitched, and the colour of the cloth changes nothing that is stitched.)
  {
    const img = makeImage(300, 300);
    paint(img, [circle(150.2, 150.4, 130, 720)], NAVY);
    for (let i = 0; i < 5; i++) paint(img, [rect(88 + i * 30, 100, 8, 60)], WHITE); // five bars, 1.6 mm wide and 12 mm tall
    paint(img, [rect(100, 200, 100, 40)], WHITE); // a patch 20 mm wide and 8 mm tall
    const res = traceImage(img, { ...page, mmPerPx: 0.2 });
    const opts = { originX: -30, originY: -30, mmPerPx: 0.2, fabric: "#f4f1ea" };
    const made = objectsFromTrace(res, opts);
    const white = made.palette.filter((p) => p.sameAsCloth && !p.background);
    const whiteObjects = (m, idx) => m.objects.filter((o) => idx.includes(o.pal)).length;
    const idx = white.map((p) => p.index);
    if (CLOTH_SKIPS) {
      check("white like the cloth is a colour of its own, with only its fine parts stitched", white.length === 1 && white[0].fineOnly && !white[0].skipped, JSON.stringify(white));
      check(`the five narrow bars (narrower than ${CLOTH_FINE_MM} mm) are stitched, the wide patch is left as cloth`, whiteObjects(made, idx) === 5, `${whiteObjects(made, idx)} white objects`);
      check("the navy is stitched as before", made.objects.some((o) => made.palette[o.pal].hex === "#16255c" || !made.palette[o.pal].sameAsCloth));
      const all = objectsFromTrace(res, { ...opts, include: new Set(idx) });
      check("ticking the colour stitches all of it, the wide patch too", whiteObjects(all, idx) === 6 && !all.palette[idx[0]].fineOnly, `${whiteObjects(all, idx)}`);
      const none = objectsFromTrace(res, { ...opts, skip: new Set(idx) });
      check("unticking it leaves all of it out", whiteObjects(none, idx) === 0 && none.palette[idx[0]].skipped);
      // changing the cloth colour changes which parts of the white are stitched: the design is updated for that colour only
      {
        const next = objectsFromTrace(res, { ...opts, fabric: "#16255c", before: made.palette });
        const merged = mergeTraceObjects(made.objects, next.objects, { before: made.palette, after: next.palette, rank: next.rank });
        check("on a change of cloth colour the shapes that now need stitching are added (white: fine parts only, then all of it)", whiteObjects({ objects: merged }, idx) === 6, `${whiteObjects({ objects: merged }, idx)} white objects`);
        const back = objectsFromTrace(res, { ...opts, before: next.palette });
        const again = mergeTraceObjects(merged, back.objects, { before: next.palette, after: back.palette, rank: back.rank });
        check("and taken away again when the cloth goes back to pale", whiteObjects({ objects: again }, idx) === 5, `${whiteObjects({ objects: again }, idx)} white objects`);
        // The page asks the worker (digitizer/engineCore.js) for the shapes of the colours that CHANGED. The white went from "fine parts only" to all of it, which is a change although
        // it was never switched off: the worker has to send its shapes too (looking only at on and off, it sent none and the white was gone from the design after a cloth change).
        check("the white is among the colours the change of cloth changed", idx.every((i) => changedColours(next.palette, made.palette).has(i)));
        const core = await import("../../digitizer/engineCore.js");
        core.run("trace", { image: img, options: { ...page, mmPerPx: 0.2 }, keep: 1 });
        const sent = core.run("shapes", { token: 1, originX: -30, originY: -30, mmPerPx: 0.2, skip: [], include: [], fabric: "#16255c", snap: false, before: made.palette, fresh: false }).result;
        const whiteSent = sent.packed.meta.filter((o) => idx.includes(o.pal)).length;
        check("and the worker sends the shapes of the white (all six) when asked for them", whiteSent === 6, `${whiteSent} white shapes sent`);
      }
      const dark = objectsFromTrace(res, { ...opts, fabric: "#16255c" });
      check("on a navy cloth the white is stitched whole and the navy is the cloth", whiteObjects(dark, idx) === 6 && dark.palette.some((p) => p.sameAsCloth && p.skipped && p.hex !== "#ffffff"));
    } else {
      const inside = made.palette.filter((p) => p.enclosed && !p.background).map((p) => p.index);
      const whiteN = (m) => m.objects.filter((o) => inside.includes(o.pal)).length;
      check("the cloth is only how the design is shown: the five bars and the wide patch are all stitched, and nothing is 'like the cloth'", inside.length === 1 && whiteN(made) === 6 && made.palette.every((p) => !p.sameAsCloth && !p.fineOnly), JSON.stringify(made.palette.map((p) => [p.hex, p.background, p.enclosed, p.skipped])));
      check("the navy is stitched as before", made.objects.some((o) => !inside.includes(o.pal) && !made.palette[o.pal].background));
      const none = objectsFromTrace(res, { ...opts, skip: new Set(inside) });
      check("unticking the white leaves all of it out", whiteN(none) === 0 && none.palette[inside[0]].skipped);
      const dark = objectsFromTrace(res, { ...opts, fabric: "#16255c" });
      check("a navy cloth changes nothing that is stitched: the same shapes, the white whole, the navy not left out", dark.objects.length === made.objects.length && whiteN(dark) === 6 && dark.palette.every((p) => !p.sameAsCloth && (!p.skipped || p.background)));
      check("and no colour counts as changed by it (the worker has nothing to send again)", changedColours(dark.palette, made.palette).size === 0);
    }
  }
}

log("8b. fine lines and dots on top (photographs and artwork), and what the converter makes of them");
{
  // drawn in code: a smooth blue gradient with a faint dark twig across it (2 px at 0.25 mm a pixel = 0.5 mm wide)
  const disc = (img, cx, cy, r, c) => {
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const a = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)));
      if (a <= 0 || x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const o = (y * img.width + x) * 4;
      for (let k = 0; k < 3; k++) img.data[o + k] = img.data[o + k] * (1 - a) + c[k] * a;
    }
  };
  const stroke = (img, a, b, w, c) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2); for (let i = 0; i <= n; i++) disc(img, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, w / 2, c); };
  const W = 400, H = 300;
  const twig = [[40, 230], [120, 190], [200, 150], [300, 120], [360, 60]];
  const drawn = () => {
    const img = makeImage(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4, v = 90 + (y / H) * 110 + Math.sin(x * 0.02) * 8; img.data[o] = v * 0.45; img.data[o + 1] = v * 0.7; img.data[o + 2] = v; }
    for (let i = 1; i < twig.length; i++) stroke(img, twig[i - 1], twig[i], 2, (() => { const v = 90 + (twig[i][1] / H) * 110; return [v * 0.45 * 0.78, v * 0.7 * 0.78, v * 0.78]; })());
    return img;
  };
  const distToTwig = (p) => { let best = Infinity; for (let i = 1; i < twig.length; i++) { const a = twig[i - 1], b = twig[i], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))); best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)); } return best; };
  const img = drawn();
  const opt = { mode: "art", mmPerPx: 0.25, colors: 6, maxColors: 6, details: true, fineDetail: 0.75 };
  const off = traceImage(img, { ...opt, details: false });
  check("without the option there are no details in the answer", !("details" in off));
  const art = traceImage(img, opt);
  const d = art.details;
  check("artwork: the faint twig the colour layer lost is found as one line, 55 to 80 mm long", !!d && d.lines.length === 1 && d.lines[0].lengthMm > 55 && d.lines[0].lengthMm < 80, d && JSON.stringify(d.lines.map((l) => l.lengthMm)));
  check("... lying on the twig (within 0.5 mm all along, in the picture's pixels)", !!d && d.lines.length === 1 && d.lines[0].pts.every((p) => distToTwig(p) < 2), d && d.lines[0] && Math.max(...d.lines[0].pts.map(distToTwig)).toFixed(2) + " px");
  check("... one thread wide (about 0.5 mm), darker than what is round it, and it says which colour of the colour layer lies under it", !!d && d.lines.length === 1 && d.lines[0].widthMm > 0.25 && d.lines[0].widthMm < 0.9 && Number.isInteger(d.lines[0].under), d && JSON.stringify([d.lines[0].widthMm, d.lines[0].under]));
  check("the same input gives the same details", JSON.stringify(traceImage(img, opt).details.lines) === JSON.stringify(d.lines));
  const logoRes = traceImage(img, { ...opt, mode: "logo" });
  check("a logo has none (the answer says null) and its shapes are the same as without the option", logoRes.details === null && JSON.stringify(logoRes.shapes) === JSON.stringify(traceImage(img, { ...opt, mode: "logo", details: false }).shapes));
  const photo = traceImage(img, { ...opt, mode: "photo" });
  check("a photograph: the colour layer already carries that twig as a thin shape, so it is found but NOT added a second time", !!photo.details && photo.details.lines.length === 0 && photo.details.stats.droppedLines >= 1, photo.details && JSON.stringify(photo.details.stats.found) + " dropped " + photo.details.stats.droppedLines);

  // a thin frame round the picture (frame.js): painted over with the margin inside it, so it is not taken for the background (and the cloth is not made black)
  {
    const pic = (bg, fn) => { const im = makeImage(300, 300, bg); fn(im); return im; };
    const border = (im, t, c) => { for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) if (x < t || y < t || x >= im.width - t || y >= im.height - t) { const o = (y * im.width + x) * 4; im.data[o] = c[0]; im.data[o + 1] = c[1]; im.data[o + 2] = c[2]; } };
    const fopt = { mode: "art", mmPerPx: 0.3, colors: 4, maxColors: 4 };
    const framed = pic([255, 255, 255], (im) => { paint(im, [circle(150, 150, 90)], [200, 30, 40]); border(im, 2, [5, 5, 5]); });
    const fr = traceImage(framed, fopt), keep = traceImage(framed, { ...fopt, trimFrame: false });
    check("frame: a two pixel black frame round a picture is found and painted over (the answer says how thick it was)", fr.stats.frame === 2 && keep.stats.frame === 0, `frame ${fr.stats.frame} / ${keep.stats.frame}`);
    check("frame: the paper inside is then the background (the cloth is not made black) and the disc is the one shape", clothFromTrace(fr) === null && fr.shapes.length === 1 && fr.palette.some((p) => p.background && p.hex === "#ffffff"), `cloth ${clothFromTrace(fr)}, ${fr.shapes.length} shapes`);
    check("frame: with the option off the frame is the background, as it always was (the cloth would be made dark)", clothFromTrace(keep) !== null && keep.shapes.length === 2, `cloth ${clothFromTrace(keep)}`);
    const badge = pic([20, 40, 110], (im) => paint(im, [circle(150, 150, 70)], [240, 240, 240]));
    const thick = pic([255, 255, 255], (im) => { paint(im, [circle(150, 150, 60)], [200, 30, 40]); border(im, 20, [0, 0, 0]); });
    const plain = pic([255, 255, 255], (im) => paint(im, [circle(150, 150, 90)], [200, 30, 40]));
    check("frame: a design that fills its picture, a thick dark border and a picture with no frame are left alone", traceImage(badge, fopt).stats.frame === 0 && traceImage(thick, fopt).stats.frame === 0 && traceImage(plain, fopt).stats.frame === 0);
    const soft = pic([255, 255, 255], (im) => { paint(im, [circle(150, 150, 90)], [200, 30, 40]); border(im, 1, [20, 20, 20]); for (let x = 1; x < 299; x++) for (const y of [1, 298]) { const o = (y * 300 + x) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = 140; } });
    check("frame: a one pixel frame with the faint shadow JPEG leaves inside it is found too", traceImage(soft, fopt).stats.frame === 1);
    const done = removeFrame(framed);
    const at = (im, x, y) => im.data[(y * 300 + x) * 4];
    check("frame: the picture keeps its size, the frame becomes the paper's colour and the middle is not touched", !!done && done.image.width === 300 && done.image.height === 300 && at(done.image, 0, 0) === 255 && at(done.image, 299, 150) === 255 && at(done.image, 150, 150) === at(framed, 150, 150) && at(framed, 0, 0) === 5);
    check("fine details: a ridge is the halo of another only when the other is clearly stronger, and the colour layer only carries a detail of about its own colour", HALO_RATIO > 1 && CARRY_DE > 0 && CARRY_DE < 40 && OVERFETCH >= 2, `halo ${HALO_RATIO}, carry ${CARRY_DE}, over ${OVERFETCH}`);
  }

  // a grey the palette missed (quantize.js missingNeutral): the greys of an eye or a muzzle are a few per cent of a picture, k-means gives them no colour of their own,
  // and they were taken for the page's white (left unsewn) or the nearest dark
  {
    const rectFill = (im, x0, y0, w, h, f) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const c = f(x, y), o = (y * im.width + x) * 4; im.data[o] = c[0]; im.data[o + 1] = c[1]; im.data[o + 2] = c[2]; } };
    const hsl = (h, sat, l) => { const a = sat * Math.min(l, 1 - l); const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1))); }; return [Math.round(255 * f(0)), Math.round(255 * f(8)), Math.round(255 * f(4))]; };
    const hues = Array.from({ length: 14 }, (_, i) => hsl((i * 360) / 14, 0.75, i % 2 ? 0.38 : 0.52));
    // 14 colour blocks of 4 % each (more colours than the 12 asked for) and, in the 15th cell, a patch of two greys woven in 3 pixel squares, like a stitch chart
    const chart = (grey) => {
      const im = makeImage(400, 400);
      hues.forEach((c, i) => rectFill(im, (i % 4) * 100 + 10, Math.floor(i / 4) * 100 + 10, 80, 80, () => c));
      if (grey) rectFill(im, 210 + ((80 - grey) >> 1), 310 + ((80 - grey) >> 1), grey, grey, (x, y) => (((x / 3 | 0) + (y / 3 | 0)) % 2 ? [148, 148, 138] : [184, 184, 174]));
      return im;
    };
    const rgbOf = (im) => { const o = new Float32Array(im.width * im.height * 3); for (let i = 0; i < im.width * im.height; i++) { o[i * 3] = im.data[i * 4]; o[i * 3 + 1] = im.data[i * 4 + 1]; o[i * 3 + 2] = im.data[i * 4 + 2]; } return o; };
    const kmeans = (im) => { const p = buildPalette(rgbOf(im), im.width, im.height, { maxColors: 12, seed: 1, mergeDE: 8, crumbs: "strict", minFeaturePx: 4, noiseTol: 6 }); return { p, have: Array.from(p.rgb).slice(0, p.n * 3) }; };
    const withGrey = chart(44);
    const km = kmeans(withGrey);
    const got = missingNeutral(rgbOf(withGrey), 400, 400, km.have, km.p.n);
    const distTo = (rgb, c) => Math.hypot(rgb[0] - c[0], rgb[1] - c[1], rgb[2] - c[2]);
    check("neutral: k-means with 12 colours gives the 14 colour blocks the colours and the woven grey none, and the missing grey is found (its mean, 1 % of the picture)", km.p.n === 12 && !!got && distTo(got.rgb, [166, 166, 156]) < 14 && got.share > 0.006 && got.share < 0.02, got && JSON.stringify({ rgb: got.rgb.map(Math.round), share: +got.share.toFixed(4) }));
    check("neutral: nothing is missing once the grey is in the palette", missingNeutral(rgbOf(withGrey), 400, 400, [...km.have, 166, 166, 156], km.p.n + 1) === null);
    const small = chart(30), kms = kmeans(small);
    check("neutral: a patch under half a per cent of the picture is not worth a colour", missingNeutral(rgbOf(small), 400, 400, kms.have, kms.p.n) === null);
    const none = chart(0), kmn = kmeans(none);
    check("neutral: a picture with no grey has nothing missing", missingNeutral(rgbOf(none), 400, 400, kmn.have, kmn.p.n) === null);
    // the soft ramps between two colours are never a patch: a plain picture of a few colours with blurred edges
    const soft = makeImage(400, 400);
    rectFill(soft, 60, 60, 280, 280, () => [20, 20, 20]);
    for (let pass = 0; pass < 3; pass++) { const c = new Uint8ClampedArray(soft.data); for (let y = 1; y < 399; y++) for (let x = 1; x < 399; x++) for (let k = 0; k < 3; k++) { let t = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) t += soft.data[((y + dy) * 400 + x + dx) * 4 + k]; c[(y * 400 + x) * 4 + k] = t / 9; } soft.data.set(c); }
    check("neutral: the soft grey ramp round a black square on white paper (a blurred picture) is an edge, not a grey", missingNeutral(rgbOf(soft), 400, 400, [255, 255, 255, 20, 20, 20], 2) === null);
    const art = traceImage(withGrey, { mode: "art", mmPerPx: 0.25, colors: 12, maxColors: 12 });
    const sewn = art.palette.filter((p) => !p.background);
    check("neutral: artwork keeps its colours to the 12 asked for and one of them is the grey (a slot is made by asking k-means for one colour fewer)", sewn.length <= 12 && sewn.some((p) => distTo([p.r, p.g, p.b], [166, 166, 156]) < 24), `${sewn.length} colours: ` + sewn.map((p) => p.hex).join(" "));
    check("neutral: the numbers are the ones measured (22 away from every colour, half a per cent of the picture)", NEUTRAL_FAR === 22 && NEUTRAL_MIN_SHARE === 0.005);
  }

  // hairlines (hairlines.js): the lines of a pixel or two (a whisker, a hair, a twig) are taken out of the colour layer as centre lines and sewn as one line of thread each,
  // where widened they ran together into a blob and were filled
  {
    const W = 140, H = 140;
    const mkMask = () => ({ mask: new Uint8Array(W * H), lab: new Uint8Array(W * H) });
    const stroke = (m, x0, y0, x1, y1, th = 1) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2); for (let k = 0; k <= n; k++) { const x = Math.round(x0 + ((x1 - x0) * k) / n), y = Math.round(y0 + ((y1 - y0) * k) / n); for (let dy = 0; dy < th; dy++) for (let dx = 0; dx < th; dx++) m.mask[(y + dy) * W + x + dx] = 1; } };
    const opt = { maxWidthPx: 2.4, minLenPx: 13, minChainPx: 5 };
    // a fan: five one pixel lines that leave one point
    const fan = mkMask();
    const tips = [[20, 20], [45, 12], [70, 10], [95, 12], [120, 20]];
    for (const t of tips) stroke(fan, 70, 120, t[0], t[1]);
    const fr = extractHairlines(fan.mask, fan.lab, W, H, opt);
    const chains = fr.comps.flatMap((c) => c.chains);
    const distSeg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
    const worst = Math.max(...chains.flatMap((c) => c.pts.map((p) => Math.min(...tips.map((t) => distSeg([p[0] - 0.5, p[1] - 0.5], [70, 120], t))))));
    check("hairlines: a fan of five one pixel lines is one piece of five centre lines, each as long as its line (the tangle where they meet is left out)", fr.comps.length === 1 && chains.length === 5 && chains.every((c) => c.lenPx > 95 && c.lenPx < 112), `${fr.comps.length} piece(s), ${chains.length} chains of ${chains.map((c) => c.lenPx.toFixed(0)).join(" ")} px`);
    check("... they lie on the lines (within a pixel) and reach each tip", worst < 1 && tips.every((t) => chains.some((c) => c.pts.some((p) => Math.hypot(p[0] - 0.5 - t[0], p[1] - 0.5 - t[1]) < 2.5))), `worst ${worst.toFixed(2)} px`);
    const bar = mkMask(); for (let y = 20; y < 80; y++) for (let x = 20; x < 25; x++) bar.mask[y * W + x] = 1;
    const two = mkMask(); stroke(two, 30, 20, 30, 80, 2);
    const three = mkMask(); stroke(three, 30, 20, 30, 80, 3);
    const dot = mkMask(); for (let x = 20; x < 26; x++) dot.mask[50 * W + x] = 1;
    const ring = mkMask(); for (let a = 0; a < 6.3; a += 0.01) ring.mask[Math.round(70 + 30 * Math.sin(a)) * W + Math.round(70 + 30 * Math.cos(a))] = 1;
    const count = (m) => extractHairlines(m.mask, m.lab, W, H, opt).comps.length;
    const rr = extractHairlines(ring.mask, ring.lab, W, H, opt);
    check("hairlines: a line of two pixels is one, a line of three pixels, a bar of five and a piece of six pixels are not", count(two) === 1 && count(three) === 0 && count(bar) === 0 && count(dot) === 0);
    check("hairlines: a ring of one pixel is one closed line of its own length", rr.comps.length === 1 && rr.comps[0].chains.length === 1 && Math.abs(rr.comps[0].lenPx - 2 * Math.PI * 30) < 8, rr.comps[0] && rr.comps[0].lenPx.toFixed(1));

    // an artwork: three discs and a fan of five black lines of one pixel
    const pic = (th) => {
      const im = makeImage(320, 320, [246, 240, 230]);
      const px = (x, y, c) => { if (x < 0 || y < 0 || x >= 320 || y >= 320) return; const o = (y * 320 + x) * 4; im.data[o] = c[0]; im.data[o + 1] = c[1]; im.data[o + 2] = c[2]; };
      const disc = (cx, cy, r, c) => { for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (Math.hypot(x - cx, y - cy) <= r) px(x, y, c); };
      disc(90, 160, 60, [214, 110, 40]); disc(90, 250, 40, [60, 130, 70]); disc(200, 70, 36, [120, 120, 140]);
      for (const t of [[300, 120], [310, 160], [312, 200], [304, 240], [290, 290]]) { const n = Math.ceil(Math.hypot(t[0] - 160, t[1] - 170) * 2); for (let k = 0; k <= n; k++) { const x = Math.round(160 + ((t[0] - 160) * k) / n), y = Math.round(170 + ((t[1] - 170) * k) / n); for (let dy = 0; dy < th; dy++) for (let dx = 0; dx < th; dx++) px(x + dx, y + dy, [25, 25, 30]); } }
      return im;
    };
    const topt = { mode: "art", mmPerPx: 0.15, colors: 6, maxColors: 6, details: true, fineDetail: 0.75, thicken: true };
    const fine = pic(1), on = traceImage(fine, topt), off = traceImage(fine, { ...topt, hairlines: false });
    const big = (r) => r.shapes.filter((sh) => sh.area * 0.15 * 0.15 > 1).length;
    check("hairlines: in artwork the five whiskers are five lines of about their own length, in the colour they have in the picture", on.hairlines.length === 5 && on.hairlines.every((h) => h.lengthMm > 17 && h.lengthMm < 31 && Math.max(...h.rgb) < 80), JSON.stringify(on.hairlines.map((h) => [h.lengthMm, h.rgb])));
    check("... the colour layer has no strip for them: with the option off the lines were one more shape, in the way (and none comes out as a hairline)", big(on) + 1 === big(off) && off.hairlines.length === 0, `${big(on)} against ${big(off)} shapes over 1 mm2`);
    check("... a logo has none, and neither has a picture whose lines are four pixels wide", traceImage(fine, { ...topt, mode: "logo" }).hairlines.length === 0 && traceImage(pic(4), topt).hairlines.length === 0);
    const made = objectsFromTrace(on, { originX: -24, originY: -24, mmPerPx: 0.15, fabric: "#f4f1ea" });
    const lineObjs = made.objects.filter((o) => o.layer === "detail" && o.open);
    check("hairlines: the converter makes one open object of bean lines of them in the detail layer, last, in an ink thread (the picture's colours are not touched)", lineObjs.length === 1 && lineObjs[0].rings.length >= 5 && lineObjs[0].stroke.type === "bean" && made.objects.slice(0, made.objects.length - lineObjs.length).every((o) => !o.layer), lineObjs.map((o) => `${o.name} ${o.rings.length} lines`).join(", "));
    const gen = generate(engineDesign(newDesign({ name: "whiskers", hoop: { w: 100, h: 100 }, fabric: "woven", fabricColor: "#f4f1ea", objects: made.objects, settings: {} })), {});
    const near = (x, y) => { let best = Infinity; for (const st of gen.pattern.stitches) best = Math.min(best, Math.hypot(st[0] / 10 - x, st[1] / 10 - y)); return best; };
    const tipMm = [[300, 120], [310, 160], [312, 200], [304, 240], [290, 290]].map((t) => [-24 + (t[0] + 0.5) * 0.15, -24 + (t[1] + 0.5) * 0.15]);
    check("hairlines: every whisker is sewn out to its tip (a stitch within a millimetre of each)", tipMm.every((t) => near(t[0], t[1]) < 1), tipMm.map((t) => near(t[0], t[1]).toFixed(2)).join(" "));
    check("hairlines: the numbers are the ones measured (a line of at most 0.36 mm, chains of at least 0.8 mm)", HAIRLINE.maxWidthMm === 0.36 && HAIRLINE.minChainMm === 0.8 && HAIRLINE.minLenMm === 2);
  }

  // the converter: colours, threads, order, amount (a made-up answer: three threads in the colour layer, details of several colours)
  const sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
  const pal = (r, g, b, fraction) => ({ r, g, b, fraction, background: false });
  const fake = (extra = {}) => ({
    width: 400, height: 300,
    palette: [pal(20, 40, 110, 0.5), pal(200, 30, 40, 0.3), pal(60, 150, 70, 0.2)],
    shapes: [{ id: 0, color: 0, contours: [sq(0, 0, 200)], area: 40000, bbox: [0, 0, 200, 200] }, { id: 1, color: 1, contours: [sq(200, 0, 200)], area: 40000, bbox: [200, 0, 400, 200] }, { id: 2, color: 2, contours: [sq(0, 200, 400).map((p) => [p[0], p[1] * 0.5 + 100])], area: 20000, bbox: [0, 200, 400, 300] }],
    order: [0, 1, 2],
    stats: { kind: "photo" },
    details: { lines: [], spots: [], stats: { found: { lines: 0, spots: 0 } } },
    ...extra,
  });
  const line = (x, y, len, rgb, under, strength = 30) => ({ pts: [[x, y], [x + len / 2, y + 4], [x + len, y]], lengthMm: len * 0.1, widthMm: 0.45, rgb, strength, dark: true, under });
  const spot = (x, y, rgb, under) => ({ ring: [[x, y], [x + 12, y], [x + 12, y + 12], [x, y + 12]], areaMm2: 1.44, rgb, strength: 40, dark: true, centre: [x + 6, y + 6], under });
  const run = (details, o = {}) => objectsFromTrace(fake({ details: { stats: { found: { lines: details.lines.length, spots: details.spots.length } }, ...details } }), { originX: 0, originY: 0, mmPerPx: 0.25, fabric: "#f4f1ea", ...o });
  const OBJ = (r) => r.objects.filter((o) => o.layer === "detail");

  const mixed = run({
    lines: [line(20, 20, 300, [18, 36, 104], 1), line(30, 60, 300, [24, 44, 112], 1), line(40, 100, 300, [66, 156, 76], 0), line(50, 140, 300, [56, 146, 66], 0), line(60, 180, 300, [28, 50, 118], 1)],
    spots: [spot(100, 100, [10, 10, 20], 0)],
  });
  const lines = OBJ(mixed).filter((o) => o.open), dots = OBJ(mixed).filter((o) => !o.open);
  check("details: every colour is a thread the colour layer already has (no new needle), at most three threads for the lines", lines.length >= 1 && lines.length <= 3 && OBJ(mixed).every((o) => mixed.objects.some((b) => !b.layer && b.fill.color === o.fill.color)) && mixed.details.newColours === 0, JSON.stringify(lines.map((o) => o.fill.color)));
  check("details: lines are open objects with no fill and a bean stroke 0.45 mm; dots are small fills; all follow the picture and belong to no colour", lines.every((o) => o.open && o.fill.type === "none" && o.stroke.type === "bean" && o.stroke.width === 0.45 && o.source === "image" && o.pal === undefined) && dots.every((o) => !o.open && o.fill.type === "auto" && o.source === "image" && o.pal === undefined));
  check("details: sewn after every shape of the colour layer, the dots before the lines", mixed.objects.findIndex((o) => o.layer === "detail") === mixed.objects.filter((o) => !o.layer).length && OBJ(mixed).findIndex((o) => o.open) >= dots.length);
  check("details: a detail whose thread is the colour under it is left out (it would not show)", (() => { const r = run({ lines: [line(20, 20, 300, [20, 40, 110], 0), line(30, 60, 300, [200, 30, 40], 0)], spots: [] }); return r.details && r.details.left.invisible >= 1 && OBJ(r).every((o) => o.fill.color !== "#142870"); })());
  const orange = run({ lines: [line(20, 20, 300, [230, 140, 20], 0), line(30, 60, 300, [232, 138, 22], 0)], spots: [] });
  const near = (hex, r, g, b) => { const n = parseInt(hex.slice(1), 16); return Math.abs((n >> 16) - r) < 8 && Math.abs(((n >> 8) & 255) - g) < 8 && Math.abs((n & 255) - b) < 8; };
  check("details: a colour no thread is near becomes ONE new colour when the machine has needles to spare ...", orange.details.newColours === 1 && OBJ(orange).length === 1 && near(OBJ(orange)[0].fill.color, 231, 139, 21), JSON.stringify(OBJ(orange).map((o) => o.fill.color)));
  const full = run({ lines: [line(20, 20, 300, [230, 140, 20], 0), line(30, 60, 300, [232, 138, 22], 0)], spots: [] }, { maxColors: 3 });
  check("... and none when the machine is full (the detail is sewn in the nearest thread or left out)", full.details === null || full.details.newColours === 0);
  const thick = run({ lines: [line(20, 20, 300, [18, 36, 104], 1)], spots: [] }, { detailThick: true });
  check("details: thicker lines are a narrow satin column (0.7 mm)", OBJ(thick).some((o) => o.open && o.stroke.type === "satin" && o.stroke.width === 0.7));
  const many = run({ lines: Array.from({ length: 400 }, (_, i) => line(5, 4 + (i % 100) * 2, 380, [18, 36, 104], 1, 20 + (i % 7))), spots: [] });
  const cost = (r) => r.details ? r.details.stitchesEst : 0;
  // (the same details in a colour layer of 403 shapes, so the cap on pieces is 81 and the stitch budget is what holds them back: the area is the same 6,250 mm²)
  const crowdShapes = [...fake().shapes, ...Array.from({ length: 400 }, (_, i) => ({ id: 10 + i, color: 0, contours: [sq(190 + (i % 10), Math.floor(i / 10) * 2, 1)], area: 1, bbox: [0, 0, 1, 1] }))];
  const crowd = objectsFromTrace(fake({ shapes: crowdShapes, details: { stats: { found: { lines: 400, spots: 0 } }, lines: Array.from({ length: 400 }, (_, i) => line(5, 4 + (i % 100) * 2, 380, [18, 36, 104], 1, 20 + (i % 7))), spots: [] } }), { originX: 0, originY: 0, mmPerPx: 0.25, fabric: "#f4f1ea" });
  check("details: their stitches stay under 30 % of the colour layer's (about 2 stitches a mm²)", cost(crowd) > 0 && cost(crowd) <= 0.3 * 2 * 6250 + 1 && crowd.details.lines > 12 && crowd.details.lines <= 81, `${cost(crowd)} stitches, ${crowd.details.lines} lines`);
  // saved and opened again: the fine lines keep their openness and their place at the end, and sew the same
  const design = newDesign({ objects: mixed.objects });
  const again = parseDesign(serializeDesign(design));
  const g1 = generate(engineDesign(design), {}), g2 = generate(engineDesign(again), {});
  check("a saved design with fine lines opens again as it was (open lines, detail layer) and sews the same", again.objects.filter((o) => o.open).length === lines.length && again.objects.every((o, i) => o.layer === mixed.objects[i].layer) && Math.abs(g1.pattern.stitches.length - g2.pattern.stitches.length) <= 3 && g1.pattern.threads.length === g2.pattern.threads.length, `${g1.pattern.stitches.length} vs ${g2.pattern.stitches.length}`);
  const lineObj = lines[0];
  const mid = lineObj.rings[0][1], onLine = [lineObj.transform.x + mid[0], lineObj.transform.y + mid[1]];
  check("a fine line can be picked with the pointer on it, from half the usual reach (it must not steal clicks meant for the shape under it)", hitObject({ objects: [lineObj] }, onLine[0], onLine[1], 0.6) === lineObj.id && hitObject({ objects: [lineObj] }, onLine[0] + 0.5, onLine[1] + 0.5, 0.6) === null && hitObject({ objects: [lineObj] }, onLine[0] + 30, onLine[1] + 30, 0.6) === null);
  check("Break apart makes one object per line", breakApart(lineObj).length === lineObj.rings.length && breakApart(lineObj).every((o) => o.open && o.rings.length === 1 && o.layer === "detail"));
  check("details: the separate pieces (each may cost a thread cut) stay under a fifth of the colour layer's shapes, and at least 12 are allowed", many.details.lines + many.details.dots === 12 && many.details.left.budget >= 388, JSON.stringify([many.details.lines, many.details.dots, many.details.left]));
  // hairlines in the converter (the tracer's `hairlines`: thin lines taken out of the colour layer): each is sewn in a thread near its own colour that shows on what lies under it,
  // never in a far one, at most two threads of them
  {
    const hl = (rgb, under, color, len = 10, x = 20) => ({ color, under, rgb, pts: [[x, 20], [x + len * 4, 60]], lengthMm: len });
    const hair = (list) => objectsFromTrace(fake({ hairlines: list }), { originX: 0, originY: 0, mmPerPx: 0.25, fabric: "#f4f1ea" });
    const hexesOf = (made) => OBJ(made).map((o) => o.fill.color);
    const navy = "#14286e", red = "#c81e28", green = "#3c9646";
    const sameColour = hair([hl([20, 40, 110], 0, 0)]);
    check("hairlines: a hairline in the colour of what lies under it would not show, and is left out", OBJ(sameColour).length === 0, JSON.stringify(hexesOf(sameColour)));
    const onRed = hair([hl([22, 42, 112], 1, 0)]);
    check("hairlines: a dark blue line over the red shape is sewn in the navy thread, as an open line of bean stitch in the detail layer", hexesOf(onRed).length === 1 && hexesOf(onRed)[0] === navy && OBJ(onRed)[0].open && OBJ(onRed)[0].stroke.type === "bean", JSON.stringify(hexesOf(onRed)));
    const pale = hair([hl([232, 232, 238], 0, 0)]);
    check("hairlines: a pale line over a dark shape is never sewn in a dark thread because that was all the design had (no thread is near it: it is left out)", OBJ(pale).length === 0, JSON.stringify(hexesOf(pale)));
    const three = hair([hl([22, 42, 112], 1, 0, 10, 20), hl([198, 32, 42], 2, 1, 10, 80), hl([62, 148, 72], 0, 2, 10, 140)]);
    check("hairlines: three lines of three colours are sewn in at most two threads (each is a colour change)", new Set(hexesOf(three)).size <= 2 && new Set(hexesOf(three)).size >= 1, JSON.stringify(hexesOf(three)));
    const none = hair([]);
    check("hairlines: none, and none is the answer of a logo: no object and no change to the colour layer", OBJ(none).length === 0 && none.objects.length === run({ lines: [], spots: [] }).objects.length);
  }

  const alone = run({ lines: [], spots: [] });
  check("no details found: the same objects as before and no summary", alone.objects.every((o) => !o.layer) && alone.details === null);
}

log("N. a portrait: light hair against a light wall, and a person cut out of the wall (regions)");
{
  // wall, hair (near the wall in colour, near the cream cloth too), a face, a jacket: what a studio portrait does to the logo-era rules
  const W = 360, H = 280;
  const img = makeImage(W, H, [200, 205, 210]);
  paint(img, [circle(180, 110, 70)], [222, 224, 228]);
  paint(img, [circle(180, 140, 50)], [225, 170, 150]);
  paint(img, [rect(110, 200, 140, 80)], [30, 40, 90]);
  addNoise(img, 1.5, 0, 7);
  const insideAny = (res, pt, pred = () => true) => res.shapes.some((s) => pred(res.palette[s.color]) && insideShape(pt, s));
  const hairPt = [180, 55], wallPt = [20, 20];
  const plain = traceImage(img, { mode: "photo", mmPerPx: 0.25 });
  check("without a map: the hair is not swallowed by the wall (a colour near the backdrop's that is not on the picture's edge)", insideAny(plain, hairPt, (p) => !p.background));
  const cream = objectsFromTrace(plain, { originX: 0, originY: 0, mmPerPx: 0.25, fabric: "#f4f1ea" });
  check("on the default cream cloth nothing of a photograph is left bare as 'like the cloth' (the white of hair stays)", cream.palette.every((p) => !p.sameAsCloth), JSON.stringify(cream.palette.map((p) => [p.hex, p.sameAsCloth, p.background])));
  const sameHair = objectsFromTrace(plain, { originX: 0, originY: 0, mmPerPx: 0.25, fabric: "#e1e1e1" });
  if (CLOTH_SKIPS) check("on a cloth that means something (here exactly the hair's colour) a photograph colour that is the cloth is left to it", sameHair.palette.some((p) => p.sameAsCloth && !p.background));
  else check("the cloth is only how the design is shown: even a cloth exactly the hair's colour leaves nothing of the photograph out", sameHair.palette.every((p) => !p.sameAsCloth) && sameHair.objects.length === cream.objects.length, `${sameHair.objects.length} objects against ${cream.objects.length}`);
  const wallCloth = objectsFromTrace(plain, { originX: 0, originY: 0, mmPerPx: 0.25, fabric: "#c8cdd2" });
  check("... but the hair 8 to 9 steps from a wall-coloured cloth is not taken for the cloth", wallCloth.palette.every((p) => !(p.sameAsCloth && p.r > 200)), JSON.stringify(wallCloth.palette.map((p) => [p.hex, p.sameAsCloth])));
  if (CLOTH_SKIPS) {
    check("cloth match by kind: logo and artwork 14; photograph 0 on the default cream, 7 on any other cloth", clothMatch("logo", "#ffffff") === CLOTH_MATCH && clothMatch("art", "#f4f1ea") === CLOTH_MATCH && clothMatch("photo", "#F4F1EA") === 0 && clothMatch("photo", "#202020") === CLOTH_MATCH_PHOTO && CLOTH_MATCH_PHOTO < CLOTH_MATCH);
  } else {
    check("cloth match by kind: 0 whatever the kind and the cloth while CLOTH_SKIPS is off (the limits, 14 and 7, are kept for when it is on)", [["logo", "#ffffff"], ["art", "#f4f1ea"], ["photo", "#F4F1EA"], ["photo", "#202020"]].every(([kind, f]) => clothMatch(kind, f) === 0) && CLOTH_MATCH_PHOTO < CLOTH_MATCH);
  }
  const wall = { stats: { kind: "photo" }, palette: [{ background: true, r: 150, g: 160, b: 168 }] };
  check("a plain backdrop darker than L 75 sets the cloth, in a photograph as in a logo", clothFromTrace(wall) !== null && clothFromTrace({ stats: { kind: "logo" }, palette: wall.palette }) !== null);

  // the region map: 0 wall, 1 hair, 3 face skin, 4 clothes
  const cls = new Uint8Array(W * H);
  const put = (v, f) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f(x + 0.5, y + 0.5)) cls[y * W + x] = v; };
  put(REGION.HAIR, (x, y) => (x - 180) ** 2 + (y - 110) ** 2 <= 70 * 70);
  put(REGION.FACE_SKIN, (x, y) => (x - 180) ** 2 + (y - 140) ** 2 <= 50 * 50);
  put(REGION.CLOTHES, (x, y) => x >= 110 && x < 250 && y >= 200);
  const regions = { width: W, height: H, data: cls };
  const half = resampleClasses(regions, W / 2, H / 2);
  check("a region map is read at the nearest pixel on any grid", half.length === (W / 2) * (H / 2) && half[(140 >> 1) * (W / 2) + (180 >> 1)] === REGION.FACE_SKIN && half[0] === REGION.BACKGROUND);
  const cut = cutOutPerson(img, regions);
  check("the cut-out makes the background see-through and keeps the person's pixels", cut && cut.image.data[(20 * W + 20) * 4 + 3] === 0 && cut.image.data[(110 * W + 180) * 4 + 3] === 255 && cut.share > 0.2 && cut.share < 0.5, cut ? `person ${(cut.share * 100).toFixed(0)} %` : "none");
  check("a map with almost no person in it cuts nothing out", cutOutPerson(img, { width: W, height: H, data: new Uint8Array(W * H) }) === null);
  const imp = importanceMap(cls);
  check("importance: the face pulls harder than the clothes, the background not at all", Math.abs(imp[140 * W + 180] - DEFAULT_REGION_WEIGHTS[REGION.FACE_SKIN]) < 1e-5 && Math.abs(imp[250 * W + 180] - DEFAULT_REGION_WEIGHTS[REGION.CLOTHES]) < 1e-5 && imp[0] === 0);
  const withMap = traceImage(img, { mode: "photo", mmPerPx: 0.25, regions });
  check("with a map the wall is left out: no shape on it, and the picture says how much of it is a person", !insideAny(withMap, wallPt) && withMap.stats.person > 0.2, `person ${withMap.stats.person}`);
  check("with a map the hair and the face are sewn, in their own colours", insideAny(withMap, hairPt, (p) => !p.background && p.r > 200) && insideAny(withMap, [180, 150], (p) => !p.background && p.r > p.b + 40));
  check("the outer background of a cut-out picture is the see-through entry, so the cloth is not taken from it", clothFromTrace(withMap) === null);
  // the palette by region: a many-toned face earns more colours than a plain jacket, and every region keeps to its own
  {
    const rgb = new Uint8ClampedArray(W * H * 3);
    for (let i = 0; i < W * H; i++) { rgb[i * 3] = img.data[i * 4]; rgb[i * 3 + 1] = img.data[i * 4 + 1]; rgb[i * 3 + 2] = img.data[i * 4 + 2]; }
    // give the face four tones (stripes) so it has something to earn colours with
    for (let y = 100; y < 190; y++) for (let x = 130; x < 230; x++) if (cls[y * W + x] === REGION.FACE_SKIN) { const k = Math.floor((x - 130) / 25); const v = [[225, 170, 150], [200, 140, 120], [170, 110, 90], [235, 195, 175]][k]; const o = (y * W + x) * 3; rgb[o] = v[0]; rgb[o + 1] = v[1]; rgb[o + 2] = v[2]; }
    const rp = buildRegionalPalette(rgb, W, H, cls, { maxColors: 9, seed: 1, mergeDE: 6, crumbs: "strict", noiseTol: 6, weights: DEFAULT_REGION_WEIGHTS });
    const askedFor = (c) => (rp.alloc.find((a) => a[0] === c) || [0, 0])[1];
    check("regional palette: one palette for the whole person, within the colours asked for", !!rp && rp.n >= 3 && rp.n <= 9, rp ? `${rp.n} colours, asked for ${JSON.stringify(rp.alloc)}` : "none");
    check("regional palette: the many-toned face is given more colours than the plain jacket", askedFor(REGION.FACE_SKIN) > askedFor(REGION.CLOTHES), JSON.stringify(rp.alloc));
    const palLab = rp.lab;
    const labels = classifyByRegion(rgb, W * H, W, H, palLab, rp.n, cls, rp, 2);
    let leaks = 0, n = 0;
    for (let i = 0; i < W * H; i++) {
      if (cls[i] !== REGION.CLOTHES) continue;
      const y = (i / W) | 0, x = i % W;
      if (y < 210 || x < 120 || x > 240) continue; // deep inside the jacket, away from any other region
      n++;
      if (!(rp.classMask[labels[i]] & (1 << REGION.CLOTHES))) leaks++;
    }
    check("regional palette: a pixel deep inside a region takes only colours that region owns", n > 1000 && leaks === 0, `${leaks} of ${n} pixels took another region's colour`);
  }
  // a SMALL many-toned face next to big, many-toned regions: counting error in pixels gave the suit and the helmet the colours and the face ONE (a flat patch with no eyes)
  {
    const W2 = 240, H2 = 240;
    const rgb2 = new Uint8ClampedArray(W2 * H2 * 3), cls2 = new Uint8Array(W2 * H2);
    const set = (x, y, c, v) => { const i = y * W2 + x; cls2[i] = c; rgb2[i * 3] = v[0]; rgb2[i * 3 + 1] = v[1]; rgb2[i * 3 + 2] = v[2]; };
    const suit = [[240, 240, 242], [205, 210, 220], [165, 172, 192], [115, 124, 152], [62, 72, 110]];
    const helmet = [[150, 60, 30], [110, 40, 20], [70, 25, 15], [200, 120, 70]];
    const hair = [[40, 30, 25], [75, 55, 40], [110, 85, 60]];
    const skin = [[225, 170, 150], [200, 140, 120], [170, 110, 90], [235, 195, 175]];
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
      if (y >= 110 && x < 120) set(x, y, REGION.CLOTHES, suit[Math.floor(x / 24)]); // a big suit, five tones
      else if (y >= 110) set(x, y, REGION.OTHER, helmet[Math.floor((x - 120) / 30)]); // a big helmet, four tones
      else if (y < 40 && x > 70 && x < 170) set(x, y, REGION.HAIR, hair[Math.floor((x - 70) / 34) % 3]);
      else if ((x - 120) ** 2 + (y - 75) ** 2 <= 24 * 24) set(x, y, REGION.FACE_SKIN, skin[Math.floor((x - 96) / 12) % 4]); // a small face (area about 1800 px), four tones
    }
    const base = { maxColors: 10, seed: 1, mergeDE: 6, crumbs: "strict", noiseTol: 6, weights: DEFAULT_REGION_WEIGHTS };
    const asked = (rp, c) => (rp.alloc.find((a) => a[0] === c) || [0, 0])[1];
    const oldRule = buildRegionalPalette(rgb2, W2, H2, cls2, { ...base, areaPower: 1, minColors: {} });
    const newRule = buildRegionalPalette(rgb2, W2, H2, cls2, base);
    check("(control) counting error by the pixel starves a small face next to big many-toned regions", !!oldRule && asked(oldRule, REGION.FACE_SKIN) <= 2, JSON.stringify(oldRule && oldRule.alloc));
    check("the face is given colours before the shares are made: at least three, as far as it has tones", !!newRule && asked(newRule, REGION.FACE_SKIN) >= 3 && asked(newRule, REGION.FACE_SKIN) > asked(oldRule, REGION.FACE_SKIN), JSON.stringify(newRule && newRule.alloc));
    check("... and the palette never holds more colours than were asked for", newRule.n <= base.maxColors, `${newRule.n} colours`);
    const small = buildRegionalPalette(rgb2, W2, H2, cls2, { ...base, maxColors: 5 });
    check("a small palette is the person's own choice: no minimums are made out of it", asked(small, REGION.FACE_SKIN) <= 2 || small.n <= 5, JSON.stringify(small.alloc));
  }
  // the eyes and lips (classes 6 and 7, painted by the face finder) have colours of their own from a few dozen pixels, and the palette still keeps to the colours asked for
  {
    const W2 = 200, H2 = 200;
    const rgb2 = new Uint8ClampedArray(W2 * H2 * 3), cls2 = new Uint8Array(W2 * H2);
    const set = (x, y, c, v) => { const i = y * W2 + x; cls2[i] = c; rgb2[i * 3] = v[0]; rgb2[i * 3 + 1] = v[1]; rgb2[i * 3 + 2] = v[2]; };
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
      if (y >= 120) set(x, y, REGION.CLOTHES, [[40, 50, 90], [60, 75, 130]][x < 100 ? 0 : 1]);
      else if ((x - 100) ** 2 + (y - 70) ** 2 <= 45 * 45) {
        const eye = (x - 82) ** 2 + (y - 62) ** 2 <= 7 * 7 || (x - 118) ** 2 + (y - 62) ** 2 <= 7 * 7;
        const lips = ((x - 100) / 15) ** 2 + ((y - 92) / 5) ** 2 <= 1;
        if (eye) set(x, y, REGION.FEATURES, [50, 32, 22]);
        else if (lips) set(x, y, REGION.LIPS, [190, 60, 72]);
        else set(x, y, REGION.FACE_SKIN, [[225, 170, 150], [205, 150, 130], [235, 190, 170]][Math.floor((x - 55) / 30) % 3]);
      }
    }
    const rp = buildRegionalPalette(rgb2, W2, H2, cls2, { maxColors: 9, seed: 1, mergeDE: 6, crumbs: "strict", noiseTol: 6, weights: DEFAULT_REGION_WEIGHTS });
    const has = (c, test) => { for (let k = 0; k < rp.n; k++) if ((rp.classMask[k] & (1 << c)) && test(rp.rgb[k * 3], rp.rgb[k * 3 + 1], rp.rgb[k * 3 + 2])) return true; return false; };
    check("the eyes (about 150 pixels each) and the lips are regions of their own", rp.live.includes(REGION.FEATURES) && rp.live.includes(REGION.LIPS), JSON.stringify(rp.live));
    check("the eyes get their dark thread and the lips their red", has(REGION.FEATURES, (r, g, b) => r < 90 && g < 70 && b < 60) && has(REGION.LIPS, (r, g, b) => r > 150 && r > g + 80), JSON.stringify(Array.from(rp.rgb).map(Math.round)));
    check("with the eyes and lips added the palette is still within the colours asked for", rp.n <= 9, `${rp.n} colours`);
    check("the weights cover all ten classes (the eyes and the lips are the most read)", DEFAULT_REGION_WEIGHTS.length === REGION_COUNT && REGION_COUNT === 10 && DEFAULT_REGION_WEIGHTS[REGION.FEATURES] > DEFAULT_REGION_WEIGHTS[REGION.FACE_SKIN] && DEFAULT_REGION_WEIGHTS[REGION.LIPS] > DEFAULT_REGION_WEIGHTS[REGION.CLOTHES]);
  }
  // The white of the eye (class 8) and the open mouth (class 9) are ZONES inside the eyes (6) and the lips (7): no palette of their own, they only say where a white that was
  // measured on the picture (`anchors`) may be used. Without an anchor they change nothing; with one the white is a thread of the palette, kept exactly as measured.
  {
    const W2 = 200, H2 = 200;
    const rgb2 = new Uint8ClampedArray(W2 * H2 * 3), cls2 = new Uint8Array(W2 * H2);
    const set = (x, y, c, v) => { const i = y * W2 + x; cls2[i] = c; rgb2[i * 3] = v[0]; rgb2[i * 3 + 1] = v[1]; rgb2[i * 3 + 2] = v[2]; };
    const WHITE_EYE = [236, 233, 229], TEETH = [240, 236, 230], SHINE = [246, 242, 238];
    // (the whites are drawn as two close colours side by side: not a flat patch, so the palette finds no colour of its own in them, as in a real picture where a white is a few blurred pixels)
    const speckle = (x, y, a) => ((x + y) % 2 ? a : a.map((v) => v - 22));
    const draw = (zones) => {
      for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
        if (y >= 130) { set(x, y, REGION.CLOTHES, [[40, 50, 90], [60, 75, 130]][x < 100 ? 0 : 1]); continue; }
        if ((x - 100) ** 2 + (y - 70) ** 2 > 50 * 50) continue;
        set(x, y, REGION.FACE_SKIN, [[225, 170, 150], [205, 150, 130], [235, 190, 170]][Math.floor((x - 50) / 33) % 3]);
        for (const ex of [78, 122]) {
          const d = Math.hypot(x - ex, y - 58);
          if (d <= 5) set(x, y, REGION.FEATURES, [50, 32, 22]); // the iris
          else if (d <= 10) set(x, y, zones ? REGION.EYE_WHITE : REGION.FEATURES, speckle(x, y, WHITE_EYE)); // the white round it
          else if (d <= 12) set(x, y, REGION.FEATURES, [95, 65, 50]); // the lid
        }
        const m = ((x - 100) / 22) ** 2 + ((y - 98) / 11) ** 2, o = ((x - 100) / 12) ** 2 + ((y - 98) / 5) ** 2;
        if (m <= 1) {
          if (o <= 1) set(x, y, zones ? REGION.MOUTH : REGION.LIPS, y < 98 ? speckle(x, y, TEETH) : [60, 25, 30]); // an open mouth: teeth above, the dark behind them below
          else set(x, y, REGION.LIPS, [190, 60, 72]);
        }
        if (Math.abs(x - 82) <= 1 && Math.abs(y - 98) <= 1) set(x, y, REGION.LIPS, SHINE); // a shine on the lip, as white as the teeth but not in the mouth
        if (y >= 40 && y <= 44 && x >= 60 && x <= 96) set(x, y, REGION.FEATURES, Math.abs(x - 80) <= 1 && y === 42 ? SHINE : [95, 65, 50]); // a brow, with a shine on it
      }
    };
    const base = { maxColors: 10, seed: 1, mergeDE: 6, crumbs: "strict", noiseTol: 6, weights: DEFAULT_REGION_WEIGHTS };
    draw(true);
    const zoned = { rgb: rgb2.slice(), cls: cls2.slice() };
    draw(false);
    const folded = { rgb: rgb2.slice(), cls: cls2.slice() };
    const plainZ = buildRegionalPalette(zoned.rgb, W2, H2, zoned.cls, base), plainF = buildRegionalPalette(folded.rgb, W2, H2, folded.cls, base);
    check("zones without a measured white change nothing: the palette is the one the eyes and lips alone give", !!plainZ && plainZ.n === plainF.n && Array.from(plainZ.rgb).every((v, k) => Math.abs(v - plainF.rgb[k]) < 1e-9) && !plainZ.live.includes(REGION.EYE_WHITE) && !plainZ.live.includes(REGION.MOUTH), JSON.stringify([plainZ.n, plainF.n, plainZ.live]));
    const lab0 = classifyByRegion(zoned.rgb, W2 * H2, W2, H2, plainZ.lab, plainZ.n, zoned.cls, plainZ, 2);
    const lab1 = classifyByRegion(folded.rgb, W2 * H2, W2, H2, plainF.lab, plainF.n, folded.cls, plainF, 2);
    check("... and neither do they in the labelling of the pixels", lab0.every((v, i) => v === lab1[i]));
    const white = { rgb: [250, 246, 240], classes: [REGION.EYE_WHITE] }; // (not the colour of the white in the picture: it must be kept as given)
    const one = buildRegionalPalette(zoned.rgb, W2, H2, zoned.cls, { ...base, anchors: [white] });
    const entryOf = (rp, rgb) => { for (let k = 0; k < rp.n; k++) if (Math.abs(rp.rgb[k * 3] - rgb[0]) < 1e-6 && Math.abs(rp.rgb[k * 3 + 1] - rgb[1]) < 1e-6 && Math.abs(rp.rgb[k * 3 + 2] - rgb[2]) < 1e-6) return k; return -1; };
    const ka = entryOf(one, white.rgb);
    check("a measured white is a colour of the palette, exactly as measured, for the zone it belongs to", ka >= 0 && one.anchor[ka] === 1 && (one.classMask[ka] & (1 << REGION.EYE_WHITE)) !== 0 && one.live.includes(REGION.EYE_WHITE) && one.anchored === 1, JSON.stringify([ka, one.anchored, one.live]));
    check("... and still within the colours asked for", one.n <= base.maxColors && plainF.n <= base.maxColors, `${one.n} colours`);
    const mouthAnchor = { rgb: TEETH.slice(), classes: [REGION.MOUTH] };
    const both = buildRegionalPalette(zoned.rgb, W2, H2, zoned.cls, { ...base, anchors: [{ rgb: WHITE_EYE.slice(), classes: [REGION.EYE_WHITE] }, mouthAnchor] });
    check("two whites that are alike are one thread (it serves both zones), and the palette stays within its colours", both.n <= base.maxColors && both.anchored === 2 && Array.from({ length: both.n }, (_, k) => k).some((k) => (both.classMask[k] & (1 << REGION.EYE_WHITE)) && (both.classMask[k] & (1 << REGION.MOUTH))), JSON.stringify([both.n, both.anchored]));
    // where the white is used: the labelling with a palette made by hand (skin, two eye colours, the lips' red and the dark of the mouth, and the white of the eye and the teeth)
    {
      const hand = [[225, 170, 150], [50, 32, 22], [95, 65, 50], [190, 60, 72], [60, 25, 30], [240, 236, 230]];
      const labH = new Float64Array(hand.length * 3);
      hand.forEach((c, k) => rgbToLab(c[0], c[1], c[2], labH, k * 3));
      const palH = { n: 6, live: [3, 6, 7, 8, 9], classMask: Uint16Array.from([1 << 3, 1 << 6, 1 << 6, 1 << 7, 1 << 7, (1 << 8) | (1 << 9)]) };
      const labels = classifyByRegion(zoned.rgb, W2 * H2, W2, H2, labH, 6, zoned.cls, palH, 2);
      let ring = 0, ringWhite = 0;
      for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
        const d = Math.min(Math.hypot(x - 78, y - 58), Math.hypot(x - 122, y - 58));
        if (zoned.cls[y * W2 + x] === REGION.EYE_WHITE && d > 6.5 && d < 8.5) { ring++; if (labels[y * W2 + x] === 5) ringWhite++; }
      }
      check("the white takes the white of the eye (the middle of the ring), the teeth and nothing else", ring > 100 && ringWhite === ring && labels[93 * W2 + 100] === 5 && labels[96 * W2 + 96] === 5, `${ringWhite} of ${ring} in the ring`);
      check("the dark behind the teeth keeps its own dark", labels[101 * W2 + 100] === 4 && labels[100 * W2 + 96] === 4, `colours ${labels[101 * W2 + 100]} and ${labels[100 * W2 + 96]}`);
      check("a shine on the lip, as white as the teeth, is not sewn in the white: it is not in the mouth", labels[98 * W2 + 82] !== 5 && labels[97 * W2 + 83] !== 5, `colour ${labels[98 * W2 + 82]}`);
      check("nor is a shine on the brow, which is in the eyes' class but not in the white of the eye", labels[42 * W2 + 80] !== 5 && labels[42 * W2 + 79] !== 5 && labels[42 * W2 + 81] !== 5, `colour ${labels[42 * W2 + 80]}`);
      const noWhite = classifyByRegion(zoned.rgb, W2 * H2, W2, H2, labH, 6, zoned.cls, { ...palH, live: [3, 6, 7], classMask: Uint16Array.from([1 << 3, 1 << 6, 1 << 6, 1 << 7, 1 << 7, 0]) }, 2);
      let any = 0;
      for (let i = 0; i < W2 * H2; i++) if (noWhite[i] === 5) any++;
      check("a zone with no white measured for it is read as the eyes and the lips it lies in", any === 0 && noWhite[58 * W2 + 78 + 8] !== 5);
    }
    const tiny = buildRegionalPalette(zoned.rgb, W2, H2, zoned.cls, { ...base, anchors: [{ rgb: [250, 246, 240], classes: [REGION.MOUTH] }] });
    check("an anchor for a zone with no pixels to speak of is left out", (() => { const none = new Uint8Array(W2 * H2).map((_, i) => (zoned.cls[i] === REGION.MOUTH || zoned.cls[i] === REGION.EYE_WHITE ? REGION.FACE_SKIN : zoned.cls[i])); const r = buildRegionalPalette(zoned.rgb, W2, H2, none, { ...base, anchors: [white] }); return r.anchored === 0 && !r.live.includes(REGION.EYE_WHITE); })() && tiny.anchored === 1, "");
    check("damaged anchors are ignored (no colour, no classes, classes that do not exist)", (() => { const r = buildRegionalPalette(zoned.rgb, W2, H2, zoned.cls, { ...base, anchors: [null, {}, { rgb: [1, 2], classes: [8] }, { rgb: [1, NaN, 3], classes: [8] }, { rgb: [250, 246, 240], classes: [] }, { rgb: [250, 246, 240], classes: [99] }] }); return r.anchored === 0 && r.n === plainZ.n; })());
    // ... and through the tracer: the option is checked, the colour is kept as measured, and a picture without anchors is traced as before
    check("regionAnchors is checked: at most four, each with a colour and real classes", (() => { const o = normalizeOptions({ regionAnchors: [{ rgb: [1, 2, 3], classes: [8] }, { rgb: [1, 2], classes: [8] }, { rgb: [9, 9, 9], classes: [99] }, { rgb: [300, -5, 7.4], classes: [9, 99] }, null, { rgb: [5, 5, 5], classes: [6] }, { rgb: [6, 6, 6], classes: [6] }, { rgb: [7, 7, 7], classes: [6] }] }).regionAnchors; return !!o && o.length === 4 && o[1].rgb.join() === "255,0,7" && o[1].classes.join() === "9"; })() && normalizeOptions({}).regionAnchors === null && normalizeOptions({ regionAnchors: [] }).regionAnchors === null);
  }
  const auto = traceImage(img, { mode: "auto", mmPerPx: 0.25, regions });
  check("a picture with a person cut out is traced as a photograph when the kind is left to the tracer", auto.stats.kind === "photo");
}

log("10. the colours of a picture do not change with the size it is sewn at");
{
  // A flat-colour cartoon with a smooth shade of tan across its face: a continuum of colours, so where k-means cuts it depends on the pixels it is given. Traced
  // on the copy enlarged to about 0.2 mm a pixel (a picture's pixels bigger than 0.4 mm once stitched) the cuts moved with every size, and two colours near the
  // merge distance were merged at one size and kept apart at the next (the real sun picture: 5 colours at 238.6 mm, 6 at 239.0, 8 at 0.55 mm a pixel).
  const shaded = (seed) => {
    const W = 300;
    let s = seed >>> 0;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    const img = makeImage(W, W);
    const put = (x, y, c, a = 1) => { const o = (y * W + x) * 4; for (let k = 0; k < 3; k++) img.data[o + k] = img.data[o + k] * (1 - a) + c[k] * a; };
    const fill = (cover, c) => { for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const a = cover(x + 0.5, y + 0.5); if (a > 0) put(x, y, c, Math.min(1, a)); } };
    const edge = (d) => Math.max(0, Math.min(1, 0.5 - d)); // one pixel of anti-aliasing
    const cx = W / 2, cy = W / 2;
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + 0.2; fill((x, y) => edge(Math.hypot(x - (cx + Math.cos(a) * 0.34 * W), y - (cy + Math.sin(a) * 0.34 * W)) - 0.1 * W), [247, 188, 71]); }
    fill((x, y) => edge(Math.hypot(x - cx, y - cy) - 0.3 * W), [241, 212, 67]);
    const g1 = [229, 194, 101], g0 = Math.round(150 + (seed % 13) * 6); // a gradient from one tan to a darker one, the darker end different for each picture
    const inBand = (x, y) => x > cx - 0.28 * W && x < cx + 0.28 * W && y > cy + 0.02 * W && y < cy + 0.2 * W;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (inBand(x, y)) { const t = (x - (cx - 0.28 * W)) / (0.56 * W); put(x, y, [g1[0] + (g0 - g1[0]) * t, g1[1] + (g0 - 40 - g1[1]) * t, g1[2] + (96 - g1[2]) * t]); }
    const tans = [[229, 194, 101], [210, 179, 111], [200, 170, 113]];
    for (let i = 0; i < 70; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 0.27 * W;
      const bx = cx + Math.cos(a) * r, by = cy + Math.sin(a) * r, br = (0.012 + rnd() * 0.03) * W, c = tans[Math.floor(rnd() * 3)];
      fill((x, y) => edge(Math.hypot((x - bx) / 1.4, y - by) - br), c);
    }
    fill((x, y) => edge(Math.abs(Math.hypot(x - cx, y - cy) - 0.3 * W) - 2.2), [25, 15, 9]);
    fill((x, y) => edge(Math.hypot((x - cx) / 1.6, y - cy * 1.2) - 0.07 * W), [210, 86, 87]);
    return img;
  };
  // the options the Digitizer page gives the tracer at its default detail
  const page = { colors: "auto", maxColors: 12, background: "auto", mode: "auto", thicken: true, minFeatureMm: 0.55, minAreaMm2: 0.775, simplifyMm: 0.0425 };
  for (const seed of [1, 15]) {
    const img = shaded(seed);
    const sizes = [0.39, 0.41, 0.45, 0.49, 0.53, 0.57, 0.61]; // 0.39 is traced on the picture itself, the others on an enlarged copy of it
    const counts = sizes.map((mm) => nonBg(traceImage(img, { ...page, mmPerPx: mm })).length);
    check(`shaded cartoon ${seed}: the same colours at 0.39 mm a pixel (not enlarged) and at six enlarged sizes`, new Set(counts).size === 1, `${counts.join(" ")} colours at ${sizes.join(" ")}`);
  }
  // the pictures that are not enlarged (up to 0.4 mm a pixel) are traced as they always were
  const a = traceImage(shaded(1), { ...page, mmPerPx: 0.3 }), b = traceImage(shaded(1), { ...page, mmPerPx: 0.3 });
  check("a picture that is not enlarged traces the same twice (nothing random, nothing kept between runs)", JSON.stringify(a.palette) === JSON.stringify(b.palette) && a.shapes.length === b.shapes.length);
}

log("11. lettering: runs of letter-shaped pieces are found, and patterns, blobs and clouds are not");
{
  const mm = 0.1; // 10 pixels to the millimetre: the letters below are 5 mm tall with strokes of 1 mm
  const S = 50, T = 10;
  const shapeOf = (id, color, rings) => {
    const outer = rings[0];
    let a = Math.abs(area(outer));
    for (const h of rings.slice(1)) a -= Math.abs(area(h));
    const xs = outer.map((p) => p[0]), ys = outer.map((p) => p[1]);
    return { id, color, contours: rings, area: a, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  };
  const E = (x, y) => [[[x, y], [x + 32, y], [x + 32, y + T], [x + T, y + T], [x + T, y + 20], [x + 28, y + 20], [x + 28, y + 30], [x + T, y + 30], [x + T, y + S - T], [x + 32, y + S - T], [x + 32, y + S], [x, y + S]]];
  const L = (x, y) => [[[x, y], [x + T, y], [x + T, y + S - T], [x + 30, y + S - T], [x + 30, y + S], [x, y + S]]];
  const Tt = (x, y) => [[[x, y], [x + 36, y], [x + 36, y + T], [x + 23, y + T], [x + 23, y + S], [x + 13, y + S], [x + 13, y + T], [x, y + T]]];
  const H = (x, y) => [[[x, y], [x + T, y], [x + T, y + 20], [x + 26, y + 20], [x + 26, y], [x + 36, y], [x + 36, y + S], [x + 26, y + S], [x + 26, y + 30], [x + T, y + 30], [x + T, y + S], [x, y + S]]];
  const I = (x, y) => [rect(x, y, T, S)];
  const O = (x, y) => [circle(x + 22, y + 25, 25, 48), circle(x + 22, y + 25, 15, 48).reverse()];
  const A_ = (x, y) => [[[x + 17, y], [x + 27, y], [x + 44, y + S], [x + 34, y + S], [x + 30, y + 38], [x + 14, y + 38], [x + 10, y + S], [x, y + S]], [[x + 17, y + 29], [x + 27, y + 29], [x + 22, y + 11]].reverse()];
  const LETTERS = [E, L, Tt, H, I, O, A_];
  /** a row of letters, `gap` pixels apart, starting at (x, y); `from` is the index into LETTERS to begin at */
  const row = (x, y, n, { gap = 12, color = 0, id0 = 0, from = 0 } = {}) => {
    const out = [];
    let cx = x;
    for (let i = 0; i < n; i++) {
      const f = LETTERS[(from + i) % LETTERS.length];
      const rings = f(cx, y);
      out.push(shapeOf(id0 + i, typeof color === "function" ? color(i) : color, rings));
      cx += Math.max(...rings[0].map((p) => p[0])) - cx + gap;
    }
    return out;
  };
  const find = (shapes, o) => findLettering(shapes, { mmPerPx: mm, options: o });
  const word = row(100, 200, 6);
  const found = find(word);
  check("six different block letters in a row are one block of lettering", found.length === 1 && found[0].shapes.length === 6 && found[0].lines === 1, `${found.length} block(s), ${found[0] && found[0].shapes.length} shapes`);
  check("its letter height (5 mm) and its stroke (about a millimetre) are measured", !!found[0] && Math.abs(found[0].capMm - 5) < 0.3 && found[0].strokeMm > 0.7 && found[0].strokeMm < 1.3, found[0] && `${found[0].capMm.toFixed(2)} mm tall, stroke ${found[0].strokeMm.toFixed(2)} mm`);
  const sum = summariseLettering(found);
  check("summariseLettering says how many letters in how many blocks and how small they are", !!sum && sum.blocks === 1 && sum.letters === 6 && Math.abs(sum.capMm - 5) < 0.3 && summariseLettering([]) === null);
  check("letters of two colours alternating are not a run (three of each: under the four a line needs)", find(row(100, 200, 6, { color: (i) => i % 2 })).length === 0);
  const bars = Array.from({ length: 8 }, (_, i) => shapeOf(i, 0, [rect(100 + i * 22, 200, T, S)]));
  check("a row of eight identical bars is a pattern, not text (bar code, fence, stripes)", find(bars).length === 0);
  const discs = Array.from({ length: 8 }, (_, i) => shapeOf(i, 0, [circle(120 + i * 60, 220, 20, 48)]));
  check("a row of discs is not text: a blob is not a stroke", find(discs).length === 0);
  const stars = Array.from({ length: 7 }, (_, i) => { const cx = 120 + i * 70, cy = 220; return shapeOf(i, 0, [Array.from({ length: 10 }, (_, k) => { const a = -Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 11 : 26; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; })]); });
  check("a row of stars (the same piece seven times) is a pattern, not text", find(stars).length === 0);
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const cloud = Array.from({ length: 7 }, (_, i) => shapeOf(i, 0, LETTERS[i % LETTERS.length](200 + rnd() * 1500, 200 + rnd() * 1500)));
  check("the same letters thrown about the page, far apart, are not a run", find(cloud).length === 0);
  const two = [...row(100, 200, 6), ...row(100, 285, 6, { id0: 100, from: 3 })];
  const f2 = find(two);
  check("two lines of one text (alike in height and weight, close) are ONE block, so they are sewn alike", f2.length === 1 && f2[0].lines === 2 && f2[0].shapes.length === 12, `${f2.length} block(s), ${f2[0] && f2[0].lines} lines`);
  // text round a badge: each letter turned to stand on a circle
  const turn = (rings, ang, cx, cy) => rings.map((r) => r.map(([x, y]) => [cx + (x - cx) * Math.cos(ang) - (y - cy) * Math.sin(ang), cy + (x - cx) * Math.sin(ang) + (y - cy) * Math.cos(ang)]));
  const ring = [];
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI * 0.75 + i * 0.3, R = 250, px = 600 + R * Math.cos(a), py = 600 + R * Math.sin(a);
    const f = LETTERS[i % LETTERS.length](px - 20, py - 25);
    ring.push(shapeOf(i, 0, turn(f, a + Math.PI / 2, px, py)));
  }
  const fr = find(ring);
  check("letters set round a circle (a seal's words) are a run too: the line bends smoothly", fr.length === 1 && fr[0].shapes.length === 7, `${fr.length} block(s), ${fr[0] && fr[0].shapes.length} shapes`);
  // describePiece: why a piece is or is not letter-shaped
  const dp = (rings) => describePiece(shapeOf(0, 0, rings), mm);
  check("describePiece: a letter is letter-shaped, a speck, a disc and a big blob are not, and say why", dp(E(0, 0)).ok && dp([rect(0, 0, 3, 3)]).why === "speck" && dp([circle(30, 30, 25, 48)]).why === "blob (stroke / size)" && dp([rect(0, 0, 200, 200)]).why === "too big");
  // a word whose letters touch is one shape to the tracer: it counts as the letters it has room for
  const touching = makeImage(560, 120);
  { let x = 20; for (let i = 0; i < 8; i++) { const rings = LETTERS[i % LETTERS.length](x, 35); paint(touching, rings, BLACK); x += Math.max(...rings[0].map((p) => p[0])) - x - 6; } }
  const tt = traceImage(touching, { mmPerPx: mm, refineLettering: false }); // (the first tracing: the second would separate some of the letters, which is another test)
  const tw = findLettering(tt.shapes, { mmPerPx: mm, options: { minLetters: 5 } });
  const blackShapes = tt.shapes.filter((q) => tt.palette[q.color].r < 10);
  check("a word whose letters touch (the tracer found only a shape or two for eight letters) is still lettering: a shape counts as the letters it has room for", blackShapes.length <= 3 && tw.length === 1 && tw[0].letters >= 5, `${blackShapes.length} black shape(s) -> ${tw.length} block(s), ${tw[0] && tw[0].letters} letters`);
  check("a single plain smooth bar is not a word, however long", find([shapeOf(0, 0, [rect(100, 200, 700, 14)])], { minLetters: 4 }).length === 0);
  // from a traced picture to the Digitizer's objects: the letters carry the run's numbers, the rest of the picture carries nothing
  const logo = makeImage(700, 300);
  paint(logo, [circle(120, 150, 90, 360)], NAVY);
  for (const s of row(260, 120, 6)) for (const part of [s.contours]) paint(logo, part, BLACK);
  const tl = traceImage(logo, { mmPerPx: mm, mode: "logo" });
  const made = objectsFromTrace(tl, { originX: 0, originY: 0, mmPerPx: mm, fabric: "#ffffff" }).objects;
  const marked = made.filter((o) => o.letters);
  check("objectsFromTrace marks the six letters of the lettering and nothing else (not the disc)", marked.length === 6 && made.length > 6, `${marked.length} of ${made.length} objects marked`);
  check("each mark carries the run's stroke and letter height (the same for every letter of the run)", marked.every((o) => Math.abs(o.letters.stroke - marked[0].letters.stroke) < 1e-9 && o.letters.stroke > 0.7 && o.letters.stroke < 1.3 && Math.abs(o.letters.cap - 5) < 0.3), JSON.stringify(marked[0] && marked[0].letters));
  check("the trace itself reports the lettering (for the notes in the picture panel) and keeps it for the size it was found at", !!tl.stats.lettering && tl.stats.lettering.letters === 6 && !!tl.lettering && tl.lettering.mmPerPx === mm, JSON.stringify(tl.stats.lettering));
  const plain = traceImage((() => { const im = makeImage(700, 300); for (let i = 0; i < 8; i++) paint(im, [rect(60 + i * 75, 100, 30, 120)], BLACK); return im; })(), { mmPerPx: mm, mode: "logo" });
  check("a picture of eight bars has no lettering: none is found, none is marked", !plain.stats.lettering && !objectsFromTrace(plain, { originX: 0, originY: 0, mmPerPx: mm, fabric: "#ffffff" }).objects.some((o) => o.letters));
  const photoLike = { ...tl, stats: { ...tl.stats, kind: "photo" }, lettering: undefined };
  check("a photograph is never looked at (nothing in it is lettering worth the name)", !objectsFromTrace(photoLike, { originX: 0, originY: 0, mmPerPx: mm, fabric: "#ffffff" }).objects.some((o) => o.letters));
  check("the finder's options can be changed by the caller (a longer line is asked for: nothing found)", objectsFromTrace(tl, { originX: 0, originY: 0, mmPerPx: mm, fabric: "#ffffff", letteringOptions: { minLetters: 12 } }).objects.every((o) => !o.letters));
}

log("12. lettering is traced a second time, finer: the thin strokes and the narrow gaps between small letters survive (refine.js)");
{
  const mm = 0.1; // 10 pixels to the millimetre: letters 3 mm tall with strokes of 0.4 mm and 0.3 mm between them (the Detail setting's own limit is 0.55 mm)
  const page = { mmPerPx: mm, mode: "logo", thicken: true, ...detailLimits(0.75) }; // the tracer's options as the page sets them (convert.js traceOptions, the Detail slider at 0.75)
  const shapes12 = {
    I: [rect(0, 0, 4, 30)],
    L: [[[0, 0], [4, 0], [4, 26], [18, 26], [18, 30], [0, 30]]],
    T: [[[0, 0], [20, 0], [20, 4], [12, 4], [12, 30], [8, 30], [8, 4], [0, 4]]],
    H: [[[0, 0], [4, 0], [4, 13], [16, 13], [16, 0], [20, 0], [20, 30], [16, 30], [16, 17], [4, 17], [4, 30], [0, 30]]],
    E: [[[0, 0], [18, 0], [18, 4], [4, 4], [4, 13], [16, 13], [16, 17], [4, 17], [4, 26], [18, 26], [18, 30], [0, 30]]],
    O: [circle(15, 15, 15, 96), circle(15, 15, 11, 96).reverse()],
    A: [[[8, 0], [12, 0], [20, 30], [16, 30], [14, 22], [6, 22], [4, 30], [0, 30]], [[7, 18], [13, 18], [10, 7]].reverse()],
  };
  const FONT = ["E", "L", "T", "H", "I", "O", "A"].map((k) => shapes12[k]);
  const place = (rings, x, y, k) => rings.map((r) => r.map(([px, py]) => [x + px * k, y + py * k]));
  /** a word of `n` letters painted into `img`; returns the ink the drawing has (mm2) */
  const word = (img, n, { x = 20, y = 35, gap = 3, k = 1, color = NAVY } = {}) => {
    let cx = x, ink = 0;
    for (let i = 0; i < n; i++) {
      const rings = place(FONT[i % FONT.length], cx, y, k);
      paint(img, rings, color);
      ink += rings.reduce((t, r, j) => t + (j === 0 ? 1 : -1) * Math.abs(area(r)), 0);
      cx = Math.max(...rings[0].map((p) => p[0])) + gap * k;
    }
    return ink * mm * mm;
  };
  const inkOf = (t, pred = (p) => p.r < 100) => t.shapes.filter((q) => { const p = t.palette[q.color]; return !p.background && pred(p); });
  const sumArea = (list) => list.reduce((t, q) => t + q.area, 0) * mm * mm;
  const img = makeImage(380, 100);
  const trueInk = word(img, 12);
  const off = traceImage(img, { ...page, refineLettering: false });
  const on = traceImage(img, page);
  const inkOff = inkOf(off), inkOn = inkOf(on);
  check("the first tracing fills in the 0.3 mm gaps between 3 mm letters: the letters run together and the ink is over 1.4 times the drawing's", inkOff.length < 12 && sumArea(inkOff) > 1.4 * trueInk, `${inkOff.length} shapes, ${(sumArea(inkOff) / trueInk).toFixed(2)} times the ink`);
  check("with the second tracing each of the 12 letters is a shape of its own and the ink is the drawing's (within a tenth)", inkOn.length === 12 && Math.abs(sumArea(inkOn) / trueInk - 1) < 0.1, `${inkOn.length} shapes, ${(sumArea(inkOn) / trueInk).toFixed(2)} times the ink`);
  check("the finder finds the twelve letters in it, and the trace says what it did", on.lettering.blocks.length === 1 && on.lettering.blocks[0].letters === 12 && !!on.stats.refine && on.stats.refine.used === true && on.stats.refine.kept === 1, JSON.stringify(on.stats.refine));
  check("refineLettering: false is the first tracing alone: it says nothing about a second one", !off.stats.refine);
  // the counter of an O stays open: the hole is there
  const oShape = inkOn.find((q) => q.contours.length === 2);
  check("the counter of the O (0.8 mm across) is a hole in its shape, not filled in", !!oShape && Math.abs(ringArea(oShape.contours[1])) * mm * mm > 0.3, oShape ? `${(Math.abs(ringArea(oShape.contours[1])) * mm * mm).toFixed(2)} mm2` : "no shape with a hole");
  // only the lettering's colour is touched: a red line beside it comes out as before
  const withLine = makeImage(380, 100);
  word(withLine, 12);
  paint(withLine, [rect(20, 12, 340, 6)], RED);
  const redOf = (t) => JSON.stringify(inkOf(t, (p) => p.r > 150 && p.g < 100).map((q) => q.contours));
  const lOn = traceImage(withLine, page), lOff = traceImage(withLine, { ...page, refineLettering: false });
  check("a red line close to the lettering comes out exactly as in the first tracing (only the lettering's own colour is relaxed)", !!lOn.stats.refine && lOn.stats.refine.used === true && redOf(lOn) === redOf(lOff) && redOf(lOn).length > 10, `${lOn.stats.refine && lOn.stats.refine.used}, ${redOf(lOn).length} characters of red outline`);
  // a picture without lettering, and lettering taller than 8 mm, are left exactly as they were
  const bars = makeImage(700, 300);
  for (let i = 0; i < 8; i++) paint(bars, [rect(60 + i * 75, 100, 30, 120)], BLACK);
  check("a picture without lettering comes out exactly as it did", JSON.stringify(traceImage(bars, page).shapes) === JSON.stringify(traceImage(bars, { ...page, refineLettering: false }).shapes));
  const tall = makeImage(800, 200);
  word(tall, 7, { x: 20, y: 40, k: 3 });
  const tOn = traceImage(tall, page), tOff = traceImage(tall, { ...page, refineLettering: false });
  check("lettering taller than 8 mm is left as the first tracing made it (it is found, and not refined)", tOn.lettering.blocks.length === 1 && tOn.lettering.blocks[0].capMm > 8 && !tOn.stats.refine && JSON.stringify(tOn.shapes) === JSON.stringify(tOff.shapes), `cap ${tOn.lettering.blocks[0] && tOn.lettering.blocks[0].capMm.toFixed(1)} mm, ${JSON.stringify(tOn.stats.refine)}`);
  // a short word (KAZI, Open, BMW): lettering too, but only in a picture that is almost nothing else
  const shortImg = makeImage(200, 100);
  const shortInk = word(shortImg, 4);
  const sOn = traceImage(shortImg, page), sOff = traceImage(shortImg, { ...page, letterShortLetters: 99 });
  check("a short word (four letters, 3 mm tall, 0.3 mm apart) is lettering too: the finder finds it, the second tracing separates its letters and keeps their ink", sOn.lettering.blocks.length === 1 && sOn.lettering.blocks[0].letters === 4 && inkOf(sOn).length === 4 && Math.abs(sumArea(inkOf(sOn)) / shortInk - 1) < 0.1 && !!sOn.stats.refine && sOn.stats.refine.used === true, `${sOn.lettering.blocks.length} block(s), ${inkOf(sOn).length} pieces, ${(sumArea(inkOf(sOn)) / shortInk).toFixed(2)} times the ink, ${JSON.stringify(sOn.stats.refine)}`);
  check("the word was found on the finer tracing (the first one has it as two blobs) and its block is marked as confirmed by the second tracing", !!sOn.stats.refine && sOn.stats.refine.found === "finer" && sOn.lettering.blocks[0].refined === true, JSON.stringify(sOn.stats.refine));
  check("with letterShortLetters 99 (short words off) the same picture has no lettering and its letters run together, as before", sOff.lettering.blocks.length === 0 && inkOf(sOff).length < 4 && !sOff.stats.refine, `${sOff.lettering.blocks.length} block(s), ${inkOf(sOff).length} pieces`);
  const fshort = (shapes, o) => findLettering(shapes, { mmPerPx: mm, options: o });
  check("the finer tracing is only for a simple picture: with letterFinerMaxShapes 0 (a crest or a seal has hundreds of shapes) the word whose letters the first tracing runs together is not found", (() => { const t0 = traceImage(shortImg, { ...page, letterFinerMaxShapes: 0 }); return t0.lettering.blocks.length === 0 && !t0.stats.refine; })());
  check("the finder asks for a short word only when told to, and at most shortMaxPieces letter-shaped pieces in all", fshort(sOn.shapes, { minLetters: 5 }).length === 0 && fshort(sOn.shapes, { minLetters: 5, shortLetters: 3 }).length === 1 && fshort(sOn.shapes, { minLetters: 5, shortLetters: 3, shortMaxPieces: 3 }).length === 0);
  const crowd = makeImage(700, 300);
  word(crowd, 4, { x: 20, y: 10 });
  for (let i = 0; i < 30; i++) paint(crowd, [rect(20 + (i % 10) * 60, 100 + Math.floor(i / 10) * 60, 4, 30)], NAVY);
  const cOn = traceImage(crowd, page);
  check("the same word among thirty more letter-shaped pieces (a portrait taken for a logo, a drawing) is not taken for lettering", cOn.lettering.blocks.length === 0 && !cOn.stats.refine, `${cOn.lettering.blocks.length} block(s)`);
  check("artwork never gets short words: a word of four letters in a picture read as artwork is not lettering (it needs nine)", (() => { const t = traceImage(shortImg, { ...page, mode: "art" }); return t.lettering.blocks.length === 0; })());
  // refineBoxes and confirmedBoxes on their own
  const blk = (letters, cap, box, colors = [2]) => ({ letters, count: letters, capMm: cap, box, colors });
  const rb = refineBoxes([blk(12, 3, [100, 100, 300, 130]), blk(12, 9, [100, 300, 400, 380]), blk(3, 3, [100, 350, 150, 380]), blk(8, 4, [0, 0, 50, 40], [0])], { mmPerPx: 0.1, width: 400, height: 400, origin: [5, 6, 7] });
  check("refineBoxes: lettering of 3 letters or more (a short word) and at most 8 mm tall only, a box a letter or so bigger than the lettering, named by the colour the tracer started from", rb.length === 3 && rb[0].block === 0 && rb[0].color === 7 && Math.abs(rb[0].box[0] - 76) < 1e-9 && Math.abs(rb[0].box[3] - 154) < 1e-9 && rb[1].block === 2 && rb[2].block === 3 && rb[2].color === 5 && rb[2].box[0] === 0, JSON.stringify(rb));
  const first = { blocks: [blk(12, 3, [100, 100, 300, 130])] };
  const second = (blocks, n, color = 2) => ({ lettering: { blocks }, shapes: Array.from({ length: n }, (_, i) => ({ color, bbox: [110 + (i % 40) * 4, 105 + Math.floor(i / 40) * 20, 113 + (i % 40) * 4, 115 + Math.floor(i / 40) * 20] })), _origin: [5, 6, 7] });
  const conf = (sec) => confirmedBoxes(first, sec, rb.slice(0, 1), { mmPerPx: 0.1 })[0];
  check("refineBoxes: a run of two letters is not lettering to refine, and the least asked for can be changed", refineBoxes([blk(2, 3, [100, 100, 200, 130])], { mmPerPx: 0.1, width: 400, height: 400, origin: [5, 6, 7] }).length === 0 && refineBoxes([blk(4, 3, [100, 100, 200, 130])], { mmPerPx: 0.1, width: 400, height: 400, origin: [5, 6, 7], options: { minLetters: 5 } }).length === 0);
  check("confirmedBoxes: a block is confirmed when the second tracing finds its letters again", conf(second([blk(12, 3, [101, 101, 299, 129])], 12)) === true);
  check("... and when it finds ten of the twelve (four fifths)", conf(second([blk(10, 3, [101, 101, 299, 129])], 10)) === true);
  check("... not when it finds too few of them", conf(second([blk(6, 3, [101, 101, 299, 129])], 6)) === false);
  check("... not when it finds none (the block is not lettering any more)", conf(second([], 12)) === false);
  check("... not when the lettering's colour has turned into a crowd of pieces in its box (a noisy picture, a crown taken for lettering)", conf(second([blk(12, 3, [101, 101, 299, 129])], 80)) === false);
}

log("8b. false slivers between two colours (fringes.js)");
{
  // Navy next to yellow three times: with a soft brown band between them that comes nearest to the red of the picture (as JPEG leaves it), with a real red line, and with a clean border.
  const YELLOW = [243, 193, 47], img = makeImage(360, 240);
  const pair = (y, band) => { paint(img, [rect(20, y, 150, 50)], NAVY); paint(img, [rect(170, y, 150, 50)], YELLOW); band.forEach((c, i) => paint(img, [rect(167 + i, y, 1, 50)], c)); };
  const soft = [0.35, 0.45, 0.5, 0.55, 0.6, 0.7].map((t, i) => [NAVY[0] + t * (YELLOW[0] - NAVY[0]) + 34, NAVY[1] + t * (YELLOW[1] - NAVY[1]) - 26, NAVY[2] + t * (YELLOW[2] - NAVY[2]) - (i % 2 ? 24 : 8)]);
  pair(15, soft); pair(85, soft.map(() => RED)); pair(155, []);
  paint(img, [rect(20, 212, 60, 20)], RED);
  const redIn = (opts) => { const t = traceImage(img, { mmPerPx: 100 / 360, ...opts }), k = t.palette.findIndex((c) => Math.hypot(c.r - RED[0], c.g - RED[1], c.b - RED[2]) < 40); return t.shapes.filter((s) => s.color === k).map((s) => Math.round(s.bbox[1])).sort((a, b) => a - b); };
  const found = redIn({}), all = redIn({ fringes: false });
  check("the brown band is given to its neighbours, the real red line stays", found.length === 2 && found[0] > 80, `red at ${found}`);
  check("(without the rule the band is a red sliver)", all.length === 3 && all[0] < 20, `red at ${all}`);
}

if (process.argv.includes("--perf")) {
  log("9. speed");
  const logo = (size) => {
    const k = size / 1500;
    const img = makeImage(size, size);
    paint(img, [circle(750 * k, 750 * k, 700 * k, 3000)], NAVY, 2);
    paint(img, [circle(750 * k, 750 * k, 600 * k, 3000), circle(750 * k, 750 * k, 560 * k, 3000)], WHITE, 2);
    paint(img, [circle(750 * k, 750 * k, 480 * k, 3000)], RED, 2);
    for (let i = 0; i < 6; i++) paint(img, [rect((330 + i * 190) * k, 1150 * k, 120 * k, 200 * k)], [240, 190, 20], 2);
    return img;
  };
  const l = logo(1500);
  traceImage(l);
  let t0 = performance.now();
  const r1 = traceImage(l);
  const ms1 = performance.now() - t0;
  log(`     1500 x 1500 logo: ${ms1.toFixed(0)} ms, ${r1.shapes.length} shapes`);
  check("1500 x 1500 logo in under 1.5 s", ms1 < 1500, `${ms1.toFixed(0)} ms`);
  const photo = makeImage(4000, 4000);
  let seed = 3;
  const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let y = 0; y < 4000; y++) for (let x = 0; x < 4000; x++) {
    const o = (y * 4000 + x) * 4;
    const v = Math.sin(x * 0.011 + y * 0.007) * 50 + Math.sin(x * 0.023 - y * 0.013) * 30 + (rnd() - 0.5) * 24;
    photo.data[o] = 128 + v; photo.data[o + 1] = 120 + v * 0.7; photo.data[o + 2] = 110 - v * 0.5;
  }
  t0 = performance.now();
  const r2 = traceImage(photo);
  const ms2 = performance.now() - t0;
  log(`     4000 x 4000 photo-like picture: ${ms2.toFixed(0)} ms, ${r2.shapes.length} shapes`);
  check("4000 x 4000 picture in under 4 s", ms2 < 4000, `${ms2.toFixed(0)} ms`);
}

log("");
log("numbers (palette entries incl. background, shapes, share of the picture the shapes cover, agreement away from edges):");
for (const [n, p, s, c, a] of numbers) log(`  ${n.padEnd(26)} ${String(p).padStart(2)} colours  ${String(s).padStart(2)} shapes  ${(c * 100).toFixed(1).padStart(5)} % covered  ${(a * 100).toFixed(2)} % agree`);
log(failures ? `\n${failures} of ${checks} checks FAILED` : `\nall ${checks} checks passed`);
process.exit(failures ? 1 : 0);




