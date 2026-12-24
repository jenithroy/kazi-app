/**
 * Everything the Digitizer page DOES, in one hook: the design and its undo history, what is selected, the picture and its
 * conversion into shapes, lettering, the stitch engine (run in a worker, a moment after the design stops changing), and the
 * files that come out. The page and its panels only draw this and call it.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { createHistory } from "../../lib/digitizer/history";
import { createEngine } from "../../lib/digitizer/engineClient";
import { findPerson, disposePersonFinder } from "../../lib/digitizer/segmentClient";
import { mainFaces, paintFeatureClasses, faceMeasures, faceCropBox } from "../../lib/digitizer/faces";
import {
  objectMatrix,
  newDesign, makeObject, boxOfObjects, objectBox, objectCorners, moveObject, setObjectSize, setObjectCentre, withTransform, scaleObjectAbout, flipObject,
  breakApart, fillHoles, cloneObjects, engineDesign, serializeDesign, parseDesign, DEFAULT_FILL, DEFAULT_STROKE, DEFAULT_CLOTH, newId, centreRings, followsPicture,
} from "../../lib/digitizer/model";
import { Areas, placeFor } from "../../lib/digitizer/areas";
import { pictureAsPhoto, usePhoto } from "./usePhoto";
import { usePoints } from "./usePoints";
import { wordsOnLine } from "./stagePoints";
import { useShapes } from "./useShapes";
import { useArt } from "./useArt";
import { useHandle } from "./useHandle";
import { useDraw } from "./useDraw";
import { useFiles } from "./useFiles";
import { useLetters } from "./useLetters";
import { useNames } from "./useNames";
import { useWays } from "./useWays";
import { dressed, foldText } from "../../lib/digitizer/words";
import { TUNE, tunePixels } from "../../lib/digitizer/tune";
import { asLine, choicesOf, placesOf, sewColourAs } from "../../lib/digitizer/colourWays";
import { withSew } from "../../lib/digitizer/sewing";
import { invertMatrix } from "../../lib/embroidery/geometry/poly.js";
import { bringArt } from "../../lib/digitizer/myArt";
import { useHoopings } from "./useHoopings";
import { traceRing, tracePolyline, crossesItself, nextTraceName, sampleRingColour } from "../../lib/digitizer/trace";
import { loadPicture, extractImage, downloadBlob, fileSafe } from "../../lib/digitizer/image";
import { mergeTraceObjects, CONVERT_DEFAULTS, traceOptions, clothFromTrace, contentBox, fillScale, snapOf, threadPicker } from "../../lib/digitizer/convert";
import { lettersKey, ringsOf, DEFAULT_TEXT, outlineText, textRings } from "../../lib/digitizer/text";
import { bringLetters } from "../../lib/digitizer/myLetters";
import { follow } from "../../lib/digitizer/around";
import { cutterDrawing } from "../../lib/digitizer/cloth";
import { keepLetters, layText, openLetters, plainText, readingRings } from "../../lib/digitizer/lettering";
import { summarize } from "../../lib/digitizer/stats";
import { bringForward, buildFile, buildPreview, loadFormats, centreStitches, partStitches } from "../../lib/digitizer/exporter";
import { productionSheetHtml, printSheet } from "../../lib/digitizer/sheet";
import { flatten } from "../../lib/digitizer/flat";
import { checkStitches, checkMessages } from "../../lib/embroidery/stitch/checks";
import { FABRICS } from "../../lib/embroidery/stitch/presets";
import { threadName, hexToRgb } from "../../lib/embroidery/thread/chart";
import { hasAutosave, peekAutosave, saveAutosave, loadAutosave, clearAutosave } from "../../lib/digitizer/store";

const SETTINGS_KEY = "kazi.digitizer.settings";
const THREADS_KEY = "kazi.digitizer.threads";
/** How many of the pictures opened in one visit are kept for undo (a big picture is tens of megabytes). */
const KEEP_PICTURES = 4;
/** How long the cloth colour must rest before the picture's colours are looked at again for it (a drag through the colour chart passes many). */
const FABRIC_REST_MS = 120;

export { CONVERT_DEFAULTS };

/** The shapes that follow the picture (made from it, or traced over it), moved and scaled as the picture goes from `old` to `next`. One rule wherever the picture is placed. */
const placeShapes = (objects, old, next) => {
  const s = next.mmPerPx / old.mmPerPx;
  if (s === 1 && next.x === old.x && next.y === old.y) return objects;
  return objects.map((o) => (followsPicture(o) ? moveObject(scaleObjectAbout(o, s, s, old.x, old.y), next.x - old.x, next.y - old.y) : o));
};

/** Where the traced copy of the picture lies in the hoop now: its top-left corner and the millimetres one of its pixels covers. The picture may have been moved, resized or cropped since it was converted. */
const placementOf = (ref, lt) => ({ x: ref.x + (lt.crop.x - ref.crop.x) * ref.mmPerPx, y: ref.y + (lt.crop.y - ref.crop.y) * ref.mmPerPx, mmPerPx: ref.mmPerPx / lt.scale });

/** Is this still the picture placement a conversion began with (size, place, crop)? */
const sameReference = (a, b) => !!a && !!b && a.mmPerPx === b.mmPerPx && a.x === b.x && a.y === b.y && a.crop.x === b.crop.x && a.crop.y === b.crop.y && a.crop.w === b.crop.w && a.crop.h === b.crop.h;

/**
 * What the picture's shapes in a design were made for: the tracer's answer (`token`), the colour list they match (`palette`), the colours
 * switched off and on (`skip`, `include`) and the cloth (`fabric`). It goes with the design through every change (a Symbol key is copied by
 * `{ ...design }`, and is neither saved nor sent to the stitch engine), so undo and redo can put the colour list back as it was, and can see
 * that the cloth was changed after the shapes were made.
 */
const MADE_FOR = Symbol.for("kazi.digitizer.shapesMadeFor");
const madeFor = (d) => (d ? d[MADE_FOR] : undefined);
const stampMadeFor = (d, made) => { const next = { ...d }; next[MADE_FOR] = made; return next; };
/** The colour list's flags and the colours switched, as one string to compare. */
const colourKey = (palette, skip, include) => `${palette.map((p) => (p.skipped ? "S" : "-") + (p.sameAsCloth ? "C" : "-")).join("")}|${[...skip].sort((a, b) => a - b)}|${[...include].sort((a, b) => a - b)}`;

const read = (key, fallback) => {
  try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v ?? fallback; } catch { return fallback; }
};
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ } };

/** The threads the person has (hex colours) and whether they are in use, remembered on this computer so they are not typed in again every visit. */
const rememberedThreads = () => {
  const t = read(THREADS_KEY, null);
  const list = t && Array.isArray(t.list) ? t.list.filter((h) => typeof h === "string" && /^#[0-9a-f]{6}$/i.test(h)).map((h) => h.toLowerCase()) : [];
  return { threads: [...new Set(list)].slice(0, 60), useThreads: !(t && t.use === false) };
};

const HOOP_KEY = "kazi.digitizer.hoop";
/** The hoop last chosen on this computer: a new design starts with it, so a bigger hoop is not forgotten between designs (the first time: Left chest, 100 x 100). */
const rememberedHoop = () => {
  const h = read(HOOP_KEY, null);
  const ok = (v) => typeof v === "number" && v >= 20 && v <= 1000;
  return h && ok(h.w) && ok(h.h) ? { w: h.w, h: h.h } : { w: 100, h: 100 };
};

/** What identifies a crop of the picture for the person finder: what it found stays valid until the crop changes. */
const personKey = (crop) => [crop.x, crop.y, crop.w, crop.h].map(Math.round).join(",");

/**
 * What the person finder found, as the tracer wants it at this size: the region map with the face's eyes, brows and lips painted in (their width in pixels
 * depends on how big a pixel is on the cloth, so this is done for each trace). `faces` are the landmarker's points (faceFinder.js); a picture without one
 * has the person finder's own map.
 */
function personAt(person, mmPerPx) {
  if (!person || !person.regions) return null;
  const { width: W, height: H } = person.regions;
  const fl = person.faces && person.faces.length ? mainFaces(person.faces, W, H) : [];
  if (!fl.length) return { regions: person.regions };
  const painted = paintFeatureClasses(person.regions.data, W, H, fl, { mmPerPx });
  // (the white of the eyes and of the teeth, measured on the picture when it was looked at: they go with the eyes and lips painted above)
  return { regions: { width: W, height: H, data: painted.classes }, anchors: person.anchors && person.anchors.length ? person.anchors : null };
}

/**
 * The biggest face the person finder found, in the PICTURE's own pixels (`scale` = pixels of the traced copy per picture pixel), and a crop that frames it. In the
 * picture's pixels so that it stays true for any size, crop, undo or redo: the page multiplies by the picture's millimetres a pixel NOW. null without a face.
 */
function faceOf(person, scale) {
  if (!person || !person.regions || !person.faces || !person.faces.length) return null;
  const { width: W, height: H } = person.regions;
  const fl = mainFaces(person.faces, W, H);
  if (!fl.length) return null;
  const m = faceMeasures(fl[0], 1 / scale); // (the "millimetres" of faceMeasures are picture pixels here: a pixel of the traced copy is 1 / scale of one of the picture's)
  return { face: { facePx: m.faceMm, eyePx: m.eyeMm }, box: faceCropBox(fl, W, H) };
}

export function useDigitizer() {
  const hist = useRef(null);
  if (!hist.current) hist.current = createHistory(newDesign({ hoop: rememberedHoop() }));
  const [, force] = useReducer((n) => n + 1, 0);
  const design = hist.current.present;
  const dragging = hist.current.dragging;

  const [selection, setSelectionState] = useState([]);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const splitWordsRef = useRef(async () => null); // (set where the letters are kept)
  const [tool, setTool] = useState("select"); // letters | select | points | knife | hand | rect | ellipse | text | trace | pick | stamp | begin | end | measure | free
  const [mode, setMode] = useState("design"); // picture | design | stitches
  const [crop, setCrop] = useState(false);
  const [view, setView] = useState({ k: 4, ox: 0, oy: 0 });
  const [prefs, setPrefsState] = useState(() => ({ showGrid: true, showJumps: false, ...read(SETTINGS_KEY, {}) }));
  const [notice, setNotice] = useState(null);
  const [menu, setMenu] = useState(null); // { x, y, kind: "picture" | "object", ids? } while the right-click menu is open (x, y: window pixels)
  const [trace, setTrace] = useState(null); // { pts: [[x, y, smooth], ...] } while a shape is being traced by hand
  const traceRef = useRef(null);
  const setTraceNow = useCallback((next) => { traceRef.current = next; setTrace(next); }, []);

  const refImage = useRef(null); // { canvas, name }: the picture on the table
  // Every picture opened in this visit, by the id the design's reference carries (`reference.pic`), so that undo and redo bring
  // back the picture that went with a step and not only the place it sat.
  const pictures = useRef(new Map());
  const [hasImage, setHasImage] = useState(false);
  const [settings, setSettings] = useState(() => ({ ...CONVERT_DEFAULTS, ...rememberedThreads() }));
  const [palette, setPalette] = useState([]);
  const [skip, setSkip] = useState(() => new Set());
  const [include, setInclude] = useState(() => new Set()); // colours that match the cloth but the person wants stitched
  const [dropped, setDropped] = useState(0); // mm2 of the picture too fine to sew, left out by the last conversion
  const [converting, setConverting] = useState(false);
  const convertingRef = useRef(false);
  const busy = useCallback((on) => { convertingRef.current = on; setConverting(on); }, []);
  const [convertError, setConvertError] = useState(null);
  // What is known of the last conversion: { token, scale, crop, recipe }. The tracer's answer itself stays in the engine's worker
  // under `token` (it is tens of thousands of points); `recipe` is how to make it again if the worker has lost it.
  const lastTrace = useRef(null);
  const [traceInfo, setTraceInfo] = useState(null); // what the last conversion found out about the picture: { kind, widenedMm2 }
  const convertToken = useRef(0); // changes with every conversion, and when the picture is gone or another: work begun before is dropped
  const tokens = useRef(new Set()); // the tokens of the tracer's answers the worker may be keeping for this visit's pictures
  const clothPick = useRef(null); // the design the newest cloth pick made: shapes made for that pick belong in the same undo step
  const shapesBusy = useRef(0); // requests for shapes (a colour switched, the cloth changed) that the worker is still making
  const paletteRef = useRef([]); // the palette the shapes now in the design were made for, for code that must compare it with the next one
  const showPalette = useCallback((pal) => { paletteRef.current = pal; setPalette(pal); }, []);
  const chosenRef = useRef({ skip: new Set(), include: new Set() }); // `skip` and `include` as the design has them now
  const wantRef = useRef({ skip: new Set(), include: new Set() }); // the same as the person has just changed them: the shapes follow a moment later
  const chooseColours = useCallback((skipSet, includeSet) => {
    chosenRef.current = wantRef.current = { skip: skipSet, include: includeSet };
    setSkip(skipSet);
    setInclude(includeSet);
  }, []);
  const shapesSeq = useRef(0); // the newest request for shapes: the answer to an older one is dropped
  const fabricTimer = useRef(0);
  const syncShapesRef = useRef(null);
  /** Make the shapes agree with the cloth once it has rested on a colour for a moment (a drag through the colour chart passes many). */
  const syncSoon = useCallback(() => {
    clearTimeout(fabricTimer.current);
    fabricTimer.current = setTimeout(() => syncShapesRef.current(), FABRIC_REST_MS);
  }, []);
  const convertTimer = useRef(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // Drop whatever picture work is still on its way (a new, opened or restored design must not get an old picture's shapes).
  const cancelConversion = useCallback(() => {
    clearTimeout(convertTimer.current);
    clearTimeout(fabricTimer.current);
    convertToken.current++;
    for (const key of ["picture", "remake"]) engine.current.giveUp(key);
    lastTrace.current = null;
    setTraceInfo(null);
    showPalette([]);
    chooseColours(new Set(), new Set());
    busy(false);
    setConvertError(null);
  }, [showPalette, chooseColours, busy]);
  useEffect(() => () => { clearTimeout(convertTimer.current); clearTimeout(fabricTimer.current); }, []);

  const [stitches, setStitches] = useState(null); // { flat, threads, warnings, ms, for: design, imported? }
  const openedFile = useRef(null); // that file, to bring its stitches into the design as shapes (changeOpened)
  const importedRef = useRef(false); // the stitches came from a machine file the person opened, not from the design's shapes
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState(null);
  const [exporting, setExporting] = useState(false);

  const [sim, setSim] = useState({ playing: false, pos: null, speed: 3000 });

  const engine = useRef(null);
  if (!engine.current) engine.current = createEngine();
  useEffect(() => {
    const early = setTimeout(() => engine.current?.warm(), 400); // (once the page is drawn)
    return () => { clearTimeout(early); engine.current?.dispose(); disposePersonFinder(); };
  }, []);
  /** Let the worker forget tracer answers nobody can ask for any more. */
  const releaseTokens = useCallback((list) => {
    if (!list.length) return;
    for (const t of list) tokens.current.delete(t);
    engine.current.release(list);
  }, []);

  const notify = useCallback((text, kind = "info") => setNotice({ text, kind, id: Date.now() }), []);
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), notice.kind === "error" ? 9000 : 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const setPrefs = useCallback((patch) => setPrefsState((p) => { const next = { ...p, ...patch }; write(SETTINGS_KEY, next); return next; }), []);

  /* ── history ──────────────────────────────────────────────────────── */

  const sanitize = useCallback(() => {
    const ids = new Set(hist.current.present.objects.map((o) => o.id));
    setSelectionState((sel) => { const next = sel.filter((id) => ids.has(id)); return next.length === sel.length ? sel : next; });
  }, []);

  const commit = useCallback((next) => { if (hist.current.commit(next)) force(); }, []);
  const begin = useCallback(() => hist.current.begin(), []);
  const live = useCallback((next) => { hist.current.live(next); force(); }, []);
  const end = useCallback(() => { hist.current.end(); force(); }, []);

  // A burst of inspector edits (typing, a slider) is ONE undo step: the drag closes a moment after the last change.
  const coalesceTimer = useRef(0);
  const flush = useCallback(() => { clearTimeout(coalesceTimer.current); if (hist.current.dragging) { hist.current.end(); force(); } }, []);
  const coalesced = useCallback((next) => {
    hist.current.begin();
    hist.current.live(next);
    force();
    clearTimeout(coalesceTimer.current);
    coalesceTimer.current = setTimeout(() => { hist.current.end(); force(); }, 500);
  }, []);
  useEffect(() => () => clearTimeout(coalesceTimer.current), []);

  // After undo or redo: show the picture that belongs to the design now on screen (none when it has none).
  const syncPicture = useCallback(() => {
    const ref = hist.current.present.reference;
    const want = (ref && ref.pic && pictures.current.get(ref.pic)) || null;
    if (want) { pictures.current.delete(ref.pic); pictures.current.set(ref.pic, want); } // in use: the last to be let go
    if (refImage.current === want) return;
    refImage.current = want;
    setHasImage(!!want);
    cancelConversion(); // the colours and shapes the last conversion kept belong to the other picture
    // A picture put back by undo gets the colour list it had when it was taken away (if its shapes are there too).
    const kept = want && want.kept;
    if (kept && hist.current.present.objects.some((o) => o.source === "image")) {
      lastTrace.current = kept.trace;
      showPalette(kept.palette);
      chooseColours(kept.skip, kept.include);
      setTraceInfo(kept.info);
      setDropped(kept.dropped);
    }
    if (ref && ref.pic && !want) notify("The picture that went with that step is no longer kept (only the last few are). Choose it again to use it.");
  }, [cancelConversion, showPalette, chooseColours, notify]);

  /**
   * After undo or redo: shapes still being made were for the design as it was, so they are dropped; the colour list and the colours
   * switched off follow the shapes the design now on screen has; and shapes made for another cloth than this design's are made again.
   */
  const syncColours = useCallback(() => {
    clearTimeout(fabricTimer.current);
    if (!convertingRef.current) shapesSeq.current++; // (a conversion on its way still lands, as it would without the undo)
    const d = hist.current.present;
    if (!d.reference) return;
    const made = madeFor(d);
    // Back past the conversion (or the picture) and forward again: the picture still knows its last reading, and gives it back when these are its shapes.
    const kept = refImage.current && refImage.current.kept;
    if (made && kept && kept.trace && kept.trace.token === made.token && !(lastTrace.current && lastTrace.current.token === made.token)) {
      lastTrace.current = kept.trace;
      setTraceInfo(kept.info);
      setDropped(kept.dropped);
    }
    const lt = lastTrace.current;
    if (!lt) return;
    if (made && made.token === lt.token) {
      const now = chosenRef.current;
      if (colourKey(paletteRef.current, now.skip, now.include) !== made.key) { showPalette(made.palette); chooseColours(made.skip, made.include); }
      else if (wantRef.current !== now) { wantRef.current = now; setPalette(paletteRef.current); } // a colour switched a moment ago, not in the design yet
      if (made.fabric !== d.fabricColor) syncSoon();
    } else if (paletteRef.current.length) {
      showPalette([]); // the shapes there now are not from the last reading of the picture (or there are none): there is no colour list for them
      chooseColours(new Set(), new Set());
    }
  }, [showPalette, chooseColours, syncSoon]);

  /** A colour was switched a moment ago and its shapes are still being made: it is not a step of the history yet. */
  const switchPending = useCallback(() => shapesBusy.current > 0 && wantRef.current !== chosenRef.current, []);

  const undo = useCallback(() => {
    flush();
    if (switchPending()) {
      // Ctrl+Z takes that switch back, as it would once the shapes were made: the answer is dropped and the box is ticked as it was.
      shapesSeq.current++;
      wantRef.current = chosenRef.current;
      setPalette(paletteRef.current);
      return;
    }
    if (hist.current.undo()) { sanitize(); syncPicture(); syncColours(); force(); }
  }, [flush, switchPending, sanitize, syncPicture, syncColours]);
  const redo = useCallback(() => {
    flush();
    if (switchPending()) return; // the switch will be a step of its own, and a step clears what could be redone
    if (hist.current.redo()) { sanitize(); syncPicture(); syncColours(); force(); }
  }, [flush, switchPending, sanitize, syncPicture, syncColours]);

  // New, Open and Restore do not throw away work that is not saved without asking first.
  const savedRef = useRef(hist.current.present); // the design as it was when last saved, opened or started
  const [replacing, setReplacing] = useState(null); // { what } while the question is on screen
  const replaceRun = useRef(null);
  const markSaved = useCallback(() => { savedRef.current = hist.current.present; }, []);
  const ask = useCallback((what, run) => {
    const d = hist.current.present;
    if (d !== savedRef.current && d.objects.length) { replaceRun.current = run; setReplacing({ what }); } else run();
  }, []);
  const confirmReplace = useCallback(() => { const run = replaceRun.current; replaceRun.current = null; setReplacing(null); if (run) run(); }, []);
  const cancelReplace = useCallback(() => { replaceRun.current = null; setReplacing(null); }, []);

  const setSelection = useCallback((ids) => setSelectionState(ids), []);
  const selected = useMemo(() => design.objects.filter((o) => selection.includes(o.id)), [design.objects, selection]);

  const relayRef = useRef((o) => o); // (set where the letters are kept)
  const pointTool = usePoints({ hist, force, commit, coalesced, flush, design, selection, selectionRef, tool, mode, view, notify, relay: relayRef });

  /** The ids that may be changed: a locked object is left alone (it is unlocked from the list first). */
  const movable = useCallback((ids) => {
    const locked = new Set(hist.current.present.objects.filter((o) => o.locked).map((o) => o.id));
    return ids.filter((id) => !locked.has(id));
  }, []);

  /* ── editing objects ──────────────────────────────────────────────── */

  const mapObjects = useCallback((ids, fn, how = "commit") => {
    const set = new Set(ids);
    // (a pattern of the person's own comes into the design together with the first shape that uses it)
    const apply = (d) => { const next = { ...d, objects: d.objects.map((o) => (set.has(o.id) ? fn(o) : o)) }; return bringArt(next, next.objects.filter((o) => set.has(o.id))); };
    (how === "coalesce" ? coalesced : commit)(apply);
  }, [coalesced, commit]);

  const patchFill = useCallback((ids, patch, how = "coalesce") => mapObjects(ids, (o) => ({ ...o, fill: { ...o.fill, ...patch } }), how), [mapObjects]);
  /** Make shapes appliqué or cutwork. One without an outline gets a satin one, wide enough to cover the edge of the cloth. */
  const setClothFill = useCallback((ids, type) => mapObjects(ids, (o) => ({ ...o, fill: { ...o.fill, type }, ...(o.stroke.type === "none" && !o.open ? { stroke: { ...o.stroke, type: "satin", width: 3.2, corner: "mitre", position: "center", color: o.fill.color } } : {}) }), "commit"), [mapObjects]);
  const patchStroke = useCallback((ids, patch, how = "coalesce") => mapObjects(ids, (o) => ({ ...o, stroke: { ...o.stroke, ...patch } }), how), [mapObjects]);
  /** Change satin settings, keeping every selected object's own other satin settings (not the first one's for all). */
  const patchSatin = useCallback((ids, patch, how = "coalesce") => mapObjects(ids, (o) => ({ ...o, fill: { ...o.fill, satin: { ...(o.fill.satin || {}), ...patch } } }), how), [mapObjects]);
  /** Change settings of one of the added stitches: `part` is "fill" or "stroke", `type` the stitch they belong to. Every object keeps its own other settings, also those of stitches it does not use now. */
  const patchParams = useCallback((ids, part, type, patch, how = "coalesce") => mapObjects(ids, (o) => {
    const all = o[part].params || {};
    // (how thick thread letters are is kept with the words, as a share of their height, so that it follows when they are made bigger)
    const thick = type === "column" && patch.width > 0 && o.text && openLetters(o.text) ? { text: { ...o.text, weight: Math.round((patch.width / o.text.size) * 1000) / 10 } } : null;
    return { ...o, ...thick, [part]: { ...o[part], ...(thick ? { width: patch.width } : {}), params: { ...all, [type]: { ...(all[type] || {}), ...patch } } } };
  }, how), [mapObjects]);
  /** How shapes are begun, tied and left (lib/digitizer/sewing.js). */
  const patchSew = useCallback((ids, patch) => mapObjects(ids, (o) => withSew(o, patch)), [mapObjects]);
  /** A click of the "begins here" or "ends here" tool: the place is kept in the frame of the one chosen shape. */
  const setSewPlace = useCallback((which, x, y) => {
    const id = selectionRef.current[0], o = hist.current.present.objects.find((q) => q.id === id), m = o && invertMatrix(objectMatrix(o));
    if (m) patchSew([id], { [which]: [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] });
    setTool("select");
  }, [hist, patchSew, setTool]);
  const patchObject = useCallback((ids, patch, how = "coalesce") => mapObjects(ids, (o) => ({ ...o, ...patch }), how), [mapObjects]);

  const stitchSamples = useCallback(() => engine.current.samples(), []);

  const addObjects = useCallback((objs, { select = true } = {}) => {
    commit((d) => bringArt({ ...d, objects: [...d.objects, ...objs] }, objs));
    if (select) setSelectionState(objs.map((o) => o.id));
  }, [commit]);

  const removeObjects = useCallback((all) => {
    const ids = movable(all);
    if (!ids.length) { if (all.length) notify("That one is locked. Unlock it in the list first.", "info"); return; }
    const set = new Set(ids);
    commit((d) => ({ ...d, objects: d.objects.filter((o) => !set.has(o.id)) }));
    setSelectionState((s) => s.filter((id) => !set.has(id)));
  }, [commit, movable, notify]);

  const duplicate = useCallback((ids) => {
    const objs = hist.current.present.objects.filter((o) => ids.includes(o.id));
    const copies = cloneObjects(objs);
    addObjects(copies);
  }, [addObjects]);

  const reorder = useCallback((id, toIndex) => {
    commit((d) => {
      const from = d.objects.findIndex((o) => o.id === id);
      if (from < 0 || from === toIndex) return d;
      const list = d.objects.slice();
      const [o] = list.splice(from, 1);
      list.splice(Math.max(0, Math.min(list.length, toIndex)), 0, o);
      return { ...d, objects: list };
    });
  }, [commit]);

  const stepOrder = useCallback((ids, delta) => {
    commit((d) => {
      const list = d.objects.slice();
      const idx = ids.map((id) => list.findIndex((o) => o.id === id)).filter((i) => i >= 0).sort((a, b) => (delta > 0 ? b - a : a - b));
      let moved = false;
      for (const i of idx) {
        const j = i + delta;
        if (j < 0 || j >= list.length || ids.includes(list[j].id)) continue;
        [list[i], list[j]] = [list[j], list[i]];
        moved = true;
      }
      return moved ? { ...d, objects: list } : d; // already first (or last): nothing changes, so it is no step of the history
    });
  }, [commit]);

  const doBreakApart = useCallback(async (all) => {
    const ids = movable(all), words = new Map(); // (words come apart letter by letter, with the dots and accents that belong to each)
    for (const o of hist.current.present.objects) if (ids.includes(o.id) && o.text) { const one = await splitWordsRef.current(o).catch(() => null); if (one) words.set(o.id, one); }
    const cur = hist.current.present.objects;
    const made = [];
    commit((d) => ({
      ...d,
      objects: d.objects.flatMap((o) => {
        if (!ids.includes(o.id)) return [o];
        const parts = words.get(o.id) || breakApart(o);
        if (parts.length > 1) made.push(...parts);
        return parts;
      }),
    }));
    if (made.length) { setSelectionState(made.map((o) => o.id)); notify(`Split into ${made.length} pieces. Each one can be moved on its own now.`); }
    else notify("That is already one piece.");
    void cur;
  }, [commit, notify, movable]);

  const doFillHoles = useCallback((ids) => mapObjects(movable(ids), fillHoles, "commit"), [mapObjects, movable]);

  // One object is mirrored about its own middle; several are mirrored about the middle of the group, so they swap sides too.
  const flip = useCallback((all, axis) => {
    const ids = movable(all);
    const objs = hist.current.present.objects.filter((o) => ids.includes(o.id));
    if (!objs.length) return;
    const box = boxOfObjects(objs);
    const mid = axis === "h" ? (box[0] + box[2]) / 2 : (box[1] + box[3]) / 2;
    commit((d) => ({
      ...d,
      objects: d.objects.map((o) => {
        if (!ids.includes(o.id)) return o;
        const f = flipObject(o, axis);
        if (objs.length < 2) return f;
        const c = objectCorners(f).centre;
        return axis === "h" ? moveObject(f, 2 * (mid - c[0]), 0) : moveObject(f, 0, 2 * (mid - c[1]));
      }),
    }));
  }, [commit, movable]);

  const setSize = useCallback((ids, w, h, keepAspect) => mapObjects(movable(ids), (o) => foldText(setObjectSize(o, w, h, keepAspect)), "coalesce"), [mapObjects, movable]);
  const setCentre = useCallback((all, x, y) => {
    const ids = movable(all);
    const objs = hist.current.present.objects.filter((o) => ids.includes(o.id));
    if (objs.length === 1) { mapObjects(ids, (o) => setObjectCentre(o, x ?? objectCorners(o).centre[0], y ?? objectCorners(o).centre[1]), "coalesce"); return; }
    const b = boxOfObjects(objs);
    const dx = x == null ? 0 : x - (b[0] + b[2]) / 2, dy = y == null ? 0 : y - (b[1] + b[3]) / 2;
    mapObjects(ids, (o) => moveObject(o, dx, dy), "coalesce");
  }, [mapObjects, movable]);
  // (about the middle of its box: after an edit of its points that is not the middle of its own frame any more)
  const setRotation = useCallback((ids, deg) => mapObjects(movable(ids), (o) => { const c = objectCorners(o).centre; return setObjectCentre(withTransform(o, { rot: deg }), c[0], c[1]); }, "coalesce"), [mapObjects, movable]);

  /** Put the selection's box on the hoop's centre line(s), or line the objects up with each other. */
  const handle = useHandle({ hist, commit, mapObjects, movable, notify, selectionRef, setSelection, setTool, removeObjects });

  const nudge = useCallback((ids, dx, dy) => mapObjects(movable(ids), (o) => moveObject(o, dx, dy), "coalesce"), [mapObjects, movable]);

  const recolor = useCallback((from, to) => {
    const swap = (p) => ({ ...p, hand: true, ink: p.ink === from ? to : p.ink, colours: p.colours && p.colours.map((c) => (c === from ? to : c)) });
    commit((d) => ({ ...d, objects: d.objects.map((o) => ({ ...o, fill: o.fill.color === from ? { ...o.fill, color: to } : o.fill, stroke: o.stroke.color === from ? { ...o.stroke, color: to } : o.stroke, ...(o.photo ? { photo: swap(o.photo) } : {}) })) }));
  }, [commit]);

  const setDesign = useCallback((patch, how = "commit") => (how === "coalesce" ? coalesced : commit)((d) => ({ ...d, ...patch })), [coalesced, commit]);
  const setHoop = useCallback((w, h) => {
    write(HOOP_KEY, { w, h });
    commit((d) => (d.hoop.w === w && d.hoop.h === h ? d : { ...d, hoop: { w, h } }));
  }, [commit]);

  // A new, opened or restored design starts with no picture and no unfinished trace: its history is gone, so are the pictures kept for undo.
  const dropPictures = useCallback(() => {
    refImage.current = null; pictures.current.clear(); setHasImage(false); setTraceNow(null);
    releaseTokens([...tokens.current]); // the history those pictures' answers belonged to is gone, and with it the way back to them
  }, [setTraceNow, releaseTokens]);

  const newFileNow = useCallback(() => {
    flush();
    cancelConversion();
    hist.current.reset(newDesign({ hoop: rememberedHoop() }));
    dropPictures();
    setSelectionState([]);
    importedRef.current = false;
    setStitches(null);
    setMode("design");
    setCrop(false);
    markSaved();
    force();
  }, [flush, cancelConversion, markSaved, dropPictures]);
  const newFile = useCallback(() => ask("start a new design", newFileNow), [ask, newFileNow]);

  /* ── shapes and text ──────────────────────────────────────────────── */

  const ellipseRings = (w, h) => Array.from({ length: 72 }, (_, i) => [(w / 2) * Math.cos((i / 72) * 2 * Math.PI), (h / 2) * Math.sin((i / 72) * 2 * Math.PI)]);
  const lastColor = useRef(DEFAULT_FILL.color);
  // How the next shape that is drawn is stitched. The colours follow the last ones used until one is picked for it.
  const [nextStyle, setNextStyleState] = useState({ fill: { type: "auto" }, stroke: { type: "none" } });
  const nextRef = useRef(nextStyle); nextRef.current = nextStyle;
  const setNextStyle = useCallback((patch) => {
    if (patch.fill?.color) lastColor.current = patch.fill.color;
    // (a pattern chosen for the next shape goes with its own stitch: another stitch keeps nothing of it)
    setNextStyleState((s) => ({ fill: { ...s.fill, ...patch.fill, color: undefined }, stroke: { ...s.stroke, ...patch.stroke } }));
  }, []);
  const styled = () => { const { type, angle, params } = nextRef.current.fill; return { fill: { type, color: lastColor.current, ...(params && params[type] ? { params, ...(angle == null ? {} : { angle }) } : {}) }, stroke: nextRef.current.stroke }; };
  const monogram = useRef(null); // (createMonogram below puts a frame round its letters)
  const shapeTool = useShapes({ hist, commit, coalesced, flush, selection, selectionRef, setSelection: setSelectionState, movable, notify, lastColor });
  monogram.current = shapeTool.tools.make;
  const artTool = useArt({ hist, engine, commit, flush, notify, movable, selectionRef, setSelection: setSelectionState, setTool, tool, mode, lastColor, setNextStyle });

  const drawTool = useDraw({ hist, engine, commit, addObjects, notify, movable, prefs, styled, lastColor, selectionRef, setSelection: setSelectionState, setTool, traceRef, setTraceNow, setPrefs });

  const createShape = useCallback((tool2, rect, point) => {
    let w, h, cx, cy;
    if (rect) { w = rect[2] - rect[0]; h = rect[3] - rect[1]; cx = (rect[0] + rect[2]) / 2; cy = (rect[1] + rect[3]) / 2; }
    else { w = h = 20; cx = point?.[0] ?? 0; cy = point?.[1] ?? 0; }
    const rings = tool2 === "ellipse" ? ellipseRings(w, h) : [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    const o = makeObject({ name: tool2 === "ellipse" ? "Ellipse" : "Rectangle", kind: tool2 === "ellipse" ? "ellipse" : "rect", rings: [rings.map((p) => [p[0] + cx, p[1] + cy])], ...styled() });
    addObjects([o]);
    setTool("select");
  }, [addObjects]);

  const [textRequest, setTextRequest] = useState(0); // goes up when words are made or opened: the next thing the person does is type
  const textToken = useRef(new Map());
  const letters = useRef(new Map()); // the outlines of the letters of the texts edited last (text.js lettersKey -> lines), so that a new shape needs no new drawing
  /** Give a text its letters: { rings, fixed } as layText makes them. */
  const placeText = useCallback((id, text, { rings, fixed }) => {
    const used = JSON.stringify(text), centred = fixed ? rings : centreRings(rings).rings;
    // The letters belong to every state of the history that has these same text settings, so undo and redo never show
    // some words with other words' letters, and drawing them is not an undo step of its own.
    hist.current.patchAll((d) => {
      let hit = false;
      const objects = d.objects.map((x) => {
        if (x.id !== id || !x.text || JSON.stringify(x.text) !== used) return x;
        hit = true;
        return dressed({ ...x, rings: centred });
      });
      return hit ? follow(bringLetters({ ...d, objects }), [id]) : d; // (a frame round the letters is made again)
    });
    force();
  }, []);

  /** An object with its letters laid again for the text settings it has now, when they are at hand (a drawn line is being dragged). */
  const relay = useCallback((o) => { const kept = letters.current.get(lettersKey(o.text)); return kept ? { ...o, rings: layText(kept, o.text).rings } : o; }, []);
  relayRef.current = relay;

  /** Draw and trace an object's text again, then swap the new letters in (keeping where the object is and how it is turned). */
  const retext = useCallback(async (id) => {
    const o = hist.current.present.objects.find((x) => x.id === id);
    if (!o || !o.text) return;
    const token = (textToken.current.get(id) || 0) + 1;
    textToken.current.set(id, token);
    try {
      const plain = plainText(o.text), kept = !plain && letters.current.get(lettersKey(o.text));
      if (kept) { placeText(id, o.text, layText(kept, o.text)); return; }
      const laid = await ringsOf(o.text, hist.current.present.alphabets), { rings, lines, missing } = laid;
      if (textToken.current.get(id) !== token) return;
      if (lines) {
        if (letters.current.size > 12) letters.current.delete(letters.current.keys().next().value);
        letters.current.set(lettersKey(o.text), lines);
        if (missing.length) notify(`These letters do not have ${missing.slice(0, 6).map((ch) => `“${ch}”`).join(", ")}${missing.length > 6 ? " and others" : ""}: left out.`);
      }
      if (!rings.length) { notify("There is nothing to stitch in that text.", "error"); return; }
      placeText(id, o.text, laid);
    } catch (e) {
      if (!e.stale) notify(`The text could not be drawn: ${e.message}`, "error");
    }
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  // (`more`: other settings than the usual ones, for words that begin with something, like letters just made)
  const createText = useCallback(async (x, y, more) => {
    const text = { ...DEFAULT_TEXT, ...more };
    const o = makeObject({ name: more?.value || "Text", kind: "text", rings: [[[-5, -3], [5, -3], [5, 3], [-5, 3]]], text, fill: { color: lastColor.current, type: "auto" }, transform: { x, y, sx: 1, sy: 1, rot: 0 } });
    addObjects([o]);
    setTool("select");
    setTextRequest((n) => n + 1);
    await retext(o.id);
  }, [addObjects, retext]);

  /** Initials in a round form with a frame, in the middle of the hoop. The letters stay chosen, so that the right ones can be typed at once. */
  const createMonogram = useCallback(async () => {
    const { hoop } = hist.current.present, text = { ...DEFAULT_TEXT, value: "ABC", font: "serif", size: Math.max(12, Math.round(Math.min(hoop.w, hoop.h) * 0.5)), shape: "seal" };
    const o = makeObject({ name: "ABC", kind: "text", rings: [[[-5, -3], [5, -3], [5, 3], [-5, 3]]], text, fill: { color: lastColor.current, type: "auto" }, transform: { x: 0, y: 0, sx: 1, sy: 1, rot: 0 } });
    addObjects([o]);
    setTool("select");
    await retext(o.id);
    monogram.current("frame", [o.id], { form: "circle", owns: {}, as: "line", margin: 3, count: 2, gap: 3, width: 1.6 });
    setSelection([o.id]);
    setTextRequest((n) => n + 1);
  }, [addObjects, retext, setSelection]);

  const editText = useCallback((id, patch) => {
    if (Object.keys(patch).length === 1 && "order" in patch) { // (only the order the letters are sewn in: they stay as they are drawn)
      mapObjects([id], (o) => ({ ...o, text: { ...o.text, order: patch.order || undefined }, rings: plainText(o.text) ? readingRings(o.rings, o.text) : o.rings }));
      return;
    }
    const now = hist.current.present.objects.find((o) => o.id === id);
    if (now && now.text && now.text.letters && !("letters" in patch) && ("value" in patch || "font" in patch)) patch = { ...patch, letters: keepLetters(now.text, { ...now.text, ...patch }) };
    const next = now && now.text ? { ...now.text, ...patch } : null, kept = next && !plainText(next) && letters.current.get(lettersKey(next));
    mapObjects([id], (o) => ({ ...o, text: { ...o.text, ...patch }, name: patch.value != null ? (String(patch.value).split("\n")[0].slice(0, 24) || "Text") : o.name }), "coalesce");
    clearTimeout(editText.timer);
    if (kept) { textToken.current.set(id, (textToken.current.get(id) || 0) + 1); placeText(id, next, layText(kept, next)); } // (the letters are there: only their places change, at once)
    else editText.timer = setTimeout(() => retext(id), 60);
  }, [mapObjects, retext, placeText]);

  const letterTool = useLetters({ hist, kept: letters, commit: coalesced, live, begin, end, force, notify, selection, setSelection, tool, setTool, retext, flush });
  splitWordsRef.current = letterTool.tools.split;

  /* ── tracing by hand ──────────────────────────────────────────────── */

  // (`of`: the line these points go on with; it stays until the points are finished or thrown away)
  const traceAdd = useCallback((pt) => setTraceNow({ ...traceRef.current, pts: [...(traceRef.current?.pts || []), pt] }), [setTraceNow]);
  const traceBack = useCallback(() => {
    const pts = traceRef.current?.pts || [];
    setTraceNow(pts.length > 1 ? { ...traceRef.current, pts: pts.slice(0, -1) } : null);
  }, [setTraceNow]);
  const traceCancel = useCallback(() => setTraceNow(null), [setTraceNow]);

  /** Close the shape being traced and make it a shape of the design, in the colour the picture has under it. */
  const traceFinish = useCallback((round) => {
    const as = traceRef.current?.of ? "line" : prefs.traceAs || "shape";
    if (as !== "shape") return drawTool.finish(as, round === true);
    const pts = traceRef.current?.pts || [];
    const ring = traceRing(pts);
    if (!ring) {
      // A line that crosses itself into equal halves (a figure of eight) has nothing inside it, however big it is.
      const crossed = pts.length >= 3 && crossesItself(tracePolyline(pts, true));
      notify(pts.length < 3 ? "Put at least three points round the shape first." : crossed ? "That outline crosses over itself, so it has no inside. Click round the edge without crossing over." : "That shape is too small to stitch. Zoom in, or make the picture bigger.");
      return false;
    }
    const d = hist.current.present;
    const seen = d.reference && refImage.current ? sampleRingColour(refImage.current.canvas, d.reference, ring) : null;
    const rgb = seen ? hexToRgb(seen) : null;
    const snap = snapOf(settings);
    const color = rgb ? (snap ? threadPicker(snap)(rgb.r, rgb.g, rgb.b) : seen) : lastColor.current;
    addObjects([makeObject({ name: nextTraceName(d.objects), kind: "shape", rings: [ring], ...styled(), fill: { ...styled().fill, color }, source: d.reference ? "hand" : undefined })]);
    setTraceNow(null);
    return true;
  }, [notify, addObjects, settings, setTraceNow, prefs.traceAs, drawTool]);

  // Leaving the tool, or the drawing for the picture or the player, throws away a shape that was not finished.
  useEffect(() => { if (tool !== "trace" || mode !== "design") setTraceNow(null); }, [tool, mode, setTraceNow]);

  /** From the Picture tab: draw the shapes yourself over the picture. */
  const startTracing = useCallback(() => { setCrop(false); setMode("design"); setTool("trace"); }, []);

  /* ── the right-click menu ─────────────────────────────────────────── */

  const openMenu = useCallback((info) => {
    if (info.kind === "object") {
      const cur = selectionRef.current;
      const ids = cur.includes(info.id) ? cur : [info.id];
      if (ids !== cur) setSelectionState(ids);
      setMenu({ x: info.x, y: info.y, kind: "object", ids });
    } else setMenu({ x: info.x, y: info.y, kind: info.kind === "cloth" ? "cloth" : "picture" });
  }, []);
  const closeMenu = useCallback(() => setMenu(null), []);
  // The menu is about the design as it was when it opened: a change, or another step or tool, closes it.
  useEffect(() => { setMenu(null); }, [design, mode, tool]);

  /* ── the picture and its conversion ───────────────────────────────── */

  /**
   * The worker has lost the tracer's answer for the picture (it was restarted after a crash, or made room for newer ones): trace the
   * picture again the way it was traced. The tracer gives the same answer for the same picture and options. True when it is back.
   */
  const remaking = useRef(null); // { token, promise } while that answer is being made again
  const remakeTrace = useCallback((lt, epoch) => {
    if (epoch !== convertToken.current) return Promise.resolve(false); // the picture went away, or another came, while the worker's answer was on its way
    if (remaking.current && remaking.current.token === lt.token) return remaking.current.promise;
    const img = refImage.current;
    if (!img || img !== lt.holder || !lt.recipe) return Promise.reject(new Error("The colours of this picture cannot be changed any more. Press Convert again."));
    const wasBusy = convertingRef.current;
    if (!wasBusy) busy(true); // the bar says the picture is being read again
    const promise = (async () => {
      try {
        const again = extractImage(img.canvas, lt.recipe.crop, 1600);
        tunePixels(again.image.data, lt.recipe.tune);
        await engine.current.trace(again.image, lt.recipe.options, "remake", lt.token);
        return epoch === convertToken.current;
      } finally {
        remaking.current = null;
        if (!wasBusy && epoch === convertToken.current) busy(false);
      }
    })();
    remaking.current = { token: lt.token, promise };
    return promise;
  }, [busy]);

  /* ── making shapes from the areas of the picture that are clicked ─── */

  const [areas, setAreas] = useState(null); // { token, set: Areas } of the last reading of the picture
  const areasRef = useRef(null);
  const loadAreas = useCallback(async () => {
    const lt = lastTrace.current, epoch = convertToken.current;
    if (!lt || (areasRef.current && areasRef.current.token === lt.token)) return;
    try {
      let out = await engine.current.areas(lt.token);
      if (out.gone && (await remakeTrace(lt, epoch))) out = await engine.current.areas(lt.token);
      if (out.gone || lastTrace.current !== lt) return;
      areasRef.current = { token: lt.token, set: new Areas(out.list, out.near) };
      setAreas(areasRef.current);
    } catch (e) {
      if (!e.stale) notify(`The areas of the picture could not be read: ${e.message}`, "error");
    }
  }, [remakeTrace, notify]);
  useEffect(() => { if (tool === "pick" && mode === "design" && hasImage && !converting) loadAreas(); }, [tool, mode, hasImage, converting, design.reference, loadAreas]);
  useEffect(() => { if (tool === "pick" && !hasImage) setTool("select"); }, [tool, hasImage]);
  const areaView = areas && design.reference && lastTrace.current && lastTrace.current.token === areas.token ? { set: areas.set, reach: prefs.pickReach || 0, ...placementOf(design.reference, lastTrace.current) } : null;

  const picked = useRef(null); // the shape the last click made: { id, ids, as }
  const pickStyle = useRef({}); // for each way of picking, the id of the last shape made that way: the next one is stitched like it
  /** Make a shape of these areas of the picture. `join`: add them to the shape the last click made. */
  const pickAreas = useCallback(async (ids, join) => {
    const a = areasRef.current, lt = lastTrace.current, d = hist.current.present;
    if (!a || !ids.length || !lt || a.token !== lt.token || !d.reference) return;
    const as = prefs.pickAs || "fill";
    const old = join && picked.current && picked.current.as === as ? d.objects.find((o) => o.id === picked.current.id) : null;
    const all = old ? [...new Set([...picked.current.ids, ...ids])] : ids;
    const at = placementOf(d.reference, lt);
    let rings = a.set.rings(all).map((r) => r.map((p) => [at.x + p[0] * at.mmPerPx, at.y + p[1] * at.mmPerPx]));
    const c = paletteRef.current[a.set.colour(all)];
    const color = old ? old.fill.color : (c && c.hex) || lastColor.current;
    const like = d.objects.find((o) => o.id === pickStyle.current[as]);
    const name = `${c ? c.name.replace(/ \(close\)$/, "") : "Area"} ${d.objects.filter((o) => o.source === "hand").length + 1}`;
    let fill = { ...(like ? like.fill : as === "turn" ? { type: "turning" } : {}), color }, stroke = { ...(like ? like.stroke : {}), color };
    let open = false;
    if (as === "middle") {
      let m;
      try { m = await engine.current.middle(rings); } catch (e) { if (!e.stale) notify(e.message, "error"); return; }
      if (!m.lines.length) { notify("That area has no middle line to follow. It is for thin shapes: a line, a stem, a letter."); return; }
      rings = m.lines;
      open = true;
      fill = { type: "none", color };
      if (!like) stroke = { ...stroke, ...(m.width >= 1 ? { type: "satin", corner: "mitre", width: Math.round(Math.min(7, m.width) * 10) / 10 } : { type: "bean", len: 2 }) };
    } else if (as === "edge") {
      fill = { type: "none", color };
      if (!like) stroke = { ...stroke, type: "satin", corner: "mitre", width: 1.5 };
    } else if (as === "solid") rings = fillHoles({ rings }).rings;
    if (as !== "middle" && as !== "edge" && !like) stroke = { ...stroke, type: "none" };
    let o = { ...makeObject({ name, rings, fill, stroke, source: "hand" }), ...(open ? { open: true } : {}) };
    if (old) o = { ...old, rings: o.rings, transform: o.transform };
    commit((now) => {
      if (old) return { ...now, objects: now.objects.map((x) => (x.id === old.id ? o : x)) };
      const list = now.objects.slice();
      list.splice(placeFor(list, o, objectBox), 0, o);
      return { ...now, objects: list };
    });
    picked.current = { id: o.id, ids: all, as };
    pickStyle.current[as] = o.id;
    setSelectionState([o.id]);
  }, [prefs.pickAs, commit, notify]);
  const startPicking = useCallback(() => { setCrop(false); setMode("design"); setTool("pick"); }, []);
  /** Take away the shapes the picture was turned into, to make them by hand instead. */
  const clearPictureShapes = useCallback(() => {
    const ids = hist.current.present.objects.filter((o) => o.source === "image").map((o) => o.id);
    if (!ids.length) return;
    commit((d) => ({ ...d, objects: d.objects.filter((o) => o.source !== "image") }));
    sanitize();
    notify(`${ids.length} shapes taken away. Click the areas you want. Ctrl+Z brings the shapes back.`);
  }, [commit, sanitize, notify]);
  /** Choose every shape the picture gave in one of its colours. */
  const selectColour = useCallback((index) => {
    const ids = hist.current.present.objects.filter((o) => o.source === "image" && o.pal === index && !o.locked).map((o) => o.id);
    if (!ids.length) { notify("No shape of the design has that colour."); return; }
    setCrop(false); setMode("design"); setTool("select"); setSelectionState(ids);
  }, [notify]);

  /** Choose everything that is sewn in one thread, inside or line. */
  const chooseThread = useCallback((hex) => {
    const same = (c) => String(c).toLowerCase() === hex.toLowerCase(), is = (part) => part.type !== "none" && same(part.color);
    const ids = hist.current.present.objects.filter((o) => o.visible && !o.locked && (o.photo ? [...(o.photo.colours || []), o.photo.ink].some(same) : is(o.fill) || is(o.stroke))).map((o) => o.id);
    if (!ids.length) { notify("No shape that can be changed is sewn in that thread."); return; }
    setTool("select"); setSelectionState(ids);
  }, [notify]);

  /* ── the picture sewn as a photograph ─────────────────────────────── */
  const showShapes = useCallback((ids) => { setCrop(false); setMode("design"); setTool("select"); setSelectionState(ids); }, []);
  const unstamp = useCallback((d) => stampMadeFor(d, undefined), []); // (the colour list belongs to shapes: a photograph has none)
  const photo = usePhoto({ hist, engine, refImage, lastTrace, paletteRef, settingsRef, traceInfo, crop, design, commit, coalesced, notify, show: showShapes, placeShapes, unstamp });

  /**
   * The shapes of a trace for these colour choices, made in the worker (it holds the tracer's answer; the page holds only where it came
   * from, `lt`: the last conversion's unless another is given). Resolves to the palette to show and `change(design)`, which puts the
   * shapes into a design: all of them for a fresh conversion, otherwise only the colours that were turned on or off (so the person's
   * edits to the other shapes, and the order everything is sewn in, are left alone). Resolves to null when nothing is to be put in: no
   * trace, or a newer request, another conversion or another picture came first, so this answer is old.
   */
  const traceUpdate = useCallback(async (skipSet, includeSet, snap, fabric, fresh, lt = lastTrace.current, amend = false, lined = null) => {
    const ref = hist.current.present.reference;
    if (!lt || !ref) return null;
    const epoch = convertToken.current;
    const seq = ++shapesSeq.current;
    // The shapes go where the picture is NOW: it may have been moved, resized or cropped since it was converted.
    const at = placementOf(ref, lt);
    const before = paletteRef.current;
    const job = { token: lt.token, skip: [...skipSet], include: [...includeSet], snap, fabric, originX: at.x, originY: at.y, mmPerPx: at.mmPerPx, before: fresh ? null : before, fresh, maxColors: lt.maxColors, detailThick: !!lt.thick };
    let out;
    try {
      out = await engine.current.shapes(job);
      if (out.gone) {
        if (!(await remakeTrace(lt, epoch)) || seq !== shapesSeq.current) return null;
        out = await engine.current.shapes(job);
        if (out.gone) throw new Error("The colours of the picture could not be read again. Press Convert again.");
      }
    } catch (e) {
      if (e.stale) return null;
      throw e;
    }
    if (seq !== shapesSeq.current || epoch !== convertToken.current) return null;
    // Not in the middle of a drag (a shape being moved, a number being typed): putting the shapes in now would cut it into two steps of the history.
    // Shapes made for the cloth that is still being chosen (`amend`) are no step of their own: they go into that drag.
    const ownDrag = () => amend && hist.current.present === clothPick.current;
    for (let waited = 0; hist.current.dragging && !ownDrag() && waited < 600; waited++) {
      await new Promise((r) => setTimeout(r, 60));
      if (seq !== shapesSeq.current || epoch !== convertToken.current) return null;
    }
    const made = out.objects, rank = new Map(out.rank), pal = out.palette;
    const stamp = { token: lt.token, fabric, skip: skipSet, include: includeSet, palette: pal, key: colourKey(pal, skipSet, includeSet) };
    return {
      palette: pal,
      fabric,
      details: out.details || null, // the fine lines and dots that went in with these shapes, counted (null: none)
      change: (d) => {
        if (!d.reference) return d;
        // The picture may have been moved or resized while the shapes were made: they go where it is by now (as the shapes already there did).
        const now = placementOf(d.reference, lt);
        const placed = now.x === at.x && now.y === at.y && now.mmPerPx === at.mmPerPx ? made : placeShapes(made, at, now);
        const objects = lined && lined.size ? placed.map((o) => (lined.has(o.pal) && o.layer !== "detail" ? asLine(o) : o)) : placed; // (colours that are sewn as lines)
        const list = mergeTraceObjects(d.objects, objects, { fresh, before, after: pal, rank });
        let next = list === d.objects ? d : { ...d, objects: list };
        // A new conversion takes the cloth from the picture (a white logo on black is for a black shirt), unless the person chose the cloth.
        if (fresh && fabric && d.fabricAuto !== false && fabric !== next.fabricColor) next = { ...next, fabricColor: fabric };
        const was = madeFor(next);
        return was && was.token === stamp.token && was.fabric === stamp.fabric && was.key === stamp.key ? next : stampMadeFor(next, stamp);
      },
    };
  }, [remakeTrace]);

  /**
   * `onLand` runs when the shapes are in the design, in the same step, with everything else the conversion found out. Resolves to whether they were put in.
   * `amend`: the shapes are for the cloth alone, so they are no step of their own: they go into the design as it is (with the cloth change that
   * asked for them), and one undo takes back both. Otherwise they are a step.
   */
  const applyTrace = useCallback(async (skipSet, includeSet, snap, fabric, fresh = false, lt = lastTrace.current, onLand = null, amend = false, lined = null) => {
    const u = await traceUpdate(skipSet, includeSet, snap, fabric, fresh, lt, amend, lined);
    if (!u) return false;
    // The cloth was changed while these shapes were made: they are for the old one. Make them again for the new one.
    if (!fresh && hist.current.present.fabricColor !== u.fabric) { syncSoon(); return false; }
    if (fresh) {
      const old = lastTrace.current;
      lastTrace.current = lt;
      if (old && old.token !== lt.token) releaseTokens([old.token]); // the reading this one replaces is no use to anything now
    }
    showPalette(u.palette);
    chooseColours(skipSet, includeSet);
    if (amend) live(u.change); else commit(u.change);
    if (fresh) setSelectionState([]); else sanitize();
    if (onLand) onLand(u);
    return true;
  }, [traceUpdate, showPalette, chooseColours, live, commit, sanitize, syncSoon, releaseTokens]);

  /** Make the shapes in the design agree with the colour choices and the cloth as they are now (a colour was switched, the cloth was changed). */
  const syncShapes = useCallback(async () => {
    const d = hist.current.present, lt = lastTrace.current;
    if (convertingRef.current || !lt || !d.reference) return; // a conversion on its way brings its own shapes
    const made = madeFor(d);
    if (!made || made.token !== lt.token) { // shapes that are not from the last reading of the picture: its colours cannot be changed on them
      wantRef.current = chosenRef.current;
      setPalette(paletteRef.current);
      return;
    }
    const want = wantRef.current;
    // Only the cloth changed: the shapes made for it complete that step. A colour switched on or off is a step of its own.
    const amend = want === chosenRef.current;
    shapesBusy.current++;
    try {
      await applyTrace(want.skip, want.include, snapOf(settingsRef.current), d.fabricColor, false, lt, null, amend);
    } catch (e) {
      // The shapes could not be made: show the colour list as the design really is.
      wantRef.current = chosenRef.current;
      setPalette(paletteRef.current);
      notify(e.message || "The colours could not be changed.", "error");
    } finally {
      shapesBusy.current--;
    }
  }, [applyTrace, notify]);
  syncShapesRef.current = syncShapes;

  /**
   * `fit`: a picture that has just been placed is made as big as the hoop allows (what is stitched, not the picture's margins), and read at that size. A quick look at a
   * small copy finds the size (and whether to look for a person in it), so the picture is read once, not once for every thing that is found out about it.
   * `fit === "hoop"` is the person pressing "Make it fill the hoop": the same, but the picture may also be made smaller (it was bigger than the hoop) and bigger
   * than a new picture is ever made (up to 10 times; a hoop picked after the picture can be many times its size).
   */
  const runConvert = useCallback(async (override = {}, fit = false) => {
    const d = hist.current.present;
    const ref0 = d.reference;
    const img = refImage.current;
    if (!ref0 || !img) return;
    const s = { ...settings, ...override };
    // What was chosen for each colour (left out, sewn as a line) stays, when the same picture is read again. Taken now: the list is another one when the reading is done.
    const chosen = fit === true ? { off: [], on: [], line: [] } : choicesOf(paletteRef.current, chosenRef.current.skip, chosenRef.current.include, d.objects);
    const token = ++convertToken.current;
    clearTimeout(fabricTimer.current); // the shapes about to be made are for the cloth as it is when they land
    busy(true);
    setConvertError(null);
    // The tracer's answers stay in the worker, each under a token the page makes up: the one this conversion uses is kept, the others let go.
    const made = [];
    const newToken = () => { const t = newId(); made.push(t); tokens.current.add(t); return t; };
    let landed = false, used = null, cloth = null, stepped = false;
    try {
      let ref = ref0;
      const first = extractImage(img.canvas, ref0.crop, 1600);
      const scale = first.scale;
      let unused = first.image;
      const plain = () => { const c = unused || extractImage(img.canvas, ref0.crop, 1600).image; unused = null; return c; }, tune = { light: s.light, contrast: s.contrast, vivid: s.vivid };
      const copy = () => { const c = plain(); tunePixels(c.data, tune); return c; }; // (with the light and contrast that were set; a person is looked for in the picture as it is)
      // (a copy goes to the worker, its memory moves over: each job takes a new one)
      const late = () => token !== convertToken.current;
      let mmPerPx = ref.mmPerPx / scale;
      // A person found in a photograph (this crop of it) is cut out of its background, and its hair, skin and clothes get colours of their own: the tracer
      // is given the region map the finder made. What was found is kept with the picture, so a slider moved later does not look again.
      const seekKey = personKey(ref0.crop);
      const lookForPerson = s.people !== false && s.background !== "none" && (s.kind === "auto" || s.kind === "photo");
      const withPerson = (o, mm) => {
        const at = lookForPerson && img.person && img.person.key === seekKey ? personAt(img.person, mm) : null;
        return at ? { ...o, regions: at.regions, ...(at.anchors ? { regionAnchors: at.anchors } : {}) } : o;
      };
      const unasked = () => lookForPerson && !(img.person && img.person.key === seekKey);
      /** Is there a person in this photograph? (A few seconds, once for this picture.) */
      const seekPerson = async () => {
        const busyWith = newId(), { progress } = engine.current;
        progress.set(busyWith, "person");
        try {
          const found = await findPerson(plain());
          if (late()) return false;
          img.person = { key: seekKey, regions: found ? found.regions : null, faces: found ? found.faces : [], anchors: found ? found.anchors : [] };
          return !!found;
        } finally { progress.end(busyWith); }
      };
      // the cloth the picture was made for: a dark or coloured background means that garment, unless the person chose the cloth
      const now0 = hist.current.present;
      const clothOf = (r) => (now0.fabricAuto === false ? now0.fabricColor : clothFromTrace(r) || DEFAULT_CLOTH);

      // The quick look, for a new size or for a photograph nobody has looked for a person in.
      let next = ref0;
      if (fit || (unasked() && (s.kind === "photo" || img.kept?.info?.kind === "photo"))) {
        const look = () => engine.current.look(copy(), withPerson(traceOptions(s, mmPerPx), mmPerPx), "picture");
        let seen = await look();
        if (late()) return;
        if (unasked() && seen.stats.kind === "photo") {
          const found = await seekPerson();
          if (late()) return;
          if (found && fit) { seen = await look(); if (late()) return; } // (what is stitched is the person, then)
        }
        if (fit) {
          const box = contentBox(seen, { originX: ref0.x, originY: ref0.y, mmPerPx, fabric: clothOf(seen) });
          const k = fillScale(box, now0.hoop, fit === "hoop" ? { most: 10, shrink: true } : undefined);
          // bigger, with what is stitched in the middle of the hoop
          if (k !== 1) next = { ...ref0, mmPerPx: ref0.mmPerPx * k, x: -((box.x0 + box.x1) / 2 - ref0.x) * k, y: -((box.y0 + box.y1) / 2 - ref0.y) * k };
        }
      }

      // The reading, at the size it will be sewn at: thin lines and small lettering keep more of themselves in a bigger design.
      const mm = next.mmPerPx / scale;
      let opts, tok, res;
      const read = async () => {
        opts = withPerson(traceOptions(s, mm), mm);
        tok = newToken();
        res = await engine.current.trace(copy(), opts, "picture", tok);
      };
      await read();
      if (late()) return;
      if (unasked() && res.stats?.kind === "photo") { // (it was not taken for a photograph before)
        const found = await seekPerson();
        if (late()) return;
        if (found) { await read(); if (late()) return; }
      }
      // only when the person has not changed the picture (crop, move, size) while it was being looked at: theirs wins
      if (next !== ref0 && sameReference(hist.current.present.reference, ref0)) {
        // the small copy may have missed something thin at the edge, so the stitched part may reach a little further than
        // measured: if it does not fit, scale the picture down a touch (no new trace is needed for that) and put it in the middle
        let fitted = next;
        const box2 = contentBox(res, { originX: next.x, originY: next.y, mmPerPx: mm, fabric: clothOf(res) });
        if (box2) {
          const k2 = Math.min(1, (now0.hoop.w * 0.94) / (box2.x1 - box2.x0), (now0.hoop.h * 0.94) / (box2.y1 - box2.y0));
          const mx = next.x + ((box2.x0 + box2.x1) / 2 - next.x) * k2, my = next.y + ((box2.y0 + box2.y1) / 2 - next.y) * k2;
          fitted = { ...next, mmPerPx: next.mmPerPx * k2, x: next.x - mx, y: next.y - my };
        }
        commit((dd) => ({ ...dd, reference: fitted, objects: placeShapes(dd.objects, ref0, fitted) })); // a shape traced by hand meanwhile goes with the picture
        if (traceRef.current) {
          // ...and so do the points of one that is not finished yet
          const sc = fitted.mmPerPx / ref0.mmPerPx;
          setTraceNow({ ...traceRef.current, pts: traceRef.current.pts.map((p) => [fitted.x + (p[0] - ref0.x) * sc, fitted.y + (p[1] - ref0.y) * sc, ...p.slice(2)]) });
        }
        ref = fitted;
        mmPerPx = fitted.mmPerPx / scale;
        stepped = true;
      }
      used = tok;
      const lt = { token: tok, scale, crop: { x: Math.round(ref.crop.x), y: Math.round(ref.crop.y) }, holder: img, maxColors: typeof s.colors === "number" ? Math.min(s.colors, s.maxColors) : s.maxColors, thick: !!s.detailThick, recipe: { crop: { x: ref0.crop.x, y: ref0.crop.y, w: ref0.crop.w, h: ref0.crop.h }, options: opts, tune } };
      const perWorkPx = mmPerPx * (res.stats?.scale || 1); // millimetres a pixel of the tracer's own (maybe shrunk) copy is
      const droppedMm2 = ((res.stats?.removedSliverPixels || 0) + (res.stats?.removedSpeckPixels || 0)) * perWorkPx * perWorkPx;
      // the face the person finder found: how wide it and one eye are, in the picture's own pixels (the panel multiplies by the picture's size NOW), and a crop that frames it
      const faceNow = lookForPerson && img.person && img.person.key === seekKey ? faceOf(img.person, scale) : null;
      const faceCrop = faceNow && faceNow.box ? { x: Math.round(ref0.crop.x + faceNow.box[0] / scale), y: Math.round(ref0.crop.y + faceNow.box[1] / scale), w: Math.round((faceNow.box[2] - faceNow.box[0]) / scale), h: Math.round((faceNow.box[3] - faceNow.box[1]) / scale) } : null;
      const info = { kind: res.stats?.kind || "logo", lettering: res.stats?.lettering || null, person: res.stats?.person ?? null, widenedMm2: (res.stats?.widenedPixels || 0) * perWorkPx * perWorkPx, letters: res.stats?.strokeCount || 0, letterMm: res.stats?.strokeMedianMm || 0, widthMm: ref.crop.w * ref.mmPerPx, face: faceNow ? faceNow.face : null, faceCrop };
      const nextSkip = placesOf(res.palette, chosen.off), nextInclude = placesOf(res.palette, chosen.on), lined = placesOf(res.palette, chosen.line);
      cloth = clothOf(res);
      // The shapes are made in the worker. What was found out, the colour list and the shapes land together, in one step.
      landed = await applyTrace(nextSkip, nextInclude, snapOf(s), cloth, true, lt, (u) => {
        const done = { ...info, details: (u && u.details) || null }; // (what the fine lines and dots came to once they were checked against the colours)
        setDropped(droppedMm2);
        setTraceInfo(done);
        // The picture remembers its last reading, so that undo and redo past the conversion (or past the picture) can give the colour tools back.
        img.kept = { trace: lt, palette: paletteRef.current, skip: nextSkip, include: nextInclude, info: done, dropped: droppedMm2 };
      }, fit === "hoop" && stepped, lined); // "Make it fill the hoop" is ONE step to undo: the bigger picture and its new shapes together (a new picture keeps its two)
    } catch (e) {
      if (!e.stale) setConvertError(e.message || "The picture could not be converted.");
    } finally {
      const dead = landed ? made.filter((t) => t !== used) : made;
      releaseTokens(dead);
      if (token === convertToken.current) {
        busy(false);
        if (landed && hist.current.present.fabricColor !== cloth) syncSoon(); // the person picked another cloth while the shapes were made
      }
    }
  }, [settings, applyTrace, busy, syncSoon, commit, setTraceNow, releaseTokens]);

  const changeSettings = useCallback((patch, convertNow = true) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      if ("threads" in patch || "useThreads" in patch) write(THREADS_KEY, { list: next.threads, use: next.useThreads !== false });
      return next;
    });
    if (convertNow && refImage.current) {
      // A slider sends many values as it moves: convert once it has rested a moment, not for each one.
      clearTimeout(convertTimer.current);
      // Only the threads changed: the picture is not read again (seconds); its shapes are made again from the reading the worker keeps.
      const onlyThreads = Object.keys(patch).every((k) => k === "threads" || k === "useThreads");
      convertTimer.current = setTimeout(() => (onlyThreads ? remapRef.current(patch) : runConvertRef.current({ ...patch })), 150);
    }
  }, []);
  const runConvertRef = useRef(runConvert);
  runConvertRef.current = runConvert;
  const remapRef = useRef(null);
  /**
   * The person's threads changed (added, taken away, switched on or off): the shapes are made again in the new colours from the reading of the
   * picture the worker has kept, which is quick. Like "Convert again", it replaces the shapes made from the picture (Undo brings them back).
   * With no reading to go on (a conversion is running, a design opened from a file, shapes from an older reading) the picture is read again.
   */
  const remapThreads = useCallback(async (patch) => {
    const d = hist.current.present, lt = lastTrace.current, asPhoto = pictureAsPhoto(d);
    if (asPhoto) { if (!asPhoto.photo.hand) photo.setPhotoColours(asPhoto.id, asPhoto.photo.n || 8); return; } // (the picture is sewn as a photograph: only its threads are chosen again)
    const made = madeFor(d);
    if (convertingRef.current || !lt || !d.reference || !made || made.token !== lt.token) { runConvertRef.current({ ...patch }); return; }
    const s = { ...settingsRef.current, ...patch };
    busy(true);
    try {
      await applyTrace(chosenRef.current.skip, chosenRef.current.include, snapOf(s), d.fabricColor, true, lt);
    } catch (e) {
      notify(e.message || "The threads could not be used. Press Convert again.", "error");
    } finally {
      busy(false);
    }
  }, [applyTrace, busy, notify]);
  remapRef.current = remapThreads;
  /** Make the picture (and the shapes made from it) as big as the hoop allows and read it again at that size: where the extra detail of a bigger hoop comes from. */
  const fitToHoop = useCallback(() => { if (!photo.fitPhoto()) runConvertRef.current({}, "hoop"); }, [photo.fitPhoto]);

  /**
   * Crop the picture to the head and shoulders round the face the person finder found (traceInfo.faceCrop, in the picture's own pixels), then make the result
   * fill the hoop: a face that is a small part of a picture is a few millimetres wide on the cloth, and eyes that small cannot be sewn.
   * One step to undo for the crop; the conversion that follows is its own.
   */
  const cropToFace = useCallback(() => {
    const old = hist.current.present.reference;
    const box = traceInfo && traceInfo.faceCrop;
    if (!old || !box || !refImage.current) return;
    flush();
    const x = Math.max(0, Math.min(old.srcW - 1, box.x)), y = Math.max(0, Math.min(old.srcH - 1, box.y));
    const nc = { x, y, w: Math.max(1, Math.min(old.srcW - x, box.w)), h: Math.max(1, Math.min(old.srcH - y, box.h)) };
    commit((dd) => {
      const r = dd.reference;
      if (!r) return dd;
      return { ...dd, reference: { ...r, crop: nc, x: r.x + (nc.x - r.crop.x) * r.mmPerPx, y: r.y + (nc.y - r.crop.y) * r.mmPerPx } };
    });
    setCrop(false);
    setTimeout(() => runConvertRef.current({}, "hoop"), 0);
  }, [traceInfo, commit, flush]);

  // Turn a colour of the picture on or off. A colour that matches the cloth starts off; turning it on is remembered in `include`.
  const toggleSkip = useCallback((index) => {
    if (convertingRef.current) return; // the picture is being read: the colours it has are not known until it is done
    const entry = palette.find((p) => p.index === index);
    if (!entry || entry.background) return;
    const nextSkip = new Set(wantRef.current.skip), nextInclude = new Set(wantRef.current.include);
    if (entry.skipped) { nextSkip.delete(index); if (entry.sameAsCloth) nextInclude.add(index); }
    else { nextSkip.add(index); nextInclude.delete(index); }
    wantRef.current = { skip: nextSkip, include: nextInclude };
    // The switch answers at once; the shapes follow when the worker has made them (a quick run of switches is made once, for the last).
    setPalette((pal) => pal.map((p) => (p.index === index ? { ...p, skipped: !entry.skipped } : p)));
    syncShapes();
  }, [palette, syncShapes]);

  /** The shapes of a colour of the picture filled, or sewn as lines. */
  const colourAs = useCallback((index, way) => commit((d) => ({ ...d, objects: sewColourAs(d.objects, index, way) })), [commit]);
  /** Make two colours of the picture one: the first becomes the second, and the picture is read again (no seam is left where they met). */
  const joinColours = useCallback((from, to) => {
    const at = (i) => paletteRef.current.find((p) => p.index === i), a = at(from), b = at(to);
    if (!a || !b || a === b || !a.own || !b.own) return;
    changeSettings({ joins: [...(settingsRef.current.joins || []), { from: a.own, to: b.own, names: [a.name, b.name] }] });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const splitColours = useCallback((k) => changeSettings({ joins: (settingsRef.current.joins || []).filter((_, i) => i !== k) }), []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Change the colour of the cloth: it is how the design is shown, and picture colours that match it are not stitched. */
  const setFabricColor = useCallback((hex) => {
    // The cloth changes on screen at once. Dragging through the colours is one undo step, not one for every colour passed.
    coalesced((d) => ({ ...d, fabricColor: hex, fabricAuto: false }));
    clothPick.current = hist.current.present;
    // Which colours of the picture are left out follows once the cloth has rested on a colour for a moment (only the newest answer is used).
    if (lastTrace.current) syncSoon();
  }, [coalesced, syncSoon]);

  const [pictureCount, setPictureCount] = useState(0); // goes up when a picture is put on the table
  const loadPictureFile = useCallback(async (file) => {
    try {
      const pic = await loadPicture(file);
      const holder = { canvas: pic.canvas, name: pic.name, svg: pic.svg };
      const picId = newId();
      const inUse = hist.current.present.reference?.pic;
      const inUseHolder = inUse && pictures.current.get(inUse);
      if (inUseHolder) { pictures.current.delete(inUse); pictures.current.set(inUse, inUseHolder); } // the picture on the table is the last to be let go
      pictures.current.set(picId, holder);
      while (pictures.current.size > KEEP_PICTURES) pictures.current.delete(pictures.current.keys().next().value); // the oldest goes first
      refImage.current = holder;
      setHasImage(true);
      const d = hist.current.present;
      // About 80% of the hoop's width, never wider than 160 mm to start with.
      const aspect = pic.width / pic.height;
      const maxW = Math.min(160, d.hoop.w * 0.8), maxH = d.hoop.h * 0.8;
      const wMm = Math.min(maxW, maxH * aspect);
      const mmPerPx = wMm / pic.width;
      const reference = {
        name: pic.name, srcW: pic.width, srcH: pic.height, mmPerPx, crop: { x: 0, y: 0, w: pic.width, h: pic.height },
        x: -wMm / 2, y: -(pic.height * mmPerPx) / 2, opacity: 1, visible: true, pic: picId,
      };
      flush();
      cancelConversion(); // a conversion of the picture that was here must not land on this one
      // The old picture's own shapes go; what was traced over it by hand stays, as shapes of their own (they belong to no picture now).
      commit((dd) => ({
        ...dd,
        name: dd.name === "Untitled design" ? fileSafe(pic.name, "Untitled design") : dd.name,
        objects: dd.objects.filter((o) => o.source !== "image").map((o) => (o.source === "hand" ? { ...o, source: undefined } : o)),
        reference,
      }));
      setMode("picture");
      setPictureCount((n) => n + 1);
      setCrop(false);
      setSettings((s) => ({ ...s, ...TUNE, joins: [] })); // (they were for the picture before)
      setTimeout(() => runConvertRef.current({ ...TUNE, joins: [] }, true), 0);
    } catch (e) {
      notify(e.message || "That file could not be opened.", "error");
    }
  }, [commit, flush, notify, cancelConversion]);

  /** Move or scale the picture; the shapes made from it go with it. */
  const placeReference = useCallback((next) => {
    live((d) => {
      const old = d.reference;
      if (!old) return d;
      return { ...d, reference: next, objects: placeShapes(d.objects, old, next) };
    });
  }, [live]);

  const cropReference = useCallback((next) => live((d) => ({ ...d, reference: next })), [live]);

  const setReference = useCallback((patch, how = "coalesce") => {
    const apply = (d) => {
      if (!d.reference) return d;
      const next = { ...d.reference, ...patch };
      return { ...d, reference: next };
    };
    (how === "coalesce" ? coalesced : commit)(apply);
  }, [coalesced, commit]);

  /** Set the picture's width in millimetres (the shapes made from it follow), keeping its centre. */
  const setReferenceWidth = useCallback((wMm) => {
    coalesced((d) => {
      const old = d.reference;
      if (!old || !(wMm > 1)) return d;
      const curW = old.crop.w * old.mmPerPx;
      const s = wMm / curW;
      const mmPerPx = old.mmPerPx * s;
      const cx = old.x + curW / 2, cy = old.y + (old.crop.h * old.mmPerPx) / 2;
      const next = { ...old, mmPerPx, x: cx - (old.crop.w * mmPerPx) / 2, y: cy - (old.crop.h * mmPerPx) / 2 };
      return {
        ...d,
        reference: next,
        objects: d.objects.map((o) => (followsPicture(o) ? moveObject(scaleObjectAbout(o, s, s, cx, cy), 0, 0) : o)),
      };
    });
  }, [coalesced]);

  /**
   * Take the picture off the table. The shapes made from it and traced over it stay, as shapes of their own (they no longer follow
   * a picture), unless `withShapes`, which deletes them too. One step of the history: undo brings the picture back (it is still in
   * `pictures`), and its shapes with it.
   */
  const removeReference = useCallback((withShapes = false) => {
    if (!hist.current.present.reference) return;
    flush();
    // What the conversion found (its colour list) goes with the picture, so undo can give it back.
    if (refImage.current) refImage.current.kept = { trace: lastTrace.current, palette: paletteRef.current, skip, include, info: traceInfo, dropped };
    cancelConversion();
    refImage.current = null;
    setHasImage(false);
    commit((d) => ({
      ...d,
      reference: null,
      objects: withShapes ? d.objects.filter((o) => !followsPicture(o)) : d.objects.map((o) => (followsPicture(o) ? { ...o, source: undefined } : o)),
    }));
    sanitize();
    setMode("design");
    setCrop(false);
    notify(withShapes ? "Picture and its shapes deleted. Ctrl+Z brings them back." : "Picture deleted. Its shapes are still here. Ctrl+Z brings it back.");
  }, [commit, flush, cancelConversion, sanitize, notify, skip, include, traceInfo, dropped]);

  /* ── the stitch engine ────────────────────────────────────────────── */

  const lastMs = useRef(350); // how long the last stitching took
  const wantStitches = design.objects.some((o) => o.visible);
  useEffect(() => {
    if (dragging) return undefined;
    if (!wantStitches) { if (!importedRef.current) setStitches(null); setGenError(null); return undefined; }
    importedRef.current = false; // the design has shapes now: its own stitches replace an opened file's
    let cancelled = false;
    const t = setTimeout(async () => {
      setGenerating(true);
      try {
        const res = await engine.current.generate(engineDesign(design), {});
        if (cancelled) return;
        setStitches({ ...res, for: design });
        lastMs.current = res.ms;
        setGenError(null);
      } catch (e) {
        if (!cancelled && !e.stale) setGenError(e.message || "The stitches could not be made.");
      } finally {
        if (!cancelled) setGenerating(false);
      }
    }, Math.min(350, Math.max(70, lastMs.current * 1.5))); // (only what changed is sewn again, so most changes can show at once; a slow one waits until the person pauses)
    return () => { cancelled = true; clearTimeout(t); };
  }, [design, dragging, wantStitches]);

  const summary = useMemo(() => (stitches ? summarize(stitches.flat, stitches.threads, { standIn: !!stitches.standIn, stops: stitches.stops }) : null), [stitches]);
  const stale = !!stitches && !stitches.imported && stitches.for !== design;
  const hoopings = useHoopings({ engine, design, stitches, stale, soon: mode === "stitches", commit }), { parts, inParts, partsReady } = hoopings;
  const sewn = (mode === "stitches" && hoopings.part) || stitches; // what is on the stage and in the player: the whole design, or one part of it

  /* ── simulation ───────────────────────────────────────────────────── */

  const simRef = useRef(sim);
  simRef.current = sim;
  useEffect(() => {
    if (!sim.playing || !sewn) return undefined;
    let raf = 0;
    let last = performance.now();
    const total = sewn.flat.length / 3;
    const tick = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const cur = simRef.current;
      const pos = Math.min(total, (cur.pos ?? 0) + cur.speed * dt);
      if (pos >= total) { setSim({ ...cur, pos: null, playing: false }); return; }
      setSim({ ...cur, pos });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [sim.playing, sewn]);

  const playSim = useCallback(() => setSim((s) => ({ ...s, playing: true, pos: s.pos == null || s.pos >= (sewn?.flat.length || 0) / 3 ? 0 : s.pos })), [sewn]);
  const pauseSim = useCallback(() => setSim((s) => ({ ...s, playing: false })), []);
  const stopSim = useCallback(() => setSim((s) => ({ ...s, playing: false, pos: null })), []);
  const seekSim = useCallback((pos) => setSim((s) => ({ ...s, playing: false, pos })), []);
  const setSimSpeed = useCallback((speed) => setSim((s) => ({ ...s, speed })), []);

  /* ── files ────────────────────────────────────────────────────────── */

  // Files and sheets are made from the stitches centred on the hoop's middle, unless the person turned that off.
  const forFile = useCallback((st) => {
    const { settings, hoop } = hist.current.present, placed = settings?.centre === false ? st : centreStitches(st);
    return settings?.hoopOut ? bringForward(placed, hoop) : placed;
  }, []);
  /** The files a design is saved as: one, or one for every part of it. Each: { name, stitches, label (the name inside the file, of at most 16 letters) }. */
  const filesOf = useCallback(() => {
    const { name, settings } = hist.current.present;
    if (!inParts) return [{ name, stitches: forFile(stitches) }];
    return parts.places.map((p, i) => ({ name: `${name}-${i + 1}`, label: `${fileSafe(name).slice(0, 13)}-${i + 1}`, stitches: settings?.hoopOut ? bringForward(partStitches(p), parts.hoop) : partStitches(p) }));
  }, [forFile, stitches, inParts, parts]);

  const exportFormats = useCallback(async (formatIds, options = {}) => {
    if (!stitches || !summary?.stitches) { notify("There are no stitches to save yet.", "error"); return false; }
    if (!partsReady) { notify("The parts for the smaller hoop are still being worked out. Try again in a moment.", "error"); return false; }
    setExporting(true);
    const names = [];
    try {
      for (const part of filesOf()) for (const id of formatIds) {
        const f = await buildFile(id, { ...hist.current.present, name: part.name }, part.stitches, { ...(part.label ? { title: part.label } : {}), ...options });
        downloadBlob(f.blob, f.filename);
        names.push(f.filename);
        await new Promise((r) => setTimeout(r, 250)); // browsers ask before more than one download in a burst
      }
      notify(names.length === 1 ? `Saved ${names[0]}.` : `Saved ${names.length} files.`);
      return names;
    } catch (e) {
      notify(`Could not make the file: ${e.message}`, "error");
      return false;
    } finally {
      setExporting(false);
    }
  }, [stitches, summary, notify, filesOf, partsReady]);

  const exportPreview = useCallback(async () => {
    if (!stitches) return;
    try {
      const p = await buildPreview(hist.current.present, forFile(stitches), { fabricColor: hist.current.present.fabricColor });
      downloadBlob(p.blob, p.filename);
    } catch (e) { notify(`Could not make the picture: ${e.message}`, "error"); }
  }, [stitches, notify, forFile]);

  const printProduction = useCallback(async (ext = "dst") => {
    if (!stitches || !summary || !partsReady) return;
    try {
      const p = await buildPreview(hist.current.present, forFile(stitches), { fabricColor: "#ffffff", pxPerMm: 8 });
      const url = p.canvas.toDataURL("image/png");
      const html = productionSheetHtml(hist.current.present, summary, url, { fabricLabel: (FABRICS[hist.current.present.fabric] || {}).label, fileNames: filesOf().map((f) => `${fileSafe(f.name)}.${ext}`), centred: hist.current.present.settings?.centre !== false, parts: inParts ? parts : null, pictureBox: p.box });
      if (!printSheet(html)) notify("Your browser blocked the print window. Allow pop-ups for this site and try again.", "error");
    } catch (e) { notify(`Could not make the sheet: ${e.message}`, "error"); }
  }, [stitches, summary, notify, forFile, filesOf, inParts, parts, partsReady]);

  /** The pieces of cloth for the appliqués as a drawing in real size, for a cutting machine. */
  const exportPieces = useCallback(() => {
    const d = cutterDrawing(hist.current.present);
    if (!d) { notify("There is no appliqué in this design.", "error"); return; }
    downloadBlob(new Blob([d.svg], { type: "image/svg+xml" }), d.filename);
    notify(`Saved ${d.count === 1 ? "the piece of cloth" : `${d.count} pieces of cloth`} in real size.`);
  }, [notify]);

  const files = useFiles({ hist, loadFormats, flatten, put: handle.put, addDesign: handle.addDesign, commit, notify, refImage, unstamp, show: showPalette, setSelection: setSelectionState, setMode });

  const names = useNames({ hist, engine, forFile, notify, createText });
  const ways = useWays({ hist, engine, design, commit, coalesced, flush, forFile, notify, selectionRef });

  const saveDesignFile = useCallback(() => {
    const d = hist.current.present;
    downloadBlob(new Blob([serializeDesign(d)], { type: "application/json" }), `${fileSafe(d.name)}.kazi-design.json`);
    savedRef.current = d;
  }, []);

  /** Open a machine embroidery file (DST, PES, ...) to look at it, see its numbers, or save it as another type. */
  const openStitchFileNow = useCallback(async (file) => {
    try {
      const { readPattern, formatForFilename } = await loadFormats();
      const id = formatForFilename(file.name);
      if (!id) throw new Error("That kind of file cannot be opened here.");
      const pattern = readPattern(id, new Uint8Array(await file.arrayBuffer()));
      if (!pattern.stitches.some((st) => st[2] === 0)) throw new Error("There are no stitches in that file.");
      const flat = flatten(pattern.stitches);
      // Centre it on the hoop's middle, where a machine expects a design, and make the hoop big enough to show all of it.
      const probe = summarize(flat, pattern.threads);
      const [x0, y0, x1, y1] = probe.bounds || [0, 0, 0, 0];
      const shiftX = -Math.round(((x0 + x1) / 2) * 10), shiftY = -Math.round(((y0 + y1) / 2) * 10);
      for (let i = 0; i < flat.length; i += 3) { flat[i] += shiftX; flat[i + 1] += shiftY; }
      const w = Math.max(40, Math.ceil(probe.widthMm + 12)), h = Math.max(40, Math.ceil(probe.heightMm + 12));
      flush();
      cancelConversion();
      const name = fileSafe(file.name.replace(/\.[^.]+$/, ""), "Opened file");
      hist.current.reset(newDesign({ name, hoop: { w, h } }));
      dropPictures();
      setSelectionState([]);
      importedRef.current = true;
      openedFile.current = file;
      const checks = checkStitches(flat);
      const warnings = [{ kind: "opened", message: pattern.colorsFromFile === false ? `${file.name} does not store thread colours, so stand-in colours are shown. The stitches are exactly as in the file, moved to the middle of the hoop.` : `${file.name} opened. The stitches are exactly as in the file, moved to the middle of the hoop.` }, ...checkMessages(checks)];
      setStitches({ flat, threads: pattern.threads, warnings, checks, imported: true, standIn: pattern.colorsFromFile === false, for: hist.current.present });
      setMode("stitches");
      setCrop(false);
      markSaved();
      force();
    } catch (e) {
      notify(e.message || "That file could not be opened.", "error");
    }
  }, [flush, notify, cancelConversion, markSaved, dropPictures]);
  const openStitchFile = useCallback((file) => ask("open that file", () => openStitchFileNow(file)), [ask, openStitchFileNow]);

  /** The stitches of the opened file as lines of the design, every needle hole where it was: they can then be moved, recoloured and taken out. */
  const changeOpened = useCallback(async () => { if (openedFile.current) await files.addFile(openedFile.current); }, [files]);

  const openDesignFileNow = useCallback(async (file) => {
    try {
      const d = parseDesign(await file.text());
      flush();
      cancelConversion();
      hist.current.reset(d);
      dropPictures();
      setSelectionState([]);
      setMode("design");
      markSaved();
      force();
      notify("Design opened. The picture it was made from is not stored in the file.");
    } catch (e) {
      notify(e.message || "That file could not be opened.", "error");
    }
  }, [flush, notify, cancelConversion, markSaved, dropPictures]);
  const openDesignFile = useCallback((file) => ask("open that file", () => openDesignFileNow(file)), [ask, openDesignFileNow]);

  /** One of the designs to sew before the first real order (testSheet.js), for the fabric that is chosen now. */
  const openTestSheet = useCallback((id) => ask("open the sewing test", async () => {
    try {
      const { testSheet } = await import("../../lib/digitizer/testSheet");
      const d = await testSheet(id, async (text) => { const { drawn, found } = await outlineText(text); return textRings(found, drawn.pxPerMm, text); }, hist.current.present.fabric);
      flush();
      cancelConversion();
      hist.current.reset(d);
      dropPictures();
      setSelectionState([]);
      importedRef.current = false;
      setStitches(null);
      setMode("stitches");
      setCrop(false);
      markSaved();
      force();
    } catch (e) {
      notify(`The sewing test could not be opened: ${e.message}`, "error");
    }
  }), [ask, flush, notify, cancelConversion, markSaved, dropPictures]);

  // Keep the last design on this computer so a closed tab does not lose the work (lib/digitizer/store.js: IndexedDB, which takes a big design
  // where localStorage, at about 5 MB, did not). A big design is megabytes of text, so it is made when the browser is idle and a little less often.
  const [restorable, setRestorable] = useState(hasAutosave);
  useEffect(() => { let off = false; peekAutosave().then((has) => { if (!off && has) setRestorable(true); }); return () => { off = true; }; }, []);
  const autosaveWarned = useRef(false);
  useEffect(() => {
    if (dragging || !design.objects.length) return undefined;
    let cancelled = false, idle = 0;
    const save = async () => {
      if (cancelled) return;
      const ok = await saveAutosave(serializeDesign(design));
      if (ok) { if (!cancelled) setRestorable(true); return; }
      // Nowhere would take it (storage full or blocked). An older copy left there would come back as "your last design", so it goes, and the person is told.
      await clearAutosave();
      setRestorable(false);
      if (!autosaveWarned.current) {
        autosaveWarned.current = true;
        notify("This design could not be kept in the browser (its storage is full or blocked), so it cannot be brought back if the tab closes. Press Save design to keep your work.", "error");
      }
    };
    const t = setTimeout(() => {
      if (typeof requestIdleCallback === "function") idle = requestIdleCallback(save, { timeout: 4000 }); else save();
    }, design.objects.length > 400 ? 4000 : 1500);
    return () => { cancelled = true; clearTimeout(t); if (idle && typeof cancelIdleCallback === "function") cancelIdleCallback(idle); };
  }, [design, dragging, notify]);
  const restoreNow = useCallback(async () => {
    try {
      const text = await loadAutosave();
      if (!text) throw new Error("There is no saved design.");
      const d = parseDesign(text);
      flush();
      cancelConversion();
      hist.current.reset(d);
      dropPictures();
      setSelectionState([]);
      markSaved();
      force();
      notify("Your last design is back.");
    } catch { notify("The saved design could not be read.", "error"); }
  }, [notify, flush, cancelConversion, markSaved, dropPictures]);
  const restore = useCallback(() => ask("open your last design", restoreNow), [ask, restoreNow]);

  /* ── the stage's hooks ────────────────────────────────────────────── */

  const stageHooks = useMemo(() => ({
    begin: () => hist.current.begin(),
    live: (fn) => { hist.current.live(fn); force(); },
    end: () => { if (hist.current.dragging && hist.current.present.objects.some((o) => o.text && openLetters(o.text))) hist.current.live((d) => ({ ...d, objects: d.objects.map(foldText) })); hist.current.end(); force(); },
    cancel: () => { hist.current.cancel(); force(); },
    onSelect: (ids) => setSelectionState(ids),
    mates: handle.mates,
    onView: (v) => setView(v),
    onOpen: (id) => {
      setSelectionState([id]);
      setOpenRequest((n) => n + 1);
      const o = hist.current.present.objects.find((x) => x.id === id);
      if (o && o.text) setTextRequest((n) => n + 1);
      if (o && (!o.text || wordsOnLine(o)) && !o.photo && !o.locked) setTool("points"); // a double click opens the words of a text, and the points of any other shape
    },
    onCreateShape: (t, rect, point) => createShapeRef.current(t, rect, point),
    onCreateText: (x, y) => createTextRef.current(x, y),
    onRefStart: () => hist.current.begin(),
    onRefLive: (ref) => placeRefRef.current(ref),
    onRefEnd: () => { hist.current.end(); force(); },
    onCropStart: () => hist.current.begin(),
    onCropLive: (ref) => cropRefRef.current(ref),
    onCropEnd: () => { hist.current.end(); force(); },
    onTraceAdd: (pt) => traceAdd(pt),
    onTraceFinish: (round) => traceFinishRef.current(round),
    onFree: drawTool.onFree,
    drawEnd: drawTool.endsOfChosen,
    onPick: (ids, join) => pickRef.current(ids, join),
    points: pointTool.hooks,
    letters: letterTool.hooks,
    onKnife: shapeTool.knife,
    onStamp: artTool.tools.stampAt,
    onSewPlace: setSewPlace,
    knifeHits: shapeTool.target,
    onMenu: (info) => openMenu(info),
  }), [traceAdd, openMenu, pointTool.hooks, shapeTool.knife, shapeTool.target, artTool.tools.stampAt, setSewPlace, handle.mates, drawTool, letterTool.hooks]);
  const [openRequest, setOpenRequest] = useState(0);
  const createShapeRef = useRef(createShape); createShapeRef.current = createShape;
  const createTextRef = useRef(createText); createTextRef.current = createText;
  const placeRefRef = useRef(placeReference); placeRefRef.current = placeReference;
  const cropRefRef = useRef(cropReference); cropRefRef.current = cropReference;
  const traceFinishRef = useRef(traceFinish); traceFinishRef.current = traceFinish;
  const pickRef = useRef(pickAreas); pickRef.current = pickAreas;

  // The last colour used is the next shape's colour.
  useEffect(() => { if (selected.length) lastColor.current = selected[0].fill.color; }, [selected]);

  return {
    design, selection, selected, tool, mode, crop, view, prefs, notice, hasImage, refImage, settings, palette, skip, converting, convertError, dropped, traceInfo,
    stitches, generating, genError, exporting, summary, stale, sim, restorable, openRequest, stageHooks, progress: engine.current.progress, whenQuiet: engine.current.whenQuiet,
    sewn, parts, inParts, partsReady, partsError: hoopings.partsError, shownPart: hoopings.shownPart, setShownPart: hoopings.setShownPart, partSettings: hoopings.partSettings,
    canUndo: hist.current.canUndo, canRedo: hist.current.canRedo, dragging,
    setTool, setMode, setCrop, setPrefs, setSelection, notify, dismissNotice: () => setNotice(null),
    undo, redo, commit, coalesced, begin, live, end, flush, setFabricColor, include,
    patchFill, patchStroke, setClothFill, patchSatin, patchParams, patchObject, stitchSamples, addObjects, removeObjects, duplicate, reorder, stepOrder, breakApart: doBreakApart, fillHoles: doFillHoles,
    letterView: letterTool.view, letterTool: letterTool.tools, names, ways, hoops: hoopings.byHand,
    flip, setSize, setCentre, setRotation, nudge, recolor, setDesign, setHoop, newFile, editText, createMonogram, retext,
    runConvert, fitToHoop, cropToFace, changeSettings, toggleSkip, loadPictureFile, setReference, setReferenceWidth, removeReference, replacing, confirmReplace, cancelReplace,
    trace, traceBack, traceCancel, traceFinish, startTracing, areas: areaView, startPicking, clearPictureShapes, selectColour, menu, openMenu, closeMenu,
    photoFromPicture: photo.photoFromPicture, threadsFor: photo.threadsFor, sewAsPhoto: photo.sewAsPhoto, patchPhoto: photo.patchPhoto, setPhotoColours: photo.setPhotoColours, setPhotoColour: photo.setPhotoColour, setPhotoLook: photo.setPhotoLook, photoLooks: photo.photoLooks,
    points: pointTool.points, pointActions: pointTool.actions, making: shapeTool.making, makingName: shapeTool.makingName, shapeTools: shapeTool.tools,
    playSim, pauseSim, stopSim, seekSim, setSimSpeed,
    exportFormats, exportPreview, exportPieces, printProduction, saveDesignFile, openDesignFile, openStitchFile, changeOpened, openTestSheet, restore,
    newId, threadName, nextStyle: { fill: { ...nextStyle.fill, color: lastColor.current }, stroke: { ...DEFAULT_STROKE, ...nextStyle.stroke } }, setNextStyle, textRequest, pictureCount, chooseThread,
    art: artTool.tools, stamp: artTool.stamp, maker: artTool.maker, patchSew, handle, align: handle.align, draw: drawTool, sewLinked: drawTool.sewLinked, addFile: files.addFile, pickToAdd: files.pickToAdd, useOutlines: files.useOutlines, isDrawing: !!(hasImage && refImage.current && refImage.current.svg), colourAs, joinColours, splitColours,
  };
}
