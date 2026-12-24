/**
 * Copy, cut and paste of shapes, the stitching of one shape given to others, groups, and files added to the design that is open. The sums are in lib/digitizer/handle.js.
 *
 * Ctrl+C puts the shapes on the computer's own clipboard, so they can be pasted in another window of the digitizer too. The menu cannot read that clipboard without asking the person, so what
 * was copied last is also kept here, and for the next visit in the browser's store.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { boxOfObjects, moveObject, parseDesign } from "../../lib/digitizer/model";
import { bringArt } from "../../lib/digitizer/myArt";
import { bringIn, CLIP_TYPE, group, isGroup, lookOf, readCopy, shapesOf, takeCopy, ungroup, units, withGroups, withLook } from "../../lib/digitizer/handle";

const KEPT = "kazi.digitizer.copied", KEPT_MOST = 2e6; // (characters: the browser's store holds about 5 million for the whole site)
const STEP = 5; // mm: a copy pasted beside what it was copied from

export function useHandle({ hist, commit, mapObjects, movable, notify, selectionRef, setSelection, setTool, removeObjects }) {
  const clip = useRef(null), times = useRef(0), look = useRef(null);
  const [has, setHas] = useState(() => { try { return { clip: !!localStorage.getItem(KEPT), look: false }; } catch { return { clip: false, look: false }; } });

  const keep = useCallback((made) => {
    clip.current = made;
    times.current = 0;
    setHas((h) => ({ ...h, clip: true }));
    const text = JSON.stringify(made);
    try { if (text.length < KEPT_MOST) localStorage.setItem(KEPT, text); else localStorage.removeItem(KEPT); } catch { /* a full store: it is still kept here */ }
    return text;
  }, []);

  /** Copy the chosen shapes. Gives the text for the computer's clipboard, or null when nothing is chosen. */
  const copy = useCallback((ids = selectionRef.current) => { const made = takeCopy(hist.current.present, ids); return made && keep(made); }, [hist, keep, selectionRef]);
  const cut = useCallback((ids = selectionRef.current) => { const own = movable(ids), text = copy(own); if (text) removeObjects(own); return text; }, [copy, movable, removeObjects, selectionRef]);

  const put = useCallback((objects, art) => {
    commit((d) => { const next = art ? { ...d, art: { ...art, ...d.art } } : d; return bringArt({ ...next, objects: [...next.objects, ...objects] }, objects); });
    setTool("select");
    setSelection(objects.map((o) => o.id));
  }, [commit, setSelection, setTool]);

  /** Put in what was copied: `text` when it came from the computer's clipboard. */
  const paste = useCallback((text) => {
    let made = text ? readCopy(text) : clip.current;
    if (!made && !text) { try { made = readCopy(localStorage.getItem(KEPT) || ""); } catch { made = null; } }
    if (!made) return false;
    const same = JSON.stringify(made.objects.map((o) => o.id)) === JSON.stringify((clip.current?.objects || []).map((o) => o.id));
    if (!same) { clip.current = made; times.current = 0; }
    // (beside the shapes it was copied from when they are still there, and further with every paste)
    const there = hist.current.present.objects.some((o) => made.objects.some((c) => c.id === o.id)), n = times.current++ + (there ? 1 : 0);
    put(shapesOf(made, n * STEP, n * STEP), made.art);
    return true;
  }, [hist, put]);

  const copyLook = useCallback((ids = selectionRef.current) => {
    const o = hist.current.present.objects.find((q) => ids.includes(q.id) && !q.photo);
    if (!o) { notify("Choose the shape whose stitching you want to copy."); return; }
    look.current = lookOf(o);
    setHas((h) => ({ ...h, look: true }));
    notify(`Copied how “${o.name}” is stitched. Now choose other shapes and give it to them (Ctrl+Alt+V).`);
  }, [hist, notify, selectionRef]);
  const pasteLook = useCallback((ids = selectionRef.current) => {
    if (!look.current) { notify("Copy the stitching of a shape first (Ctrl+Alt+C)."); return; }
    const list = movable(ids);
    if (list.length) mapObjects(list, (o) => withLook(o, look.current));
  }, [mapObjects, movable, notify, selectionRef]);

  const setGroup = useCallback((ids = selectionRef.current) => {
    const list = movable(ids);
    if (list.length < 2) { notify("Choose two shapes or more to keep them together."); return; }
    commit((d) => ({ ...d, objects: group(d.objects, list) }));
  }, [commit, movable, notify, selectionRef]);
  const endGroup = useCallback((ids = selectionRef.current) => commit((d) => ({ ...d, objects: ungroup(d.objects, ids) })), [commit, selectionRef]);

  /** Another file put into the design that is open: one of our own designs. (Drawings and machine files: useFiles.js.) */
  const addDesign = useCallback((text) => {
    const { objects, art } = bringIn(hist.current.present, parseDesign(text));
    if (!objects.length) { notify("There are no shapes in that design."); return; }
    put(objects, art);
    notify(`Added ${objects.length} shape${objects.length === 1 ? "" : "s"}. They move as one; Ctrl+Shift+G takes them apart.`);
  }, [hist, put, notify]);

  /** Line up: every group as one thing. */
  const align = useCallback((all, how) => {
    const now = hist.current.present, objs = now.objects.filter((o) => movable(all).includes(o.id));
    if (!objs.length) return;
    const list = units(objs), whole = boxOfObjects(objs), f = list.length === 1 ? [-now.hoop.w / 2, -now.hoop.h / 2, now.hoop.w / 2, now.hoop.h / 2] : whole, by = new Map();
    for (const unit of list) {
      const b = boxOfObjects(unit), d = { left: [f[0] - b[0], 0], right: [f[2] - b[2], 0], centerX: [(f[0] + f[2] - b[0] - b[2]) / 2, 0], top: [0, f[1] - b[1]], bottom: [0, f[3] - b[3]], centerY: [0, (f[1] + f[3] - b[1] - b[3]) / 2] }[how];
      if (d && (d[0] || d[1])) for (const o of unit) by.set(o.id, d);
    }
    commit((d) => ({ ...d, objects: d.objects.map((o) => (by.has(o.id) ? moveObject(o, ...by.get(o.id)) : o)) }));
  }, [hist, commit, movable]);

  // The keys and the browser's own Copy, Cut and Paste come as these events. Words in a box, and text marked on the page, stay the browser's.
  const live = useRef({});
  live.current = { copy, cut, paste };
  useEffect(() => {
    const other = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "") || e.target?.isContentEditable || document.querySelector(".kmodal-overlay, .dz-tour, .dzm-back") || !document.querySelector(".dz-canvas");
    const take = (what) => (e) => {
      if (other(e) || String(document.getSelection() || "")) return;
      const text = live.current[what]();
      if (!text) return;
      e.preventDefault();
      e.clipboardData?.setData(CLIP_TYPE, text);
      e.clipboardData?.setData("text/plain", "Shapes from the Kazi digitizer");
    };
    const give = (e) => {
      const data = e.clipboardData;
      if (other(e) || !data || (data.files && data.files.length)) return;
      const text = data.getData(CLIP_TYPE);
      if (text ? live.current.paste(text) : !data.types.length && live.current.paste()) e.preventDefault();
    };
    const onCopy = take("copy"), onCut = take("cut");
    document.addEventListener("copy", onCopy); document.addEventListener("cut", onCut); document.addEventListener("paste", give);
    return () => { document.removeEventListener("copy", onCopy); document.removeEventListener("cut", onCut); document.removeEventListener("paste", give); };
  }, []);

  /** The ids with the rest of their groups, for a click on the canvas (Alt: only the one that is clicked). */
  const mates = useCallback((ids, alone) => (alone ? ids : withGroups(hist.current.present.objects, ids)), [hist]);
  const grouped = useCallback((ids) => isGroup(hist.current.present.objects, ids), [hist]);
  return useMemo(() => ({ copy, cut, paste, copyLook, pasteLook, group: setGroup, ungroup: endGroup, grouped, mates, align, addDesign, put, has }), [copy, cut, paste, copyLook, pasteLook, setGroup, endGroup, grouped, mates, align, addDesign, put, has]);
}
