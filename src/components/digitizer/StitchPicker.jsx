/**
 * Choosing a stitch by its picture: `StitchGallery` is every stitch as a real sewn sample (made by the engine in the worker the first time, see
 * lib/embroidery/stitch/types/samples.js). `ArtPicker` is a button that opens the patterns or the motifs some stitches are built from: ours in groups, and before them the ones
 * the person has drawn (useArt.js).
 */
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAnchoredPopover } from "../../hooks/useAnchoredPopover";
import { moveFocus, popoverKeys } from "./Controls";
import { ArtContext, useDrawing, useMyArt } from "./useArt";
import { Plus } from "./icons";
import { ART, ART_GROUPS, FILL_STITCHES, LINE_STITCHES } from "../../lib/embroidery/stitch/types/index.js";
import { patternLines, patternOf } from "../../lib/embroidery/stitch/types/art/patterns.js";
import { motifOf } from "../../lib/embroidery/stitch/types/art/motifs.js";

const FILLS = [
  { title: "Everyday", items: [
    { id: "auto", label: "Auto", hint: "Satin for strokes and letters, tatami for areas" },
    { id: "tatami", label: "Tatami", hint: "Rows of stitches over the whole area" },
    { id: "satin", label: "Satin", hint: "Smooth zigzag across a stroke" },
    { id: "none", label: "None", hint: "Do not fill (outline only)" },
  ] },
  ...[["Solid", "Solid fills"], ["Open", "Open fills"], ["Cloth", "Cloth and holes"]].map(([g, title]) => ({ title, items: FILL_STITCHES.filter((t) => t.group === g) })),
];
const LINES = [
  { title: "Everyday", items: [
    { id: "none", label: "None", hint: "No outline" },
    { id: "run", label: "Running", hint: "One plain line of stitches" },
    { id: "bean", label: "Bean", hint: "A heavier line: every stitch three times" },
    { id: "satin", label: "Satin", hint: "A smooth raised border" },
  ] },
  { title: "Decorative", items: LINE_STITCHES.filter((t) => !t.hidden) },
];
export const STITCH_GROUPS = { fill: FILLS, line: LINES };

let samples = null; // Promise of a Map "fill:wide" -> picture: made once for the page
function useSamples(api, wanted) {
  const [pics, setPics] = useState(null);
  useEffect(() => {
    if (!wanted || pics) return undefined;
    let on = true;
    samples = samples || api.stitchSamples().then((list) => new Map(list.map((s) => [`${s.kind}:${s.id}`, s])));
    samples.then((m) => { if (on) setPics(m); }, () => { samples = null; }); // (a failed try leaves the names; the next opening tries again)
    return () => { on = false; };
  }, [wanted, pics, api]);
  return pics;
}

function Sample({ pic, wait }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || !pic) return;
    c.width = pic.width; c.height = pic.height;
    c.getContext("2d").putImageData(new ImageData(pic.data, pic.width, pic.height), 0, 0);
  }, [pic]);
  return pic ? <canvas ref={ref} className="dz-sample" aria-hidden="true" /> : <span className={`dz-sample ${wait ? "dz-sample--wait" : "dz-sample--none"}`} aria-hidden="true" />;
}

/** The pop-up of a picker: groups of cards, one chosen, the arrow keys go from card to card. */
function Gallery({ open, setOpen, trigger, label, groups, value, onPick, picture, columns = 3, width = 336, top }) {
  const pop = useRef(null);
  const { pos } = useAnchoredPopover({ open, triggerRef: trigger, popRef: pop, onDismiss: () => setOpen(false), estimate: 480, exactWidth: width, align: "end", maxHeight: 560 });
  const shown = open && !!pos;
  useEffect(() => {
    if (!shown) return;
    const on = pop.current?.querySelector(".dz-pick.is-on") || pop.current?.querySelector(".dz-pick");
    on?.focus({ preventScroll: true });
    on?.scrollIntoView({ block: "nearest" });
  }, [shown]);
  if (!shown) return null;
  const close = () => { setOpen(false); trigger.current?.focus(); };
  return createPortal(
    <div ref={pop} className="dz-pop dz-gallery" role="dialog" aria-label={label} onKeyDown={popoverKeys(pop, close, "dz-pick")} style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxH }}>
      {top && top(close)}
      {groups.map((g) => (
        <section key={g.title || "all"}>
          {g.title && <p className="dz-pop-h">{g.title}</p>}
          <div className="dz-picks" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {g.items.map((it) => (
              <button key={it.id} type="button" className={`dz-pick${it.id === value ? " is-on" : ""}`} aria-pressed={it.id === value} title={it.hint} onClick={() => { onPick(it.id); close(); }}>
                {picture(it.id)}
                <span>{it.label}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>,
    document.body,
  );
}

const drawn = new Map(); // "patterns:waves" or a drawing -> its lines as one path, for a box of 24 by 16
function outline(set, id) {
  const key = typeof id === "object" ? id : `${set}:${id}`, kept = typeof id === "object" ? own.get(id)?.[set] : drawn.get(key);
  if (kept !== undefined) return kept;
  const a = set === "motifs" ? motifOf(id) : patternOf(id);
  const lines = set === "motifs" ? [a.pts.map(([x, y]) => [12 + x * 13.5, 8 + y * 13.5])] : patternLines(a, { box: [0, 0, 24, 16], size: Math.min(0.9, 13 / Math.max(a.w, a.h)) });
  const d = lines.map((l) => `M${l.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join("L")}`).join("");
  if (typeof id === "object") own.set(id, { ...own.get(id), [set]: d }); else drawn.set(key, d);
  return d;
}
const own = new WeakMap();

/** A pattern or a motif as thin lines. `id`: its name, or the drawing itself. */
export function ArtPreview({ set, id }) {
  const find = useDrawing(), art = typeof id === "string" ? find(id) : id;
  return (
    <svg className="dz-sample" viewBox="0 0 24 16" fill="none" stroke="currentColor" strokeWidth=".55" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      {art && <path d={outline(set, art)} />}
    </svg>
  );
}

/** Every pattern or motif there is, in groups: the person's own, those only this design has, and ours. `word`: only those with it in their name (or in the name of their group). */
export function useArtGroups(set, word = "") {
  const mine = useMyArt(), { art } = useContext(ArtContext);
  return useMemo(() => {
    const has = new Set(mine.map((a) => a.id)), here = Object.values(art || {}).filter((a) => !has.has(a.id)), w = word.trim().toLowerCase();
    return [{ title: "My own", items: mine }, { title: "Only in this design", items: here }, ...ART_GROUPS[set]]
      .map((g) => (!w || g.title.toLowerCase().includes(w) ? g : { ...g, items: g.items.filter((a) => a.label.toLowerCase().includes(w)) })).filter((g) => g.items.length);
  }, [mine, art, set, word]);
}

/** `plain`: a button with these words instead of what is chosen; `small`: only its picture (in a bar). */
export function ArtPicker({ set, value, onChange, label, plain, small }) {
  const [open, setOpen] = useState(false), [word, setWord] = useState("");
  const trigger = useRef(null), groups = useArtGroups(set, word), find = useDrawing(), { make } = useContext(ArtContext);
  const now = find(value), name = typeof now === "object" ? now.label : ART[set].find((a) => a.id === value)?.label || "";
  const top = (close) => (
    <div className="dz-artbar">
      <input type="search" value={word} placeholder="Search" aria-label="Search by name" onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => { if (e.key !== "Escape" && e.key !== "Tab") e.stopPropagation(); }} />
      {make && <button type="button" className="kb-btn kb-btn--ghost" onClick={() => { close(); make({ set, then: onChange }); }}><Plus size={13} aria-hidden="true" />Draw my own</button>}
      {!groups.length && <p className="dz-hint">Nothing has that name.</p>}
    </div>
  );
  return (
    <>
      <button type="button" ref={trigger} className={plain ? "kb-btn kb-btn--ghost" : `dz-stitch dz-stitch--art${small ? " is-small" : ""}`} aria-haspopup="dialog" aria-expanded={open} aria-label={plain || `${label}: ${name}`} title={small ? name : undefined} onClick={() => { setWord(""); setOpen((o) => !o); }}>
        {plain || <ArtPreview set={set} id={value} />}
        {!plain && !small && <span className="dz-stitch-t"><b>{name}</b></span>}
      </button>
      <Gallery open={open} setOpen={setOpen} trigger={trigger} label={label} groups={groups} value={value} onPick={onChange} picture={(id) => <ArtPreview set={set} id={id} />} columns={4} top={top} />
    </>
  );
}

/** All the stitches of a kind as sewn samples, always open. One stop for the Tab key; the arrow keys go from card to card. */
export function StitchGallery({ api, kind, value, onPick, label, tall }) {
  const box = useRef(null), pics = useSamples(api, true), groups = STITCH_GROUPS[kind], known = groups.some((g) => g.items.some((it) => it.id === value));
  useEffect(() => { // (another shape was chosen: its stitch is brought into view, without moving the page)
    const el = box.current, on = el?.querySelector(".dz-pick.is-on");
    if (!on) return;
    const a = el.getBoundingClientRect(), b = on.getBoundingClientRect();
    if (b.top < a.top || b.bottom > a.bottom) el.scrollTop += b.top - a.top - (a.height - b.height) / 2;
  }, [value, kind]);
  return (
    <div ref={box} className={`dzb-gallery${tall ? " is-tall" : ""}`} role="group" aria-label={label} onKeyDown={(e) => moveFocus(box.current, e, "dz-pick")}>
      {groups.map((g, k) => (
        <section key={g.title}>
          <p className="dz-pop-h">{g.title}</p>
          <div className={`dz-picks${g.items.length === 4 && g.items.every((it) => it.label.length < 9) ? " is-four" : ""}`}>
            {g.items.map((it, i) => (
              <button key={it.id} type="button" className={`dz-pick${it.id === value ? " is-on" : ""}`} aria-pressed={it.id === value} tabIndex={it.id === value || (!known && !k && !i) ? 0 : -1} title={it.hint} onClick={() => onPick(it.id)}>
                <Sample pic={pics && pics.get(`${kind}:${it.id}`)} wait={!pics && it.id !== "none"} />
                <span>{it.label}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
