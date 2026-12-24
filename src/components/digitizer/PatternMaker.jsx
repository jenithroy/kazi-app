/**
 * The pattern maker: draw in one tile, and it repeats by itself. Beside the board the same drawing is shown sewn, as it is drawn: pressed into a fill, as fine lines, as small motifs, and along a
 * line. It can begin with one of the ready patterns, the shapes chosen on the cloth, or a picture. The sums are in lib/digitizer/drawArt.js, the saving in useArt.js.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NumberField, Row, Segmented, Toggle } from "./Controls";
import { ArtPicker } from "./StitchPicker";
import { ArrowUUpLeft, ArrowUUpRight, Trash, X } from "./icons";
import { ArtContext, useMyArt } from "./useArt";
import { bestRows, patternOf } from "../../lib/embroidery/stitch/types/art/patterns.js";
import { motifOf } from "../../lib/embroidery/stitch/types/art/motifs.js";
import { joinsUp, OWN_LIMITS, wholeArt } from "../../lib/embroidery/stitch/types/art/own.js";
import { boxOf, changed, circleOf, copiesOf, curveOf, fullness, lengthOf, MIRRORS, nearStroke, rubOut, steadier, tileFrom } from "../../lib/digitizer/drawArt";
import { PICTURE_TYPES } from "../../lib/digitizer/image";

const I = ({ children }) => <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const TOOLS = [
  { id: "pen", label: "Pen", key: "B", tip: "Draw freely, as with a pencil", icon: <I><path d="M4 18c3-9 6-11 8-8s-3 7 0 7 4-5 8-9" /></I> },
  { id: "line", label: "Line", key: "L", tip: "Drag from one end to the other", icon: <I><path d="M5 19L19 5" /><circle cx="5" cy="19" r="1.4" /><circle cx="19" cy="5" r="1.4" /></I> },
  { id: "curve", label: "Curve", key: "C", tip: "Drag from one end to the other, then move to bend it and click", icon: <I><path d="M4 17C7 3 17 3 20 17" /><circle cx="4" cy="17" r="1.4" /><circle cx="20" cy="17" r="1.4" /></I> },
  { id: "circle", label: "Circle", key: "O", tip: "Drag from the middle outwards", icon: <I><circle cx="12" cy="12" r="7.5" /></I> },
  { id: "box", label: "Box", key: "R", tip: "Drag from corner to corner", icon: <I><rect x="5" y="6.5" width="14" height="11" /></I> },
  { id: "put", label: "Drawing", key: "D", tip: "Put one of the ready drawings into the tile: drag from its middle outwards", icon: <I><path d="M12 19.5C4 14 4 6.5 8.5 6.5c2 0 3 1.4 3.5 2.6.5-1.2 1.5-2.6 3.5-2.6C20 6.5 20 14 12 19.5z" /></I> },
  { id: "move", label: "Move", key: "V", tip: "Choose, move and resize what is drawn. Shift adds to the choice", icon: <I><path d="M5 4l6 15 2-6.2L19 11z" /></I> },
  { id: "rub", label: "Eraser", key: "E", tip: "Rub over a line to take that part away", icon: <I><path d="M8 19h11" /><path d="M4.6 14.4l8.8-8.8a1.6 1.6 0 012.3 0l3.2 3.2a1.6 1.6 0 010 2.3L11 19H8.2l-3.6-2.3a1.6 1.6 0 010-2.3z" /></I> },
];
const GRIDS = [{ value: 0, label: "Off" }, { value: 8, label: "8" }, { value: 12, label: "12" }, { value: 16, label: "16" }];
const USES = [
  { id: "pressed", label: "Pressed into a fill", hint: "A solid fill with the pattern in its needle holes" },
  { id: "lines", label: "Fine lines", hint: "The lines themselves, the cloth shows between them" },
  { id: "motifs", label: "Small drawings", hint: "One by one, set out over a shape" },
  { id: "line", label: "Along a line", hint: "One after the other along an edge or a line" },
];
const BOX = [0, 0, 36, 22], PANEL = [[1, 1], [35, 1], [35, 21], [1, 21]], WAVE = Array.from({ length: 50 }, (_, i) => [2 + (32 * i) / 49, 11 - 4 * Math.sin((i / 49) * 2 * Math.PI)]);
const small = (a) => Math.min(13, Math.max(4, Math.max(a.w, a.h) * 0.8));
/** What each use sends to be sewn as a sample. */
const sampleOf = (a, use, color) => {
  const fill = (type, params, more) => ({ id: "s", rings: [PANEL], fill: { type, color, params: { [type]: { art: a, ...params } }, ...more } });
  return { box: BOX, objects: [use === "pressed" ? fill("patterned", {}, { angle: bestRows(a) }) : use === "lines" ? fill("linework", { size: 100 }) : use === "motifs" ? fill("motif", { size: small(a), gapX: 1, gapY: 1 }) : { id: "s", open: true, rings: [WAVE], fill: { type: "none" }, stroke: { type: "motif", color, params: { motif: { art: a, size: small(a), gap: 0.8 } } } }] };
};

function Sewn({ pic }) {
  const ref = useRef(null);
  useEffect(() => { const c = ref.current; if (!c || !pic) return; c.width = pic.width; c.height = pic.height; c.getContext("2d").putImageData(new ImageData(pic.data, pic.width, pic.height), 0, 0); }, [pic]);
  return <canvas ref={ref} className="dzm-sewn" aria-hidden="true" />;
}

const asStrokes = (lines) => lines.map((pts, g) => ({ pts, g }));
const empty = { w: 10, h: 10, shift: 0, strokes: [] };
let group = 1e6; // (strokes drawn in one go share a number)

/** The board: the tile in the middle, its neighbours pale around it. */
function Board({ doc, setDoc, live, tool, mirror, grid, motif, chosen, setChosen, bend, setBend }) {
  const svg = useRef(null), [draft, setDraft] = useState(null), drag = useRef(null);
  const { w, h, shift, strokes } = doc, side = Math.max(w, h) * 1.72, x0 = w / 2 - side / 2, y0 = h / 2 - side / 2, px = side / 460; // (px: about one pixel, in millimetres)
  const at = (e) => { const m = svg.current.getScreenCTM(); return [(e.clientX - m.e) / m.a, (e.clientY - m.f) / m.d]; }; // (the board is square, the room for it need not be)
  /** On the grid when there is one; else on the end of a line that is near. */
  const snap = useCallback((p, free) => {
    if (grid && !free) { const a = w / grid, b = h / Math.max(1, Math.round((grid * h) / w)); return [Math.round(p[0] / a) * a, Math.round(p[1] / b) * b]; }
    let best = p, bd = 9 * px;
    for (const s of strokes) for (const q of [s.pts[0], s.pts[s.pts.length - 1]]) for (const dx of [0, -w, w]) for (const dy of shift && dx ? [0] : [0, -h, h]) { const d = Math.hypot(q[0] + dx - p[0], q[1] + dy - p[1]); if (d < bd) { bd = d; best = [q[0] + dx, q[1] + dy]; } }
    return best;
  }, [grid, w, h, px, strokes, shift]);
  const add = (list) => { const g = group++, made = list.flatMap((pts) => copiesOf(pts, mirror, w, h)).map((pts) => ({ pts, g })); if (made.length) setDoc({ ...doc, strokes: [...strokes, ...made] }); };
  const hit = (p) => { let best = null, bd = 9 * px; for (const s of strokes) { const d = nearStroke(p, s.pts); if (d < bd) { bd = d; best = s; } } return best; };
  const sel = strokes.filter((s) => chosen.has(s.g)), box = tool === "move" ? boxOf(sel) : null;
  const motifAt = (c, size) => motifOf(motif).lines.map((l) => l.map(([x, y]) => [c[0] + x * size, c[1] + y * size]));

  const down = (e) => {
    if (e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = at(e), q = snap(p);
    if (bend) { add([curveOf(bend.a, p, bend.b)]); setBend(null); setDraft(null); return; }
    if (tool === "move") {
      if (box) {
        const corner = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].findIndex((c) => Math.hypot(c[0] - p[0], c[1] - p[1]) < 11 * px);
        const mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
        if (Math.hypot(mid[0] - p[0], box[1] - 20 * px - p[1]) < 11 * px) { drag.current = { kind: "turn", from: p, mid, was: doc }; return; }
        if (corner >= 0) { drag.current = { kind: "size", from: p, about: [[box[2], box[3]], [box[0], box[3]], [box[0], box[1]], [box[2], box[1]]][corner], was: doc }; return; }
      }
      const s = hit(p);
      if (!s) { if (!e.shiftKey) setChosen(new Set()); return; }
      const next = e.shiftKey ? new Set(chosen) : chosen.has(s.g) ? chosen : new Set();
      if (e.shiftKey && next.has(s.g)) next.delete(s.g); else next.add(s.g);
      setChosen(next);
      drag.current = { kind: "move", from: p, was: doc, ids: next };
      return;
    }
    if (tool === "rub") { const next = rubOut(strokes, p, p, 8 * px); drag.current = { kind: "rub", last: p, was: doc, now: next }; if (next !== strokes) live({ ...doc, strokes: next }); return; }
    drag.current = { kind: tool, a: tool === "pen" ? snap(p, true) : q, pts: [snap(p, true)] };
    setDraft(tool === "pen" ? [[snap(p, true)]] : null);
  };
  const moveTo = (e) => {
    const d = drag.current, p = at(e);
    if (bend) { setDraft([curveOf(bend.a, p, bend.b)]); return; }
    if (!d) return;
    const q = snap(p);
    if (d.kind === "pen") { d.pts.push(p); setDraft([d.pts.slice()]); }
    else if (d.kind === "line" || d.kind === "curve") setDraft([[d.a, q]]);
    else if (d.kind === "circle") setDraft([circleOf(d.a, Math.max(0.01, Math.hypot(q[0] - d.a[0], q[1] - d.a[1])))]);
    else if (d.kind === "box") setDraft([[d.a, [q[0], d.a[1]], q, [d.a[0], q[1]], d.a]]);
    else if (d.kind === "put") setDraft(motifAt(d.a, 2 * Math.max(0.2, Math.hypot(p[0] - d.a[0], p[1] - d.a[1]))));
    else if (d.kind === "rub") { const next = rubOut(d.now, d.last, p, 8 * px); d.last = p; if (next !== d.now) { d.now = next; live({ ...d.was, strokes: next }); } }
    else {
      const ids = d.ids || chosen, part = (how) => ({ ...d.was, strokes: d.was.strokes.map((s) => (ids.has(s.g) ? changed([s], how)[0] : s)) });
      if (d.kind === "move") { const a = w / (grid || 1), b = h / Math.max(1, Math.round(((grid || 1) * h) / w)), dx = p[0] - d.from[0], dy = p[1] - d.from[1]; d.moved = true; live(part(grid ? { dx: Math.round(dx / a) * a, dy: Math.round(dy / b) * b } : { dx, dy })); }
      else if (d.kind === "size") { const k = Math.max(0.08, Math.hypot(p[0] - d.about[0], p[1] - d.about[1]) / Math.max(0.01, Math.hypot(d.from[0] - d.about[0], d.from[1] - d.about[1]))); d.moved = true; live(part({ about: d.about, kx: k, ky: k })); }
      else if (d.kind === "turn") { const deg = (Math.atan2(p[0] - d.mid[0], d.mid[1] - p[1]) * 180) / Math.PI; d.moved = true; live(part({ about: d.mid, deg: e.shiftKey ? Math.round(deg) : Math.round(deg / 15) * 15 })); }
    }
  };
  const up = (e) => {
    const d = drag.current; drag.current = null;
    if (!d) return;
    const p = at(e), q = snap(p), long = Math.hypot(q[0] - (d.a || q)[0], q[1] - (d.a || q)[1]) > 3 * px;
    if (d.kind === "pen") { const end = snap(p, true), pts = steadier([d.a, ...d.pts.slice(1), end], side * 0.0022); if (lengthOf(pts) > 4 * px) add([pts]); setDraft(null); return; }
    if (d.kind === "curve") { if (long) { setBend({ a: d.a, b: q }); setDraft([[d.a, q]]); } else setDraft(null); return; }
    setDraft(null);
    if (d.kind === "line" && long) add([[d.a, q]]);
    else if (d.kind === "circle" && long) add([circleOf(d.a, Math.hypot(q[0] - d.a[0], q[1] - d.a[1]))]);
    else if (d.kind === "box" && Math.abs(q[0] - d.a[0]) > 2 * px && Math.abs(q[1] - d.a[1]) > 2 * px) add([[d.a, [q[0], d.a[1]], q, [d.a[0], q[1]], d.a]]);
    else if (d.kind === "put") { const r = Math.hypot(p[0] - d.a[0], p[1] - d.a[1]); add(motifAt(d.a, r > 6 * px ? 2 * r : Math.min(w, h) * 0.6)); }
    else if (d.kind === "rub") { if (d.now !== d.was.strokes) setDoc({ ...d.was, strokes: d.now }, d.was); }
    else if (d.moved) setDoc(doc, d.was);
  };

  const path = useMemo(() => strokes.map((s) => `M${s.pts.map((p) => `${p[0].toFixed(3)} ${p[1].toFixed(3)}`).join("L")}`).join(""), [strokes]);
  const near = []; // the neighbours that can be seen
  for (let j = Math.floor(y0 / h) - 1; j * h < y0 + side + h; j++) for (let i = Math.floor(x0 / w) - 1; i * w < x0 + side + w; i++) if (i || j) near.push([i * w + (shift && j % 2 ? shift * w : 0), j * h]);
  const rows = grid ? Math.max(1, Math.round((grid * h) / w)) : 0, ghost = draft && draft.flatMap((pts) => (tool === "pen" && draft[0].length > 400 ? [pts] : copiesOf(pts, mirror, w, h)));
  return (
    <svg ref={svg} className={`dzm-board is-${tool}`} viewBox={`${x0} ${y0} ${side} ${side}`} role="img" aria-label="The tile, with its neighbours round it" onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={() => { const d = drag.current; drag.current = null; setDraft(null); if (d && d.was) live(d.was); }}>
      <rect className="dzm-tile" x="0" y="0" width={w} height={h} />
      {grid > 0 && <path className="dzm-grid" strokeWidth={px * 0.8} d={[...Array.from({ length: grid + 1 }, (_, i) => `M${(i * w) / grid} 0V${h}`), ...Array.from({ length: rows + 1 }, (_, i) => `M0 ${(i * h) / rows}H${w}`)].join("")} />}
      <g className="dzm-near" strokeWidth={2 * px}>{near.map(([x, y]) => <path key={`${x},${y}`} transform={`translate(${x} ${y})`} d={path} />)}</g>
      <rect className="dzm-edge" x="0" y="0" width={w} height={h} strokeWidth={px} strokeDasharray={`${5 * px} ${4 * px}`} />
      <path className="dzm-ink" strokeWidth={2.4 * px} d={path} />
      {tool === "move" && sel.length > 0 && <path className="dzm-sel" strokeWidth={3 * px} d={sel.map((s) => `M${s.pts.map((p) => p.join(" ")).join("L")}`).join("")} />}
      {ghost && <path className="dzm-ink" strokeWidth={2.4 * px} d={ghost.map((l) => `M${l.map((p) => p.join(" ")).join("L")}`).join("")} />}
      {box && (
        <g className="dzm-box" strokeWidth={px * 1.2}>
          <rect x={box[0]} y={box[1]} width={box[2] - box[0]} height={box[3] - box[1]} />
          <path d={`M${(box[0] + box[2]) / 2} ${box[1]}v${-20 * px}`} />
          <circle cx={(box[0] + box[2]) / 2} cy={box[1] - 20 * px} r={5 * px} />
          {[[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, y]) => <rect key={`${x} ${y}`} className="dzm-grip" x={x - 4.5 * px} y={y - 4.5 * px} width={9 * px} height={9 * px} />)}
        </g>
      )}
    </svg>
  );
}

export default function PatternMaker({ api, how, onClose }) {
  const mine = useMyArt(), root = useRef(null), file = useRef(null), was = how.art || null;
  const [doc, setDocState] = useState(() => (was ? { w: was.w, h: was.h, shift: was.shift, strokes: asStrokes(was.lines) } : empty)), past = useRef([]), future = useRef([]), [, redraw] = useState(0);
  const [name, setName] = useState(() => (was && !how.copy ? was.label : was ? `${was.label} 2` : "")), [tool, setTool] = useState("pen"), [mirror, setMirror] = useState("none"), [grid, setGrid] = useState(0), [motif, setMotif] = useState("heart");
  const [chosen, setChosen] = useState(() => new Set()), [bend, setBend] = useState(null), [use, setUse] = useState(how.set === "motifs" ? "motifs" : how.as || "pressed"), [pics, setPics] = useState(null), [busy, setBusy] = useState(""), [word, setWord] = useState(""), [leaving, setLeaving] = useState(false);
  const usual = useMemo(() => { const used = new Set(mine.map((a) => a.label)); let n = 1; while (used.has(`My pattern ${n}`)) n++; return `My pattern ${n}`; }, [mine]);

  const setDoc = useCallback((next, before) => { past.current = [...past.current.slice(-99), before || docRef.current]; future.current = []; setDocState(next); setWord(""); }, []);
  const docRef = useRef(doc); docRef.current = doc;
  const step = useCallback((from, to) => { if (!from.current.length) return; to.current.push(docRef.current); setDocState(from.current.pop()); setChosen(new Set()); setBend(null); redraw((n) => n + 1); }, []);
  const undo = useCallback(() => step(past, future), [step]), redo = useCallback(() => step(future, past), [step]);

  const art = useMemo(() => wholeArt({ id: "my-now", label: "now", w: doc.w, h: doc.h, shift: doc.shift, lines: doc.strokes.map((s) => s.pts) }), [doc]);
  const color = api.nextStyle.fill.color, full = fullness(doc.strokes, doc.w, doc.h), points = doc.strokes.reduce((n, s) => n + s.pts.length, 0), tooMuch = points > OWN_LIMITS.points || doc.strokes.length > OWN_LIMITS.lines, flows = art && joinsUp(art);

  // The samples follow the drawing, a moment after the hand rests.
  useEffect(() => {
    if (!art) { setPics(null); return undefined; }
    let on = true;
    const t = setTimeout(() => { api.art.swatches(USES.map((u) => sampleOf(art, u.id, color)), 7).then((list) => { if (on) setPics(list); }, () => { /* a newer one is on its way */ }); }, 180);
    return () => { on = false; clearTimeout(t); };
  }, [art, color, api.art]);

  const start = (next, label) => { if (!next || !next.strokes.length) { setWord("There were no lines in it to start from."); return; } setDoc(next); setChosen(new Set()); if (label && !name) setName(label); };
  const fromReady = (id) => { const a = patternOf(api.art.find(id)); start({ w: a.w, h: a.h, shift: a.shift || 0, strokes: asStrokes(a.lines.map((l) => l.map((p) => p.slice()))) }, `My ${a.label.toLowerCase()}`); };
  const fromShapes = () => start(tileFrom(api.art.linesOfShapes()), api.selected[0] && `My ${api.selected[0].name.toLowerCase()}`);
  const fromPicture = async (f) => {
    if (!f) return;
    setBusy("Reading the picture");
    try { start(tileFrom(await api.art.linesOfPicture(f), 14), f.name.replace(/\.[^.]+$/, "").slice(0, 30)); } catch (e) { setWord(e.message); }
    setBusy("");
  };
  const began = useRef(false);
  useEffect(() => { if (began.current) return; began.current = true; if (how.like) fromReady(how.like); else if (how.shapes) fromShapes(); }); // (once, when it opens)

  const save = (then) => {
    const made = art && !tooMuch && api.art.saveDrawing({ id: was && !how.copy ? was.id : undefined, label: name.trim() || usual, w: doc.w, h: doc.h, shift: doc.shift, lines: doc.strokes.map((s) => s.pts) });
    if (!made) return;
    onClose();
    if (how.then) { how.then(made.id); return; } // (it was asked for by a picker: it is chosen there)
    if (!then) { api.notify(`“${made.label}” is saved with your own patterns.`); return; }
    const done = api.art.useIt(made.id, use);
    if (done === "next") api.notify("The next shape you draw gets your pattern.");
  };
  const dirty = past.current.length > 0, leave = () => { if (dirty && !leaving && doc.strokes.length) setLeaving(true); else onClose(); };
  const turnChosen = (what) => { const s = doc.strokes.filter((q) => chosen.has(q.g)), b = boxOf(s); if (b) setDoc({ ...doc, strokes: doc.strokes.map((q) => (chosen.has(q.g) ? changed([q], { about: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], ...what })[0] : q)) }); };
  const removeChosen = () => { if (chosen.size) { setDoc({ ...doc, strokes: doc.strokes.filter((s) => !chosen.has(s.g)) }); setChosen(new Set()); } };
  const copyChosen = () => { const names = new Map([...chosen].map((g) => [g, group++])); setDoc({ ...doc, strokes: [...doc.strokes, ...changed(doc.strokes.filter((s) => chosen.has(s.g)), { dx: doc.w * 0.12, dy: doc.h * 0.12 }).map((s) => ({ ...s, g: names.get(s.g) }))] }); setChosen(new Set(names.values())); };
  const pickTool = (id) => { setTool(id); setBend(null); };

  useEffect(() => { root.current?.focus(); }, []);
  const keys = (e) => {
    e.stopPropagation(); // (the page behind has keys of its own)
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "checkbox";
    if (e.key === "Escape") { if (bend) setBend(null); else if (chosen.size) setChosen(new Set()); else leave(); return; }
    if (e.key === "Tab") { const all = [...root.current.querySelectorAll("button:not([disabled]), input:not([disabled])")].filter((el) => el.offsetParent), a = all[0], z = all[all.length - 1]; if (e.shiftKey && (document.activeElement === a || document.activeElement === root.current)) { e.preventDefault(); z?.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a?.focus(); } return; }
    if (typing) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); redo(); }
    else if ((e.ctrlKey || e.metaKey) && k === "a") { e.preventDefault(); setTool("move"); setChosen(new Set(doc.strokes.map((s) => s.g))); }
    else if ((e.ctrlKey || e.metaKey) && k === "d") { e.preventDefault(); if (chosen.size) copyChosen(); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeChosen(); }
    else if (!e.ctrlKey && !e.metaKey && !e.altKey) { const t = TOOLS.find((x) => x.key.toLowerCase() === k); if (t) pickTool(t.id); }
  };

  const now = TOOLS.find((t) => t.id === tool), say = busy ? `${busy}…` : word || (bend ? "Move to bend the line, then click." : tooMuch ? "That is more than one tile can hold. Rub some of it out." : full > 1.1 ? "Very full: the lines lie so close that they sew into one patch. Make the tile bigger, or draw less." : `${now.tip}.`);
  return createPortal(
    <ArtContext.Provider value={{ art: api.design.art, make: null }}>
    <div className="dzm-back" onPointerDown={(e) => { if (e.target === e.currentTarget) leave(); }}>
      <div ref={root} className="dz-page dzm" role="dialog" aria-modal="true" aria-labelledby="dzm-title" tabIndex={-1} onKeyDown={keys}>
        <header className="dzm-hd">
          <h2 id="dzm-title">{was && !how.copy ? "Change my pattern" : "Draw a pattern"}</h2>
          <p>Draw in the square. It repeats by itself.</p>
          <button type="button" className="dz-card-x" aria-label="Close" onClick={leave}><X size={16} aria-hidden="true" /></button>
        </header>

        <div className="dzm-tools" role="group" aria-label="Drawing tools">
          {TOOLS.map((t) => <button key={t.id} type="button" className={`dzm-tool${tool === t.id ? " is-on" : ""}`} aria-pressed={tool === t.id} title={`${t.tip} (${t.key})`} onClick={() => pickTool(t.id)}>{t.icon}<span>{t.label}</span></button>)}
          <i aria-hidden="true" />
          <button type="button" className="dzm-tool" disabled={!past.current.length} title="Undo (Ctrl+Z)" onClick={undo}><ArrowUUpLeft size={18} aria-hidden="true" /><span>Undo</span></button>
          <button type="button" className="dzm-tool" disabled={!future.current.length} title="Redo (Ctrl+Y)" onClick={redo}><ArrowUUpRight size={18} aria-hidden="true" /><span>Redo</span></button>
          <button type="button" className="dzm-tool" disabled={!doc.strokes.length} title="Take everything away" onClick={() => { setDoc({ ...doc, strokes: [] }); setChosen(new Set()); }}><Trash size={18} aria-hidden="true" /><span>Clear</span></button>
        </div>

        <div className="dzm-mid">
          <Board doc={doc} setDoc={setDoc} live={setDocState} tool={tool} mirror={mirror} grid={grid} motif={motif} chosen={chosen} setChosen={setChosen} bend={bend} setBend={setBend} />
          <p className={`dzm-say${full > 1.1 || tooMuch || word ? " is-warn" : ""}`} role="status">{say}</p>
        </div>

        <div className="dzm-set">
          {tool === "put" && <Row label="Drawing" stack><ArtPicker set="motifs" value={motif} label="Drawing" onChange={setMotif} /></Row>}
          {tool === "move" && chosen.size > 0 && (
            <div className="dz-actions">
              <button type="button" className="kb-btn kb-btn--ghost" title="Ctrl+D" onClick={copyChosen}>Copy</button>
              <button type="button" className="kb-btn kb-btn--ghost" onClick={() => turnChosen({ kx: -1 })}>Flip</button>
              <button type="button" className="kb-btn kb-btn--ghost" onClick={() => turnChosen({ deg: 45 })}>Turn</button>
              <button type="button" className="kb-btn kb-btn--ghost kb-btn--danger" title="Del" onClick={removeChosen}>Delete</button>
            </div>
          )}
          <Row label="Mirror while drawing" stack><Segmented label="Mirror while drawing" value={mirror} onChange={setMirror} options={MIRRORS.map(([value, label, title]) => ({ value, label, title }))} size="mirror" /></Row>
          <Row label="Grid to draw on" stack><Segmented label="Grid to draw on" value={grid} onChange={setGrid} options={GRIDS} size="wrap" /></Row>
          <Row label="Tile (mm)" stack>
            <div className="dz-pair">
              <NumberField label="Width of the tile" value={doc.w} min={2} max={OWN_LIMITS.max} step={0.5} unit="W" onChange={(v) => setDoc({ ...doc, w: v })} />
              <NumberField label="Height of the tile" value={doc.h} min={2} max={OWN_LIMITS.max} step={0.5} unit="H" onChange={(v) => setDoc({ ...doc, h: v })} />
            </div>
          </Row>
          <Toggle checked={doc.shift === 0.5} onChange={(v) => setDoc({ ...doc, shift: v ? 0.5 : 0 })}>Every other row half a tile aside</Toggle>
          <Row label="Start from" stack>
            <div className="dzm-start">
              <ArtPicker set="patterns" value={undefined} label="A ready pattern" onChange={fromReady} plain="A ready pattern" />
              <button type="button" className="kb-btn kb-btn--ghost" disabled={!api.selected.some((o) => !o.photo)} title={api.selected.length ? "The outline of what is chosen on the cloth" : "Choose a shape on the cloth first"} onClick={fromShapes}>The chosen shape</button>
              <button type="button" className="kb-btn kb-btn--ghost" onClick={() => file.current.click()} title="A drawing on white paper works best">A picture</button>
              <input ref={file} type="file" accept={PICTURE_TYPES} hidden onChange={(e) => { fromPicture(e.target.files[0]); e.target.value = ""; }} />
            </div>
          </Row>
        </div>

        <div className="dzm-views" role="radiogroup" aria-label="Use it as" style={{ "--cloth": api.design.fabricColor }}>
          {USES.map((u, i) => (
            <button key={u.id} type="button" role="radio" aria-checked={use === u.id} className={`dzm-view${use === u.id ? " is-on" : ""}`} title={u.id === "line" && flows ? `${u.hint}. It meets both sides of the tile, so it goes on without a gap` : u.hint} onClick={() => setUse(u.id)}>
              <span className="dzm-cloth">{pics && art ? <Sewn pic={pics[i]} /> : <span className="dzm-wait">{art ? "" : "Draw something"}</span>}</span>
              <b>{u.label}</b>
            </button>
          ))}
        </div>

        <footer className="dzm-ft">
          {leaving ? (
            <>
              <p role="alert">Close without saving your drawing?</p>
              <button type="button" className="kb-btn" onClick={() => setLeaving(false)}>Keep drawing</button>
              <button type="button" className="kb-btn kb-btn--danger" onClick={onClose}>Throw it away</button>
            </>
          ) : (
            <>
              <label className="dzm-name"><span>Name</span><input type="text" value={name} placeholder={usual} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
              {!how.then && <button type="button" className="kb-btn" disabled={!art || tooMuch} onClick={() => save(false)}>Save</button>}
              <button type="button" className="kb-btn kb-btn--primary" disabled={!art || tooMuch} onClick={() => save(true)}>{how.then ? "Save and use it" : api.selected.length ? "Save and use on the chosen shape" : "Save and use"}</button>
            </>
          )}
        </footer>
      </div>
    </div>
    </ArtContext.Provider>,
    document.body,
  );
}
