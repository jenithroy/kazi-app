/** The Draw tab: everything that puts a new shape on the cloth, by name, and the tools that change its outline. */
import { TOOL_ICONS } from "../toolIcons";
import { MakingSettings } from "../ShapeTools";
import { ArtPreview } from "../StitchPicker";
import { ART } from "../../../lib/embroidery/stitch/types/index.js";
import { Tile, Tiles } from "./parts";

/** The ones that are asked for most: outlines that can be filled. The rest are in the Patterns tab. */
const READY = ["heart", "star", "star8", "daisy", "square", "triangle", "hexagon", "drop"].map((id) => ART.motifs.find((a) => a.id === id)).filter(Boolean);

export default function DrawTab({ api }) {
  const on = (id) => api.tool === id && api.mode === "design", pick = (id) => api.setTool(on(id) ? "select" : id);
  const as = api.prefs.traceAs || "shape", points = (kind) => { const now = on("trace") && as === kind; api.traceCancel(); api.setPrefs({ traceAs: kind }); api.setTool(now ? "select" : "trace"); };
  return (
    <>
      <MakingSettings api={api} />
      <Tiles title="Draw a shape">
        <Tile icon={TOOL_ICONS.rect} label="Rectangle" keys="R" on={on("rect")} onClick={() => pick("rect")} title="Drag on the cloth. Shift gives a square" />
        <Tile icon={TOOL_ICONS.ellipse} label="Ellipse" keys="O" on={on("ellipse")} onClick={() => pick("ellipse")} title="Drag on the cloth. Shift gives a circle" />
        <Tile icon={TOOL_ICONS.free} label="Freehand" keys="D" on={on("free")} onClick={() => pick("free")} title="Draw a line or a shape in one stroke" />
        <Tile icon={TOOL_ICONS.trace} label="Point by point" keys="P" on={on("trace") && as === "shape"} onClick={() => points("shape")} title="Click round the edge of a shape, also over a picture" />
        <Tile icon={TOOL_ICONS.line} label="Line" keys="L" on={on("trace") && as === "line"} onClick={() => points("line")} title="Click from point to point. The line is stitched, not filled" />
        <Tile icon={TOOL_ICONS.pairs} label="Satin by pairs" keys="B" on={on("trace") && as === "pairs"} onClick={() => points("pairs")} title="Click one side, then the other: the stitches go across from pair to pair" />
        <Tile icon={TOOL_ICONS.pick} label="Pick from picture" keys="C" on={on("pick")} disabled={!api.hasImage} onClick={() => (on("pick") ? api.setTool("select") : api.startPicking())} title={api.hasImage ? "Click an area of the picture to stitch it" : "Choose a picture first"} />
      </Tiles>
      <Tiles title="Change an outline">
        <Tile icon={TOOL_ICONS.points} label="Edit points" keys="E" on={on("points")} onClick={() => pick("points")} title="Move, add and delete the points of a shape" />
        <Tile icon={TOOL_ICONS.knife} label="Cut" keys="K" on={on("knife")} onClick={() => pick("knife")} title="Draw a line right across a shape to cut it" />
        <Tile icon={TOOL_ICONS.measure} label="Measure" keys="M" on={on("measure")} onClick={() => pick("measure")} title="Drag from one place to another to see how far apart they are" />
      </Tiles>
      <section className="dz-group">
        <header><h3>From a file</h3></header>
        <button type="button" className="kb-btn kb-btn--ghost dzb-addfile" onClick={api.pickToAdd} title="A drawing (SVG) becomes shapes with its own outlines. A saved design or a machine file (DST, PES, EXP, JEF, VP3, XXX) goes into this one">{TOOL_ICONS.add}Add a file to this design</button>
      </section>
      <section className="dz-group">
        <header><h3>Ready shapes</h3></header>
        <div className="dzb-art" role="group" aria-label="Ready shapes">
          {READY.map((a) => (
            <button key={a.id} type="button" title={a.label} aria-label={a.label} onClick={() => api.shapeTools.make("ornament", null, { art: a.id, places: "m" }, true)}><ArtPreview set="motifs" id={a.id} /></button>
          ))}
        </div>
        <button type="button" className="kb-btn kb-btn--ghost" onClick={() => { api.setPrefs({ artSet: "motifs" }); api.bench.openTab("patterns"); }}>All small drawings</button>
      </section>
    </>
  );
}
