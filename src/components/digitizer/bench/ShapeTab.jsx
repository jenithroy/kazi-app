/** The Shape tab: where the chosen shapes are, their order, combining them, making copies and adding things round them. With nothing chosen: what can be done for the whole design. */
import { Group } from "../Controls";
import { DesignShapes, MakingSettings, ShapeButtons } from "../ShapeTools";
import { PlaceRows, SewRows } from "../sections";
import { Fold } from "./parts";
import { EarlierIcon, FirstIcon, LastIcon, LaterIcon } from "./benchIcons";

const B = ({ on, children, title, disabled, danger }) => <button type="button" className={`kb-btn kb-btn--ghost${danger ? " kb-btn--danger" : ""}`} onClick={on} title={title} disabled={disabled}>{children}</button>;

export default function ShapeTab({ api, c }) {
  const all = () => api.setSelection(api.design.objects.filter((o) => !o.locked).map((o) => o.id));
  if (!c) {
    return (
      <>
        <div className="dz-first">
          <h3>Nothing is chosen</h3>
          <p>Click a shape on the cloth to choose it. Drag over empty cloth to choose several, or hold Shift and click.</p>
          <div className="dz-actions">
            {api.design.objects.length > 0 && <B on={all} title="Ctrl+A">Choose everything</B>}
            {api.handle.has.clip && <B on={() => api.handle.paste()} title="Ctrl+V: put in the shapes that were copied last, also from another design">Paste</B>}
          </div>
        </div>
        <DesignShapes api={api} />
      </>
    );
  }
  const { ids, one, locked, selected } = c, photo = selected.every((o) => o.photo), lines = selected.every((o) => o.open);
  return (
    <>
      <MakingSettings api={api} />
      <Group title={one ? one.name : `${selected.length} shapes`}>
        <PlaceRows api={api} c={c} />
        <div className="dz-actions">
          <B on={() => api.flip(ids, "h")}>Flip across</B>
          <B on={() => api.flip(ids, "v")}>Flip down</B>
          <B on={() => api.duplicate(ids)} title="A second one beside it (Ctrl+D)">Duplicate</B>
          <B on={() => api.removeObjects(ids)} title="Del" danger>Delete</B>
        </div>
      </Group>
      <Group title="Copy and keep together">
        <div className="dz-actions">
          <B on={() => api.handle.copy(ids)} title="Ctrl+C. It can be pasted in another design too">Copy</B>
          <B on={() => api.handle.paste()} title="Ctrl+V" disabled={!api.handle.has.clip}>Paste</B>
          {!photo && <B on={() => api.handle.copyLook(ids)} title="Copy how it is stitched: thread, stitch and all settings (Ctrl+Alt+C)">Copy stitching</B>}
          {!photo && <B on={() => api.handle.pasteLook(ids)} title="Stitch these the way of the shape that was copied (Ctrl+Alt+V)" disabled={!api.handle.has.look}>Paste stitching</B>}
          {!one && !api.handle.grouped(ids) && <B on={() => api.handle.group(ids)} title="They are chosen and moved as one (Ctrl+G). Alt+click still picks one out of a group">Group</B>}
          {selected.some((o) => o.group) && <B on={() => api.handle.ungroup(ids)} title="Ctrl+Shift+G">Take group apart</B>}
        </div>
      </Group>
      <Group title="When it is sewn">
        <div className="dzb-order">
          <button type="button" onClick={() => api.stepOrder(ids, -Infinity)} title="Sew it before everything else: it lies at the bottom"><FirstIcon size={16} /><span>First</span></button>
          <button type="button" onClick={() => api.stepOrder(ids, -1)} title="One place earlier ([)"><EarlierIcon size={16} /><span>Earlier</span></button>
          <button type="button" onClick={() => api.stepOrder(ids, 1)} title="One place later (])"><LaterIcon size={16} /><span>Later</span></button>
          <button type="button" onClick={() => api.stepOrder(ids, Infinity)} title="Sew it after everything else: it lies on top"><LastIcon size={16} /><span>Last</span></button>
        </div>
      </Group>
      {!photo && <Fold api={api} id="sew" title="Begin, end and cuts" note={selected.some((o) => o.sew) ? "set by you" : null}><SewRows api={api} c={c} /></Fold>}
      {!locked && !photo && <ShapeButtons api={api} ids={ids} />}
      {lines && !locked && (
        <Group title="Lines">
          <div className="dz-actions">
            {one && one.stroke.type !== "single" && <B on={() => api.draw.continueLine()} title="Click on from the end of this line">Go on with it</B>}
            {(!one || one.rings.length > 1) && <B on={() => api.sewLinked(ids)} title="Lines that touch are sewn in one go, there and back, without a cut">Sew as one</B>}
          </div>
        </Group>
      )}
      {!photo && (
        <Group title="Pieces">
          <div className="dz-actions">
            <B on={() => api.breakApart(ids)} title="Every separate piece becomes a shape of its own">Split pieces</B>
            <B on={() => api.fillHoles(ids)} title="Remove the holes, so a shape on top sits on a solid base">Fill holes</B>
            {one && <B on={() => api.setTool("points")} title="E" disabled={locked}>{one.stroke.type === "single" ? "Edit stitches" : "Edit points"}</B>}
            {!locked && !selected.every((o) => o.stroke.type === "single") && <B on={() => api.draw.toStitches(ids)} title="Every needle hole becomes a point you can move, add or delete">Single stitches</B>}
          </div>
        </Group>
      )}
    </>
  );
}
