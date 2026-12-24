/**
 * The shape tools of the page: joining, cutting out, the knife, hidden parts, the things made round a design (a border, a frame, ornaments, a background, a light base under
 * everything), and copies set out in a pattern. The sums are in lib/digitizer/shapes.js, around.js and repeats.js, the buttons in ShapeTools.jsx.
 *
 * All that is made is there at once, with the settings used last, and can be changed afterwards. What stands round shapes keeps its settings itself (around.js), so they are there whenever a
 * part of it is chosen. Copies are ordinary shapes; their settings are kept here for as long as they are the selection (`making`), and they follow the shapes they are copies of in everything.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { moveObject } from "../../lib/digitizer/model";
import { commonShape, cutOut, cutWithKnife, divideShapes, joinShapes, knifeLine, removeHidden } from "../../lib/digitizer/shapes";
import { AROUND, makeAround, remakeAround, setOf } from "../../lib/digitizer/around";
import { bringArt } from "../../lib/digitizer/myArt";
import { howMany, MOST, pathOf, repeat, repeatSettings, sewnBox } from "../../lib/digitizer/repeats";

const NAMES = { border: "Border", background: "Background", base: "Base", frame: "Frame", ornament: "Ornament", echo: "Quilting line", hold: "Holding line", mirror: "Mirror", ring: "Ring", grid: "Grid", along: "Along a line" };
const heldBy = (m) => [...m.from, ...m.made]; // (copies are chosen together with what they are copies of)

export function useShapes({ hist, commit, coalesced, flush, selection, selectionRef, setSelection, movable, notify, lastColor }) {
  const [making, setMaking] = useState(null); // copies: { kind, from: [ids], made: [ids], opts, base, put (what they are copies of: as it was, and as it is now), path (id) }
  const last = useRef({ ...AROUND });
  const design = hist.current.present;
  const known = useRef(new WeakMap()); // which copies could be changed in each design there has been, so that undo and redo bring back the settings that go with the shapes
  const other = making && known.current.get(design), back = other && other !== making ? other : null;
  const copied = making && !back && heldBy(making).length === selection.length && heldBy(making).every((id) => selection.includes(id)) ? making : null;
  if (copied) known.current.set(design, copied);
  useEffect(() => {
    if (back) { setMaking(back); setSelection(heldBy(back)); } else if (making && !copied) setMaking(null);
  }, [back, making, copied, setSelection]);
  const round = useMemo(() => setOf(design, selection), [design, selection]);
  const one = round || copied;

  const chosen = useCallback((ids) => { const list = movable(ids); return hist.current.present.objects.filter((o) => list.includes(o.id)); }, [hist, movable]);
  /** Put `next` (object → what it becomes: an object, a list, or null) into the design. */
  const swap = useCallback((next, extra = (list) => list) => {
    flush();
    commit((d) => ({ ...d, objects: extra(d.objects.flatMap((o) => { if (!next.has(o)) return [o]; const v = next.get(o); return v === null ? [] : Array.isArray(v) ? v : [v]; })) }));
  }, [flush, commit]);

  const join = useCallback((ids) => {
    const objs = chosen(ids), made = joinShapes(objs);
    if (!made) { notify("Choose two shapes or more to join them."); return; }
    const used = objs.filter((o) => (made.open ? o.open : !o.open && !o.photo)), at = used.find((o) => made.name === o.name) || used[used.length - 1];
    swap(new Map(used.map((o) => [o, o === at ? made : null])));
    setSelection([made.id]);
  }, [chosen, swap, setSelection, notify]);

  const common = useCallback((ids) => {
    const objs = chosen(ids).filter((o) => !o.open && !o.photo), made = commonShape(objs);
    if (!made) { notify(objs.length < 2 ? "Choose two shapes or more." : "These shapes do not lie on each other."); return; }
    swap(new Map(objs.map((o, i) => [o, i === objs.length - 1 ? made : null])));
    setSelection([made.id]);
  }, [chosen, swap, setSelection, notify]);

  /** The one on top is the cutter: it goes, and leaves its hole in the others. */
  const cut = useCallback((ids) => {
    const objs = chosen(ids), top = objs.filter((o) => !o.open && !o.photo).pop();
    const next = top ? cutOut(top, objs) : new Map();
    if (!next.size) { notify("Put one shape on top of another and choose both: the top one is cut out of the rest."); return; }
    next.set(top, null);
    swap(next);
    setSelection([...next.values()].filter(Boolean).map((o) => o.id));
  }, [chosen, swap, setSelection, notify]);

  const divide = useCallback((ids) => {
    const objs = chosen(ids).filter((o) => !o.open && !o.photo), pieces = divideShapes(objs);
    if (pieces.length <= objs.length && !pieces.some((p) => /overlap/.test(p.object.name))) { notify("These shapes do not lie on each other."); return; }
    swap(new Map(objs.map((o) => [o, pieces.filter((p) => p.from === o).map((p) => p.object)])));
    setSelection(pieces.map((p) => p.object.id));
    notify(`Cut into ${pieces.length} shapes that no longer lie on each other.`);
  }, [chosen, swap, setSelection, notify]);

  /** Take away what the chosen shapes hide (all shapes, when none is chosen). */
  const hidden = useCallback((ids, keep = 1) => {
    const list = hist.current.present.objects, tops = ids && ids.length ? list.filter((o) => ids.includes(o.id)) : list, next = removeHidden(list, tops, keep);
    if (!next.size) { notify("Nothing to take away: no shape hides part of another."); return; }
    swap(next);
    notify(`Took the hidden part away from ${next.size} shape${next.size === 1 ? "" : "s"}. ${keep} mm is kept under the edges, so no gap opens.`);
  }, [hist, swap, notify]);

  /** The knife: a line drawn across the canvas. It cuts the chosen shapes, or, when none is chosen, the first shape from the top that it goes through. */
  const target = useCallback((line) => {
    const list = hist.current.present.objects, ids = movable(selectionRef.current);
    if (ids.length) return list.filter((o) => ids.includes(o.id)).map((o) => [o, cutWithKnife(o, line)]).filter(([, p]) => p);
    for (let i = list.length - 1; i >= 0; i--) { const o = list[i]; if (!o.visible || o.locked || o.photo) continue; const p = cutWithKnife(o, line); if (p) return [[o, p]]; }
    return [];
  }, [hist, movable, selectionRef]);
  const knife = useCallback((pts) => {
    const line = knifeLine(pts), found = target(line);
    if (!found.length) { notify(selectionRef.current.length ? "The line did not go right through the chosen shape. Start outside it and stop outside it." : "The line did not go right through a shape. Start outside it and stop outside it."); return; }
    const words = found.some(([o]) => o.text);
    swap(new Map(found));
    if (selectionRef.current.length) setSelection(found.flatMap(([, p]) => p.map((o) => o.id)));
    if (words) notify("The letters are shapes now, so the words can no longer be typed. Undo (Ctrl+Z) brings the text back.");
  }, [target, swap, setSelection, selectionRef, notify]);

  /* ── a border, a frame, a background, a base ──────────────────────── */

  const make = useCallback((kind, ids, preset) => {
    const now = hist.current.present, all = !ids || !ids.length, from = now.objects.filter((o) => o.visible && (all || ids.includes(o.id))).map((o) => o.id);
    if (!from.length && kind !== "frame" && kind !== "ornament") { notify("There is nothing to put it round yet."); return; }
    flush();
    const alone = kind === "ornament" && !from.length ? { places: "m", size: Math.round(Math.min(now.hoop.w, now.hoop.h) * 0.3) } : {};
    const next = makeAround(hist.current.present, kind, from, { ...last.current[kind], ...alone, ...preset }, lastColor.current);
    if (!next) { notify("There is no room for it with these settings."); return; }
    commit((d) => bringArt({ ...d, objects: next.objects }, next.objects.filter((o) => next.made.includes(o.id))));
    setSelection(next.made);
  }, [hist, flush, commit, setSelection, notify, lastColor]);

  /* ── copies in a pattern ──────────────────────────────────────────── */

  /** Put copies into the design, after the last of the shapes they are copies of. */
  const putCopies = (objects, old, first, copies) => {
    const rest = objects.filter((o) => !old.includes(o.id)).map((o) => first.find((f) => f.id === o.id) || o), at = Math.max(...rest.map((o, i) => (first.some((f) => f.id === o.id) ? i : -1))) + 1;
    return [...rest.slice(0, at), ...copies, ...rest.slice(at)];
  };
  /** The settings and the copies they give, or null with a word about why not. */
  const copy = useCallback((kind, base, own, path) => {
    const opts = repeatSettings(kind, own), n = howMany(kind, opts, path) * base.length;
    if (n > MOST) { notify(`That would be ${n.toLocaleString("en-GB")} shapes. At most ${MOST.toLocaleString("en-GB")} are made at a time.`); return { opts }; }
    return { opts, ...repeat(kind, base, opts, path) };
  }, [notify]);
  const copies = useCallback((kind, ids) => {
    const now = hist.current.present, objs = now.objects.filter((o) => o.visible && !o.locked && ids.includes(o.id)), path = kind === "along" ? pathOf(objs) : null, base = objs.filter((o) => o !== path?.obj);
    if (!base.length || (kind === "along" && !path)) { notify(kind === "along" ? "Choose a shape together with a line, or with a bigger shape: the copies are set along it." : "Choose a shape first."); return; }
    const box = sewnBox(base), w = box[2] - box[0], h = box[3] - box[1], far = Math.hypot(box[0] + box[2], box[1] + box[3]) / 2, usual = last.current[kind] || {};
    // (a ring goes round the middle of the hoop when the shape stands away from it, else it hangs below the shape, wide enough for all)
    const ring = kind === "ring" ? { middle: far > Math.max(w, h) * 0.6 ? "hoop" : "below", radius: Math.round(Math.max(h, ((usual.count || 8) * w * 1.15) / (2 * Math.PI))) } : {};
    const { opts, first, copies: made } = copy(kind, base, { ...usual, ...ring }, path);
    if (!made) return;
    if (!made.length && first.every((o, i) => o === base[i])) { notify("Every copy would lie exactly on the shape itself. Move the shape first, or change where the copies go."); return; }
    flush();
    commit((d) => ({ ...d, objects: putCopies(d.objects, [], first, made) }));
    setMaking({ kind, from: base.map((o) => o.id), made: made.map((o) => o.id), opts, base, put: first, path: path && path.obj.id });
    setSelection([...base, ...made].map((o) => o.id));
  }, [hist, copy, flush, commit, setSelection, notify]);
  const recopy = useCallback((patch) => {
    const list = hist.current.present.objects, now = one.from.map((id) => list.find((o) => o.id === id)), line = one.path && list.find((o) => o.id === one.path), path = line ? pathOf([line]) : null;
    if (now.some((o) => !o) || (one.path && !path)) { setMaking(null); return; }
    // What the copies are made from: the shapes as they are now; those this tool has changed (set on the line, joined) as they were before, moved and coloured as the person has since.
    const base = one.base.map((b, i) => {
      const c = now[i], p = one.put[i];
      if (p === b) return c;
      const fill = c.fill === p.fill ? b.fill : { ...c.fill, angle: c.fill.angle === p.fill.angle ? b.fill.angle : c.fill.angle, params: c.fill.params === p.fill.params ? b.fill.params : c.fill.params };
      return moveObject({ ...b, fill, stroke: c.stroke === p.stroke ? b.stroke : c.stroke }, c.transform.x - p.transform.x, c.transform.y - p.transform.y);
    });
    const { opts, first, copies: made } = copy(one.kind, base, { ...one.opts, ...patch }, path);
    if (!made) return;
    last.current[one.kind] = opts;
    const named = made.map((o, i) => (one.made[i] ? { ...o, id: one.made[i] } : o));
    coalesced((d) => ({ ...d, objects: putCopies(d.objects, one.made, first, named) }));
    setMaking({ ...one, opts, base, put: first, made: named.map((o) => o.id) });
    setSelection([...one.from, ...named.map((o) => o.id)]);
  }, [hist, one, copy, coalesced, setSelection]);

  const remake = useCallback((patch) => {
    if (!one) return;
    if (one.base) { recopy(patch); return; }
    const was = hist.current.present, set = setOf(was, selectionRef.current), now = patch.art ? bringArt(was, [{ around: { opts: patch } }]) : was, next = set && remakeAround(now, set, patch);
    if (!next) { if (set) notify("There is no room for it with these settings."); return; }
    // (an ornament on its own is big and in the middle; the next one beside a shape should not be)
    last.current[set.kind] = set.kind === "ornament" && !set.from.length ? { ...next.opts, places: last.current.ornament.places, size: last.current.ornament.size } : next.opts;
    coalesced((d) => ({ ...d, ...(now.art ? { art: now.art } : {}), objects: next.objects }));
    setSelection(next.made);
  }, [hist, one, recopy, coalesced, selectionRef, setSelection, notify]);

  const tools = useMemo(() => ({ join, common, cut, divide, hidden, make, remake, copies }), [join, common, cut, divide, hidden, make, remake, copies]);
  return { making: one, makingName: one ? NAMES[one.kind] : "", tools, knife, target };
}
