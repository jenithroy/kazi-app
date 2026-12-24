/** The "Move letters" tool on the canvas: every letter of the chosen words has a box; the chosen ones are dragged, turned at the round handle and made bigger at the square one. */
import { hitObject } from "../../lib/digitizer/model";

const REACH = 11; // px round a handle
const at = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const corners = ([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** Where the handles of the one or more chosen letters are, on the screen: at the last one chosen. */
function handles(stage) {
  const { letters } = stage.props, n = letters && letters.chosen[letters.chosen.length - 1], l = n === undefined ? null : letters.list.find((q) => q.n === n);
  if (!l) return null;
  const quad = corners(l.box).map((p) => stage.toScreen(...at(letters.matrix, p))), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], top = mid(quad[0], quad[1]), foot = mid(quad[2], quad[3]), d = Math.hypot(top[0] - foot[0], top[1] - foot[1]) || 1;
  const [hx0, hy0, hx1, hy1] = l.homeBox || (l.homeBox = boxOf(l.home)), centre = at(letters.matrix, [(l.box[0] + l.box[2]) / 2, (l.box[1] + l.box[3]) / 2]);
  return { l, quad, turn: [top[0] + ((top[0] - foot[0]) / d) * 24, top[1] + ((top[1] - foot[1]) / d) * 24], top, size: quad[2], centre, home: [hx0, hy0, hx1, hy1] };
}
function boxOf(rings) { let b = [Infinity, Infinity, -Infinity, -Infinity]; for (const r of rings) for (const [x, y] of r) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; return b; }
const near = (p, sx, sy) => Math.hypot(p[0] - sx, p[1] - sy) <= REACH;

/** The letter under a place: the smallest box that holds it, with a little room round it. */
function letterAt(stage, x, y) {
  const { letters } = stage.props;
  if (!letters || !letters.inverse) return null;
  const p = at(letters.inverse, [x, y]), pad = 4 / stage.view.k / (Math.hypot(letters.matrix[0], letters.matrix[1]) || 1);
  let best = null, area = Infinity;
  for (const l of letters.list) { const [x0, y0, x1, y1] = l.box; if (p[0] < x0 - pad || p[0] > x1 + pad || p[1] < y0 - pad || p[1] > y1 + pad) continue; const a = (x1 - x0) * (y1 - y0); if (a < area) { area = a; best = l; } }
  return best;
}

export function pressLetters(stage, e, sx, sy, x, y) {
  const { letters, hooks } = stage.props, h = handles(stage);
  if (!letters) return;
  if (h && (near(h.turn, sx, sy) || near(h.size, sx, sy))) {
    if (hooks.letters.start()) stage.drag = { kind: "letters", what: near(h.turn, sx, sy) ? "turn" : "size", ns: letters.chosen.slice(), centre: h.centre, from: [x, y], foot: foot(letters.matrix, h.l.box) };
    return;
  }
  const l = letterAt(stage, x, y);
  if (!l) {
    const id = hitObject(stage.props.design, x, y, 4 / stage.view.k), o = id && stage.props.design.objects.find((q) => q.id === id);
    if (o && o.text && o.id !== letters.id) hooks.letters.other(o.id); else hooks.letters.choose([]);
    return;
  }
  const had = letters.chosen.includes(l.n);
  if (e.shiftKey) { hooks.letters.choose([l.n], true); if (had) return; } else if (!had) hooks.letters.choose([l.n]);
  const ns = e.shiftKey ? [...letters.chosen, l.n] : had ? letters.chosen.slice() : [l.n];
  if (hooks.letters.start()) stage.drag = { kind: "letters", what: "move", ns, from: [x, y], sx, sy };
}
const foot = (m, [x0, , x1, y1]) => at(m, [(x0 + x1) / 2, y1]);

export function dragLetters(stage, d, sx, sy, x, y, e) {
  const { letters, hooks } = stage.props, m = letters && letters.inverse;
  if (!m) return;
  if (d.what === "move") {
    if (!d.moved && Math.hypot(sx - d.sx, sy - d.sy) < 3) return;
    d.moved = true;
    let dx = x - d.from[0], dy = y - d.from[1];
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    const u = m[0] * dx + m[2] * dy, v = m[1] * dx + m[3] * dy;
    hooks.letters.live(d.ns, (c) => ({ ...c, dx: c.dx + u, dy: c.dy + v }));
    return;
  }
  d.moved = true;
  if (d.what === "turn") {
    const way = (p) => Math.atan2(p[1] - d.centre[1], p[0] - d.centre[0]), flip = m[0] * m[3] - m[1] * m[2] < 0 ? -1 : 1;
    let by = ((way([x, y]) - way(d.from)) * 180) / Math.PI * flip;
    hooks.letters.live(d.ns, (c) => { let turn = c.turn + by; turn = ((((turn + 180) % 360) + 360) % 360) - 180; return { ...c, turn: e.shiftKey ? Math.round(turn / 15) * 15 : Math.abs(turn) < 1.5 ? 0 : turn }; });
    return;
  }
  const far = (p) => Math.hypot(p[0] - d.centre[0], p[1] - d.centre[1]) || 1e-6, k = Math.max(0.1, far([x, y]) / far(d.from));
  hooks.letters.live(d.ns, (c) => ({ ...c, size: Math.max(10, Math.min(1000, c.size * k)) }));
}
export function dropLetters(stage) { stage.props.hooks.letters.done(); }

export function hoverLetters(stage, sx, sy) {
  const h = handles(stage);
  if (h && near(h.turn, sx, sy)) return "grab";
  if (h && near(h.size, sx, sy)) return "nwse-resize";
  return letterAt(stage, ...stage.toWorld(sx, sy)) ? "move" : "default";
}

export function drawLetters(stage) {
  const { letters } = stage.props;
  if (!letters) return;
  const { ctx } = stage, accent = stage.theme().accent, quadOf = (l) => corners(l.box).map((p) => stage.toScreen(...at(letters.matrix, p)));
  ctx.save();
  ctx.lineJoin = "round";
  for (const l of letters.list) {
    const on = letters.chosen.includes(l.n), path = new Path2D();
    quadOf(l).forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
    path.closePath();
    ctx.setLineDash(on ? [] : [4, 3]);
    ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = on ? 4 : 3; ctx.stroke(path);
    ctx.strokeStyle = on ? accent : l.change ? "#b4541a" : "rgba(40,60,90,.55)"; ctx.lineWidth = on ? 2 : 1.2; ctx.stroke(path);
  }
  ctx.setLineDash([]);
  const h = handles(stage);
  if (h) {
    ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.moveTo(...h.top); ctx.lineTo(...h.turn); ctx.stroke();
    ctx.beginPath(); ctx.arc(h.turn[0], h.turn[1], 6, 0, 7); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.rect(h.size[0] - 5, h.size[1] - 5, 10, 10); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}
