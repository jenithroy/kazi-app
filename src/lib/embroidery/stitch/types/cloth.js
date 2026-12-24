/**
 * Stitches that work together with a person's hands: cloth laid on and sewn down (appliqué), a hole cut out and edged (cutwork), a cord held down on a line, and buttonholes.
 *
 * The first three are sewn in steps, and the machine stops between them. Such a stitch lists them in `steps(settings)`: { list: [{ id, stop }], edge }. `stop` is what has to be done by
 * hand before that step is sewn ("lay" the cloth, "trim" it, "cut" the hole, lay the "cord"), or null. `edge` is the same for the object's own outline, which is sewn after them all.
 * The engine makes each step an item of its own (see generate in engine.js), so that one stop can serve every piece in the design that waits for one.
 */
import { offsetRings } from "../../geometry/clip.js";
import { cumulativeLength, nearestOnRing, ringArea } from "../../geometry/poly.js";
import { satinCorners } from "../corners.js";
import { Region, pointOn } from "./region.js";
import { follow } from "./rings.js";
import { zigzagLine } from "./lines.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** A ring as an open line from its point nearest `from` round to the same point. */
function opened(ring, from) {
  const at = nearestOnRing(from[0], from[1], ring), e = [at.x, at.y];
  return [e, ...ring.slice(at.i + 1), ...ring.slice(0, at.i + 1), e].filter((p, i, l) => !i || dist(p, l[i - 1]) > 1e-6);
}

/**
 * Go round every edge of a shape, moved outwards by `by` mm (inwards below 0), the nearest first: `sew(ring, start)` gives the needle holes. Each starts `on` mm further along than the
 * needle is, so that the tie stitches of one step do not land on those of the step before.
 */
function round(rings, by, start, sew, on = 0) {
  const left = (by ? offsetRings(rings, by, { join: "round" }) : rings).filter((r) => r.length >= 3 && ringArea(r) > 0.3), out = [];
  let at = start || (left[0] && left[0][0]);
  while (left.length) {
    let k = 0, best = Infinity;
    left.forEach((r, i) => { const d = nearestOnRing(at[0], at[1], r).d; if (d < best) { best = d; k = i; } });
    const ring = left.splice(k, 1)[0], pts = sew(ring, on ? further(ring, at, on) : at);
    if (pts.length > 1) { out.push(pts); at = pts[pts.length - 1]; }
  }
  return out;
}
/** The point `on` mm along a ring from its point nearest `at`. */
function further(ring, at, on) {
  const line = opened(ring, at), cum = cumulativeLength(line);
  return pointOn(line, cum, Math.min(on, cum[cum.length - 1] / 3));
}
const lineRound = (len) => (ring, at) => follow(opened(ring, at), { len, dev: 0.12 });

/* ── appliqué ─────────────────────────────────────────────────────────── */

export function appliqueSteps(s) {
  const trim = s.piece === "trim", hold = !trim && s.hold === "none" ? "run" : s.hold, list = [];
  if (s.place) list.push({ id: "place", stop: null });
  if (trim) list.push({ id: "line", stop: "lay" });
  if (hold !== "none") list.push({ id: "hold", stop: trim ? "trim" : "lay" });
  return { list, edge: hold === "none" ? "trim" : null };
}

/**
 * The step `ctx.layer` of an appliqué. The first line shows where the cloth goes. On the machine the cloth is then sewn down on a line a little inside the edge and trimmed close to that line;
 * a piece cut before is laid on the first line. An open zigzag (or a line) over the raw edge holds it, and the object's own outline covers all of that.
 */
export function applique(region, s, ctx) {
  const step = appliqueSteps(s).list[ctx.layer || 0], on = 4 * (ctx.layer || 0), edge = ctx.edge || { out: Infinity, into: Infinity }; // (how far the outline on top reaches: nothing should look out from under it)
  if (!step) return [];
  if (step.id === "place") return round(region.rings, Math.min(s.room, Math.max(0, edge.out - 0.4)), ctx.start, lineRound(3));
  if (step.id === "line") return round(region.rings, -Math.min(s.inset, Math.max(0.2, edge.into - 0.3)), ctx.start, lineRound(2.2), on);
  if (s.hold !== "zigzag") return round(region.rings, -Math.min(s.inset + 0.3, Math.max(0.2, edge.into - 0.3)), ctx.start, lineRound(2.2), on);
  const out = Math.min(0.5, edge.out - 0.3), into = Math.max(0.5, Math.min(s.width - out, edge.into - 0.2)), width = into + out;
  return round(region.rings, -(into - out) / 2, ctx.start, (ring, at) => zigzagLine(opened(ring, at).slice(0, -1), true, { width, gap: s.gap, side: "centre" })[0], on);
}

/* ── cutwork ──────────────────────────────────────────────────────────── */

export function cutworkSteps(s) {
  const list = [{ id: "edge", stop: null }];
  if (s.bars !== "none") list.push({ id: "bars", stop: "cut" });
  return { list, edge: s.bars === "none" ? "cut" : null };
}

/** The shorter way along a ring from its point nearest `a` to its point nearest `b`. */
function alongRing(ring, a, b) {
  const p = nearestOnRing(a[0], a[1], ring), q = nearestOnRing(b[0], b[1], ring), n = ring.length;
  const walk = (from, to, step) => {
    const out = [[from.x, from.y]];
    let i = step > 0 ? (from.i + 1) % n : from.i;
    const end = step > 0 ? to.i : (to.i + 1) % n;
    if (from.i === to.i && (step > 0 ? from.s <= to.s : from.s >= to.s)) return [...out, [to.x, to.y]];
    for (let k = 0; k <= n; k++) { out.push(ring[i]); if (i === end) break; i = (i + step + n) % n; }
    out.push([to.x, to.y]);
    return out;
  };
  const ways = [walk(p, q, 1), walk(p, q, -1)], len = ways.map((w) => cumulativeLength(w).slice(-1)[0]);
  return len[0] <= len[1] ? ways[0] : ways[1];
}

/** Bars across an open hole: each is a thread there and a narrow satin back, the way to the next goes along the edge, under the outline. */
function bars(rings, s, turn, start) {
  const region = new Region(rings), [x0, y0, x1, y1] = region.box, c = [(x0 + x1) / 2, (y0 + y1) / 2], R = Math.hypot(x1 - x0, y1 - y0) / 2 + 1;
  const a = (turn * Math.PI) / 180, d = [Math.cos(a), Math.sin(a)], n = [-d[1], d[0]], spots = [];
  // whole gaps across the hole, the bars set out from its middle
  let lo = Infinity, hi = -Infinity;
  for (const r of region.rings) for (const p of r) { const v = (p[0] - c[0]) * n[0] + (p[1] - c[1]) * n[1]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const count = Math.max(1, Math.round((hi - lo) / s.gap - 1)), gap = (hi - lo) / (count + 1);
  for (let k = 1; k <= count; k++) {
    const v = lo + k * gap, p = [c[0] + n[0] * v, c[1] + n[1] * v];
    const from = [p[0] - d[0] * R, p[1] - d[1] * R], on = (t) => [from[0] + d[0] * t, from[1] + d[1] * t];
    for (const [t0, t1] of region.clip([from, on(2 * R)])) if (t1 - t0 > 2) spots.push([on(t0), on(t1)]);
  }
  const path = [];
  let at = start;
  while (spots.length) {
    let k = 0, best = Infinity, turnIt = false;
    spots.forEach(([p, q], i) => { const e = at ? dist(at, p) : i, f = at ? dist(at, q) : Infinity; if (Math.min(e, f) < best) { best = Math.min(e, f); k = i; turnIt = f < e; } });
    let [p, q] = spots.splice(k, 1)[0];
    if (turnIt) [p, q] = [q, p];
    if (path.length) {
      const ring = region.rings.reduce((m, r) => (nearestOnRing(at[0], at[1], r).d < nearestOnRing(at[0], at[1], m).d ? r : m));
      if (nearestOnRing(p[0], p[1], ring).d < 0.05) path.push(...follow(alongRing(ring, at, p), { len: 2, dev: 0.1 }).slice(1));
      else path.push(null); // (on another edge of the shape: a jump)
    }
    path.push(...follow([p, q], { len: 2.5 }), ...satinCorners([q, p], { half: s.bar / 2, spacing: 0.3, pullComp: 0.1 }));
    at = path[path.length - 1];
  }
  const runs = [[]];
  for (const p of path) if (p) runs[runs.length - 1].push(p); else runs.push([]);
  return runs.filter((r) => r.length > 1);
}

/** The step `ctx.layer` of a cutwork hole (the shape is the hole). Lines round the hole hold the cloth's edge; then the cloth inside is cut out, and bars may be sewn across the opening. */
export function cutwork(region, s, ctx) {
  const step = cutworkSteps(s).list[ctx.layer || 0], reach = ctx.edge ? ctx.edge.out : 1.6;
  if (!step) return [];
  if (step.id === "edge") {
    const out = [], room = Math.max(0.3, reach - 0.4);
    let at = ctx.start;
    for (let i = 0; i < s.lines; i++) { const more = round(region.rings, s.lines > 1 ? 0.4 + ((room - 0.4) * i) / (s.lines - 1) : room / 2, at, lineRound(1.8)); if (more.length) { out.push(...more); at = more[more.length - 1].slice(-1)[0]; } }
    return out;
  }
  const rings = offsetRings(region.rings, Math.max(0.4, reach - 0.4), { join: "round" }), one = bars(rings, s, s.turn, ctx.start);
  return s.bars === "net" ? [...one, ...bars(rings, s, s.turn + 90, one.length ? one[one.length - 1].slice(-1)[0] : ctx.start)] : one;
}

/* ── a cord ───────────────────────────────────────────────────────────── */

export function cordSteps(s) {
  return { list: s.place ? [{ id: "place", stop: null }, { id: "hold", stop: "cord" }] : [{ id: "hold", stop: "cord" }], edge: null };
}

/** A cord, ribbon or wire on a line: a thin line shows where it goes, then an open zigzag wide enough to miss it holds it down. */
export function cordLine(line, closed, s, layer = 0) {
  const step = cordSteps(s).list[layer];
  if (!step) return [];
  if (step.id === "place") return [follow(closed ? [...line, line[0]] : line, { len: 3, dev: 0.12 })];
  return zigzagLine(line, closed, { width: s.width + 1, gap: s.gap, side: "centre" });
}

/* ── buttonholes ──────────────────────────────────────────────────────── */

/** One buttonhole from `a` to `b` (the ends of the slit): a line round it to sew over, the satin legs, and a bar across each end that is not round. */
function buttonhole(a, b, s) {
  const L = dist(a, b), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], put = ([x, y]) => [a[0] + u[0] * x - u[1] * y, a[1] + u[1] * x + u[0] * y];
  const leg = s.leg, y = s.open / 2 + leg / 2, W = 2 * leg + s.open;
  const arc = (cx, r, from, to) => { const n = Math.max(6, Math.ceil((Math.abs(to - from) * r) / 0.35)); return Array.from({ length: n + 1 }, (_, i) => { const t = from + ((to - from) * i) / n; return [cx + r * Math.cos(t), r * Math.sin(t)]; }); };
  // the middle of the satin, from the near end along one side, round the far end and back along the other side
  let far;
  if (s.style === "round") far = arc(L, y, -Math.PI / 2, Math.PI / 2);
  else if (s.style === "keyhole") { const r = Math.max(s.eye / 2, s.open / 2 + 0.2) + leg / 2, t = Math.PI - Math.asin(Math.min(0.98, y / r)); far = arc(L, r, -t, t); }
  else far = [[L, -y], [L, y]];
  const way = [[0, -y], ...far, [0, y]], satin = (line, half) => satinCorners(line, { half, spacing: s.density, pullComp: 0.15 });
  const out = [...follow(way, { len: 2, dev: 0.08 })];
  if (s.style === "straight") out.push(...satin([[0, y], [L, y]], leg / 2), ...satin([[L, 0], [L + s.bar, 0]], W / 2), ...satin([[L, -y], [0, -y]], leg / 2));
  else out.push(...satin(way.slice().reverse(), leg / 2));
  out.push(...satin([[0, 0], [-s.bar, 0]], W / 2));
  return out.map(put);
}

/** Buttonholes: the drawn line is the slit of one, or a row of them is set out along it. */
export function buttonholeLine(line, closed, s) {
  const cum = cumulativeLength(closed ? [...line, line[0]] : line), pts = closed ? [...line, line[0]] : line, L = cum[cum.length - 1];
  if (s.layout === "one" && !closed) { const a = line[0], b = line[line.length - 1]; return dist(a, b) > 3 ? [buttonhole(a, b, s)] : []; }
  const out = [], n = s.count;
  for (let i = 0; i < n; i++) {
    const at = closed ? (L * i) / n : n === 1 ? L / 2 : (L * i) / (n - 1);
    const p = pointOn(pts, cum, Math.max(0, at - 0.5)), q = pointOn(pts, cum, Math.min(L, at + 0.5)), m = pointOn(pts, cum, at), d = Math.atan2(q[1] - p[1], q[0] - p[0]) + (s.turn * Math.PI) / 180;
    const h = s.size / 2, v = [Math.cos(d) * h, Math.sin(d) * h];
    out.push(buttonhole([m[0] - v[0], m[1] - v[1]], [m[0] + v[0], m[1] + v[1]], s));
  }
  return out;
}
