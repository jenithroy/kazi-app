/** The shape tools in the panel: buttons that make new shapes from the chosen ones, and the settings of a border, a background or a base while it has just been made. */
import { Group } from "./Controls";
import StitchSettings from "./StitchSettings";
import { FrameSettings, OrnamentSettings } from "./FrameSettings";
import { REPEATS } from "../../lib/digitizer/repeats";

export function ShapeButtons({ api, ids }) {
  const t = api.shapeTools, list = api.selected.filter((o) => !o.locked), closed = list.filter((o) => !o.open && !o.photo), two = closed.length > 1, lines = list.filter((o) => o.open).length > 1;
  const B = ({ on, children, title, disabled }) => <button type="button" className="kb-btn kb-btn--ghost" onClick={on} title={title} disabled={disabled}>{children}</button>;
  return (
    <>
    <Group title="Shape">
      <div className="dz-actions">
        {(two || lines) && <B on={() => t.join(ids)} title={two ? "One shape from all of them, with the look of the biggest" : "Lines whose ends meet become one line"}>Join</B>}
        {two && <B on={() => t.cut(ids)} title="The top shape is cut out of the others, like a cookie cutter">Cut out top one</B>}
        {two && <B on={() => t.common(ids)} title="Only what all of them cover">Keep overlap</B>}
        {two && <B on={() => t.divide(ids)} title="Every overlap becomes a shape of its own">Divide</B>}
        {closed.length > 0 && <B on={() => t.hidden(ids)} title="Takes away what lies under these shapes, so the thread does not pile up. 1 mm stays under their edges.">Clear underneath</B>}
        <B on={() => api.setTool("knife")} title="Cut a shape along a line (K)">Knife</B>
        <B on={() => t.make("border", ids)} title="A line or a filled edge round the shape, at a distance">Add border</B>
        <B on={() => t.make("frame", ids)} title="A round, pointed or scalloped frame, a wreath, corners: as big as the shape needs">Add frame</B>
        <B on={() => t.make("ornament", ids)} title="A heart, a flower or another small drawing beside the shape">Add ornaments</B>
        <B on={() => t.make("base", ids)} title="A light grid of stitches under the shape. It holds towel or fleece down.">Add base</B>
        <B on={() => t.make("echo", ids)} title="Lines round the shape at even distances, out to the edge of the hoop, as on a quilt">Quilting lines</B>
        {closed.some((o) => !o.text) && <B on={() => api.names.openLetters(ids)} title="Say which letters these shapes are, and write any words with them">Keep as letters</B>}
      </div>
    </Group>
    {list.length > 0 && <Group title="Repeat">
      <div className="dz-actions">
        <B on={() => t.copies("mirror", ids)} title="A mirror image beside it, below it, or both">Mirror</B>
        <B on={() => t.copies("ring", ids)} title="Copies in a ring, like a wreath">Ring</B>
        <B on={() => t.copies("grid", ids)} title="Copies in rows">Grid</B>
        <B on={() => t.copies("along", ids)} disabled={list.length < 2} title={list.length < 2 ? "Choose a line or a bigger shape as well: the copies are set along it" : "Copies along the chosen line, or round the outline of the biggest shape"}>Along a line</B>
      </div>
    </Group>}
    </>
  );
}

/** For the whole design, when nothing is chosen. */
export function DesignShapes({ api }) {
  const t = api.shapeTools, B = ({ on, children, title }) => <button type="button" className="kb-btn kb-btn--ghost" onClick={on} title={title}>{children}</button>;
  return (
    <>
    <Group title="Add">
      <div className="dz-actions">
        <B on={api.createMonogram} title="Initials set into a round form, with a frame">Monogram</B>
        <B on={() => t.make("ornament")} title="A heart, a flower or another small drawing">Ornament</B>
        <B on={() => t.make("frame")} title="A frame round everything, as big as it needs to be">Frame</B>
      </div>
    </Group>
    {api.design.objects.length > 0 && <Group title="Round the design">
      <div className="dz-actions">
        <button type="button" className="kb-btn kb-btn--ghost" onClick={() => t.make("border")} title="A border round everything">Add border</button>
        <button type="button" className="kb-btn kb-btn--ghost" onClick={() => t.make("background")} title="Stitches round the design, not under it">Fill background</button>
        <button type="button" className="kb-btn kb-btn--ghost" onClick={() => t.make("base")} title="A light grid of stitches under everything. It holds towel or fleece down.">Add base</button>
        <button type="button" className="kb-btn kb-btn--ghost" onClick={() => t.make("hold")} title="A loose line round the design, sewn first: it holds the cloth and what lies under it. Pull it out afterwards.">Holding line</button>
        <button type="button" className="kb-btn kb-btn--ghost" onClick={() => t.make("echo")} title="Lines round the design at even distances, out to the edge of the hoop, as on a quilt">Quilting lines</button>
        <button type="button" className="kb-btn kb-btn--ghost" onClick={() => t.hidden(null)} title="Takes away what lies hidden under other shapes, so the thread does not pile up">Clear hidden parts</button>
      </div>
    </Group>}
    </>
  );
}

const num = (key, label, min, max, step = 0.1, digits = 1, unit = "mm") => ({ key, label, kind: "number", value: min, min, max, step, digits, unit });
const pick = (key, label, ...options) => ({ key, label, kind: "choice", value: options[0][0], options: options.map(([value, text, title]) => ({ value, label: text, title })) });
const flag = (key, label) => ({ key, label, kind: "toggle", value: false });
/** The settings of each, as the stitches have theirs (StitchSettings draws both). */
const SETTINGS = {
  border: (o, many) => [
    pick("as", "Made of", ["line", "A line", "Sewn on the border itself"], ["fill", "Filled", "A filled piece under the shapes, like the edge of a sticker"]),
    pick("side", "Side", ["out", "Outside"], ["in", "Inside"]),
    num("distance", "Distance", 0, 30),
    ...(o.as === "line" ? [num("count", "How many", 1, 12, 1, 0, ""), ...(o.count > 1 ? [num("gap", "Between them", 0.5, 20)] : [])] : []),
    pick("corners", "Corners", ["round", "Round"], ["sharp", "Sharp"], ["flat", "Flat"]),
    ...(many ? [flag("together", "One border round everything")] : []),
    ...(o.together ? [num("bridge", "Close gaps up to", 0, 25, 0.5)] : []),
    flag("holes", "Follow the holes too"),
  ],
  background: (o) => [
    pick("size", "Size", ["box", "Round the design"], ["hoop", "Whole hoop"]),
    ...(o.size === "box" ? [num("margin", "Reaches out", 2, 80, 0.5)] : []),
    pick("shape", "Outside edge", ["round", "Rounded"], ["rect", "Square"], ["oval", "Oval"], ...(o.size === "box" ? [["follow", "Follow", "At the same distance all round the design"]] : [])),
    ...(o.shape === "round" ? [num("radius", "Corner size", 1, 60, 0.5)] : []),
    num("gap", "Free round the design", 0, 15),
  ],
  echo: (o) => [
    num("distance", "First line at", 0.5, 60),
    num("step", "Between the lines", 1, 60),
    pick("size", "Out to", ["hoop", "The hoop"], ["box", "A box", "A box round the shapes"]),
    o.size === "hoop" ? num("inset", "Free at the hoop", 0, 60, 0.5) : num("out", "Reaches out", 3, 200, 1, 0),
  ],
  hold: () => [pick("form", "Runs", ["box", "In a box"], ["follow", "Round the shapes"]), num("margin", "Away from them", 1, 40, 0.5)],
  base: () => [num("margin", "Past the edge", 0, 10), num("spacing", "Between the rows", 0.8, 6), { ...num("angle", "Row angle", 0, 90, 1, 0, "°") }],
};

export function MakingSettings({ api }) {
  const m = api.making;
  if (!m) return null;
  const change = api.shapeTools.remake, copies = !!REPEATS[m.kind];
  return (
    <Group title={`${api.makingName} settings`}>
      {m.kind === "frame" ? <FrameSettings opts={m.opts} onChange={change} />
        : m.kind === "ornament" ? <OrnamentSettings opts={m.opts} onChange={change} alone={!m.from.length} />
          : <StitchSettings type={{ id: m.kind, params: copies ? REPEATS[m.kind](m.opts) : SETTINGS[m.kind](m.opts, m.from.length > 1) }} own={m.opts} onChange={change} colours={{ used: [], mine: [] }} />}
      <p className="dz-hint">{copies ? "What you change below is changed in all of them. These settings are here until you choose something else." : "The colour and the stitch are set below. To see these settings again later, choose any part of it."}</p>
    </Group>
  );
}
