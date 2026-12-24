/** The places of a smaller hoop on the canvas, when a design is sewn in parts (lib/digitizer/hoopings.js): a frame with a number for each, and the crosses two of them share. They can be dragged. */
const COLORS = ["#1f5fbf", "#b3431c", "#2c7a3f", "#7a3aa0", "#9a7400", "#0f7a80"];
const near = (list, v) => list.reduce((best, q, i) => (Math.abs(q - v) < Math.abs(list[best] - v) ? i : best), 0);

export function drawHoopings(stage) {
  const { parts, shownPart, hoops } = stage.props;
  if (!parts || parts.places.length < 2) return;
  const { ctx } = stage, { k } = stage.view, { w, h } = parts.hoop, pulled = stage.drag && stage.drag.kind === "hoops" ? stage.drag.to : null;
  ctx.save();
  ctx.font = "700 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // (while one is pulled, the frames go along at once; what is sewn in each is worked out when it is let go)
  const places = pulled ? parts.places.map((p) => ({ x: pulled.xs[near(parts.xs, p.x)], y: pulled.ys[near(parts.ys, p.y)] })) : parts.places;
  places.forEach((p, i) => {
    const on = !shownPart || shownPart === i + 1 || !!pulled, inset = shownPart ? 0 : (i % 3) * 3, [x, y] = stage.toScreen(p.x - w / 2, p.y - h / 2); // (frames that share a side are told apart)
    ctx.globalAlpha = on ? 1 : 0.25;
    ctx.strokeStyle = ctx.fillStyle = COLORS[i % COLORS.length];
    ctx.lineWidth = hoops && hoops.moving ? 2.5 : 1.5;
    ctx.setLineDash([9, 5]);
    ctx.strokeRect(x + inset, y + inset, w * k - 2 * inset, h * k - 2 * inset);
    ctx.setLineDash([]);
    const [cx, cy] = stage.toScreen(p.x, p.y);
    ctx.beginPath();
    ctx.arc(cx, cy, hoops && hoops.moving ? 15 : 11, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText(String(i + 1), cx, cy + 0.5);
  });
  ctx.globalAlpha = 1;
  if (!shownPart && !pulled) { // (a single part has them among its stitches)
    ctx.strokeStyle = "#e6007e";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [x, y] of parts.crosses) { const [a, b] = stage.toScreen(x, y), r = 4 * k; ctx.moveTo(a - r, b); ctx.lineTo(a + r, b); ctx.moveTo(a, b - r); ctx.lineTo(a, b + r); }
    ctx.stroke();
  }
  ctx.restore();
}

/** The hoop under a place: the one whose middle is nearest of those that reach there. */
function hoopAt(stage, x, y) {
  const { parts } = stage.props, { w, h } = parts.hoop;
  let best = null, d = Infinity;
  for (const p of parts.places) { if (Math.abs(p.x - x) > w / 2 || Math.abs(p.y - y) > h / 2) continue; const e = Math.hypot(p.x - x, p.y - y); if (e < d) { d = e; best = p; } }
  return best;
}
export const canPull = (stage) => !!(stage.props.parts && stage.props.hoops && stage.props.hoops.moving);
export function pressHoops(stage, x, y) {
  const p = hoopAt(stage, x, y), { parts } = stage.props;
  if (p) stage.drag = { kind: "hoops", i: near(parts.xs, p.x), j: near(parts.ys, p.y), off: [p.x - x, p.y - y], from: [x, y], to: null };
}
export function dragHoops(stage, d, x, y, e) {
  let [px, py] = [x, y];
  if (e.shiftKey) { if (Math.abs(x - d.from[0]) > Math.abs(y - d.from[1])) py = d.from[1]; else px = d.from[0]; }
  d.to = stage.props.hoops.pulled(d.i, d.j, px + d.off[0], py + d.off[1]);
  stage.invalidate();
}
export function dropHoops(stage, d) { if (d.to) stage.props.hoops.drop(d.to); }
export const hoverHoops = (stage, sx, sy) => (hoopAt(stage, ...stage.toWorld(sx, sy)) ? "move" : "default");
