/* eslint-disable import/no-unresolved -- `@web/...` is the web repo's `src/`, resolved by scripts/build-embroidery-engine.mjs (esbuild), not by the app's resolver. */
/**
 * The Embroidery Digitizer's engine as the phone runs it.
 *
 * This file is NOT app code: `scripts/build-embroidery-engine.mjs` bundles it, together with the website's own engine
 * (`src/lib/embroidery` and `src/lib/digitizer` in the web repo), into `assets/embroidery/engine.js.txt`. The app loads that
 * text into a hidden WebView (an iframe on the web build) and talks to it with messages. A WebView is a real browser, so the
 * website's code runs UNCHANGED: the same tracer, the same stitch engine, the same file writers, the same defaults. A picture
 * gives the same stitches here as on the website.
 *
 * What lives here is only the glue: it does what `useDigitizer.js` does for the page (place the picture, convert it, fit it to
 * the hoop, make stitches, keep the colour choices, write the file) as plain functions, in the same order and with the same
 * numbers. When the page's flow changes, change it here too (the build writes the web commit it was made from into the file).
 *
 * Messages in:  { id, op, payload }  (as JSON text) (op: init | loadPicture | convert | setHoop | setFabric | setCloth | toggleColor |
 *                                               setMachine | resize | makeText | exportFile | reset)
 * Messages out: { id, ok: true, result } | { id, ok: false, error, stale? } | { type: "progress", id, stage }
 * Every op that changes the design answers with the same "view": the picture of the stitched design, the numbers, the colours.
 */
import { createEngine } from "@web/lib/digitizer/engineClient.js";
import {
  newDesign, engineDesign, makeObject, centreRings, scaleObjectAbout, moveObject, DEFAULT_CLOTH, DEFAULT_FILL, HOOPS,
} from "@web/lib/digitizer/model.js";
import { CONVERT_DEFAULTS, traceOptions, clothFromTrace, contentBox, fillScale, objectsFromTrace, mergeTraceObjects } from "@web/lib/digitizer/convert.js";
import { extractImage, fileSafe } from "@web/lib/digitizer/image.js";
import { drawText, textRings, DEFAULT_TEXT, FONTS } from "@web/lib/digitizer/text.js";
import { summarize } from "@web/lib/digitizer/stats.js";
import { buildFile, toPattern, centreStitches } from "@web/lib/digitizer/exporter.js";
import { FORMAT_CHOICES } from "@web/lib/digitizer/formatsInfo.js";
import { FABRICS, DEFAULT_FABRIC } from "@web/lib/embroidery/stitch/presets.js";
import { rasterizePattern } from "@web/lib/embroidery/stitch/raster.js";
import { rgbToHex, threadName } from "@web/lib/embroidery/thread/chart.js";

// The engine runs on this page's own thread: a worker could not be started from a page that is one string.
globalThis.__DIGITIZER_INLINE__ = true;

const engine = createEngine();

/* ── talking to the app ─────────────────────────────────────────────────── */

// Messages are strings. A big one (a preview picture, a machine file) goes in frames of this many characters and is put back
// together at the other end: the bridge of a phone's WebView is not made for megabytes at a time (the document viewer does the same).
const FRAME = 262144;
let outSeq = 0;

function send(text) {
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
  else window.parent.postMessage({ kazi: text }, "*");
}

function post(message) {
  const text = JSON.stringify(message);
  if (text.length <= FRAME) { send(text); return; }
  const token = "o" + ++outSeq;
  const n = Math.ceil(text.length / FRAME);
  for (let i = 0; i < n; i++) send(JSON.stringify({ "~frame": token, i, n, d: text.slice(i * FRAME, (i + 1) * FRAME) }));
}

/** Let the page send what it has said before the next stretch of heavy work starts. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let currentId = 0;
async function stage(text) {
  post({ type: "progress", id: currentId, stage: text });
  await tick();
}

/* ── the session: one design at a time, like the page ───────────────────── */

function fresh() {
  return {
    canvas: null, // the picture, as pixels
    design: newDesign({ fabric: DEFAULT_FABRIC }),
    settings: { ...CONVERT_DEFAULTS },
    lastTrace: null, // { res, scale, crop }
    palette: [],
    skip: new Set(),
    include: new Set(),
    traceInfo: null,
    dropped: 0,
    stitches: null, // { flat, threads, warnings, ... }
    mode: "none", // none | picture | text
  };
}
let S = fresh();

const hoopFits = (hoop) => ({ w: Math.min(1000, Math.max(20, hoop.w)), h: Math.min(1000, Math.max(20, hoop.h)) });

/** Read a picture (a data URL) into a canvas the way the page does: PNG, JPG, SVG and so on, at most 3200 px, an SVG drawn large. */
async function decodePicture(dataUrl, name, maxSide = 3200) {
  const isSvg = dataUrl.startsWith("data:image/svg+xml");
  const img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error("This file could not be read as a picture. Try a PNG, JPG or SVG."));
    im.src = dataUrl;
  });
  let w = img.naturalWidth || img.width || 1000;
  let h = img.naturalHeight || img.height || 1000;
  const target = isSvg ? 2200 : Math.max(w, h);
  const s = Math.min(maxSide / Math.max(w, h), isSvg ? target / Math.max(w, h) : 1);
  w = Math.max(1, Math.round(w * s));
  h = Math.max(1, Math.round(h * s));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d", { willReadFrequently: true }).drawImage(img, 0, 0, w, h);
  return { canvas, width: w, height: h, name: String(name || "design").replace(/\.[^.]+$/, "") };
}

/** Where a new picture goes: about 80% of the hoop's width, never wider than 160 mm to start with (`loadPictureFile`). */
function placePicture(pic, hoop) {
  const aspect = pic.width / pic.height;
  const maxW = Math.min(160, hoop.w * 0.8), maxH = hoop.h * 0.8;
  const wMm = Math.min(maxW, maxH * aspect);
  const mmPerPx = wMm / pic.width;
  return {
    name: pic.name, srcW: pic.width, srcH: pic.height, mmPerPx, crop: { x: 0, y: 0, w: pic.width, h: pic.height },
    x: -wMm / 2, y: -(pic.height * mmPerPx) / 2, opacity: 1, visible: true,
  };
}

const clothOf = (traced) => (S.design.fabricAuto === false ? S.design.fabricColor : clothFromTrace(traced) || DEFAULT_CLOTH);

/**
 * The shapes of the last trace for these colour choices, put into the design (`traceUpdate` + `applyTrace`). `fresh`: a new
 * conversion replaces every picture shape; otherwise only the colours that were turned on or off are touched.
 */
function applyTrace(fabric, fresh) {
  const lt = S.lastTrace;
  const ref = S.design.reference;
  if (!lt || !ref) return;
  const mmPerPx = ref.mmPerPx / lt.scale;
  const originX = ref.x + (lt.crop.x - ref.crop.x) * ref.mmPerPx;
  const originY = ref.y + (lt.crop.y - ref.crop.y) * ref.mmPerPx;
  const before = S.palette;
  const { objects, palette, rank } = objectsFromTrace(lt.res, {
    originX, originY, mmPerPx, skip: S.skip, include: S.include, fabric, snap: S.settings.snap, before: fresh ? null : before,
  });
  const list = mergeTraceObjects(S.design.objects, objects, { fresh, before, after: palette, rank });
  let design = list === S.design.objects ? S.design : { ...S.design, objects: list };
  if (fabric && fabric !== design.fabricColor) design = { ...design, fabricColor: fabric };
  S.design = design;
  S.palette = palette;
}

/**
 * Trace the picture and make shapes from it (`runConvert`). `fit`: a picture that has just been placed is made as big as the hoop
 * allows (what is stitched, not the picture's margins), then traced again at that size.
 */
async function convertPicture(fit) {
  const d = S.design;
  const ref0 = d.reference;
  if (!ref0 || !S.canvas) throw new Error("There is no picture to convert.");
  const s = S.settings;
  await stage("Reading the picture");
  let ref = ref0;
  const first = extractImage(S.canvas, ref0.crop, 1600);
  const scale = first.scale;
  let mmPerPx = ref.mmPerPx / scale;
  await stage("Finding the shapes and colours");
  let res = await engine.trace(first.image, traceOptions(s, mmPerPx), "picture");
  if (fit) {
    const box = contentBox(res, { originX: ref0.x, originY: ref0.y, mmPerPx, fabric: clothOf(res) });
    const k = fillScale(box, d.hoop);
    if (k > 1) {
      // bigger, with what is stitched in the middle of the hoop; then look at the picture again at that size (thin lines and
      // small lettering keep more of themselves in a bigger design, so the shapes are made afresh, not stretched)
      await stage("Making it fill the hoop");
      const cx = (box.x0 + box.x1) / 2 - ref0.x, cy = (box.y0 + box.y1) / 2 - ref0.y;
      const next = { ...ref0, mmPerPx: ref0.mmPerPx * k, x: -cx * k, y: -cy * k };
      const again = extractImage(S.canvas, ref0.crop, 1600);
      const mm2 = next.mmPerPx / again.scale;
      const res2 = await engine.trace(again.image, traceOptions(s, mm2), "picture");
      // a bigger picture can keep fine strokes the smaller one dropped, so the stitched part may now reach a little further than
      // measured: if it does not fit, scale the picture down a touch (no new trace is needed for that) and put it in the middle
      let fitted = next;
      const box2 = contentBox(res2, { originX: next.x, originY: next.y, mmPerPx: mm2, fabric: clothOf(res2) });
      if (box2) {
        const k2 = Math.min(1, (d.hoop.w * 0.94) / (box2.x1 - box2.x0), (d.hoop.h * 0.94) / (box2.y1 - box2.y0));
        const mx = next.x + ((box2.x0 + box2.x1) / 2 - next.x) * k2, my = next.y + ((box2.y0 + box2.y1) / 2 - next.y) * k2;
        fitted = { ...next, mmPerPx: next.mmPerPx * k2, x: next.x - mx, y: next.y - my };
      }
      S.design = { ...S.design, reference: fitted };
      ref = fitted;
      res = res2;
      mmPerPx = fitted.mmPerPx / again.scale;
    }
  }
  S.lastTrace = { res, scale, crop: { x: Math.round(ref.crop.x), y: Math.round(ref.crop.y) } };
  const perWorkPx = mmPerPx * (res.stats?.scale || 1);
  S.dropped = ((res.stats?.removedSliverPixels || 0) + (res.stats?.removedSpeckPixels || 0)) * perWorkPx * perWorkPx;
  S.traceInfo = {
    kind: res.stats?.kind || "logo",
    widenedMm2: (res.stats?.widenedPixels || 0) * perWorkPx * perWorkPx,
    letters: res.stats?.strokeCount || 0,
    letterMm: res.stats?.strokeMedianMm || 0,
    widthMm: ref.crop.w * ref.mmPerPx,
  };
  S.skip = new Set();
  S.include = new Set();
  S.palette = [];
  applyTrace(clothOf(res), true);
}

/** The stitches for the design as it is now (`useDigitizer`'s engine effect). */
async function makeStitches() {
  await stage("Making the stitches");
  const objects = S.design.objects.filter((o) => o.visible);
  if (!objects.length) { S.stitches = null; return; }
  S.stitches = await engine.generate(engineDesign(S.design), {});
}

const forFile = (st) => (S.design.settings?.centre === false ? st : centreStitches(st));

/** A picture of the stitched design on its cloth, as a JPEG (the page's "Save a picture" is the same drawing). */
function renderPreview() {
  if (!S.stitches) return null;
  const centred = forFile(S.stitches);
  const summary = summarize(centred.flat, centred.threads);
  if (!summary.stitches) return null;
  const marginMm = 4;
  const longest = Math.max(summary.widthMm, summary.heightMm, 10) + 2 * marginMm;
  const pxPerMm = Math.max(3, Math.min(10, 1400 / longest));
  const hex = String(S.design.fabricColor || DEFAULT_CLOTH).replace("#", "");
  const n = parseInt(hex, 16);
  const img = rasterizePattern(toPattern(S.design, centred), { pxPerMm, marginMm, background: [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255] });
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext("2d").putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return { url: canvas.toDataURL("image/jpeg", 0.92), width: img.width, height: img.height, pxPerMm };
}

/** What the screen draws from, after every change. */
function view() {
  const d = S.design;
  const hasStitches = !!S.stitches;
  const summary = hasStitches ? summarize(S.stitches.flat, S.stitches.threads) : null;
  const preview = renderPreview();
  const hoop = d.hoop;
  return {
    mode: S.mode,
    name: d.name,
    hoop,
    fabric: d.fabric,
    fabricColor: d.fabricColor,
    fabricAuto: d.fabricAuto !== false,
    settings: S.settings,
    machine: { trimOver: d.settings?.trimOver ?? 3, lock: d.settings?.lock ?? true, centre: d.settings?.centre ?? true },
    palette: S.palette,
    traceInfo: S.traceInfo,
    dropped: S.dropped,
    pictureWidthMm: d.reference ? d.reference.crop.w * d.reference.mmPerPx : null,
    shapes: d.objects.filter((o) => o.source === "image").length,
    summary: summary && {
      stitches: summary.stitches,
      trims: summary.trims,
      colorChanges: summary.colorChanges,
      widthMm: summary.widthMm,
      heightMm: summary.heightMm,
      minutes: summary.minutes,
      threadMetres: summary.threadMetres,
      threads: summary.blocks.map((b) => {
        const hex = b.thread ? rgbToHex(b.thread.r, b.thread.g, b.thread.b) : "#cccccc";
        return { hex, name: threadName(hex), stitches: b.stitches };
      }),
      tooBig: summary.widthMm > hoop.w + 0.05 || summary.heightMm > hoop.h + 0.05,
    },
    warnings: (S.stitches?.warnings || []).map((w) => (typeof w === "string" ? w : w.message)).filter(Boolean),
    preview,
  };
}

/** Settings that change what is stitched need new stitches; the rest only change the picture of them. */
async function refresh() {
  await makeStitches();
  await stage("Drawing the preview");
  return view();
}

/* ── the operations ─────────────────────────────────────────────────────── */

const ops = {
  /** What the screen needs to know before anything is chosen: the choices the website offers, from the website's own code. */
  async init() {
    return {
      hoops: HOOPS,
      fabrics: Object.entries(FABRICS).map(([id, f]) => ({ id, label: f.label })),
      fonts: FONTS.map((f) => ({ id: f.id, label: f.label })),
      formats: FORMAT_CHOICES,
      defaults: { convert: CONVERT_DEFAULTS, text: DEFAULT_TEXT, cloth: DEFAULT_CLOTH, fabric: DEFAULT_FABRIC, fill: DEFAULT_FILL.color },
    };
  },

  async reset() {
    S = fresh();
    return { mode: "none" };
  },

  /** A new picture: read it, put it in the hoop, convert it, make the stitches. */
  async loadPicture({ dataUrl, name, hoop, fabric }) {
    const pic = await decodePicture(dataUrl, name);
    S = fresh();
    S.canvas = pic.canvas;
    S.mode = "picture";
    const h = hoopFits(hoop || S.design.hoop);
    S.design = newDesign({ fabric: fabric || DEFAULT_FABRIC, hoop: h, name: fileSafe(pic.name, "Untitled design"), reference: null });
    S.design = { ...S.design, reference: placePicture(pic, h) };
    await convertPicture(true);
    return refresh();
  },

  /** Convert again with other settings (picture type, colours, detail, background, nearest threads). */
  async convert({ settings }) {
    if (S.mode !== "picture") throw new Error("There is no picture to convert.");
    S.settings = { ...S.settings, ...(settings || {}) };
    await convertPicture(false);
    return refresh();
  },

  /** Another hoop. A picture is made to fill it (as when it is first placed); text just moves to the new hoop's middle. */
  async setHoop({ w, h }) {
    const hoop = hoopFits({ w, h });
    S.design = { ...S.design, hoop };
    if (S.mode === "picture" && S.canvas) {
      const pic = { width: S.canvas.width, height: S.canvas.height, name: S.design.reference?.name || S.design.name };
      S.design = { ...S.design, reference: placePicture(pic, hoop) };
      await convertPicture(true);
    }
    return refresh();
  },

  /** Another fabric: the same shapes, stitched the way that cloth wants (underlay, density, pull). */
  async setFabric({ fabric }) {
    if (!FABRICS[fabric]) throw new Error("That fabric is not known.");
    S.design = { ...S.design, fabric };
    return refresh();
  },

  /** The cloth's colour. `color: null` goes back to what the picture says (a dark background means a dark garment). */
  async setCloth({ color }) {
    const lt = S.lastTrace;
    if (color) {
      S.design = { ...S.design, fabricAuto: false };
      if (lt) applyTrace(color, false);
      else S.design = { ...S.design, fabricColor: color };
    } else {
      S.design = { ...S.design, fabricAuto: true };
      if (lt) applyTrace(clothOf(lt.res), false);
      else S.design = { ...S.design, fabricColor: DEFAULT_CLOTH };
    }
    return refresh();
  },

  /** Turn one of the picture's colours off or on. A colour like the cloth starts off; turning it on is remembered. */
  async toggleColor({ index }) {
    const entry = S.palette.find((p) => p.index === index);
    if (!entry || entry.background) return view();
    const skip = new Set(S.skip), include = new Set(S.include);
    if (entry.skipped) { skip.delete(index); if (entry.sameAsCloth) include.add(index); }
    else { skip.add(index); include.delete(index); }
    S.skip = skip;
    S.include = include;
    applyTrace(S.design.fabricColor, false);
    return refresh();
  },

  /** The machine's settings: cut thread over (mm), tie stitches, centre the design in the file. */
  async setMachine(patch) {
    S.design = { ...S.design, settings: { ...(S.design.settings || {}), ...patch } };
    return refresh();
  },

  /** The picture's width in millimetres; the shapes follow it (`setReferenceWidth`). */
  async resize({ widthMm }) {
    const old = S.design.reference;
    if (!old || !(widthMm > 1)) return view();
    const curW = old.crop.w * old.mmPerPx;
    const s = widthMm / curW;
    const mmPerPx = old.mmPerPx * s;
    const cx = old.x + curW / 2, cy = old.y + (old.crop.h * old.mmPerPx) / 2;
    const next = { ...old, mmPerPx, x: cx - (old.crop.w * mmPerPx) / 2, y: cy - (old.crop.h * mmPerPx) / 2 };
    S.design = {
      ...S.design,
      reference: next,
      objects: S.design.objects.map((o) => (o.source === "image" ? moveObject(scaleObjectAbout(o, s, s, cx, cy), 0, 0) : o)),
    };
    return refresh();
  },

  /** Lettering instead of a picture: draw the words, trace the letters, stitch them (`createText` + `retext`). */
  async makeText({ text, color, hoop, fabric }) {
    const t = { ...DEFAULT_TEXT, ...text };
    if (!String(t.value || "").trim()) throw new Error("Type some text first.");
    await stage("Drawing the letters");
    const drawn = await drawText(t, 14);
    const img = drawn.canvas.getContext("2d").getImageData(0, 0, drawn.width, drawn.height);
    await stage("Finding the letters");
    const traced = await engine.trace(
      { width: drawn.width, height: drawn.height, data: img.data },
      { colors: 2, mmPerPx: 1 / drawn.pxPerMm, background: "auto", minFeatureMm: 0.15, minAreaMm2: 0.05, simplifyMm: 0.03 },
      "text",
    );
    const rings = textRings(traced, drawn.pxPerMm);
    if (!rings.length) throw new Error("There is nothing to stitch in that text.");
    const keep = S.mode === "text" ? S.design : null;
    const h = hoopFits(hoop || keep?.hoop || S.design.hoop);
    const obj = makeObject({
      name: String(t.value).split("\n")[0].slice(0, 24) || "Text",
      kind: "text",
      rings: [[[-5, -3], [5, -3], [5, 3], [-5, 3]]],
      text: t,
      fill: { color: color || DEFAULT_FILL.color, type: "auto" },
      transform: { x: 0, y: 0, sx: 1, sy: 1, rot: 0 },
    });
    const withLetters = { ...obj, rings: centreRings(rings).rings };
    S = fresh();
    S.mode = "text";
    S.design = newDesign({ fabric: fabric || DEFAULT_FABRIC, hoop: h, name: fileSafe(withLetters.name, "Text"), objects: [withLetters], reference: null });
    return refresh();
  },

  /** One machine file. Answers with the bytes as base64 and the file name. */
  async exportFile({ format }) {
    if (!S.stitches) throw new Error("There are no stitches to save yet.");
    await stage("Writing the file");
    const out = forFile(S.stitches);
    const f = await buildFile(format, S.design, out, {});
    const base64 = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1] || "");
      r.onerror = () => reject(new Error("The file could not be made."));
      r.readAsDataURL(f.blob);
    });
    return { filename: f.filename, bytes: f.bytes, base64 };
  },
};

/* ── the door ───────────────────────────────────────────────────────────── */

// One job at a time, in the order they were sent: the engine is single-threaded here and a job changes the session.
let queue = Promise.resolve();

function handle(message) {
  const { id, op, payload } = message || {};
  queue = queue.then(async () => {
    currentId = id;
    try {
      if (!ops[op]) throw new Error(`Unknown job: ${op}`);
      const result = await ops[op](payload || {});
      post({ id, ok: true, result });
    } catch (err) {
      post({ id, ok: false, error: (err && err.message) || "The stitch engine stopped.", stale: !!(err && err.stale) });
    }
  });
}

const inbox = new Map();

/** One piece from the app: a whole message, or a frame of a big one (collected until it is all here). */
function receive(text) {
  try {
    const m = JSON.parse(text);
    if (m && m["~frame"] != null) {
      let box = inbox.get(m["~frame"]);
      if (!box) { box = { parts: new Array(m.n), got: 0 }; inbox.set(m["~frame"], box); }
      if (box.parts[m.i] === undefined) { box.parts[m.i] = m.d; box.got++; }
      if (box.got === m.n) { inbox.delete(m["~frame"]); handle(JSON.parse(box.parts.join(""))); }
      return;
    }
    handle(m);
  } catch (err) {
    post({ type: "log", message: `bad message: ${err && err.message}` });
  }
}

window.__kazi = { recv: receive };
window.addEventListener("message", (e) => {
  if (e && e.data && typeof e.data.kazi === "string") receive(e.data.kazi);
});
post({ type: "ready" });
