/** The strip over the canvas while the knife is on. */
export default function KnifeBar({ api }) {
  const n = api.selection.length;
  return (
    <div className="dz-tracebar" role="group" aria-label="Knife">
      <span className="dz-tracebar-msg" role="status">{n ? `Drag a line right across the chosen shape${n === 1 ? "" : "s"} to cut.` : "Drag a line right across a shape to cut it. Hold Shift for a straight line."}</span>
      <div className="dz-tracebar-ctl">
        <button type="button" className="dz-tool dz-tool--text is-on" onClick={() => api.setTool("select")} title="Put the knife away (V)">Done</button>
      </div>
    </div>
  );
}
