/** Freehand on the canvas: a stroke is drawn, and becomes a line or a shape when the pointer comes up (useDraw.js). */
export function pressFree(stage, x, y) { stage.drag = { kind: "free", pts: [[x, y]] }; stage.invalidate(); }

export function dragFree(stage, d, x, y) {
  const last = d.pts[d.pts.length - 1];
  if (Math.hypot(x - last[0], y - last[1]) * stage.view.k > 1.5) { d.pts.push([x, y]); stage.invalidate(); }
}

export function dropFree(stage, d) { if (d.pts.length > 2) stage.props.hooks?.onFree?.(d.pts, stage.view.k); }

export function drawFree(stage) {
  const d = stage.drag;
  if (!d || d.kind !== "free" || d.pts.length < 2) return;
  const { ctx } = stage, path = new Path2D();
  d.pts.forEach((p, i) => { const [x, y] = stage.toScreen(p[0], p[1]); if (i) path.lineTo(x, y); else path.moveTo(x, y); });
  ctx.save();
  ctx.lineJoin = ctx.lineCap = "round";
  if (stage.props.freeAs === "shape") { ctx.fillStyle = "rgba(31,110,76,.16)"; ctx.fill(path, "evenodd"); }
  ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.lineWidth = 5; ctx.stroke(path);
  ctx.strokeStyle = stage.theme().accent; ctx.lineWidth = 2.4; ctx.stroke(path);
  ctx.restore();
}
