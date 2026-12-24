/**
 * The strip over the canvas while the Trace tool is on: what to do next in plain words, the kind of the next points (corner or
 * curve), and buttons for the things the keyboard does (Backspace, Enter, Esc) so a touch screen can use them too.
 */
import { Segmented } from "./Controls";

export default function TraceBar({ api }) {
  const count = api.trace ? api.trace.pts.length : 0;
  const curve = !!api.prefs.traceCurve;
  const hasPicture = !!api.design.reference && api.hasImage;
  const of = api.trace && api.trace.of, as = of ? "line" : api.prefs.traceAs || "shape", least = as === "line" ? 2 : 3;
  const msg = of ? (count < 2 ? "Click where the line should go on to." : "Click on. Click the last point again (or press Enter) to end the line.")
    : as === "line" ? (count === 0 ? "Click to put the first point of a line." : count < 2 ? "Click where the line goes next." : "Click on. Click the last point again (or press Enter) to end the line.")
    : as === "pairs" ? (count === 0 ? "Click a point on one side of the satin." : count % 2 ? "Now the point across from it, on the other side." : count < 4 ? "Go on: the next point on the first side." : "Go on, or press Enter to finish. An odd last point makes a tip.")
    : count === 0
    ? (hasPicture ? "Click round the edge of a shape in the picture." : "Click to put the first point of a shape.")
    : count < 3
      ? "Keep going round the edge. A shape needs three points or more."
      : "Click the first point (or press Enter) to close the shape.";
  return (
    // A click on a button here must not take the keyboard from the canvas: Enter has to close the shape, not press the button again.
    <div className="dz-tracebar" role="group" aria-label="Trace by hand" onMouseDown={(e) => { if (e.target.closest("button")) e.preventDefault(); }}>
      <span className="dz-tracebar-msg" role="status">{msg}</span>
      <div className="dz-tracebar-ctl">
        {of ? <button type="button" className="dz-tool dz-tool--text" onClick={() => api.draw.continueLine()} title="Go on from the other end of the line">Other end</button> : (
          <Segmented label="What the points make" value={as} onChange={(v) => { api.traceCancel(); api.setPrefs({ traceAs: v }); }} options={[
            { value: "shape", label: "Shape", title: "Click round the edge" },
            { value: "line", label: "Line" },
            { value: "pairs", label: "Satin by pairs", title: "Click one side, then the other: the stitches go across from pair to pair" },
          ]} />
        )}
        <Segmented
          label="Kind of the next points"
          value={curve ? "curve" : "corner"}
          onChange={(v) => api.setPrefs({ traceCurve: v === "curve" })}
          options={[
            { value: "corner", label: "Corner", title: "The outline turns at the point. Hold Alt while clicking for a curve point." },
            { value: "curve", label: "Curve", title: "The outline runs smoothly through the point. Hold Alt while clicking for a corner." },
          ]}
        />
        <button type="button" className="dz-tool dz-tool--text" disabled={!count} onClick={api.traceBack} title="Take the last point back (Backspace)">Undo point</button>
        <button type="button" className="dz-tool dz-tool--text" disabled={count < least} onClick={() => api.traceFinish()} title={as === "shape" ? "Close the shape (Enter)" : "End it here (Enter)"}>{as === "shape" ? "Finish shape" : "Finish"}</button>
        <button type="button" className="dz-tool dz-tool--text" disabled={!count} onClick={api.traceCancel} title="Throw the unfinished shape away (Esc)">Cancel</button>
        <button type="button" className="dz-tool dz-tool--text is-on" onClick={() => api.setTool("select")} title="Stop tracing (V)">Done</button>
      </div>
    </div>
  );
}
