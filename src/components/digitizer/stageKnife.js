/** The knife on the canvas: a line is dragged across a shape and cuts it. What it cuts is decided in useShapes.js. */
import { knifeLine } from "../../lib/digitizer/shapes";

const RED = "#d92d3a";

export function pressKnife(stage, sx, sy, x, y) {
  stage.drag = { kind: "knife", sx, sy, pts: [[x, y]], hit: [] };
  stage.invalidate();
}

export function dragKnife(stage, d, x, y, e) {
  const last = d.pts[d.pts.length - 1];
  if (e.shiftKey) { // straight, and in steps of 15 degrees
    const [a, b] = d.pts[0], l = Math.hypot(x - a, y - b), t = (Math.round((Math.atan2(y - b, x - a) * 12) / Math.PI) * Math.PI) / 12;
    d.pts = [d.pts[0], [a + l * Math.cos(t), b + l * Math.sin(t)]];
  } else if (Math.hypot(x - last[0], y - last[1]) * stage.view.k > 3) d.pts.push([x, y]);
  if (d.pts.length > 1) d.hit = (stage.props.hooks?.knifeHits?.(knifeLine(d.pts)) || []).map(([o]) => o);
  stage.invalidate();
}

export function dropKnife(stage, d) {
  const a = d.pts[0], b = d.pts[d.pts.length - 1];
  if (d.pts.length > 1 && Math.hypot(b[0] - a[0], b[1] - a[1]) * stage.view.k > 6) stage.props.hooks?.onKnife?.(d.pts);
}

export function drawKnife(stage) {
  const d = stage.drag;
  if (!d || d.kind !== "knife" || d.pts.length < 2) return;
  const { ctx } = stage, line = knifeLine(d.pts);
  ctx.save();
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.strokeStyle = RED; ctx.lineWidth = 2;
  for (const [c, w] of [["rgba(255,255,255,.95)", 4.5], [RED, 2]]) { ctx.strokeStyle = c; ctx.lineWidth = w; for (const o of d.hit) stage.strokeObject(o); } // (what it is going to cut)
  const path = () => { ctx.beginPath(); line.forEach((p, i) => { const [x, y] = stage.toScreen(p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); };
  ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.lineWidth = 5; path(); ctx.stroke();
  ctx.setLineDash(d.hit.length ? [] : [6, 5]);
  ctx.strokeStyle = RED; ctx.lineWidth = 2; path(); ctx.stroke();
  ctx.restore();
}
