/** The strip over the canvas while the Freehand tool is on: a line or a shape, and how much the stroke is smoothed. */
import { Segmented } from "./Controls";

export default function FreeBar({ api }) {
  const as = api.prefs.freeAs || "line";
  return (
    <div className="dz-tracebar" role="group" aria-label="Freehand" onMouseDown={(e) => { if (e.target.closest("button")) e.preventDefault(); }}>
      <span className="dz-tracebar-msg" role="status">{as === "shape" ? "Draw round a shape in one go." : "Draw a line. Begin at the end of a chosen line to go on with it."}</span>
      <div className="dz-tracebar-ctl">
        <Segmented label="What it makes" value={as} onChange={(v) => api.setPrefs({ freeAs: v })} options={[{ value: "line", label: "Line" }, { value: "shape", label: "Shape" }]} />
        <Segmented label="Smoothing" value={api.prefs.freeSteady || "usual"} onChange={(v) => api.setPrefs({ freeSteady: v })} options={[{ value: "little", label: "As drawn", title: "Keeps every small turn" }, { value: "usual", label: "Smooth" }, { value: "much", label: "Very smooth" }]} />
        <button type="button" className="dz-tool dz-tool--text is-on" onClick={() => api.setTool("select")} title="Stop drawing (V)">Done</button>
      </div>
    </div>
  );
}
