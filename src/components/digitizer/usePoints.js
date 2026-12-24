/**
 * The "Edit points" tool: which points are chosen, and what dragging, adding, deleting and straightening do to the shape. The sums are in lib/digitizer/points.js, what is under
 * the pointer and the drawing in stagePoints.js, the strip with the buttons in PointsBar.jsx.
 *
 * A chosen point is { line, i }: the line (the very array in the design) and the point's place in it. An undo puts another array in the design, so the choice goes by itself.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addNode, moveNodes, nodesOf, removeNodes, setSmooth, smoothLine, straighten, swapLines } from "../../lib/digitizer/points";
import { follow } from "../../lib/digitizer/around";
import { fillStitch } from "../../lib/embroidery/stitch/types/index.js";
import { editable, pointObject, wordsOnLine } from "./stagePoints";

/** A step on the cloth as a step in an object's own frame. */
const inside = (m, dx, dy) => { const q = m[0] * m[3] - m[1] * m[2] || 1; return [(m[3] * dx - m[2] * dy) / q, (m[0] * dy - m[1] * dx) / q]; };
const apply = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

/** The points on show of a line, and the chosen ones that are not (the view was zoomed out since). */
const holds = (l, places) => { const more = l.all.filter((n) => places.includes(n.i) && !l.nodes.includes(n)); return more.length ? [...l.nodes, ...more].sort((a, b) => a.i - b.i) : l.nodes; };

/** An object whose direction lines were only the ones its settings come to: from now on they are drawn ones. */
const adopt = (obj, k) => { const { ghosts } = editable(obj, k); return ghosts.length ? { ...obj, fill: { ...obj.fill, guides: ghosts } } : obj; };

/** A changed object put into the design. (Words on another line: a frame round them is made again.) */
const putIn = (d, next) => { const done = { ...d, objects: d.objects.map((x) => (x.id === next.id ? next : x)) }; return wordsOnLine(next) ? follow(done, [next.id]) : done; };

export function usePoints({ hist, force, commit, coalesced, flush, design, selection, selectionRef, tool, mode, view, notify, relay }) {
  const [sel, setSel] = useState([]);
  const selRef = useRef(sel);
  const choose = useCallback((list) => { selRef.current = list; setSel(list); }, []);
  const [adding, setAdding] = useState(null); // "lines" | "curve" while the next drag draws a direction line
  const grip = useRef(null); // what is being dragged
  const kRef = useRef(view.k);
  kRef.current = view.k;

  const active = tool === "points" && mode === "design", obj = active ? pointObject(design, selection) : null;
  const object = useCallback(() => pointObject(hist.current.present, selectionRef.current), [hist, selectionRef]);
  const was = useRef(null), what = obj ? `${obj.id} ${obj.fill.type} ${obj.text ? obj.text.shape : ""}` : null;
  useEffect(() => {
    if (!active || (was.current && was.current !== what)) setAdding(null); // (not when the tool is only just opened: "Draw the line" in the panel opens it to draw)
    if (!active) choose([]);
    was.current = what;
  }, [active, what, choose]);

  /** Put an object's changed lines into the design. */
  const put = useCallback((o, swap, how = "commit") => {
    let next = swapLines(o, swap);
    if (next && wordsOnLine(next)) next = relay.current(next);
    const change = (d) => (next ? putIn(d, next) : { ...d, objects: d.objects.filter((x) => x.id !== o.id) });
    (how === "coalesce" ? coalesced : commit)(change);
    if (next && o.text && !next.text) notify("The letters are shapes now, so the words can no longer be typed. Undo (Ctrl+Z) brings the text back.");
  }, [commit, coalesced, notify, relay]);

  /**
   * Change the lines with chosen points (`all`: every outline): `fn(line, places)` gives { line, at } (the new line, and where each old place is now), a line, null when the
   * line goes, or undefined when it stays.
   */
  const edit = useCallback((fn, { how = "commit", all = false } = {}) => {
    const o = object();
    if (!o) return false;
    flush();
    const { lines, unit } = editable(o, kRef.current), swap = new Map(), next = [];
    let base = o;
    for (const l of lines) {
      const places = selRef.current.filter((s) => s.line === l.line).map((s) => s.i);
      if (!places.length && !(all && !l.guide)) continue;
      const made = fn({ ...l, unit, shown: holds(l, places) }, places);
      if (made === undefined) continue;
      if (l.ghost) base = adopt(o, kRef.current);
      const { line, at } = made && made.line ? made : { line: made, at: null }; // (an array has an `at` of its own)
      swap.set(l.line, line);
      if (at) for (const i of places) if (at.has(i)) next.push({ line, i: at.get(i) });
    }
    if (!swap.size) return false;
    put(base, swap, how);
    choose(next);
    return true;
  }, [object, flush, put, choose]);

  /* ── the pointer ──────────────────────────────────────────────────── */

  const press = useCallback((hit, mods) => {
    const o = object(), k = kRef.current;
    if (!o) return;
    flush();
    const base = hit.ghost ? adopt(o, k) : o, mine = selRef.current.some((s) => s.line === hit.line && s.i === hit.i);
    grip.current = null;
    if (hit.what === "node") {
      if (mods.shift) { choose(mine ? selRef.current.filter((s) => !(s.line === hit.line && s.i === hit.i)) : [...selRef.current, { line: hit.line, i: hit.i }]); return; }
      if (!mine) choose([{ line: hit.line, i: hit.i }]);
      grip.current = { obj: base, was: o, k, sel: selRef.current };
    } else if (hit.guide && hit.line.length === 2) {
      choose([{ line: hit.line, i: 0 }, { line: hit.line, i: 1 }]); // a direction line is moved whole
      grip.current = { obj: base, was: o, k, sel: selRef.current };
    } else grip.current = { obj: base, was: o, k, sel: [], add: { line: hit.line, closed: hit.closed, k: hit.k, t: hit.t, smooth: !mods.alt } };
  }, [object, flush, choose]);

  /** The point a press on the line asks for: put it there. */
  const place = (g) => {
    const { line, closed, k, t, smooth } = g.add, { unit } = editable(g.obj, g.k), made = addNode(line, closed, nodesOf(line, closed, unit), k, t, smooth, unit);
    g.swap = new Map([[line, made.line]]);
    g.sel = [{ line: made.line, i: made.i }];
  };

  const drag = useCallback((dx, dy) => {
    const g = grip.current;
    if (!g) return;
    if (!g.open) {
      g.open = true;
      hist.current.begin();
      if (g.add) { place(g); g.obj = swapLines(g.obj, g.swap); }
    }
    const { m, unit, lines } = editable(g.obj, g.k), step = inside(m, dx, dy), swap = new Map(), next = [];
    for (const l of lines) {
      const places = g.sel.filter((s) => s.line === l.line).map((s) => s.i);
      if (!places.length) continue;
      const made = moveNodes(l.line, l.closed, l.all, holds(l, places), new Map(places.map((i) => [i, step])), unit);
      swap.set(l.line, made.line);
      for (const i of places) next.push({ line: made.line, i: made.at.get(i) });
    }
    let moved = swapLines(g.obj, swap);
    if (wordsOnLine(moved)) moved = relay.current(moved);
    hist.current.live((d) => putIn(d, moved));
    force();
    choose(next);
  }, [hist, force, choose, relay]);

  const drop = useCallback(() => {
    const g = grip.current;
    grip.current = null;
    if (!g) return;
    if (g.open) {
      hist.current.end();
      force();
      if (g.was.text && !wordsOnLine(g.was)) notify("The letters are shapes now, so the words can no longer be typed. Undo (Ctrl+Z) brings the text back.");
    } else if (g.add) { place(g); put(g.obj, g.swap); choose(g.sel); } // a click on the line: a point there
  }, [hist, force, notify, put, choose]);

  /** The drag was broken off (a second finger came down): what was moved stays, a point not put yet is not put. */
  const cancel = useCallback(() => { const g = grip.current; grip.current = null; if (g && g.open) { hist.current.end(); force(); } }, [hist, force]);

  const centre = useCallback((x, y) => {
    const g = grip.current || (grip.current = { was: {} }), o = object();
    if (!o) return;
    if (!g.open) { g.open = true; hist.current.begin(); }
    const p = apply(editable(o, kRef.current).inv, [x, y]);
    hist.current.live((d) => ({ ...d, objects: d.objects.map((q) => (q.id === o.id ? { ...q, fill: { ...q.fill, centre: p } } : q)) }));
    force();
  }, [object, hist, force]);

  /** A direction line drawn on the canvas (hoop millimetres). */
  const addLine = useCallback((pts) => {
    const o = object(), words = o && wordsOnLine(o), type = o && !words && fillStitch(o.fill.type);
    if (!words && (!type || !type.guides)) return;
    const a = pts[0], b = pts[pts.length - 1];
    if (pts.length < 2 || Math.hypot(b[0] - a[0], b[1] - a[1]) < 1) { notify("Press on one side of the shape and drag across it to draw the line."); return; }
    const { inv, unit, ghosts } = editable(o, kRef.current), own = pts.map((p) => apply(inv, p));
    let guides;
    if (words || type.guides === "curve") {
      const line = (own.length > 2 && smoothLine(own, false, nodesOf(own, false, unit), 2.5, unit)) || [own[0], [(own[0][0] + own[own.length - 1][0]) / 2, (own[0][1] + own[own.length - 1][1]) / 2], own[own.length - 1]];
      guides = [line];
      if (words) { const next = relay.current({ ...o, text: { ...o.text, line } }); commit((d) => putIn(d, next)); setAdding(null); choose([]); return; }
    } else guides = [...(ghosts.length ? ghosts : o.fill.guides || []), [own[0], own[own.length - 1]]];
    commit((d) => ({ ...d, objects: d.objects.map((q) => (q.id === o.id ? { ...q, fill: { ...q.fill, guides } } : q)) }));
    setAdding(null);
    choose([]);
  }, [object, commit, notify, choose, relay]);

  /* ── the buttons and the keys ─────────────────────────────────────── */

  const setKind = useCallback((smooth) => edit((l, places) => (l.guide ? undefined : setSmooth(l.line, l.closed, l.all, l.shown, places, smooth, l.unit))), [edit]);
  const turn = useCallback((hit) => {
    const node = hit.all.find((n) => n.i === hit.i);
    choose([{ line: hit.line, i: hit.i }]);
    if (node) setKind(!node.smooth);
  }, [choose, setKind]);
  const straight = useCallback(() => {
    let left = true;
    edit((l, places) => { if (l.guide || places.length < 2) return undefined; const made = straighten(l.line, l.closed, l.all, l.shown, places, l.unit); if (!made) left = false; return made || undefined; });
    if (!left) notify("Choose two points of the outline that have something between them.");
  }, [edit, notify]);
  const remove = useCallback(() => edit((l, places) => removeNodes(l.line, l.closed, l.all, l.shown, places, l.unit)), [edit]);
  const calm = useCallback(() => edit((l) => (l.guide ? undefined : smoothLine(l.line, l.closed, l.all, 1.6, l.unit) || undefined), { all: !selRef.current.length }), [edit]);
  const nudge = useCallback((dx, dy) => {
    const o = object();
    if (!o || !selRef.current.length) return false;
    const { m } = editable(o, kRef.current), step = inside(m, dx, dy);
    return edit((l, places) => moveNodes(l.line, l.closed, l.all, l.shown, new Map(places.map((i) => [i, step])), l.unit), { how: "coalesce" });
  }, [object, edit]);
  const all = useCallback(() => {
    const o = object();
    if (o) choose(editable(o, kRef.current).lines.filter((l) => !l.guide).flatMap((l) => l.nodes.map((n) => ({ line: l.line, i: n.i }))));
  }, [object, choose]);
  const plainSteering = useCallback(() => {
    const o = object();
    if (o) commit((d) => ({ ...d, objects: d.objects.map((q) => (q.id === o.id ? { ...q, fill: { ...q.fill, guides: undefined, centre: undefined } } : q)) }));
    choose([]);
  }, [object, commit, choose]);

  const words = !!obj && wordsOnLine(obj), type = obj && !obj.open && !words ? fillStitch(obj.fill.type) : null, guides = words ? "curve" : (type && type.guides) || null;
  /** What the strip and the canvas are drawn from. */
  const points = useMemo(() => {
    if (!obj) return { sel: [], adding: null, object: null };
    const lines = new Set([...obj.rings, ...(guides ? editable(obj, kRef.current).lines.filter((l) => l.guide).map((l) => l.line) : [])]), now = sel.filter((s) => lines.has(s.line));
    const kinds = new Set(now.filter((s) => obj.rings.includes(s.line)).map((s) => !!(nodesOf(s.line, !obj.open).find((n) => n.i === s.i) || {}).smooth));
    const most = Math.max(0, ...[...new Set(now.map((s) => s.line))].filter((l) => obj.rings.includes(l)).map((l) => now.filter((s) => s.line === l).length));
    return { sel: now, adding, object: obj, guides, words, steered: !words && !!((guides && obj.fill.guides && obj.fill.guides.length) || (type && obj.fill.centre)), kind: kinds.size === 1 ? ([...kinds][0] ? "smooth" : "corner") : null, onLine: most };
  }, [obj, sel, adding, guides, type, words]);

  const hooks = useMemo(() => ({ press, drag, drop, cancel, choose, centre, addLine, turn }), [press, drag, drop, cancel, choose, centre, addLine, turn]);
  return { points, hooks, actions: { setKind, straight, remove, calm, nudge, all, setAdding, plainSteering } };
}
