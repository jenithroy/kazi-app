/** The bar of the stamp tool, over the canvas: which drawing, how big, how turned, and what a click makes of it. */
import { NumberField, Segmented } from "./Controls";
import { ArtPicker } from "./StitchPicker";
import { canFill } from "../../lib/digitizer/frames";

const WAYS = [
  { value: "line", label: "Line", title: "Sewn as one line of thread" },
  { value: "solid", label: "Filled", title: "The drawing filled with thread" },
  { value: "press", label: "Pressed in", title: "No thread of its own: its lines show in the stitches of the shape you click on" },
];

export default function StampBar({ api }) {
  const { stamp, art } = api, solid = canFill(art.find(stamp.art)), as = stamp.as === "solid" && !solid ? "line" : stamp.as;
  return (
    <div className="dz-tracebar dz-stampbar" role="group" aria-label="Stamp">
      <span className="dz-tracebar-msg" role="status">{as === "press" ? "Click on a filled shape to press it in." : "Click on the cloth to put it there."}</span>
      <div className="dz-tracebar-ctl">
        <ArtPicker set="motifs" value={stamp.art} label="Drawing" onChange={(id) => art.setStamp({ art: id })} small />
        <NumberField label="Size of the stamp in millimetres" value={stamp.size} min={2} max={200} step={1} digits={1} unit="mm" onChange={(v) => art.setStamp({ size: v })} />
        <NumberField label="Turn of the stamp in degrees" value={stamp.turn} min={-360} max={360} step={15} digits={0} unit="°" onChange={(v) => art.setStamp({ turn: v })} />
        <Segmented label="What a click makes" value={as} onChange={(v) => art.setStamp({ as: v })} options={WAYS.map((w) => (w.value === "solid" && !solid ? { ...w, disabled: true, title: "Only a drawing with one closed outline can be filled" } : w))} size="row" />
        <button type="button" className="dz-tool dz-tool--text is-on" onClick={() => api.setTool("select")}>Done</button>
      </div>
    </div>
  );
}
