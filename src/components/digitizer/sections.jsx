/**
 * The settings of the chosen shapes and of the design, in parts, so that both layouts of the page show the same ones: where a shape is, its words, how its inside and its line
 * are stitched, the hoop and the cloth. `chosenOf` works out what the parts need from what is chosen.
 */
import { useMemo, useState, useSyncExternalStore } from "react";
import Select from "../Select";
import FontField from "./FontField";
import TextShape from "./TextShape";
import { Row, NumberField, Slider, Segmented, Toggle } from "./Controls";
import StitchSettings from "./StitchSettings";
import HoopFit from "./HoopFit";
import { boxOfObjects, objectSize } from "../../lib/digitizer/model";
import { allHoops, forgetHoop, hoopOf, keepHoop, myHoops, watchHoops } from "../../lib/digitizer/myHoops";
import { FABRICS, fabricAdvice, fabricValues } from "../../lib/embroidery/stitch/presets";
import { fillStitch, lineStitch } from "../../lib/embroidery/stitch/types/index.js";
import { bestRows, patternOf } from "../../lib/embroidery/stitch/types/art/patterns.js";
import { drawingOf } from "../../lib/digitizer/myArt";
import { canCarve } from "../../lib/digitizer/carve";
import { OWN_LAYERS, ownLayers } from "../../lib/embroidery/stitch/underlay.js";
import { fontLabel } from "../../lib/digitizer/text";
import { adviceForTextObject, adviceText } from "../../lib/digitizer/legible";
import { LETTER_ORDER, openLetters, ownGlyphs } from "../../lib/digitizer/lettering";
import { THREAD_LINE } from "../../lib/digitizer/threadLetters";

/** "Woven (shirts, twill, denim, canvas)" is the name on the button and the examples beside it in the list: the whole line does not fit in the box. */
const fabricOption = ([id, f]) => {
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(f.label);
  return m ? { value: id, label: m[1], hint: m[2] } : { value: id, label: f.label };
};

const FILL_UNDERLAY = [
  { value: "auto", label: "Automatic" },
  { value: "none", label: "None" },
  { value: "edge", label: "Edge run" },
  { value: "edge+tatami", label: "Edge run + weave" },
  { value: "own", label: "My own layers" },
];
/** How the needle holes of the rows of a flat fill are set out (fill.stagger: after how many rows they are in line again, 0 for no order). */
const WEAVE = [
  { value: "4", label: "Usual" },
  { value: "3", label: "Diagonal" },
  { value: "2", label: "Brick" },
  { value: "0", label: "Scattered" },
];
const DENSITY = "The distance between two stitches that go the same way, as the trade counts it. 0.40 mm is usual. A smaller number puts the thread closer together.";
const SATIN_UNDERLAY = [
  { value: "auto", label: "Automatic" },
  { value: "none", label: "None" },
  { value: "center", label: "Centre run" },
  { value: "edge", label: "Edge run" },
  { value: "center+edge", label: "Centre + edge" },
  { value: "own", label: "My own layers" },
];
const LAYER_NAMES = { edge: "Along the edge", rows: "Loose rows", zigzag: "Zigzag", net: "Rows both ways", center: "Along the middle" };

/** One or two layers of underlay put together by hand: what each is, and its own stitch length, distance and margin. */
function UnderlayLayers({ of, layers, onChange }) {
  const list = ownLayers(layers, of), kinds = Object.keys(OWN_LAYERS[of]);
  const set = (i, one) => onChange(one ? [...list.slice(0, i), one, ...list.slice(i + 1)] : list.filter((_, k) => k !== i));
  return [0, 1].slice(0, Math.max(1, list.length + 1)).map((i) => {
    const l = list[i];
    return (
      <div key={i} className="dz-layer" role="group" aria-label={i ? "Second layer" : "First layer"}>
        <Row label={i ? "Second layer" : "First layer"}>
          <Select value={l ? l.kind : ""} label={i ? "Second layer of the underlay" : "First layer of the underlay"} variant="field" options={[{ value: "", label: "None" }, ...kinds.map((k) => ({ value: k, label: LAYER_NAMES[k] }))]} onChange={(v) => set(i, v ? { ...OWN_LAYERS[of][v], kind: v } : null)} />
        </Row>
        {l && l.len != null && <Row label="Stitch length"><NumberField label="Stitch length of this layer" value={l.len} min={1} max={7} digits={1} step={0.1} unit="mm" onChange={(v) => set(i, { ...l, len: v })} /></Row>}
        {l && l.spacing != null && <Row label="Distance"><NumberField label="Distance between the rows of this layer" value={l.spacing} min={0.6} max={12} digits={1} step={0.1} unit="mm" onChange={(v) => set(i, { ...l, spacing: v })} /></Row>}
        {l && l.margin != null && <Row label="From the edge"><NumberField label="How far this layer stays inside the edge" value={l.margin} min={0} max={5} digits={2} step={0.05} unit="mm" onChange={(v) => set(i, { ...l, margin: v })} /></Row>}
      </div>
    );
  });
}

const TIES = [{ value: "auto", label: "Usual" }, { value: "firm", label: "Firm", title: "Twice as many small stitches: for slippery thread" }, { value: "none", label: "None", title: "The thread is not tied. Only when the next stitches cover it" }];
const AFTER = [{ value: "auto", label: "As it suits" }, { value: "cut", label: "Cut", title: "The thread is always cut after this shape" }, { value: "keep", label: "Do not cut", title: "The machine jumps to the next shape and leaves the thread, however far it is" }];

/** Where a shape begins and ends, how its thread is tied, and whether it is cut afterwards. */
export function SewRows({ api, c }) {
  const { ids, one, locked } = c, has = (k) => same(c.selected, (o) => (o.sew && o.sew[k]) || "auto"), set = (k) => (v) => api.patchSew(ids, { [k]: v });
  const Place = ({ k, tool, label }) => (
    <Row label={label}>
      <div className="dz-actions">
        <button type="button" className={`kb-btn kb-btn--ghost${api.tool === tool ? " is-on" : ""}`} disabled={locked} aria-pressed={api.tool === tool} onClick={() => api.setTool(api.tool === tool ? "select" : tool)}>{one.sew && one.sew[k] ? "Move it" : "Set on the cloth"}</button>
        {one.sew && one.sew[k] && <button type="button" className="kb-btn kb-btn--ghost" disabled={locked} onClick={() => api.patchSew(ids, { [k]: null })}>Automatic</button>}
      </div>
    </Row>
  );
  return (
    <>
      {one && Place({ k: "start", tool: "begin", label: "Begins" })}
      {one && Place({ k: "end", tool: "end", label: "Ends" })}
      <Row label="Tied at the start" stack><Segmented label="Tie at the start" value={has("tieIn")} options={TIES} onChange={set("tieIn")} size="wrap" /></Row>
      <Row label="Tied at the end" stack><Segmented label="Tie at the end" value={has("tieOff")} options={TIES} onChange={set("tieOff")} size="wrap" /></Row>
      <Row label="Thread after it" stack><Segmented label="Thread after this shape" value={has("after")} options={AFTER} onChange={set("after")} size="wrap" /></Row>
      <Toggle checked={has("before") === "stop"} disabled={locked} onChange={(v) => api.patchSew(ids, { before: v ? "stop" : null })} title="To lay something on the cloth, or to look. The thread before it is cut">Machine stops before it</Toggle>
      {has("before") === "stop" && <input className="dz-text" type="text" value={same(c.selected, (o) => (o.sew && o.sew.say) || "") ?? ""} maxLength={80} disabled={locked} placeholder="What to do then: lay the foam" aria-label="What to do at the stop" onChange={(e) => api.patchSew(ids, { say: e.target.value })} />}
    </>
  );
}

const A = ({ children }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">{children}</svg>
);
const ALIGN = [
  ["left", "Line up left", <A key="left"><path d="M4 4v16" /><rect x="7" y="6" width="12" height="4" rx="1" /><rect x="7" y="14" width="7" height="4" rx="1" /></A>],
  ["centerX", "Centre across", <A key="centerX"><path d="M12 3v18" /><rect x="5" y="6" width="14" height="4" rx="1" /><rect x="8" y="14" width="8" height="4" rx="1" /></A>],
  ["right", "Line up right", <A key="right"><path d="M20 4v16" /><rect x="5" y="6" width="12" height="4" rx="1" /><rect x="10" y="14" width="7" height="4" rx="1" /></A>],
  ["top", "Line up top", <A key="top"><path d="M4 4h16" /><rect x="6" y="7" width="4" height="12" rx="1" /><rect x="14" y="7" width="4" height="7" rx="1" /></A>],
  ["centerY", "Centre down", <A key="centerY"><path d="M3 12h18" /><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="8" width="4" height="8" rx="1" /></A>],
  ["bottom", "Line up bottom", <A key="bottom"><path d="M4 20h16" /><rect x="6" y="5" width="4" height="12" rx="1" /><rect x="14" y="10" width="4" height="7" rx="1" /></A>],
];

const same = (list, get) => {
  const first = get(list[0]);
  return list.every((o) => get(o) === first) ? first : undefined;
};

/** What is chosen, and how to change it. Null when nothing is. */
export function chosenOf(api) {
  const { selected } = api;
  if (!selected.length) return null;
  const c = stitchedAs(api, selected), { one } = c, box = boxOfObjects(selected);
  // One object shows its own width and height (what typing a size sets), turned or not; a group shows the box around it.
  const own = one ? objectSize(one) : null;
  return { ...c, w: own ? own.w : box[2] - box[0], h: own ? own.h : box[3] - box[1], cx: (box[0] + box[2]) / 2, cy: (box[1] + box[3]) / 2 };
}

/** How these shapes (one or more) are stitched, and how to change that for all of them at once. */
export function stitchedAs(api, selected) {
  const { design } = api, ids = selected.map((o) => o.id);
  const one = selected.length === 1 ? selected[0] : null;
  const usedColors = [...new Set(design.objects.flatMap((o) => (o.photo ? o.photo.colours || [] : [o.fill.color, o.stroke.type !== "none" ? o.stroke.color : null])).filter(Boolean))];
  const mineThreads = api.settings.useThreads !== false && api.settings.threads ? api.settings.threads : []; // the threads the person has: first in the colour chart
  const fillType = same(selected, (o) => o.fill.type), strokeType = same(selected, (o) => o.stroke.type), color = same(selected, (o) => o.fill.color);
  const fill = one ? one.fill : selected[0].fill, stroke = one ? one.stroke : selected[0].stroke, sat = fill.satin || {};
  const locked = selected.every((o) => o.locked);
  const setFill = (patch) => api.patchFill(ids, patch);
  const setSat = (patch) => api.patchSatin(ids, patch);
  // One of the added stitches (types/index.js): it brings its own settings, and says which of the general ones count for it as well.
  const special = fillStitch(fillType), decor = lineStitch(strokeType);
  const uses = (key) => !special || special.uses.includes(key);
  // What an object does when it has no setting of its own is what its fabric asks for, so that is what the boxes show. (A design from before the new rules counts density the old way.)
  const rules = special ? 2 : design.settings?.sewing || 1, given = fabricValues(design.fabric, rules), base = (fillType === "satin" ? given.satin : given.fill) || {};
  const colours = { used: usedColors, mine: mineThreads };
  /** A pressed pattern only shows where the rows cross its lines, so picking one also turns the rows to the angle that shows it best (it can be changed after). */
  const pressed = (id) => ({ angle: bestRows(patternOf(drawingOf(id, design.art))) });
  const setType = (v) => {
    // (the raw edge of cloth is covered by an outline, so these two bring one with them)
    if (fillStitch(v)?.steps) { api.setClothFill(ids, v); return; }
    api.patchFill(ids, { type: v, ...(v === "patterned" ? pressed((fill.params && fill.params.patterned && fill.params.patterned.art) || fillStitch(v).params[0].value) : {}) }, "commit");
  };
  const setParam = (patch) => { api.patchParams(ids, "fill", fillType, patch); if (fillType === "patterned" && patch.art) setFill(pressed(patch.art)); };
  const setBoth = (key, v) => { api.patchFill(ids, { [key]: v }); api.patchSatin(ids, { [key]: v }); };
  const setLine = (v) => api.patchStroke(ids, { type: v, ...(v === "satin" && strokeType !== "satin" ? { corner: stroke.corner || "mitre" } : {}) }, "commit");
  return { selected, ids, one, fillType, strokeType, color, fill, stroke, sat, locked, special, decor, uses, rules, base, colours, setFill, setSat, setType, setParam, setBoth, setLine };
}

/** Where the chosen shapes are, how big, how turned, and lining them up. */
export function PlaceRows({ api, c }) {
  const { ids, one, w, h, cx, cy, locked } = c;
  return (
    <>
        <Row label="Position (mm)">
          <div className="dz-pair">
            <NumberField label="X position in millimetres" value={cx} digits={2} step={0.1} unit="X" disabled={locked} onChange={(v) => api.setCentre(ids, v, null)} />
            <NumberField label="Y position in millimetres" value={cy} digits={2} step={0.1} unit="Y" disabled={locked} onChange={(v) => api.setCentre(ids, null, v)} />
          </div>
        </Row>
        <Row label="Size (mm)">
          <div className="dz-pair">
            <NumberField label="Width in millimetres" value={w} min={0.5} max={1000} digits={2} step={0.5} unit="W" disabled={locked || !one} onChange={(v) => api.setSize(ids, v, null, true)} />
            <NumberField label="Height in millimetres" value={h} min={0.5} max={1000} digits={2} step={0.5} unit="H" disabled={locked || !one} onChange={(v) => api.setSize(ids, null, v, true)} />
          </div>
        </Row>
        {one && (
          <Row label="Turn (°)">
            <NumberField label="Rotation in degrees" value={((one.transform.rot % 360) + 360) % 360} min={0} max={360} digits={1} step={1} unit="°" disabled={locked} onChange={(v) => api.setRotation(ids, v)} />
          </Row>
        )}
        <div className="dz-iconrow" role="group" aria-label="Line up">
          {ALIGN.map(([how, title, icon]) => (
            <button key={how} type="button" title={title} aria-label={title} onClick={() => api.align(ids, how)}>{icon}</button>
          ))}
        </div>
    </>
  );
}

/** The words of a text and how they are set. */
export function TextRows({ api, one, textRef }) {
  // Can the text be read once it is stitched? Worked out from its letters as they are NOW (their size, their weight, how much of them is hairline), so it follows the font, the height and any scaling.
  const textAdvice = useMemo(() => adviceForTextObject(one), [one.rings, one.transform.sx, one.transform.sy, one.text.size]); // eslint-disable-line react-hooks/exhaustive-deps
  const ids = [one.id];
  return (
    <>
        <textarea ref={textRef} className="dz-textarea" aria-label="The words" value={one.text.value} rows={2} onChange={(e) => api.editText(one.id, { value: e.target.value })} />
        <FontField api={api} value={one.text.font} onChange={(v) => api.editText(one.id, { font: v })} />
        <Row label="Letter height">
          <NumberField label="Letter height in millimetres" value={one.text.size} min={2} max={400} digits={1} step={0.5} unit="mm" onChange={(v) => api.editText(one.id, { size: v })} />
        </Row>
        {!ownGlyphs(one.text.font) && <Row label="Style">
          <div className="dz-pair">
            <Toggle checked={one.text.bold} onChange={(v) => api.editText(one.id, { bold: v })}>Bold</Toggle>
            <Toggle checked={one.text.italic} onChange={(v) => api.editText(one.id, { italic: v })}>Italic</Toggle>
          </div>
        </Row>}
        {openLetters(one.text) && one.text.size >= THREAD_LINE && <Row label="Thickness" title="How thick the strokes are, as a share of the height">
          <NumberField label="Thickness of the strokes in percent of the height" value={one.text.weight ?? 15} min={8} max={40} digits={0} step={1} unit="%" onChange={(v) => api.editText(one.id, { weight: v })} />
        </Row>}
        {openLetters(one.text) && <p className="dz-hint">{one.text.size < THREAD_LINE ? `Under ${THREAD_LINE} mm every stroke is one line of thread: that is as small as letters can be sewn.` : "Every stroke is one narrow satin column, sewn without a cut inside a letter. Good from 4 to 15 mm."}</p>}
        <Row label="Letter gap">
          <NumberField label="Space between letters in millimetres" value={one.text.spacing} min={-3} max={30} digits={1} step={0.2} unit="mm" onChange={(v) => api.editText(one.id, { spacing: v })} />
        </Row>
        <Row label="Line gap">
          <NumberField label="Line height as a multiple" value={one.text.lineHeight} min={0.7} max={3} digits={2} step={0.05} unit="×" onChange={(v) => api.editText(one.id, { lineHeight: v })} />
        </Row>
        <Row label="Align">
          <Segmented size="tight" label="Text alignment" value={one.text.align} onChange={(v) => api.editText(one.id, { align: v })} options={[{ value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }]} />
        </Row>
        <Row label="Sewn" title="The order the letters are sewn in. A cap is sewn from the middle outwards, so that the cloth is not pushed into a ripple.">
          <Select value={one.text.order || ""} label="Order the letters are sewn in" variant="field" searchable={false} options={LETTER_ORDER} onChange={(v) => api.editText(one.id, { order: v })} />
        </Row>
        <Row label="Word gap">
          <NumberField label="More space between words in millimetres" value={one.text.wordGap ?? 0} min={-10} max={60} digits={1} step={0.5} unit="mm" onChange={(v) => api.editText(one.id, { wordGap: v })} />
        </Row>
        <Row label="Letter width">
          <NumberField label="Width of the letters in percent" value={one.text.width ?? 100} min={30} max={300} digits={0} step={5} unit="%" onChange={(v) => api.editText(one.id, { width: v })} />
        </Row>
        <Row label="Slant">
          <NumberField label="Slant of the letters in degrees" value={one.text.slant ?? 0} min={-45} max={45} digits={0} step={1} unit="°" onChange={(v) => api.editText(one.id, { slant: v })} />
        </Row>
        <TextShape api={api} one={one} />
        <LetterRows api={api} one={one} />
        {textAdvice && textAdvice.level !== "good" && (
          <>
            <p className="dz-warn">{adviceText(textAdvice, { capMm: textAdvice.capMm, font: fontLabel(one.text.font) })}</p>
            {one.text.font !== "sans" && textAdvice.kind !== "plain" && (
              <button type="button" className="kb-btn kb-btn--ghost" onClick={() => api.editText(one.id, { font: "sans" })}>Use Sans</button>
            )}
          </>
        )}
        <button type="button" className="kb-btn kb-btn--ghost" onClick={() => api.breakApart(ids)}>Split into letters</button>
    </>
  );
}

/** Single letters of the words: the tool on the canvas, and the numbers of the letters that are chosen there. */
function LetterRows({ api, one }) {
  const v = api.letterView && api.letterView.id === one.id ? api.letterView : null, act = api.letterTool, l = v && v.list.find((q) => q.n === v.chosen[v.chosen.length - 1]), c = (l && l.change) || {};
  const field = (key, label, value, min, max, step, unit, digits = 1) => <NumberField label={label} value={c[key] ?? value} min={min} max={max} digits={digits} step={step} unit={unit} onChange={(x) => act.change({ [key]: x })} />;
  return (
    <>
      <div className="dz-actions">
        <button type="button" className={`kb-btn kb-btn--ghost${v ? " is-on" : ""}`} aria-pressed={!!v} disabled={one.locked} onClick={() => (v ? api.setTool("select") : act.open(one.id))} title="Drag, turn and size single letters on the cloth">Move letters</button>
        <button type="button" className="kb-btn kb-btn--ghost" disabled={one.locked} onClick={() => api.names.openNames([one.id])} title="Type or paste names: every one gets a file of its own, with the rest of the design">List of names</button>
        {one.text.letters && !v && <button type="button" className="kb-btn kb-btn--ghost" onClick={() => api.editText(one.id, { letters: undefined })}>Put all back</button>}
      </div>
      {l && (
        <div className="dz-letter" role="group" aria-label={`The letter ${l.name}`}>
          <Row label="Across">{field("dx", "How far across the letter was moved", 0, -500, 500, 0.1, "mm")}</Row>
          <Row label="Down">{field("dy", "How far down the letter was moved", 0, -500, 500, 0.1, "mm")}</Row>
          <Row label="Turn">{field("turn", "How far the letter is turned", 0, -180, 180, 1, "°", 0)}</Row>
          <Row label="Size">{field("size", "Size of the letter in percent", 100, 10, 1000, 5, "%", 0)}</Row>
        </div>
      )}
    </>
  );
}

/** The settings of the stitch the inside of the chosen shapes is sewn in. `inRows`: it is satin on a shape so wide that it is sewn in rows, and those have an angle. */
export function FillRows({ api, c, inRows }) {
  const { ids, one, locked, special, fill, fillType, sat, base, rules, uses, colours, setFill, setSat, setParam, setBoth } = c;
  const [lenName, lenHint] = (special && special.names && special.names.stitchLen) || ["Stitch length"];
  return (
    <>
        {special && <StitchSettings type={special} own={fill.params && fill.params[fillType]} colours={colours} onChange={setParam} />}
        {one && !locked && special && (special.guides || special.params.some((p) => p.key === "cx")) && (
          <Row label={special.guides ? "Direction" : "Centre"}>
            <button type="button" className="kb-btn kb-btn--ghost" onClick={() => api.setTool("points")}>Set on the canvas</button>
          </Row>
        )}
        {one && one.fill.carve && canCarve(one) && (
          <Row label={`Pressed in: ${one.fill.carve.length}`} title="Drawings pressed into this fill with the stamp tool">
            <div className="dz-actions">
              <button type="button" className="kb-btn kb-btn--ghost" disabled={locked} onClick={() => api.art.unpress(ids)}>Take the last out</button>
              {one.fill.carve.length > 1 && <button type="button" className="kb-btn kb-btn--ghost" disabled={locked} onClick={() => api.art.unpress(ids, true)}>All</button>}
            </div>
          </Row>
        )}
        {fillType !== "none" && (
          <>
            {uses("spacing") && <Row label="Density" title={rules >= 2 ? DENSITY : "The distance from one row to the next."}>
              <NumberField label="Density in millimetres" value={(fillType === "satin" ? sat.spacing : fill.spacing) ?? base.spacing ?? 0.4} min={0.2} max={rules >= 2 ? 4 : 1.2} digits={2} step={0.02} unit="mm" onChange={(v) => setBoth("spacing", v)} />
            </Row>}
            {(fillType !== "satin" || inRows) && (
              <>
                {uses("angle") && <Row label="Angle">
                  <div className="dz-angle">
                    <Slider label="Stitch angle" value={fill.angle ?? 45} min={0} max={179} step={1} onChange={(v) => setFill({ angle: v })} format={(v) => `${Math.round(v)}°`} />
                  </div>
                </Row>}
                {fillType !== "satin" && uses("stitchLen") && <Row label={lenName} title={lenHint}>
                  <NumberField label={`${lenName} in millimetres`} value={fill.stitchLen ?? base.stitchLen ?? 3.5} min={1.5} max={7} digits={1} step={0.1} unit="mm" onChange={(v) => setFill({ stitchLen: v })} />
                </Row>}
                {fillType === "tatami" && <Row label="Weave" title="How the needle holes of the rows are set out. They show as a faint pattern on a big fill." stack>
                  <Segmented label="Weave of the rows" value={String(fill.stagger ?? 4)} options={WEAVE} onChange={(v) => setFill({ stagger: v === "4" ? undefined : Number(v) })} size="wrap" />
                </Row>}
              </>
            )}
            {uses("pullComp") && <Row label="Pull comp.">
              <NumberField label="Pull compensation in millimetres" value={fill.pullComp ?? base.pullComp ?? 0.2} min={0} max={1} digits={2} step={0.05} unit="mm" onChange={(v) => setBoth("pullComp", v)} />
            </Row>}
            {(!special || special.solid) && <Row label="Underlay">
              {fillType === "satin" ? (
                <Select value={sat.underlay ?? "auto"} label="Satin underlay" variant="field" options={SATIN_UNDERLAY} onChange={(v) => setSat({ underlay: v, ...(v === "own" && !sat.layers ? { layers: [{ kind: "center" }, { kind: "zigzag" }] } : {}) })} />
              ) : (
                <Select value={fill.underlay ?? "auto"} label="Fill underlay" variant="field" options={FILL_UNDERLAY} onChange={(v) => setFill({ underlay: v, ...(v === "own" && !fill.layers ? { layers: [{ kind: "edge" }, { kind: "rows" }] } : {}) })} />
              )}
            </Row>}
            {(!special || special.solid) && (fillType === "satin" ? sat.underlay === "own" && <UnderlayLayers of="satin" layers={sat.layers} onChange={(layers) => setSat({ layers })} /> : fill.underlay === "own" && <UnderlayLayers of="fill" layers={fill.layers} onChange={(layers) => setFill({ layers })} />)}
          </>
        )}
    </>
  );
}

/** The settings of the stitch the line of the chosen shapes is sewn in. */
const MIDDLE = { value: "middle", label: "Down the middle", title: "One line along the middle of its strokes: for shapes drawn with a pen" };
export function LineRows({ api, c }) {
  const { selected, ids, stroke, strokeType, decor, colours } = c;
  return (
    <>
        {decor ? (
          <>
            {strokeType === "single" && <p className="dz-hint">Every point is a needle hole. Move, add or delete them with Edit points (E). Choosing another stitch sews the same line again.</p>}
            <StitchSettings type={decor} own={stroke.params && stroke.params[strokeType]} colours={colours} open={selected.some((o) => o.open)} onChange={(patch) => api.patchParams(ids, "stroke", strokeType, patch)} />
            {!selected.every((o) => o.open) && (
              <Row label="Sits" stack>
                <Segmented size="wrap" label="Where the outline sits" value={stroke.position ?? "center"} onChange={(v) => api.patchStroke(ids, { position: v })} options={[MIDDLE, { value: "inside", label: "Inside" }, { value: "center", label: "On edge" }, { value: "outside", label: "Outside" }]} />
              </Row>
            )}
          </>
        ) : strokeType === "satin" ? (
          <>
            <Row label="Corners" stack>
              <Segmented label="Corners of the outline" value={stroke.corner || "plain"} onChange={(v) => api.patchStroke(ids, { corner: v === "plain" ? undefined : v })} options={[{ value: "mitre", label: "Mitred", title: "The rows of both sides meet in the middle of the corner, like a picture frame" }, { value: "lap", label: "Overlapped", title: "One side runs through and the other starts against it, like a door frame. For square corners" }, { value: "plain", label: "Plain", title: "One long stitch at the corner. Fine for round shapes" }]} />
            </Row>
            <Row label="Width">
              <NumberField label="Outline width in millimetres" value={stroke.width ?? 1.5} min={0.8} max={7} digits={1} step={0.1} unit="mm" onChange={(v) => api.patchStroke(ids, { width: v })} />
            </Row>
            <Row label="Sits" stack>
              <Segmented size="wrap" label="Where the outline sits" value={stroke.position ?? "center"} onChange={(v) => api.patchStroke(ids, { position: v })} options={[MIDDLE, { value: "inside", label: "Inside" }, { value: "center", label: "On edge" }, { value: "outside", label: "Outside" }]} />
            </Row>
          </>
        ) : (
          <>
          {!selected.every((o) => o.open) && (
            <Row label="Sits" stack>
              <Segmented label="Where the line runs" value={stroke.position === "middle" ? "middle" : "center"} onChange={(v) => api.patchStroke(ids, { position: v })} options={[MIDDLE, { value: "center", label: "Round the edge" }]} />
            </Row>
          )}
          <Row label="Stitch length">
            <NumberField label="Outline stitch length in millimetres" value={stroke.len ?? 2.5} min={1} max={6} digits={1} step={0.1} unit="mm" onChange={(v) => api.patchStroke(ids, { len: v })} />
          </Row>
          </>
        )}
    </>
  );
}

/** The hoop, the cloth it is for, and how much thread. */
export function HoopRows({ api }) {
  const { design } = api;
  const own = useSyncExternalStore(watchHoops, myHoops, myHoops), known = hoopOf(design.hoop.w, design.hoop.h), hoopValue = known?.id || "custom", mine = known && own.some((h) => h.id === known.id), [name, setName] = useState(null);
  const keep = () => { const { w, h } = design.hoop; keepHoop({ label: (name || "").trim() || "My hoop", w, h }); setName(null); };
  return (
    <>
        <Row label="Hoop">
          <Select
            value={hoopValue}
            label="Hoop size"
            variant="field"
            searchable={false}
            options={[...allHoops().map((h) => ({ value: h.id, label: h.label })), { value: "custom", label: "Custom size" }]}
            onChange={(v) => { const h = allHoops().find((x) => x.id === v); if (h) api.setHoop(h.w, h.h); }}
          />
        </Row>
        <Row label="Size (mm)">
          <div className="dz-pair">
            <NumberField label="Hoop width in millimetres" value={design.hoop.w} min={20} max={1000} digits={0} unit="W" onChange={(v) => api.setHoop(v, design.hoop.h)} />
            <NumberField label="Hoop height in millimetres" value={design.hoop.h} min={20} max={1000} digits={0} unit="H" onChange={(v) => api.setHoop(design.hoop.w, v)} />
          </div>
        </Row>
        {!known && name === null && <div className="dz-actions"><button type="button" className="kb-btn kb-btn--ghost" onClick={() => setName("")} title="Give this size a name: it is in the list of hoops from then on">Keep this hoop</button></div>}
        {!known && name !== null && (
          <div className="dz-keep">
            <input className="dz-text" type="text" value={name} maxLength={30} autoFocus placeholder="Name of the hoop" aria-label="Name of the hoop" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); keep(); } if (e.key === "Escape") { e.stopPropagation(); setName(null); } }} />
            <button type="button" className="kb-btn kb-btn--primary" onClick={keep}>Keep</button>
          </div>
        )}
        {mine && <div className="dz-actions"><button type="button" className="kb-btn kb-btn--ghost" onClick={() => forgetHoop(known.id)}>Take it off my list</button></div>}
        <HoopFit api={api} />
        <Row label="Fabric">
          <Select value={design.fabric} label="Fabric" variant="field" searchable={false} minWidth={280} options={Object.entries(FABRICS).map(fabricOption)} onChange={(v) => api.setDesign({ fabric: v })} />
        </Row>
        <dl className="dz-advice" aria-label="Advice for this fabric">
          {fabricAdvice(design.fabric).map(([what, text]) => <div key={what}><dt>{what}</dt><dd>{text}</dd></div>)}
        </dl>
        <Row label="Amount of thread" title="How many stitches the shapes get, all at once. 100% is what the fabric asks for. Photographs have their own setting." stack>
          <Slider label="Amount of thread in percent of the usual" value={design.settings?.density ?? 100} min={50} max={150} step={5} onChange={(v) => api.setDesign({ settings: { ...design.settings, density: v === 100 ? undefined : v } }, "coalesce")} format={(v) => `${v}%`} />
        </Row>
    </>
  );
}
