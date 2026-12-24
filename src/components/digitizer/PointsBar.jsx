/** The strip over the canvas while the Edit points tool is on: what to do next, and what can be done with the chosen points. */
import { Segmented } from "./Controls";

export default function PointsBar({ api }) {
  const { points, pointActions: act } = api, n = points.sel.length;
  const msg = !points.object
    ? (api.selected.some((o) => o.photo) ? "A photo has no points. Click another shape." : "Click a shape to edit its points.")
    : points.adding
      ? (points.words ? "Draw the line the words should stand on, from left to right." : points.adding === "curve" ? "Draw the line the rows should follow." : "Drag across the shape to draw a direction line.")
      : n ? `${n} point${n === 1 ? "" : "s"} chosen. Drag to move, double-click for a corner or a curve.` : "Drag a point, or drag the line to bend it. Zoom in for more points.";
  return (
    <div className="dz-tracebar" role="group" aria-label="Edit points" onMouseDown={(e) => { if (e.target.closest("button")) e.preventDefault(); }}>
      <span className="dz-tracebar-msg" role="status">{msg}</span>
      <div className="dz-tracebar-ctl">
        <Segmented
          label="Kind of the chosen points"
          value={points.kind}
          onChange={(v) => act.setKind(v === "smooth")}
          options={[
            { value: "corner", label: "Corner", title: "The outline turns at the point", disabled: !points.onLine },
            { value: "smooth", label: "Curve", title: "The outline runs smoothly through the point", disabled: !points.onLine },
          ]}
        />
        <button type="button" className="dz-tool dz-tool--text" disabled={points.onLine < 2} onClick={act.straight} title="Make the outline straight between the chosen points (Shift and click chooses more than one)">Straight</button>
        <button type="button" className="dz-tool dz-tool--text" disabled={!n} onClick={act.remove} title="Take the chosen points away (Delete)">Delete point</button>
        <button type="button" className="dz-tool dz-tool--text" disabled={!points.object || points.words} onClick={act.calm} title="Take small bumps out of the outline. Press again for more.">Smoother</button>
        {points.guides && <button type="button" className={`dz-tool dz-tool--text${points.adding ? " is-on" : ""}`} aria-pressed={!!points.adding} onClick={() => act.setAdding(points.adding ? null : points.guides)} title={points.words ? "Draw a new line for the words" : points.guides === "curve" ? "Draw the line the rows follow" : "Draw one more line that says which way the stitches lie there"}>{points.guides === "curve" ? "Draw line" : "Add direction"}</button>}
        {points.steered && <button type="button" className="dz-tool dz-tool--text" onClick={act.plainSteering} title="Forget the lines and the centre set by hand, and use the settings in the panel">Reset direction</button>}
        <button type="button" className="dz-tool dz-tool--text is-on" onClick={() => api.setTool("select")} title="Stop editing points (V)">Done</button>
      </div>
    </div>
  );
}
