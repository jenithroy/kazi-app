/**
 * Patterns and small drawings on the page: putting one on the chosen shapes, the stamp tool, saving the ones people draw themselves, and turning shapes or a picture into the lines of a new one.
 * The drawings are in lib/digitizer/myArt.js, the maker is PatternMaker.jsx.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { DEFAULT_STROKE, hitObject, makeObject, worldRings } from "../../lib/digitizer/model";
import { canCarve, CARVE_MAX, carveIn } from "../../lib/digitizer/carve";
import { bestRows, patternOf } from "../../lib/embroidery/stitch/types/art/patterns.js";
import { motifOf } from "../../lib/embroidery/stitch/types/art/motifs.js";
import { allArt, bringArt, drawingOf, removeArt, saveArt, watchArt } from "../../lib/digitizer/myArt";
import { canFill } from "../../lib/digitizer/frames";
import { extractImage, loadPicture } from "../../lib/digitizer/image";

/** What the pickers need of the page: the drawings the design carries itself, and how to open the maker. */
export const ArtContext = createContext({ art: undefined, make: null });
export const useMyArt = () => useSyncExternalStore(watchArt, allArt, allArt);
/** Find a pattern or a drawing by its name, a person's own included: (id) => the drawing, or the name as it is for one of ours. */
export function useDrawing() { const { art } = useContext(ArtContext); useMyArt(); return useCallback((id) => drawingOf(id, art), [art]); }

export function useArt({ hist, engine, commit, flush, notify, movable, selectionRef, setSelection, setTool, tool, mode, lastColor, setNextStyle }) {
  const [maker, setMaker] = useState(null); // what the maker was opened with: { art (to change), like (a name to start from), shapes (start from the chosen ones), then (what to do with the new one) }
  const [stamp, setStampState] = useState({ art: "heart", size: 12, turn: 0, as: "line" });
  const stampRef = useRef(stamp); stampRef.current = stamp;
  const setStamp = useCallback((patch) => setStampState((s) => ({ ...s, ...patch })), []);
  const find = useCallback((id) => drawingOf(id, hist.current.present.art), [hist]);

  /** Put a pattern or a drawing on shapes. `as`: "pressed" or "lines" (a fill), "motifs" (a fill of small ones), "line" (along their edge). With no shapes it is for the next one drawn. */
  const useIt = useCallback((id, as, ids = selectionRef.current) => {
    const kind = { pressed: "patterned", lines: "linework", motifs: "motif", line: "motif" }[as], part = as === "line" ? "stroke" : "fill", more = as === "pressed" ? { angle: bestRows(patternOf(find(id))) } : {};
    const list = movable(ids), objs = hist.current.present.objects.filter((o) => list.includes(o.id) && !o.photo && (part === "stroke" || !o.open));
    const put = (own) => ({ ...own, ...more, type: kind, params: { ...(own.params || {}), [kind]: { ...((own.params || {})[kind] || {}), art: id } } });
    if (!objs.length) {
      if (ids.length) { notify(part === "fill" ? "That goes inside a shape. An open line has no inside: use it along the line." : "Choose a shape or a line first."); return false; }
      setNextStyle(part === "fill" ? { fill: { type: kind, ...more, params: { [kind]: { art: id } } } } : { stroke: { type: kind, params: { [kind]: { art: id } } } });
      return "next";
    }
    flush();
    commit((d) => { const hit = new Set(objs.map((o) => o.id)), objects = d.objects.map((o) => (hit.has(o.id) ? { ...o, [part]: put(o[part]) } : o)); return bringArt({ ...d, objects }, objects.filter((o) => hit.has(o.id))); });
    return "shapes";
  }, [hist, commit, flush, find, movable, notify, selectionRef, setNextStyle]);

  /** One click of the stamp: the drawing as a shape of its own, or pressed into the fill that lies there. */
  const stampAt = useCallback((x, y) => {
    const s = stampRef.current, art = find(s.art), m = motifOf(art), a = (s.turn * Math.PI) / 180, c = Math.cos(a) * s.size, n = Math.sin(a) * s.size, d = hist.current.present;
    if (s.as === "press") {
      const id = hitObject(d, x, y, 0), o = d.objects.find((q) => q.id === id);
      if (!canCarve(o) || o.locked) { notify("Click on a shape with a solid fill (Auto, Tatami, Patterned or a wide satin): the drawing is pressed into its stitches."); return; }
      // (kept in the shape's own frame, so that it moves, grows and turns with the shape)
      const one = carveIn({ art: s.art, x, y, size: s.size, turn: s.turn }, o.transform, true);
      flush();
      commit((now) => { const next = { ...o, fill: { ...o.fill, carve: [...(o.fill.carve || []), one].slice(-CARVE_MAX) } }; return bringArt({ ...now, objects: now.objects.map((q) => (q.id === o.id ? next : q)) }, [next]); });
      return;
    }
    const ring = m.pts.map(([u, v]) => [x + u * c - v * n, y + u * n + v * c]), solid = s.as === "solid" && canFill(art), color = lastColor.current;
    const made = solid ? makeObject({ name: m.label, rings: [ring], fill: { type: "auto", color } }) : { ...makeObject({ name: m.label, rings: [ring], fill: { type: "none", color }, stroke: { ...DEFAULT_STROKE, type: "bean", len: 2, color } }), open: true };
    flush();
    commit((now) => ({ ...now, objects: [...now.objects, made] }));
    setSelection([made.id]);
  }, [hist, commit, flush, find, lastColor, notify, setSelection]);
  /** Take the drawings out of a fill again: the last one, or all. */
  const unpress = useCallback((ids, all) => {
    flush();
    commit((d) => ({ ...d, objects: d.objects.map((o) => {
      if (!ids.includes(o.id) || !o.fill.carve) return o;
      const { carve, ...fill } = o.fill;
      return { ...o, fill: all || carve.length < 2 ? fill : { ...fill, carve: carve.slice(0, -1) } };
    }) }));
  }, [commit, flush]);

  const startStamp = useCallback((id) => { if (id) setStamp({ art: id }); setTool("stamp"); }, [setStamp, setTool]);
  useEffect(() => { if (tool === "stamp" && mode !== "design") setTool("select"); }, [tool, mode, setTool]);

  /** Save a drawing on this computer. A design that uses it shows the change at once (an undo step of its own). Gives back the drawing, or null. */
  const saveDrawing = useCallback((drawing) => {
    const done = saveArt(drawing);
    if (!done) return null;
    if (!done.kept) notify("There is no room to keep it on this computer. It stays until you close the page, and in the designs you save with it.", "error");
    if (hist.current.present.art && hist.current.present.art[done.art.id]) { flush(); commit((d) => ({ ...d, art: { ...d.art, [done.art.id]: done.art } })); }
    return done.art;
  }, [hist, commit, flush, notify]);

  const swatches = useCallback((list, pxPerMm) => engine.current.swatches({ list, pxPerMm }), [engine]);
  /** The outlines of the chosen shapes, as lines. */
  const linesOfShapes = useCallback(() => hist.current.present.objects.filter((o) => selectionRef.current.includes(o.id) && !o.photo).flatMap((o) => worldRings(o).map((r) => (o.open ? r : [...r, r[0]]))), [hist, selectionRef]);
  /** The lines of a picture: along the middle of thin ones, round the edge of areas. */
  const linesOfPicture = useCallback(async (file) => {
    const pic = await loadPicture(file, 900), { image } = extractImage(pic.canvas, { x: 0, y: 0, w: pic.width, h: pic.height }, 700);
    const traced = await engine.current.trace(image, { maxColors: 4 }, "art"), all = image.width * image.height, out = [];
    const edge = traced.shapes.filter((s) => !(s.area > all * 0.2 && s.bbox && s.bbox[0] <= 2 && s.bbox[1] <= 2 && s.bbox[2] >= image.width - 2 && s.bbox[3] >= image.height - 2)); // (what goes all round is the paper)
    for (const s of edge.sort((a, b) => b.area - a.area).slice(0, 60)) {
      const long = s.contours.reduce((n, r) => n + r.reduce((q, p, i) => q + Math.hypot(p[0] - r[(i + 1) % r.length][0], p[1] - r[(i + 1) % r.length][1]), 0), 0), wide = (2 * s.area) / Math.max(1, long);
      if (wide < Math.max(image.width, image.height) * 0.03) { const m = await engine.current.middle(s.contours); if (m.lines.length) { out.push(...m.lines); continue; } }
      out.push(...s.contours.map((r) => [...r, r[0]]));
    }
    return out;
  }, [engine]);

  const tools = useMemo(() => ({ find, useIt, stampAt, setStamp, startStamp, unpress, saveDrawing, removeDrawing: removeArt, swatches, linesOfShapes, linesOfPicture, open: (how = {}) => setMaker(how), close: () => setMaker(null) }),
    [find, useIt, stampAt, setStamp, startStamp, unpress, saveDrawing, swatches, linesOfShapes, linesOfPicture]);
  return { maker, stamp, tools };
}
