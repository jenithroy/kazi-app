/**
 * The "Edit points" tool on the canvas: what lies under the pointer, and how the points, the direction lines and the centre of a shape are drawn. What a press or a drag then
 * does to the shape is in usePoints.js; which points an outline has is in lib/digitizer/points.js.
 */
import { hitObject, objectMatrix, worldRings } from "../../lib/digitizer/model";
import { nearestOn, nodesOf, shownNodes } from "../../lib/digitizer/points";
import { invertMatrix, islandsOf, ringArea, transformRings } from "../../lib/embroidery/geometry/poly.js";
import { fillStitch, steersFill } from "../../lib/embroidery/stitch/types/index.js";
import { holesAsPoints } from "../../lib/digitizer/draw";

const NODE_PX = 9; // a press this close to a point takes it
const LINE_PX = 7; // and this close to the line, the line
const GUIDE = "#e23b8a"; // the direction lines and the centre

/** Words that stand on a drawn line: the line is what is edited, not the letters. */
export const wordsOnLine = (obj) => !!(obj.text && obj.text.shape === "line" && obj.text.line);

/** The object whose points are edited: the one that is selected, when it has points to edit. */
export function pointObject(design, selection) {
  if (selection.length !== 1) return null;
  const o = design.objects.find((x) => x.id === selection[0]);
  return o && o.visible && !o.locked && !o.photo ? o : null;
}

const kept = new WeakMap();
/**
 * What can be taken hold of in an object at this zoom: { m, inv, unit, lines, centre }. `lines` are its outlines and the direction lines of its stitch, each { line, closed,
 * guide, ghost, nodes, all }: `nodes` the points to show, `all` every point it has. A ghost is a direction line nobody has drawn: the one the settings come to.
 */
export function editable(obj, k) {
  const old = kept.get(obj);
  if (old && old.k === k) return old;
  holesAsPoints(obj); // (single stitches: every needle hole is a point)
  const m = objectMatrix(obj), inv = invertMatrix(m), scale = Math.sqrt(Math.abs(obj.transform.sx * obj.transform.sy)) || 1, unit = 1 / scale;
  const words = wordsOnLine(obj), lines = words ? [] : obj.rings.map((line) => ({ line, closed: !obj.open, guide: false, ghost: false }));
  let centre = old ? old.centre : null, ghosts = old ? old.ghosts : [];
  if (words) lines.push({ line: obj.text.line, closed: false, guide: true, ghost: false });
  const type = obj.open || words ? null : fillStitch(obj.fill.type), drawn = (type && type.guides && obj.fill.guides) || [];
  const round = type && type.params.some((p) => p.key === "cx");
  if (!old && inv && type && (round || (type.guides && drawn.length < (type.guides === "curve" ? 1 : 2)))) {
    // (a shape of several pieces shows them for its biggest)
    let big = null, most = 0;
    for (const is of islandsOf(worldRings(obj))) if (ringArea(is.outer) > most) { most = ringArea(is.outer); big = is; }
    if (big) {
      const own = obj.fill.params && obj.fill.params[obj.fill.type], put = obj.fill.centre ? transformRings([[obj.fill.centre]], m)[0][0] : null;
      const steer = steersFill(type, [big.outer, ...big.holes], own, { angle: obj.fill.angle ?? 45, centre: put });
      ghosts = transformRings(steer.lines, inv);
      centre = steer.centre && transformRings([[steer.centre]], inv)[0][0];
    }
  }
  for (const line of drawn) lines.push({ line, closed: false, guide: true, ghost: false });
  for (const line of ghosts) lines.push({ line, closed: false, guide: true, ghost: true });
  for (const l of lines) { l.all = nodesOf(l.line, l.closed, unit); l.nodes = shownNodes(l.line, l.closed, l.all, k * scale); }
  const out = { k, m, inv, unit, scale, lines, centre, ghosts };
  kept.set(obj, out);
  return out;
}

const apply = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

/** What is under the pointer: a point { what: "node", ...line, i }, a place on a line { what: "line", ...line, k, t, p }, the centre { what: "centre" }, or null. */
function under(stage, obj, sx, sy, touch) {
  const { m, inv, lines, centre, scale } = editable(obj, stage.view.k), more = touch ? 1.8 : 1;
  const on = (p) => { const w = apply(m, p); return stage.toScreen(w[0], w[1]); };
  if (centre) { const [x, y] = on(centre); if (Math.hypot(x - sx, y - sy) <= NODE_PX * more + 2) return { what: "centre" }; }
  let best = null, bd = NODE_PX * more;
  for (const l of lines) for (const n of l.nodes) {
    const [x, y] = on(l.line[n.i]), d = Math.hypot(x - sx, y - sy);
    if (d <= bd) { bd = d; best = { what: "node", ...l, i: n.i }; }
  }
  if (best || !inv) return best;
  const [ox, oy] = apply(inv, stage.toWorld(sx, sy));
  bd = LINE_PX * more;
  for (const l of lines) {
    const q = nearestOn(l.line, l.closed, ox, oy), d = q ? q.d * scale * stage.view.k : Infinity;
    if (d <= bd) { bd = d; best = { what: "line", ...l, k: q.k, t: q.t, p: q.p }; }
  }
  return best;
}

export function pressPoints(stage, e, sx, sy, x, y) {
  const p = stage.props, hooks = p.hooks?.points, obj = pointObject(p.design, p.selection), touch = e.pointerType === "touch";
  stage.pointHover = null;
  if (obj && p.points?.adding) { stage.drag = { kind: "guideline", pts: [[x, y]], free: p.points.adding === "curve" }; return; }
  const hit = obj && under(stage, obj, sx, sy, touch);
  if (hit) {
    if (hit.what !== "centre") hooks?.press(hit, { shift: e.shiftKey, alt: e.altKey });
    stage.drag = { kind: hit.what === "centre" ? "centre" : "points", sx, sy, x0: x, y0: y, moved: false };
    return;
  }
  const id = hitObject(p.design, x, y, 4 / stage.view.k);
  if (id && (!obj || id !== obj.id)) { p.hooks?.onSelect?.([id]); stage.drag = null; return; }
  if (touch || !obj) { stage.drag = { kind: "pan", sx, sy, ox: stage.view.ox, oy: stage.view.oy }; return; }
  // Beside the outline: a box that chooses points.
  if (!e.shiftKey) hooks?.choose([]);
  stage.drag = { kind: "nodebox", x0: x, y0: y, obj, base: e.shiftKey ? p.points.sel.slice() : [] };
  stage.marquee = [x, y, x, y];
  stage.invalidate();
}

/** Is this one of the drags of this tool? */
export const isPointDrag = (d) => d.kind === "points" || d.kind === "centre" || d.kind === "guideline" || d.kind === "nodebox";

export function dragPoints(stage, d, sx, sy, x, y, e) {
  const hooks = stage.props.hooks?.points;
  if (d.kind === "guideline") {
    const last = d.pts[d.pts.length - 1];
    if (!d.free) d.pts = [d.pts[0], [x, y]];
    else if (Math.hypot(x - last[0], y - last[1]) * stage.view.k > 3) d.pts.push([x, y]);
    stage.invalidate();
    return;
  }
  if (d.kind === "nodebox") {
    stage.marquee = [d.x0, d.y0, x, y];
    const x0 = Math.min(d.x0, x), x1 = Math.max(d.x0, x), y0 = Math.min(d.y0, y), y1 = Math.max(d.y0, y), { m, lines } = editable(d.obj, stage.view.k);
    const list = d.base.slice();
    for (const l of lines) for (const n of l.nodes) { const w = apply(m, l.line[n.i]); if (w[0] >= x0 && w[0] <= x1 && w[1] >= y0 && w[1] <= y1 && !list.some((s) => s.line === l.line && s.i === n.i)) list.push({ line: l.line, i: n.i }); }
    hooks?.choose(list);
    stage.invalidate();
    return;
  }
  if (!d.moved && Math.hypot(sx - d.sx, sy - d.sy) < 3) return; // a click, not a drag
  d.moved = true;
  if (d.kind === "centre") { hooks?.centre(x, y); return; }
  let dx = x - d.x0, dy = y - d.y0;
  if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
  hooks?.drag(dx, dy);
}

export function dropPoints(stage, d) {
  const hooks = stage.props.hooks?.points;
  if (d.kind === "guideline") hooks?.addLine(d.pts);
  else if (d.kind !== "nodebox") hooks?.drop();
}

/** The pointer moves over the canvas: remembers what is under it and gives the cursor. */
export function hoverPoints(stage, sx, sy) {
  const p = stage.props, obj = pointObject(p.design, p.selection);
  if (obj && p.points?.adding) return "crosshair";
  const hit = obj && under(stage, obj, sx, sy, false), old = stage.pointHover;
  stage.pointHover = hit || null;
  if (hit || old) stage.invalidate();
  if (hit) { if (stage.hover) stage.hover = null; return hit.what === "line" ? (hit.guide && hit.line.length === 2 ? "move" : "copy") : "move"; }
  const [x, y] = stage.toWorld(sx, sy), id = hitObject(p.design, x, y, 4 / stage.view.k);
  if (id !== stage.hover) { stage.hover = id; stage.invalidate(); }
  return id && (!obj || id !== obj.id) ? "pointer" : "default";
}

/** Is a double click on a point? Then it changes between a corner and a curve. */
export function doublePoint(stage, sx, sy) {
  const p = stage.props, obj = pointObject(p.design, p.selection), hit = obj && under(stage, obj, sx, sy, false);
  if (hit && hit.what === "node" && !hit.guide) p.hooks?.points?.turn(hit);
}

export function drawPoints(stage) {
  const p = stage.props;
  if (p.tool !== "points" || p.mode !== "design") return;
  const { ctx } = stage, th = stage.theme(), obj = pointObject(p.design, p.selection);
  ctx.save();
  ctx.lineJoin = "round";
  if (stage.hover && (!obj || stage.hover !== obj.id)) {
    const o = p.design.objects.find((q) => q.id === stage.hover);
    if (o && !o.photo) { ctx.strokeStyle = th.accent; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.7; stage.strokeObject(o); ctx.globalAlpha = 1; }
  }
  if (!obj) { ctx.restore(); return; }
  const { m, lines, centre } = editable(obj, stage.view.k), on = (q) => { const w = apply(m, q); return stage.toScreen(w[0], w[1]); };
  // The outline, light with a dark line in it, so it shows on any thread.
  if (!wordsOnLine(obj)) {
    const path = stage.pathOf(obj.rings, m, obj.open);
    ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.lineWidth = 3.5; ctx.stroke(path);
    ctx.strokeStyle = th.accent; ctx.lineWidth = 1.6; ctx.stroke(path);
  }
  for (const l of lines) {
    if (!l.guide) continue;
    const g = stage.pathOf([l.line], m, true);
    ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.lineWidth = 4; ctx.stroke(g);
    if (l.ghost) ctx.setLineDash([6, 4]);
    ctx.strokeStyle = GUIDE; ctx.lineWidth = 2; ctx.stroke(g);
    ctx.setLineDash([]);
  }
  const chosen = new Map();
  for (const s of p.points?.sel || []) { if (!chosen.has(s.line)) chosen.set(s.line, new Set()); chosen.get(s.line).add(s.i); }
  const hover = stage.pointHover, { w, h } = stage.size;
  for (const l of lines) {
    const picked = chosen.get(l.line), colour = l.guide ? GUIDE : th.accent;
    const list = picked ? [...l.nodes, ...l.all.filter((n) => picked.has(n.i) && !l.nodes.includes(n))] : l.nodes; // (a chosen point stays on show when the view is zoomed out)
    for (const n of list) {
      const [x, y] = on(l.line[n.i]);
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
      const isOn = picked && picked.has(n.i), over = hover && hover.what === "node" && hover.line === l.line && hover.i === n.i, r = isOn || over ? 5.5 : 4.2;
      ctx.beginPath();
      if (n.smooth || l.guide) ctx.arc(x, y, r, 0, Math.PI * 2); else ctx.rect(x - r, y - r, r * 2, r * 2);
      ctx.fillStyle = isOn ? colour : "#ffffff"; ctx.fill();
      ctx.strokeStyle = isOn ? "#ffffff" : colour; ctx.lineWidth = 1.8; ctx.stroke();
      if (isOn) { ctx.strokeStyle = colour; ctx.lineWidth = 1; ctx.beginPath(); if (n.smooth || l.guide) ctx.arc(x, y, r + 2, 0, Math.PI * 2); else ctx.rect(x - r - 2, y - r - 2, r * 2 + 4, r * 2 + 4); ctx.stroke(); }
    }
  }
  if (centre) {
    const [x, y] = on(centre);
    ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.fill(); ctx.strokeStyle = GUIDE; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 11, y); ctx.lineTo(x + 11, y); ctx.moveTo(x, y - 11); ctx.lineTo(x, y + 11); ctx.lineWidth = 1.5; ctx.stroke();
  }
  // Where a press on the line would put a point.
  if (hover && hover.what === "line" && !stage.drag && !(hover.guide && hover.line.length === 2)) {
    const [x, y] = on(hover.p);
    ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fillStyle = hover.guide ? GUIDE : th.accent; ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - 2.5, y); ctx.lineTo(x + 2.5, y); ctx.moveTo(x, y - 2.5); ctx.lineTo(x, y + 2.5); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.4; ctx.stroke();
  }
  const d = stage.drag;
  if (d && d.kind === "guideline" && d.pts.length > 1) {
    ctx.beginPath();
    d.pts.forEach((q, i) => { const [x, y] = stage.toScreen(q[0], q[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = GUIDE; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.restore();
}
