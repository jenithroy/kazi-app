/**
 * Satin lines that are joined under their own stitches. The thread runs out along a stroke and comes back over it in satin, so the run is the padding of the satin and nothing of it shows; a
 * drawing or a letter whose strokes meet is sewn in one go, whatever its form. Where strokes meet, the two that go on into each other are one line, and any other ends at their edge.
 */
import { satinCorners } from "../corners.js";
import { network } from "./graph.js";
import { follow } from "./rings.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const LAP = 0.2; // mm that a stroke reaches in under the edge of the one it ends at
const CORNER = 0.75; // radians: from here on a bend at a meeting point is laid as a corner

/** The first `most` mm of a line. */
function begin(pts, most) {
  const out = [pts[0]];
  for (let i = 1, left = most; i < pts.length; i++) {
    const d = dist(pts[i - 1], pts[i]);
    if (d >= left) { const t = left / (d || 1); out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]); break; }
    out.push(pts[i]);
    left -= d;
  }
  return out;
}
const lengthOf = (pts) => { let l = 0; for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]); return l; };
/** A line made longer (straight on) or shorter at its beginning. */
function moveEnd(pts, by) {
  if (Math.abs(by) < 1e-6) return pts;
  if (by > 0) { const far = begin(pts, 0.4), q = far[far.length - 1], l = dist(pts[0], q) || 1; return [[pts[0][0] + ((pts[0][0] - q[0]) / l) * by, pts[0][1] + ((pts[0][1] - q[1]) / l) * by], ...pts]; }
  let left = -by;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1], pts[i]);
    if (d > left) { const t = left / d; return [[pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t], ...pts.slice(i)]; }
    left -= d;
  }
  return [];
}

/**
 * @param {number[][][]} lines
 * @param {{ width: number, density: number, square: boolean }} s  `square`: a free end is half a width longer, as the strokes of a letter are drawn
 * @returns {number[][][]} one path for each part of the drawing that is not joined to the rest
 */
export function linkedSatin(lines, s, { start = null } = {}) {
  const { nodes, edges } = network(lines.filter((l) => l.length > 1), 0.06, 0.05), half = s.width / 2, at = nodes.map(() => []);
  if (!edges.length) return [];
  edges.forEach((e, i) => { at[e.a].push({ i, end: 0 }); at[e.b].push({ i, end: 1 }); });
  const from = (i, end) => (end ? edges[i].pts.slice().reverse() : edges[i].pts); // the stretch, beginning at that end
  const wayOut = (i, end) => { const near = begin(from(i, end), Math.max(0.5, Math.min(1.5, s.width))), p = near[near.length - 1], q = near[0], l = dist(p, q) || 1; return [(p[0] - q[0]) / l, (p[1] - q[1]) / l]; };
  // what happens at each end of each stretch: it goes on into another one (`on`), ends at the edge of others (`back` mm short), or is free
  const ends = edges.map(() => [{}, {}]);
  at.forEach((list) => {
    if (list.length < 2) return;
    const ways = list.map(({ i, end }) => wayOut(i, end)), pairs = [], used = new Set();
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) pairs.push({ a, b, turn: Math.PI - Math.acos(Math.max(-1, Math.min(1, ways[a][0] * ways[b][0] + ways[a][1] * ways[b][1]))) });
    pairs.sort((p, q) => p.turn - q.turn);
    const lines2 = [];
    for (const { a, b, turn } of pairs) {
      if (used.has(a) || used.has(b) || (list.length > 2 && turn > 2)) continue;
      used.add(a); used.add(b); lines2.push(ways[a]);
      ends[list[a].i][list[a].end] = { on: list[b], turn };
      ends[list[b].i][list[b].end] = { on: list[a], turn };
    }
    list.forEach(({ i, end }, k) => { if (!used.has(k) && lines2.length) { const across = Math.max(...lines2.map((w) => Math.abs(w[0] * ways[k][1] - w[1] * ways[k][0]))); ends[i][end] = { back: Math.max(0, half - LAP) * across }; } });
  });

  /** The satin of a stretch, sewn towards its end `to`. */
  const satin = (i, to) => {
    const e = edges[i], first = ends[i][1 - to], last = ends[i][to], o = { half, spacing: s.density, pullComp: 0.1 };
    let pts = from(i, 1 - to);
    if (e.a === e.b && first.on && first.on.i === i) return satinCorners(pts.slice(0, -1), { ...o, closed: true });
    if (lengthOf(pts) > 0.5) {
      const room = lengthOf(pts) - 0.45;
      const free = (end) => !end.on && end.back === undefined, less = (end) => -Math.min(end.back || 0, room / 2);
      if (first.on === undefined) pts = moveEnd(pts, free(first) ? (s.square ? half : 0) : less(first));
      if (last.on === undefined) pts = moveEnd(pts.slice().reverse(), free(last) ? (s.square ? half : 0) : less(last)).reverse();
    } else if (s.square) { if (!first.on && first.back === undefined) pts = moveEnd(pts, half); if (!last.on && last.back === undefined) pts = moveEnd(pts.slice().reverse(), half).reverse(); } // (a dot)
    if (pts.length < 2) return [];
    // a corner at a meeting point is laid with a piece of the line it goes on into, so that the rows of the two meet on the line that halves it
    const beside = (end) => (end.on && end.turn > CORNER ? begin(from(end.on.i, end.on.end), 3 * half + 1) : null), before = beside(first), after = beside(last);
    if (first.on && !before) pts = moveEnd(pts, Math.min(half, half * Math.tan(first.turn / 2)));
    if (last.on && !after) pts = moveEnd(pts.slice().reverse(), Math.min(half, half * Math.tan(last.turn / 2))).reverse();
    if (!before && !after) return satinCorners(pts, o);
    const marks = [], whole = [...(before ? before.slice(1).reverse() : []), ...pts, ...(after ? after.slice(1) : [])], out = satinCorners(whole, { ...o, marks });
    // the legs that belong to this stretch: those between the two meeting points
    const legOf = (p) => { let best = 0, bd = Infinity; marks.forEach((m, k) => { const n = k + 1 < marks.length ? marks[k + 1] : out.length; for (let j = m; j < Math.min(n, m + 6); j++) { const d = dist(out[j], p); if (d < bd) { bd = d; best = k; } } }); return best; };
    const a = before ? marks[Math.max(1, legOf(pts[0]))] ?? 0 : 0, b = after ? marks[Math.max(1, legOf(pts[pts.length - 1]))] ?? out.length : out.length;
    return out.slice(a, Math.max(a, b));
  };
  const run = (i, to) => follow(from(i, 1 - to), { len: 2, dev: 0.07 });

  // The parts that hang together, each begun near where the last one ended.
  const part = new Int32Array(nodes.length).fill(-1), parts = [];
  nodes.forEach((_, n) => { if (part[n] >= 0 || !at[n].length) return; const id = parts.length, todo = [n], mine = []; part[n] = id; while (todo.length) { const v = todo.pop(); mine.push(v); for (const { i, end } of at[v]) { const w = end ? edges[i].a : edges[i].b; if (part[w] < 0) { part[w] = id; todo.push(w); } } } parts.push(mine); });
  const nearest = (P, Q) => { let best = [P[0], Q[0], Infinity]; for (const p of P) for (const q of Q) { const d = dist(nodes[p], nodes[q]); if (d < best[2] - 1e-9) best = [p, q, d]; } return best; };
  const todo = parts.slice(), row = [];
  const head = (mine) => mine.reduce((a, b) => (start ? dist(nodes[b], start) < dist(nodes[a], start) : nodes[b][0] + 0.2 * nodes[b][1] < nodes[a][0] + 0.2 * nodes[a][1]) ? b : a);
  if (start) todo.sort((P, Q) => dist(nodes[head(P)], start) - dist(nodes[head(Q)], start));
  for (let now = todo.shift(); now; ) {
    row.push(now);
    let k = -1, bd = Infinity;
    todo.forEach((Q, j) => { const d = nearest(now, Q)[2]; if (d < bd) { bd = d; k = j; } });
    now = k < 0 ? null : todo.splice(k, 1)[0];
  }
  let enter = head(row[0]);
  return row.map((mine, k) => {
    const next = row[k + 1] ? nearest(mine, row[k + 1]) : null, s0 = enter;
    if (next) enter = next[1];
    // the way from where it begins to where it is left: sewn there, back and there again; all else hangs on it
    const dists = new Map([[s0, { d: 0, via: null }]]), open = [s0], shut = new Set();
    while (open.length) { let b = 0; for (let j = 1; j < open.length; j++) if (dists.get(open[j]).d < dists.get(open[b]).d) b = j; const v = open.splice(b, 1)[0]; if (shut.has(v)) continue; shut.add(v); for (const { i, end } of at[v]) { const w = end ? edges[i].a : edges[i].b, d = dists.get(v).d + edges[i].len; if (!dists.has(w) || d < dists.get(w).d - 1e-9) { dists.set(w, { d, via: { i, to: end ? 0 : 1, v } }); open.push(w); } } }
    const goal = next ? next[0] : [...dists].reduce((a, b) => (b[1].d > a[1].d ? b : a))[0], way = [], done = new Set();
    for (let v = goal; dists.get(v).via; v = dists.get(v).via.v) way.unshift(dists.get(v).via);
    for (const w of way) done.add(w.i);
    const path = [nodes[s0]], add = (pts) => { for (const p of pts) if (!path.length || dist(path[path.length - 1], p) > 0.02) path.push(p); };
    const visit = (v) => { for (const { i, end } of at[v]) { if (done.has(i)) continue; done.add(i); const to = end ? 0 : 1, w = to ? edges[i].b : edges[i].a; add(run(i, to)); if (w !== v) visit(w); add(satin(i, 1 - to)); } };
    visit(s0);
    for (const { i, to } of way) { add(run(i, to)); add(run(i, 1 - to)); add(satin(i, to)); visit(to ? edges[i].b : edges[i].a); }
    return path;
  }).filter((p) => p.length > 1);
}
