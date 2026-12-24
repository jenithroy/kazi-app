/**
 * The right side: how the shapes are stitched. Inside or line, its thread, all the stitches as sewn samples (always open), the settings of the one in use, and the order everything is sewn in.
 * What is pressed always changes something that can be seen: the chosen shapes, or with nothing chosen every shape of the design. Only while a new shape is being drawn is it about that one.
 */
import { useMemo, useState } from "react";
import { ColorField, Group, Row, Segmented } from "../Controls";
import { STITCH_GROUPS, StitchGallery } from "../StitchPicker";
import ObjectsPane from "../ObjectsPane";
import PhotoPanel from "../PhotoPanel";
import { ThreadOrder } from "../StitchPanel";
import { FillRows, LineRows, stitchedAs } from "../sections";
import { X } from "../icons";
import { meantNow } from "./meant";
import { Fold } from "./parts";
import { SEWING } from "../../../lib/digitizer/model";

const SIDES = [{ value: "fill", label: "Inside", title: "How the inside of the shape is stitched" }, { value: "line", label: "Line", title: "The line along the edge of the shape" }];

/** Who it is about, in words. */
function Meant({ api, who, whole }) {
  const title = !who.length ? "The next shape" : who.length === 1 ? who[0].name : `${whole ? "All " : ""}${who.length} ${who.every((o) => o.photo) ? "photos" : "shapes"}`;
  return (
    <div className="dzb-chosen">
      <b>{title}</b>
      {who.length > 0 && !whole && <button type="button" className="dz-card-x" aria-label="Choose nothing" title="Let go (Esc)" onClick={() => api.setSelection([])}><X size={14} aria-hidden="true" /></button>}
      {!who.length && <small>Pick the stitch for the shape you are going to draw.</small>}
      {whole && who.length > 1 && <small>A stitch you press changes them all. To change one, click it on the cloth first.</small>}
    </div>
  );
}

/** What the engine has to say about these shapes: why one is not sewn quite as it was asked for. */
const REMARKS = ["satin-rows", "satin-plain", "satin-gaps", "satin-wide", "plain"];
function remarksOn(api, shapes) {
  const said = (api.stitches?.warnings || []).filter((w) => REMARKS.includes(w.kind));
  if (!said.length) return { inRows: false, older: false, words: [] };
  // (the stitches on the page may be from before the last change: what was said of another stitch does not count)
  const then = new Map((api.stitches.for?.objects || []).map((o) => [o.id, o.fill.type])), of = new Set(shapes.filter((o) => then.get(o.id) === o.fill.type).map((o) => o.id));
  const all = said.filter((w) => of.has(w.objectId)), rows = all.filter((w) => w.kind === "satin-rows"), plain = all.filter((w) => w.kind === "satin-plain");
  return { inRows: rows.length > 0, older: plain.length > 0, words: [
    ...(rows.length ? [shapes.length === 1 ? "Too wide for one stitch across, so each row is split. Angle turns the rows." : `${rows.length} of them ${rows.length === 1 ? "is" : "are"} too wide for one stitch across: the rows are split there, and Angle turns them.`] : []),
    ...(plain.length ? [`${shapes.length === 1 ? "Too wide for satin" : `${plain.length} of them ${plain.length === 1 ? "is" : "are"} too wide for satin`} by the older stitching of this design, so plain rows are sewn. The new stitching sews satin of any width.`] : []),
    ...all.filter((w) => w.kind !== "satin-rows" && w.kind !== "satin-plain").slice(0, 2).map((w) => w.message),
  ] };
}
const stitchName = (kind, id) => STITCH_GROUPS[kind].flatMap((g) => g.items).find((it) => it.id === id)?.label || id;

function Stitching({ api, who, whole }) {
  const [want, setSide] = useState("fill"), next = api.nextStyle;
  const lines = who.length > 0 && who.every((o) => o.open), side = lines ? "line" : want, fill = side === "fill"; // (an open line has no inside)
  // (what is picked for the inside is for those that have one)
  const of = who.filter((o) => !o.photo && !(fill && o.open)), c = of.length ? stitchedAs(api, of) : null;
  if (who.length === 1 && who[0].photo) return <PhotoPanel api={api} obj={who[0]} colours={stitchedAs(api, who).colours} />;
  if (who.length && !c) return <p className="dz-hint">Choose one photo to change how it is sewn.</p>;
  const type = c ? (fill ? c.fillType : c.strokeType) : fill ? next.fill.type : next.stroke.type;
  const oneColour = !c || of.every((o) => (fill ? o.fill.color : o.stroke.color) === (fill ? c.fill.color : c.stroke.color));
  const colour = c ? (fill ? c.color : c.stroke.color) : fill ? next.fill.color : next.stroke.color;
  const remarks = c && fill ? remarksOn(api, of) : { inRows: false, older: false, words: [] };
  const pick = (id) => {
    if (!c) { api.setNextStyle(fill ? { fill: { type: id } } : { stroke: { type: id, ...(id === "satin" ? { corner: "mitre" } : {}) } }); return; }
    if (fill) c.setType(id); else c.setLine(id);
    if (whole && of.length > 1) api.notify(`${fill ? "All" : "The line of all"} ${of.length} shapes: ${stitchName(side, id)}. Ctrl+Z takes it back.`);
  };
  const paint = (hex) => {
    if (c) { if (fill) api.patchFill(c.ids, { color: hex }); else api.patchStroke(c.ids, { color: hex }); return; }
    api.setNextStyle(fill ? { fill: { color: hex } } : { stroke: { color: hex } });
  };
  return (
    <>
      <div className="dzb-side-hd">
        {!lines && <Segmented label="Inside or line" value={side} onChange={setSide} options={SIDES} size="two" />}
        {type !== "none" && (!whole || oneColour) && <Row label="Thread"><ColorField value={colour ?? "#888888"} used={c ? c.colours.used : []} mine={c ? c.colours.mine : []} label={fill ? "Fill colour" : "Outline colour"} onChange={paint} /></Row>}
      </div>
      <StitchGallery api={api} kind={side} value={type} label={fill ? "How the inside is stitched" : "How the line is stitched"} onPick={pick} tall={!c || type === "none"} />
      {remarks.words.map((w) => <p key={w} className="dz-hint dzb-remark">{w}</p>)}
      {remarks.older && <button type="button" className="kb-btn kb-btn--ghost dzb-remark" title="For the whole design. Ctrl+Z takes it back" onClick={() => api.setDesign({ settings: { ...api.design.settings, sewing: SEWING } })}>Use the new stitching</button>}
      {c && type !== "none" && (
        <Group title={type ? "Settings of this stitch" : "Settings of all of them"}>
          {fill ? <FillRows api={api} c={c} inRows={remarks.inRows} /> : c.strokeType ? <LineRows api={api} c={c} /> : <p className="dz-hint">These shapes have different lines. Press one above and all of them get it.</p>}
        </Group>
      )}
    </>
  );
}

/** A machine file that was opened: stitches without shapes, so there is no stitch to pick and no order to change. */
function Opened({ api }) {
  const [busy, setBusy] = useState(false), said = (api.stitches.warnings || []).find((w) => w.kind === "opened");
  const change = async () => { setBusy(true); try { await api.changeOpened(); } finally { setBusy(false); } };
  return (
    <>
      <div className="dzb-chosen"><b>A machine file</b><small>It holds stitches only, no shapes. Look at it, watch it being sewn, or save it as another kind of file.</small></div>
      <div className="dz-panel dzb-stitching">
        <Group title="What you can do">
          {said && <p className="dz-hint">{said.message}</p>}
          <div className="dz-actions">
            <button type="button" className="kb-btn kb-btn--ghost" onClick={() => api.bench.setFiles(true)}>Save as another kind</button>
            <button type="button" className="kb-btn kb-btn--ghost" onClick={change} disabled={busy} title="Every needle hole stays where it is. You can then move the pieces, change their thread, or take some out">{busy ? "One moment…" : "Change its stitches"}</button>
          </div>
        </Group>
        <ThreadOrder api={api} />
      </div>
    </>
  );
}

export default function StitchSide({ api }) {
  const count = api.design.objects.length, { selected, tool, design } = api, { who, whole } = useMemo(() => meantNow({ selected, tool, design }), [selected, tool, design]);
  if (api.bench.imported && !count) return <Opened api={api} />;
  return (
    <>
      <Meant api={api} who={who} whole={whole} />
      <div className="dz-panel dzb-stitching"><Stitching api={api} who={who} whole={whole} /></div>
      <div className="dzb-orderlist" data-tour="order">
        <Fold api={api} id="order" title="Sewing order" note={count || null} open={!api.bench.low}><ObjectsPane api={api} /></Fold>
      </div>
    </>
  );
}
