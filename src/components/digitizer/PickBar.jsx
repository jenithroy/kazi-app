/**
 * The strip over the canvas while the Pick tool is on: what a click on the picture makes (a fill, a line round it, a line along its middle), and how far
 * into close colours it reaches.
 */
import { Segmented, Slider } from "./Controls";

const WAYS = [
  { value: "fill", label: "Fill", title: "Fill the area. What is cut out of it stays open." },
  { value: "solid", label: "Fill, no holes", title: "Fill the area and everything inside it. It goes under the shapes that lie on it." },
  { value: "turn", label: "Turning satin", title: "Shining rows that turn with the shape: for bars, petals, letters and rings." },
  { value: "edge", label: "Outline", title: "Stitches along the edge of the area." },
  { value: "middle", label: "Middle line", title: "One line along the middle of a thin area, as wide as it was drawn." },
];

export default function PickBar({ api }) {
  const reach = api.prefs.pickReach || 0;
  const fromPicture = api.design.objects.some((o) => o.source === "image");
  const msg = api.converting || !api.areas ? "Reading the picture..." : "Click an area to stitch it. Shift adds to the last one, Ctrl takes every area of its colour.";
  return (
    <div className="dz-tracebar" role="group" aria-label="Pick areas of the picture" onMouseDown={(e) => { if (e.target.closest("button")) e.preventDefault(); }}>
      <span className="dz-tracebar-msg" role="status">{msg}</span>
      <div className="dz-tracebar-ctl">
        <Segmented label="What a click makes" value={api.prefs.pickAs || "fill"} onChange={(v) => api.setPrefs({ pickAs: v })} options={WAYS} />
        <label className="dz-pickbar-reach" title="How different a touching colour may be and still be taken along">
          Close colours
          <Slider label="How different a touching colour may be and still be taken along" value={reach} min={0} max={60} step={2} onChange={(v) => api.setPrefs({ pickReach: v })} format={(v) => (v ? String(v) : "Off")} />
        </label>
        {fromPicture && <button type="button" className="dz-tool dz-tool--text" onClick={api.clearPictureShapes} title="Take away the shapes made from the picture and start with none">Start empty</button>}
        <button type="button" className="dz-tool dz-tool--text is-on" onClick={() => api.setTool("select")} title="Stop picking (V)">Done</button>
      </div>
    </div>
  );
}
