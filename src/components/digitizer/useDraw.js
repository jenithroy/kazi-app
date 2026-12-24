/**
 * The tools that draw on the cloth: freehand, point by point (a shape, a line, or satin by pairs), and going on with a line. Also a shape turned into single stitches. The sums are in
 * lib/digitizer/draw.js and trace.js; the canvas (Stage.js) only tells where the pointer went.
 */
import { useCallback, useMemo } from "react";
import { engineDesign, makeObject, newId, objectMatrix, worldRings } from "../../lib/digitizer/model";
import { invertMatrix, transformRings } from "../../lib/embroidery/geometry/poly.js";
import { joinShapes, recentre } from "../../lib/digitizer/shapes";
import { column, endNear, freehand, goOn, stitchShapes } from "../../lib/digitizer/draw";
import { nextTraceName, tracePolyline } from "../../lib/digitizer/trace";

const REACH_PX = 10; // a stroke that begins this near to the end of the chosen line goes on with it; one that ends this near to its own beginning is closed
const count = (objects, word) => objects.reduce((n, o) => { const m = new RegExp(`^${word} (\\d+)$`).exec(o.name); return m ? Math.max(n, Number(m[1])) : n; }, 0) + 1;

export function useDraw({ hist, engine, commit, addObjects, notify, movable, prefs, styled, lastColor, selectionRef, setSelection, setTool, traceRef, setTraceNow, setPrefs }) {
  /** How a new line is stitched: like the last line in the design, in the colour of now. */
  const lineLook = useCallback(() => {
    const like = [...hist.current.present.objects].reverse().find((o) => o.open && !["single", "none"].includes(o.stroke.type));
    return { ...(like ? like.stroke : { type: "bean", len: 2.5, width: 1.5 }), color: lastColor.current };
  }, [hist, lastColor]);
  const addLine = useCallback((line) => {
    const name = `Line ${count(hist.current.present.objects, "Line")}`;
    addObjects([{ ...makeObject({ name, rings: [line], fill: { type: "none", color: lastColor.current }, stroke: lineLook() }), open: true }]);
  }, [hist, addObjects, lastColor, lineLook]);

  /** More of a line that is there: { id, line, end } says which end of which line. */
  const lengthen = useCallback((of, more) => {
    const o = hist.current.present.objects.find((q) => q.id === of.id), inv = o && invertMatrix(objectMatrix(o));
    if (!inv || !o.rings[of.line]) return false;
    const own = transformRings([more], inv)[0], next = recentre({ ...o, rings: o.rings.map((l, i) => (i === of.line ? goOn(l, of.end, own) : l)) });
    commit((d) => ({ ...d, objects: d.objects.map((q) => (q.id === o.id ? next : q)) }));
    setSelection([o.id]);
    return true;
  }, [hist, commit, setSelection]);
  const endsOfChosen = useCallback((p, reach) => {
    const ids = movable(selectionRef.current), o = ids.length === 1 && hist.current.present.objects.find((q) => q.id === ids[0]);
    if (!o || !o.open || o.stroke.type === "single") return null;
    const e = endNear(worldRings(o), p, reach);
    return e && { id: o.id, ...e };
  }, [hist, movable, selectionRef]);

  /** A stroke is finished: `k` is how many pixels a millimetre has. */
  const onFree = useCallback((raw, k) => {
    const steady = prefs.freeSteady || "usual", shape = prefs.freeAs === "shape", from = shape ? null : endsOfChosen(raw[0], REACH_PX / k);
    if (from) { const line = freehand([from.at, ...raw.slice(1)], { steady, k }); if (line) lengthen(from, line); return; }
    const round = raw.length > 8 && Math.hypot(raw[0][0] - raw[raw.length - 1][0], raw[0][1] - raw[raw.length - 1][1]) * k < REACH_PX;
    const made = freehand(raw, { steady, closed: shape, k });
    if (!made) { notify("That is too small to stitch. Zoom in, or draw it bigger."); return; }
    if (!shape) { addLine(round ? [...made.slice(0, -1), made[0].slice()] : made); return; }
    const look = styled();
    addObjects([makeObject({ name: nextTraceName(hist.current.present.objects), rings: [made], ...look })]);
  }, [prefs, endsOfChosen, lengthen, addLine, styled, addObjects, hist, notify]);

  /** Point by point: the line, or the satin, from the points so far. True when something was made. */
  const finish = useCallback((as, closed = false) => {
    const now = traceRef.current, pts = now?.pts || [];
    if (now && now.of) {
      if (pts.length < 2) { notify("Click where the line should go on to first."); return false; }
      const done = lengthen(now.of, tracePolyline(pts, false));
      setTraceNow(null);
      return done;
    }
    if (as === "line") {
      if (pts.length < 2) { notify("A line needs two points or more."); return false; }
      const line = tracePolyline(pts, closed && pts.length > 2);
      addLine(closed && pts.length > 2 ? [...line, line[0].slice()] : line);
    } else {
      const made = column(pts);
      if (!made) { notify("Click one side, then the other, and go on like that: three points or more."); return false; }
      const look = styled(), { ring, guides } = made, o = makeObject({ name: `Satin ${count(hist.current.present.objects, "Satin")}`, rings: [ring], fill: { ...look.fill, type: "pairs" }, stroke: { ...look.stroke, type: "none" } });
      addObjects([{ ...o, fill: { ...o.fill, guides: guides.map((g) => g.map(([x, y]) => [x - o.transform.x, y - o.transform.y])) } }]);
    }
    setTraceNow(null);
    return true;
  }, [traceRef, setTraceNow, lengthen, addLine, addObjects, styled, hist, notify]);

  /** Go on with the one line that is chosen, point by point: from its end, or (asked again) from its beginning. */
  const continueLine = useCallback((end) => {
    const ids = movable(selectionRef.current), o = ids.length === 1 && hist.current.present.objects.find((q) => q.id === ids[0]);
    if (!o || !o.open) { notify("Choose one line first."); return; }
    const lines = worldRings(o), line = lines.length - 1, was = traceRef.current?.of, to = end || (was && was.id === o.id && was.end === "last" ? "first" : "last"), l = lines[line], p = to === "last" ? l[l.length - 1] : l[0];
    setPrefs({ traceAs: "line" });
    setTool("trace");
    setTraceNow({ pts: [[p[0], p[1], 0]], of: { id: o.id, line, end: to } });
  }, [hist, movable, notify, selectionRef, setPrefs, setTool, setTraceNow, traceRef]);

  /** The chosen shapes as the stitches they are now, one point for each needle hole, to be moved by hand. */
  const toStitches = useCallback(async (all) => {
    const ids = movable(all), now = hist.current.present, objs = now.objects.filter((o) => ids.includes(o.id) && !o.photo && o.visible);
    if (!objs.length) { notify("Choose a shape first."); return; }
    try {
      const made = new Map();
      for (const o of objs) {
        const { flat, threads } = await engine.current.alone(engineDesign({ ...now, objects: [{ ...o, visible: true }] }));
        const list = stitchShapes(flat, threads, o.name), group = list.length > 1 ? newId() : undefined;
        if (list.length) made.set(o.id, list.map((s) => ({ ...s, group: group || o.group })));
      }
      if (hist.current.present !== now) { notify("The design changed in the meantime. Try it again."); return; }
      if (!made.size) { notify("There are no stitches in it yet."); return; }
      commit((d) => ({ ...d, objects: d.objects.flatMap((o) => made.get(o.id) || [o]) }));
      const list = [...made.values()].flat();
      setSelection(list.map((o) => o.id));
      if (list.length === 1) setTool("points");
      notify("These are single stitches now: every point is a needle hole. Move, add or delete them with Edit points. Undo (Ctrl+Z) brings the shape back.");
    } catch (e) { if (e && e.message !== "stale") notify(`That did not work: ${e.message || e}`, "error"); }
  }, [hist, engine, commit, movable, notify, setSelection, setTool]);

  /** Lines sewn in one go: one shape of all of them, sewn there and back. */
  const sewLinked = useCallback((all) => {
    const ids = movable(all), objs = hist.current.present.objects.filter((o) => ids.includes(o.id) && o.open), made = objs.length > 1 ? joinShapes(objs) : objs[0];
    if (!made) { notify("Choose the lines first."); return; }
    const last = objs[objs.length - 1], next = { ...made, id: last.id, stroke: { ...last.stroke, type: "linked" }, sew: undefined }, gone = new Set(objs.map((o) => o.id));
    commit((d) => ({ ...d, objects: d.objects.flatMap((o) => (o.id === last.id ? [next] : gone.has(o.id) ? [] : [o])) }));
    setSelection([next.id]);
  }, [hist, commit, movable, notify, setSelection]);

  return useMemo(() => ({ sewLinked, onFree, finish, continueLine, toStitches, endsOfChosen }), [sewLinked, onFree, finish, continueLine, toStitches, endsOfChosen]);
}
