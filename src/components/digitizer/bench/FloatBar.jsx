/**
 * The buttons right above the chosen shapes: what is done most often with a shape, where the eye already is. The bar follows the shape as the view moves, steps aside while something is dragged,
 * and stays inside the canvas: above the shape when there is room, else below it, else at the top.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { ColorField } from "../Controls";
import { TOOL_ICONS } from "../toolIcons";
import { Trash } from "../icons";
import { CopyIcon, EarlierIcon, FlipIcon, LaterIcon, MoreIcon, StitchIcon, WordsIcon } from "./benchIcons";
import { boxOfObjects } from "../../../lib/digitizer/model";

const TURN_PX = 46; // the round handle that turns a shape stands this far above it

const B = ({ icon, label, on, title, danger }) => <button type="button" className={`dzb-fb${danger ? " is-danger" : ""}`} title={title || label} onClick={on}>{icon}<span>{label}</span></button>;

export default function FloatBar({ api, c, stageRef, onWords, onStitch }) {
  const bar = useRef(null), [at, setAt] = useState(null);
  const { view, selected } = api;
  const shown = !!c && api.tool === "select" && api.mode === "design" && !api.dragging && !c.locked;
  useLayoutEffect(() => {
    const el = bar.current, size = stageRef.current?.size;
    if (!shown || !el || !size) return;
    const b = boxOfObjects(selected), w = el.offsetWidth, h = el.offsetHeight;
    const x0 = b[0] * view.k + view.ox, x1 = b[2] * view.k + view.ox, y0 = b[1] * view.k + view.oy, y1 = b[3] * view.k + view.oy;
    const left = Math.max(8, Math.min(size.w - w - 8, (x0 + x1) / 2 - w / 2));
    const above = y0 - TURN_PX - h, below = y1 + 16;
    const top = above >= 8 ? above : below + h <= size.h - 8 ? below : 8;
    setAt((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  }, [shown, selected, view, stageRef, c && c.fillType]);
  if (!shown) return null;
  const { ids, one, colours } = c, line = selected.every((o) => o.open), photo = selected.every((o) => o.photo), words = one && one.kind === "text" && one.text;
  return (
    <div ref={bar} className="dzb-float" role="toolbar" aria-label="The chosen shape" style={at ? { left: at.left, top: at.top } : { visibility: "hidden" }}>
      {!photo && <ColorField value={(line ? c.stroke.color : c.color) ?? "#888888"} used={colours.used} mine={colours.mine} label="Thread colour" onChange={(hex) => (line ? api.patchStroke(ids, { color: hex }) : api.patchFill(ids, { color: hex }))} />}
      {onStitch && <B icon={<StitchIcon size={16} />} label="Stitch" on={onStitch} title="Choose how it is stitched" />}
      {words && <B icon={<WordsIcon size={16} />} label="Words" on={onWords} title="Change the words" />}
      {one && !one.photo && !words && <B icon={TOOL_ICONS.points} label="Points" on={() => api.setTool("points")} title="Move the points of its outline (E)" />}
      <B icon={<CopyIcon size={16} />} label="Copy" on={() => api.duplicate(ids)} title="Make a copy beside it (Ctrl+D)" />
      <B icon={<FlipIcon size={16} />} label="Flip" on={() => api.flip(ids, "h")} title="Mirror it across" />
      <B icon={<EarlierIcon size={16} />} label="Earlier" on={() => api.stepOrder(ids, -1)} title="Sew it earlier, under the others ([)" />
      <B icon={<LaterIcon size={16} />} label="Later" on={() => api.stepOrder(ids, 1)} title="Sew it later, on top of the others (])" />
      <B icon={<Trash size={16} aria-hidden="true" />} label="Delete" on={() => api.removeObjects(ids)} title="Delete (Del)" danger />
      <B icon={<MoreIcon size={16} />} label="More" on={() => { const r = bar.current.getBoundingClientRect(); api.openMenu({ kind: "object", id: ids[0], x: r.right - 200, y: r.bottom + 4 }); }} title="More for this shape (or right-click it)" />
    </div>
  );
}
