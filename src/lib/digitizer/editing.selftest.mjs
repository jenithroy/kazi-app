/** Checks of the editing tools: the points of an outline (points.js). Run: node src/lib/digitizer/editing.selftest.mjs */
import { nodesOf, setNodes, shownNodes, moveNodes, addNode, removeNodes, setSmooth, straighten, smoothLine, nearestOn, swapLines } from "./points.js";
import { makeObject } from "./model.js";
import { fillStitch, steersFill } from "../embroidery/stitch/types/index.js";
import { ringArea, distanceToRings, bboxOf } from "../embroidery/geometry/poly.js";

let failed = 0, total = 0;
const check = (name, cond, extra = "") => {
  total++;
  if (!cond) failed++;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${!cond && extra ? `  (${extra})` : ""}`);
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const part = (name) => console.log(`\n${name}`);

const circle = (r, n = 72, cx = 0, cy = 0) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * 2 * Math.PI), cy + r * Math.sin((i / n) * 2 * Math.PI)]);
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
const star = (r, k = 5, inner = 0.45) => Array.from({ length: 2 * k }, (_, i) => { const a = (i / (2 * k)) * 2 * Math.PI - Math.PI / 2, q = i % 2 ? r * inner : r; return [q * Math.cos(a), q * Math.sin(a)]; });
/** A line as a tracer gives it: a point every `step` mm, each off by a hair. */
const traced = (ring, step = 0.3, noise = 0.02, closed = true) => {
  const out = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (let i = 0; i < ring.length - (closed ? 0 : 1); i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n + rnd() * 2 * noise, a[1] + ((b[1] - a[1]) * k) / n + rnd() * 2 * noise]);
  }
  if (!closed) out.push(ring[ring.length - 1]);
  return out;
};
/** The furthest any point of one line is from another. */
const off = (pts, ring) => Math.max(...pts.map((p) => distanceToRings(p[0], p[1], [ring])));
/** The sharpest turn in a line, in degrees. */
const sharpest = (line, closed = true) => {
  let worst = 0;
  for (let i = closed ? 0 : 1; i < line.length - (closed ? 0 : 1); i++) {
    const a = line[(i - 1 + line.length) % line.length], p = line[i], b = line[(i + 1) % line.length];
    const ax = p[0] - a[0], ay = p[1] - a[1], bx = b[0] - p[0], by = b[1] - p[1];
    worst = Math.max(worst, Math.abs((Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI));
  }
  return worst;
};
const at = (line, nodes, x, y) => nodes.reduce((b, m) => (Math.hypot(line[m.i][0] - x, line[m.i][1] - y) < Math.hypot(line[b.i][0] - x, line[b.i][1] - y) ? m : b));

part("finding the points");
{
  const r = rect(20, 10), n = nodesOf(r, true);
  check("a rectangle has its four corners", n.length === 4 && n.every((m) => !m.smooth), JSON.stringify(n));
  const c = circle(10), nc = nodesOf(c, true), far = shownNodes(c, true, nc, 3), close = shownNodes(c, true, nc, 8);
  check("a circle has only smooth points, four of them from afar", nc.every((m) => m.smooth) && far.length === 4, `${far.length}`);
  check("and eight from closer by", close.length === 8, `${close.length}`);
  check("the four are its outermost points", ["10,0", "0,10", "-10,0", "0,-10"].every((k) => far.some((m) => { const [x, y] = k.split(",").map(Number); return near(c[m.i][0], x, 0.05) && near(c[m.i][1], y, 0.05); })));
  const s = traced(star(15)), ns = shownNodes(s, true, nodesOf(s, true), 5);
  check("a traced star of hundreds of points has its ten corners", s.length > 200 && ns.length === 10 && ns.every((m) => !m.smooth), `${s.length} ${ns.length}`);
  const q = traced(circle(10, 200), 0.3, 0.02), nq = shownNodes(q, true, nodesOf(q, true), 3);
  check("the little steps of a traced circle are no corners", nq.length === 4 && nq.every((m) => m.smooth), `${nq.length}`);
  const tiny = circle(0.8, 24), nt = nodesOf(tiny, true);
  check("a dot of 1.6 mm is round, not all corners", nt.every((m) => m.smooth), `${nt.filter((m) => !m.smooth).length}`);
  const house = [[-10, 10], [-10, -2], [0, -4.5], [10, -2], [10, 10]], nh = nodesOf(house, true);
  check("a blunt corner between straight sides is a corner too", nh.length === 5 && nh.every((m) => !m.smooth), JSON.stringify(nh.map((m) => m.smooth)));
  const wide = circle(60, 72), nw = nodesOf(wide, true);
  check("a big circle drawn with long pieces is still a curve", nw.every((m) => m.smooth));
  const line = [[0, 0], [5, 0], [10, 0], [20, 0]], nl = nodesOf(line, false);
  check("an open line has its two ends", nl.length === 2 && nl[0].i === 0 && nl[1].i === 3);
  check("the same line gives the same points", nodesOf(c, true) === nc);
  const half = nodesOf(circle(10).map(([x, y]) => [x / 2, y / 2]), true, 0.5);
  check("a shape drawn at half size and shown at double has the same points", half.length === nc.length, `${half.length} ${nc.length}`);
}

part("moving points");
{
  const r = rect(20, 10), n = nodesOf(r, true), m = moveNodes(r, true, n, n, new Map([[1, [3, -2]]]));
  check("a corner of a rectangle moves and its sides stay straight", m.line.length === 4 && near(m.line[1][0], 13) && near(m.line[1][1], -7) && near(m.line[0][0], -10));
  check("the rectangle given is not changed", near(r[1][0], 10) && near(r[1][1], -5));
  const c = circle(10), nc = nodesOf(c, true), sh = shownNodes(c, true, nc, 3), right = at(c, sh, 10, 0);
  const e = moveNodes(c, true, nc, sh, new Map([[right.i, [5, 0]]]));
  const box = bboxOf([e.line]);
  check("a circle pulled out at one side grows to that side only", near(box[2], 15, 1e-6) && near(box[0], -10, 1e-6) && near(box[1], -10, 0.1) && near(box[3], 10, 0.1), box.map((v) => v.toFixed(2)).join());
  check("and stays smooth all the way round", sharpest(e.line) < 9, sharpest(e.line).toFixed(1));
  check("the moved point is marked as put by hand, so it stays on show", nodesOf(e.line, true).some((q) => q.hand && near(e.line[q.i][0], 15)));
  const s = traced(star(15)), ns = nodesOf(s, true), ss = shownNodes(s, true, ns, 5), tip = at(s, ss, 0, -15);
  const p = moveNodes(s, true, ns, ss, new Map([[tip.i, [0, -5]]]));
  const others = s.filter((q) => q[1] > 0), now = new Set(p.line.map((q) => `${q[0]},${q[1]}`));
  check("pulling the tip of a star leaves the other points exactly where they were", others.every((q) => now.has(`${q[0]},${q[1]}`)));
  check("its sides stay straight: within a hair of the line to the new tip", (() => { const [a, b] = ss.map((q, k) => (q === tip ? k : -1)).filter((k) => k >= 0).flatMap((k) => [ss[(k + 9) % 10], ss[(k + 1) % 10]]); const top = p.line[p.at.get(tip.i)]; return p.line.filter((q) => q[1] < -8).every((q) => distanceToRings(q[0], q[1], [[s[a.i], top, s[b.i]]]) < 0.06); })());
  const all = moveNodes(s, true, ns, ss, new Map(ss.map((q) => [q.i, [2, 3]])));
  check("all points moved is the whole shape moved", all.line.length === s.length && s.every((q, i) => { const w = all.line[all.at.get(i)] || null; return !w || (near(w[0], q[0] + 2) && near(w[1], q[1] + 3)); }));
  const line = [[0, 0], [30, 0]], nl = nodesOf(line, false), mid = addNode(line, false, nl, 0, 0.5, true), bent = moveNodes(mid.line, false, nodesOf(mid.line, false), nodesOf(mid.line, false), new Map([[mid.i, [0, 6]]]));
  check("a straight line pulled in the middle bends as a curve", bent.line.length > 20 && sharpest(bent.line, false) < 12 && near(Math.max(...bent.line.map((q) => q[1])), 6, 1e-6), `${bent.line.length} ${sharpest(bent.line, false).toFixed(1)}`);
  check("and its ends stay", near(bent.line[0][0], 0) && near(bent.line[bent.line.length - 1][0], 30) && near(bent.line[bent.line.length - 1][1], 0));
  let back = e.line, bn = nodesOf(back, true);
  for (let i = 0; i < 30; i++) { const q = bn.find((w) => w.hand), g = moveNodes(back, true, bn, shownNodes(back, true, bn, 5), new Map([[q.i, [i % 2 ? 1 : -1, 0]]])); back = g.line; bn = nodesOf(back, true); }
  check("thirty moves to and fro do not make the outline heavier each time", back.length <= e.line.length * 1.6, `${e.line.length} ${back.length}`);
}

part("adding and taking away");
{
  const r = rect(20, 10), n = nodesOf(r, true), hit = nearestOn(r, true, 2, -5.4), a = addNode(r, true, n, hit.k, hit.t, false);
  check("a click beside the outline finds the nearest place on it", hit.k === 0 && near(hit.p[0], 2) && near(hit.p[1], -5) && near(hit.d, 0.4));
  check("a point is put there", a.line.length === 5 && near(a.line[a.i][0], 2) && nodesOf(a.line, true).length === 5);
  check("put on a point that is there already, that one is taken", addNode(r, true, n, 0, 0.001, false).line.length === 4);
  const gone = removeNodes(a.line, true, nodesOf(a.line, true), nodesOf(a.line, true), [a.i]);
  check("taken away again the side is as it was", gone.length === 4 && near(ringArea(gone), 200));
  const c = circle(10), nc = nodesOf(c, true), sh = shownNodes(c, true, nc, 12), one = at(c, sh, 7.07, 7.07);
  const less = removeNodes(c, true, nc, sh, [one.i]);
  check("a circle with one point less is still that circle: a smooth curve goes over the gap", off(less, circle(10, 720)) < 0.12 && sharpest(less) < 8, `${off(less, circle(10, 720)).toFixed(3)} ${sharpest(less).toFixed(1)}`);
  const bump = traced(rect(30, 20)), bn = nodesOf(bump, true), bs = shownNodes(bump, true, bn, 5), k = nearestOn(bump, true, 0, -10), pt = addNode(bump, true, bn, k.k, k.t, true);
  const up = moveNodes(pt.line, true, nodesOf(pt.line, true), [...bs.map((m) => ({ ...m, i: m.i > k.k && pt.line.length > bump.length ? m.i + 1 : m.i })), nodesOf(pt.line, true).find((m) => m.i === pt.i)].sort((p, q) => p.i - q.i), new Map([[pt.i, [0, -4]]]));
  const un = nodesOf(up.line, true), us = shownNodes(up.line, true, un, 5), top = at(up.line, us, 0, -14), flat = removeNodes(up.line, true, un, us, [top.i]);
  check("a bump goes when its point is taken away (the sides bend on, they do not jump)", !!flat && Math.max(...flat.map((q) => -q[1])) < 13, flat && String(Math.max(...flat.map((q) => -q[1]))));
  check("taking away all but one point leaves no shape", removeNodes(r, true, n, n, [0, 1, 2]) === null);
  check("and neither do two corners of a rectangle's four on one side", removeNodes(r, true, n, n, [0, 1]) === null);
  const line = [[0, 0], [10, 5], [20, 0], [30, 5]], nl = nodesOf(line, false), short = removeNodes(line, false, nl, nl, [3]);
  check("an open line without its last point ends at the one before", short.length === 3 && near(short[2][0], 20));
}

part("corners, curves and straight sides");
{
  const r = rect(20, 20), n = nodesOf(r, true), round = setSmooth(r, true, n, n, [0, 1, 2, 3], true);
  const box = bboxOf([round.line]);
  check("a square with all corners made smooth is a round shape through those corners", sharpest(round.line) < 10 && round.line.some((q) => near(q[0], -10) && near(q[1], -10)) && ringArea(round.line) > 480 && ringArea(round.line) < 640, `${sharpest(round.line).toFixed(1)} ${ringArea(round.line).toFixed(0)} ${box.map((v) => v.toFixed(1))}`);
  const one = setSmooth(r, true, n, n, [1], true);
  check("one corner made smooth leaves the others sharp", [[-10, -10], [10, 10], [-10, 10]].every(([x, y]) => one.line.some((q) => near(q[0], x) && near(q[1], y))) && nodesOf(one.line, true).filter((m) => m.smooth && m.hand).length === 1);
  const again = setSmooth(round.line, true, nodesOf(round.line, true), shownNodes(round.line, true, nodesOf(round.line, true), 5), nodesOf(round.line, true).filter((m) => m.hand).map((m) => m.i), false);
  check("made corners again it is the square again", off(again.line, r) < 0.05 && near(ringArea(again.line), 400, 0.5), `${off(again.line, r).toFixed(3)} ${ringArea(again.line).toFixed(1)}`);
  const c = circle(10), nc = nodesOf(c, true), sh = shownNodes(c, true, nc, 3), [p, q] = [at(c, sh, 10, 0), at(c, sh, 0, 10)];
  const cut = straighten(c, true, nc, sh, [p.i, q.i]);
  check("a quarter of a circle made straight", near(ringArea(cut.line), ringArea(c) - (Math.PI * 25 - 50), 0.6) && cut.line.length < c.length - 14, `${ringArea(cut.line).toFixed(1)}`);
  check("and the line turns at both ends of the straight side", nodesOf(cut.line, true).filter((m) => !m.smooth).length === 2);
  const s = traced(star(15)), ns = nodesOf(s, true), ss = shownNodes(s, true, ns, 5), tips = ss.filter((m) => Math.hypot(s[m.i][0], s[m.i][1]) > 12), two = straighten(s, true, ns, ss, [tips[0].i, tips[1].i]);
  check("two tips of a star joined by a straight side: the notch between them is filled", ringArea(two.line) > ringArea(s) + 20 && shownNodes(two.line, true, nodesOf(two.line, true), 5).length === 9, `${ringArea(s).toFixed(0)} ${ringArea(two.line).toFixed(0)}`);
  check("the whole outline chosen: every side straight", (() => { const w = straighten(s, true, ns, ss, ss.map((m) => m.i)); return w.line.length === 10; })());
  check("a point of a line's end cannot be made smooth", setSmooth([[0, 0], [10, 0]], false, nodesOf([[0, 0], [10, 0]], false), nodesOf([[0, 0], [10, 0]], false), [0], true).line.length === 2);
}

part("taking bumps out");
{
  const rough = traced(circle(12, 300), 0.3, 0.15), n = nodesOf(rough, true), s = smoothLine(rough, true, n, 2);
  check("a ragged circle becomes round and keeps its size", !!s && sharpest(s) < 25 && Math.abs(ringArea(s) / (Math.PI * 144) - 1) < 0.015, s && `${sharpest(s).toFixed(1)} ${(ringArea(s) / (Math.PI * 144)).toFixed(3)}`);
  const st = traced(star(15), 0.3, 0.1), ns = nodesOf(st, true), sm = smoothLine(st, true, ns, 2), kept = nodesOf(sm, true).filter((m) => m.hand);
  check("a ragged star keeps its corners exactly and its sides are straight again", kept.length === 10 && kept.every((m) => st.includes(sm[m.i])) && off(sm, star(15)) < 0.2, `${kept.length} ${off(sm, star(15)).toFixed(2)}`);
  const small = circle(1, 40), d = smoothLine(small, true, nodesOf(small, true), 0.8);
  check("a dot of 2 mm is not eaten by it", ringArea(d) > ringArea(small) * 0.93, (ringArea(d) / ringArea(small)).toFixed(3));
  const line = traced([[0, 0], [20, 0]], 0.3, 0.15, false), l = smoothLine(line, false, nodesOf(line, false), 2);
  check("a shaky open line becomes calmer and keeps its ends", l[0] === line[0] && l[l.length - 1] === line[line.length - 1] && Math.max(...l.filter((q) => q[0] > 2 && q[0] < 18).map((q) => Math.abs(q[1]))) < 0.09, Math.max(...l.filter((q) => q[0] > 2 && q[0] < 18).map((q) => Math.abs(q[1]))).toFixed(3));
}

part("anything a file may hold");
{
  const odd = [[[0, 0]], [[0, 0], [0, 0]], [[0, 0], [1, 0]], [[0, 0], [0, 0], [0, 0]], [[0, 0], [5, 0], [5, 0], [5, 5], [0, 5], [0, 0]], circle(0.05, 6)];
  let broke = "";
  for (const line of odd) for (const closed of [true, false]) for (const k of [0.5, 5, 60]) {
    try {
      const n = nodesOf(line.slice(), closed), l = line.slice();
      setNodes(l, n);
      const s = shownNodes(l, closed, n, k);
      if (!s.length) broke = "no points shown";
      const m = moveNodes(l, closed, n, s, new Map([[s[0].i, [1, 1]]]));
      if (m.line.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) broke = "not a number";
      removeNodes(l, closed, n, s, [s[0].i]);
      setSmooth(l, closed, n, s, s.map((q) => q.i), true);
      setSmooth(l, closed, n, s, s.map((q) => q.i), false);
      straighten(l, closed, n, s, s.map((q) => q.i));
      smoothLine(l, closed, n, 1);
      if (l.length > 1) addNode(l, closed, n, 0, 0.5, true);
    } catch (e) { broke = `${line.length} ${closed} ${k}: ${e.stack.split("\n").slice(0, 3).join(" ")}`; }
  }
  check("lines of one point, of the same point twice, and dots do not break it", !broke, broke);
}

part("putting changed lines back into an object");
{
  // a ring with an island in its hole, and a shape beside it
  const out = circle(20), hole = circle(12), island = circle(5), dot = circle(1.5), beside = circle(4, 40, 40), o = { ...makeObject({ rings: [out, hole, island, dot, beside] }), rings: [out, hole, island, dot, beside], kind: "text", text: { value: "o" } };
  const has = (r, ...l) => !!r && r.rings.length === l.length && l.every((q) => r.rings.includes(q)), moved = circle(21);
  check("a changed line takes the old one's place, the others stay the same arrays", has(swapLines(o, new Map([[out, moved]])), moved, hole, island, dot, beside));
  check("words become a shape when a letter changes", swapLines(o, new Map([[out, moved]])).kind === "shape" && !swapLines(o, new Map([[out, moved]])).text);
  check("an outer edge that goes takes its hole along, not what lies in the hole", has(swapLines(o, new Map([[out, null]])), island, dot, beside), String(swapLines(o, new Map([[out, null]]))?.rings.length));
  check("a hole that goes takes what lay in it along", has(swapLines(o, new Map([[hole, null]])), out, beside));
  check("nothing left: no object", swapLines({ ...o, rings: [out, hole] }, new Map([[out, null]])) === null);
  const a = [[0, 0], [5, 5]], b = [[9, 0], [9, 9]], g = { ...makeObject({ rings: [out], fill: { type: "turning", guides: [a, b] } }) }, gone = swapLines(g, new Map([[a, null]])), turned = swapLines(g, new Map([[b, [[8, 0], [9, 9]]]]));
  check("direction lines change and go without touching the shape", gone.fill.guides.length === 1 && gone.fill.guides[0] === b && gone.rings === g.rings && turned.fill.guides[1][0][0] === 8 && turned.kind === "shape");
}

part("what steers a fill");
{
  const shape = [rect(40, 20)], all = ["turning", "curved", "radial", "ripple", "contour", "wide"].map((id) => [id, steersFill(fillStitch(id), shape, null, { angle: 45 })]), at = Object.fromEntries(all);
  check("a turning satin has two direction lines, a curved one its curve, the others none", at.turning.lines.length === 2 && at.turning.lines.every((l) => l.length === 2) && at.curved.lines.length === 1 && at.curved.lines[0].length > 5 && !at.radial.lines.length && !at.contour.lines.length && !at.wide.lines.length);
  check("a sunburst and ripples have a centre, in the middle of the shape", ["radial", "ripple"].every((id) => at[id].centre && Math.hypot(...at[id].centre) < 0.5) && !at.turning.centre);
  check("a centre put by hand is the one that counts", steersFill(fillStitch("radial"), shape, null, { centre: [7, 3] }).centre.join() === "7,3");
}

console.log(failed ? `\n${failed} of ${total} checks FAILED` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
