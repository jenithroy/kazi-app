/** The measuring tool on the canvas: a line dragged from one place to another says how far apart they are. It changes nothing in the design, and stays until the next one or another tool. */
const INK = "#1f4fd8";

export function pressMeasure(stage, x, y) {
  stage.drag = { kind: "measure" };
  stage.measured = { a: [x, y], b: [x, y] };
  stage.invalidate();
}

export function dragMeasure(stage, x, y, e) {
  const { a } = stage.measured;
  if (e.shiftKey) { // in steps of 15 degrees
    const l = Math.hypot(x - a[0], y - a[1]), t = (Math.round((Math.atan2(y - a[1], x - a[0]) * 12) / Math.PI) * Math.PI) / 12;
    stage.measured.b = [a[0] + l * Math.cos(t), a[1] + l * Math.sin(t)];
  } else stage.measured.b = [x, y];
  stage.invalidate();
}

/** What a measured line comes to: its length, how far across and down (mm), and its angle (degrees, up is positive). */
export function sizeOf({ a, b }) {
  const dx = b[0] - a[0], dy = b[1] - a[1], deg = (Math.atan2(-dy, dx) * 180) / Math.PI;
  return { length: Math.hypot(dx, dy), across: Math.abs(dx), down: Math.abs(dy), angle: Math.abs(deg) < 0.05 ? 0 : deg };
}

export function drawMeasure(stage) {
  const m = stage.measured;
  if (!m) return;
  const { ctx } = stage, [ax, ay] = stage.toScreen(...m.a), [bx, by] = stage.toScreen(...m.b), long = Math.hypot(bx - ax, by - ay);
  if (long < 3) return;
  const s = sizeOf(m), nx = -(by - ay) / long, ny = (bx - ax) / long;
  ctx.save();
  ctx.lineCap = "round";
  for (const [color, w] of [["rgba(255,255,255,.95)", 5], [INK, 2]]) {
    ctx.strokeStyle = color; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
    for (const [x, y] of [[ax, ay], [bx, by]]) { ctx.moveTo(x - nx * 6, y - ny * 6); ctx.lineTo(x + nx * 6, y + ny * 6); }
    ctx.stroke();
  }
  const lines = [`${s.length.toFixed(1)} mm`, `${s.across.toFixed(1)} across, ${s.down.toFixed(1)} down, ${Math.round(s.angle)}°`];
  ctx.font = "700 14px system-ui, sans-serif"; const w1 = ctx.measureText(lines[0]).width; ctx.font = "500 11.5px system-ui, sans-serif"; const w = Math.max(w1, ctx.measureText(lines[1]).width) + 18, h = 40;
  const x = Math.min(Math.max(6, bx + 14), stage.size.w - w - 6), y = Math.min(Math.max(6, by + 14), stage.size.h - h - 6);
  ctx.fillStyle = "#fff"; ctx.strokeStyle = "rgba(20,30,60,.22)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#14203a"; ctx.textBaseline = "top"; ctx.textAlign = "left";
  ctx.font = "700 14px system-ui, sans-serif"; ctx.fillText(lines[0], x + 9, y + 5);
  ctx.font = "500 11.5px system-ui, sans-serif"; ctx.fillStyle = "#4a5570"; ctx.fillText(lines[1], x + 9, y + 23);
  ctx.restore();
}
