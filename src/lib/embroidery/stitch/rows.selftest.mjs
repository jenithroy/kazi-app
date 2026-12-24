/**
 * Checks of how rows are laid by the rules new designs are sewn by (`sewing` 2 in engine.js): density as the trade counts it (density.js), rows that turn round in one needle hole, and a
 * shape with holes and notches sewn without a cut, every run inside the shape and under rows sewn later (sections.js). Run: node src/lib/embroidery/stitch/rows.selftest.mjs
 */
import { bboxOf, distanceToRings, pointInRings } from "../geometry/poly.js";
import { closer, stepOf } from "./density.js";
import { generate } from "./engine.js";
import { FABRICS, fabricValues } from "./presets.js";
import { Inside, planPieces } from "./sections.js";
import { coverageOf } from "./quality.js";
import { FILL_STITCHES } from "./types/index.js";
import { checkStitches } from "./checks.js";
import { readingOrder } from "./reading.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const near = (name, got, want, by) => check(name, Math.abs(got - want) <= by, `${got.toFixed(3)}, not ${want}`);

const T = 2 * Math.PI, dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const circle = (x, y, r, n = 60) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * T), y + r * Math.sin((i / n) * T)]);
const star = (n, R, r) => Array.from({ length: n * 2 }, (_, i) => { const a = (i * Math.PI) / n, q = i % 2 ? r : R; return [q * Math.cos(a), q * Math.sin(a)]; });
const comb = (n) => { const p = [[0, 0]]; for (let i = 0; i < n; i++) { const x = i * 10; p.push([x, 30], [x + 5, 30], [x + 5, 6], i < n - 1 ? [x + 10, 6] : [x + 5, 0]); } return p; };
const SHAPES = {
  square: [rect(0, 0, 40, 40)],
  ring: [circle(0, 0, 22), circle(0, 0, 12)],
  holes: [rect(-28, -18, 28, 18), ...[-19, -6, 7, 20].flatMap((x) => [-9, 6].map((y) => circle(x, y, 4, 30)))],
  comb: [comb(5)],
  star: [star(9, 26, 11)],
  E: [[[0, 0], [30, 0], [30, 8], [9, 8], [9, 16], [24, 16], [24, 24], [9, 24], [9, 32], [30, 32], [30, 40], [0, 40]]],
};
const object = (rings, fill = {}, more = {}) => ({ id: "a", name: "a", kind: "shape", visible: true, rings, transform: { x: 0, y: 0, sx: 1, sy: 1, rot: 0 }, fill: { type: "tatami", color: "#1d3b8a", ...fill }, ...more });
const sew = (rings, fill, settings = { sewing: 2 }, more) => generate({ objects: [object(rings, fill, more)], ...(settings.fabric ? { fabric: settings.fabric } : {}), settings });
const cutsOf = (g) => g.pattern.stitches.filter((s) => s[2] === 2).length;
const stitchesOf = (g) => { const out = []; let p = null; for (const [x, y, c] of g.pattern.stitches) { const q = [x / 10, y / 10]; if (c === 0 && p) out.push([p, q]); if (c <= 1) p = q; } return out; };
const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1], mean = (list) => list.reduce((s, v) => s + v, 0) / list.length; // (a file holds tenths of a millimetre: distances are averaged)

/** How far apart the rows of a fill at angle 0 lie, the usual stitch in them, and how the thread gets from one to the next. */
function measure(g, box) {
  const st = stitchesOf(g), rows = [], inRow = [];
  let turned = 0, stepped = 0, y = null, last = null;
  for (const [p, q] of st) {
    const flat = Math.abs(q[1] - p[1]) < 0.06, l = dist(p, q);
    if (flat && l > 1.5) { inRow.push(l); if (y !== null && Math.abs(q[1] - y) > 0.05 && Math.abs(q[1] - y) < 1.2) rows.push(Math.abs(q[1] - y)); y = q[1]; }
    if (box && (p[0] < box[0] + 0.3 || p[0] > box[2] - 0.3)) { if (l < 1.2 && !flat && Math.abs(q[0] - p[0]) < 0.3) stepped++; else if (last && l > 0.8) turned++; }
    last = q;
  }
  return { step: mean(rows), len: middle(inRow), turned, stepped, shortest: Math.min(...st.slice(5, -5).map(([p, q]) => dist(p, q))) }; // (without the ties at both ends)
}
const satinStep = (w, settings, own) => {
  const g = sew([rect(0, 0, 40, w)], { type: "satin", ...(own ? { satin: own } : {}) }, settings), st = stitchesOf(g).filter(([p, q]) => dist(p, q) > w * 0.7 && Math.abs(q[1] - p[1]) > w * 0.7 && p[0] > 6 && p[0] < 34);
  return mean(st.map(([p, q]) => Math.abs(q[0] - p[0])));
};

part("density");
check("half of what is asked is the step", stepOf(0.4) === 0.2 && stepOf(0.4, 200) === 0.1 && stepOf(0.4, 50) === 0.4);
check("no density puts rows on top of each other", stepOf(0.05) === 0.08 && stepOf(0.2, 400) === 0.08);
check("long satin lies closer, short satin further apart", closer(0.5) === 1.1 && closer(1.8) === 1 && closer(5) < 0.85 && closer(9) === 0.8);
const box = [0, 0, 40, 40], wide = [rect(0, 0, 40, 40)], flat = { angle: 0, underlay: "none" };
{
  const m = measure(sew(wide, flat), box);
  near("a fill on woven cloth: a row every 0.20 mm", m.step, 0.2, 0.015);
  near("its stitch is 4 mm", m.len, 4, 0.15);
  check("no stitch under 0.5 mm in it", m.shortest > 0.5, m.shortest.toFixed(2));
  check("the thread turns round in one needle hole", m.stepped < m.turned * 0.05, `${m.stepped} steps, ${m.turned} turns`);
}
for (const [percent, step] of [[50, 0.4], [80, 0.25], [150, 0.133]]) near(`${percent}% of the stitches: a row every ${step} mm`, measure(sew(wide, flat, { sewing: 2, density: percent }), box).step, step, 0.02);
near("a density set by hand counts the same way", measure(sew(wide, { ...flat, spacing: 0.6 }), box).step, 0.3, 0.02);
for (const id of Object.keys(FABRICS)) near(`${id}: as close as its table says`, measure(sew(wide, flat, { sewing: 2, fabric: id }), box).step, fabricValues(id).fill.spacing / 2, 0.02);
near("without the number: the rows of before, 0.40 mm apart", measure(sew(wide, flat, {}), box).step, 0.4, 0.02);
for (const id of ["woven", "knit", "cap", "towel", "leather"]) near(`${id} without the number: as before`, measure(sew(wide, flat, { fabric: id }), box).step, FABRICS[id].before.fill.spacing, 0.02);
for (const [w, step] of [[1.2, 0.21], [2.5, 0.196], [4.4, 0.166], [6, 0.16]]) near(`satin ${w} mm wide: a stitch every ${step} mm`, satinStep(w, { sewing: 2 }), step, 0.03);
near("satin with a density set by hand", satinStep(2.5, { sewing: 2 }, { spacing: 0.6 }), 0.3, 0.04);

part("no cut inside a shape");
/** The stitches of a fill that go against its rows, and how much of each no row sewn later lies on. */
function runsOf(g, angle, rings) {
  const st = stitchesOf(g), b = bboxOf(rings), W = Math.ceil((b[2] - b[0] + 4) / 0.1), H = Math.ceil((b[3] - b[1] + 4) / 0.1), last = new Int32Array(W * H).fill(-1), c = Math.cos((angle * Math.PI) / 180), s = Math.sin((angle * Math.PI) / 180);
  const cells = (p, q, fn) => { const n = Math.max(1, Math.ceil(dist(p, q) / 0.1)); for (let i = 0; i <= n; i++) fn(Math.round((p[0] + ((q[0] - p[0]) * i) / n - b[0] + 2) * 10), Math.round((p[1] + ((q[1] - p[1]) * i) / n - b[1] + 2) * 10), 1 / (n + 1)); };
  const rows = st.map(([p, q]) => Math.abs((q[0] - p[0]) * c + (q[1] - p[1]) * s) > 0.96 * dist(p, q)); // (the first stitch of a row leans: its needle hole at the edge belongs to the row before)
  st.forEach(([p, q], i) => { if (rows[i]) cells(p, q, (x, y) => { for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) last[(y + v) * W + x + u] = i; }); });
  let open = 0, out = 0;
  st.forEach(([p, q], i) => {
    const l = dist(p, q);
    if (l > 0.8) { let o = 0; for (let k = 1; k < 10; k++) { const x = p[0] + ((q[0] - p[0]) * k) / 10, y = p[1] + ((q[1] - p[1]) * k) / 10; if (!pointInRings(x, y, rings) && distanceToRings(x, y, rings) > 0.3) o += l / 9; } if (o > 0.3) out += o; }
    if (rows[i] || l < 1.2) return;
    let share = 0;
    cells(p, q, (x, y, f) => { if (last[y * W + x] < i) share += f; });
    if (share > 0.5) open += l;
  });
  return { open, out };
}
for (const [name, rings] of Object.entries(SHAPES)) for (const angle of [0, 90, 30]) {
  const g = sew(rings, { angle }), r = runsOf(g, angle, rings), paths = [stitchesOf(g).flatMap(([p, q], i) => (i ? [q] : [p, q]))];
  check(`${name} at ${angle}°: one piece of thread`, cutsOf(g) === 0, `${cutsOf(g)} cuts`);
  check(`${name} at ${angle}°: nothing outside, no long run on top`, r.out === 0 && r.open < 16, `outside ${r.out.toFixed(1)}, on top ${r.open.toFixed(1)} mm`);
  check(`${name} at ${angle}°: covered`, coverageOf(paths, rings, { threadMm: 0.42 }).covered > 0.97);
}
for (const type of FILL_STITCHES.filter((t) => (t.solid || ["raised", "feathered"].includes(t.id)) && t.id !== "blend").map((t) => t.id)) for (const name of ["holes", "star"]) check(`${type}, ${name}: at most 2 cuts`, cutsOf(sew(SHAPES[name], { type, angle: 30 })) <= 2, cutsOf(sew(SHAPES[name], { type, angle: 30 })));
{
  const before = cutsOf(sew(SHAPES.holes, { angle: 0 }, {})), again = sew(SHAPES.holes, { angle: 30 });
  check("without the number: cut as before", before > 5, before);
  check("the same shape gives the same stitches", JSON.stringify(again.pattern.stitches) === JSON.stringify(sew(SHAPES.holes, { angle: 30 }).pattern.stitches));
}

part("the plan by itself");
{
  // rows of a shape as pieces: every one is sewn once, whatever is missing between them
  const rowsOf = (rings, step) => { const b = bboxOf(rings), out = []; for (let y = b[1] + step / 2, k = 0; y < b[3]; y += step, k++) { const xs = []; for (const r of rings) r.forEach((p, i) => { const q = r[(i + 1) % r.length]; if ((p[1] <= y) !== (q[1] <= y)) xs.push(p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1])); }); xs.sort((a, c) => a - c); const row = []; for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 0.4) row.push({ k, y, a: xs[i], b: xs[i + 1] }); out.push(row); } return out; };
  const o = { lo: (p) => p.a, hi: (p) => p.b, at: (p, u) => [u, p.y], beside: (p, q) => Math.min(p.b, q.b) - Math.max(p.a, q.a) > 0.1 };
  for (const [name, rings] of Object.entries(SHAPES)) {
    const rows = rowsOf(rings, 0.4), all = rows.flat(), plan = planPieces(rows, { ...o, start: [-40, -40], goal: [40, 40] });
    check(`${name}: every row once, one jump to begin with`, plan.length === all.length && new Set(plan.map((s) => s.p)).size === all.length && plan.filter((s) => !s.way).length === 1);
  }
  const rows = rowsOf(SHAPES.holes, 0.4);
  rows.forEach((r, k) => r.forEach((p) => { if (k % 5 === 2) p.ghost = true; }));
  const plan = planPieces(rows, o);
  check("rows left out are passed over", plan.every((s) => !s.p.ghost) && plan.filter((s) => !s.way).length === 1);
  check("too many sections: another way", planPieces(rowsOf(SHAPES.holes, 0.4), { ...o, most: 3 }) === null);
  check("nothing to sew", planPieces([[], []], o).length === 0);

  const inside = new Inside(SHAPES.holes), way = inside.way([-26, -9], [26, -9]), line = way && [[-26, -9], ...way, [26, -9]];
  check("a way round the holes", !!line && line.every((p, i) => !i || (dist(p, line[i - 1]) < 3 && [0.25, 0.5, 0.75].every((t) => pointInRings(p[0] + (line[i - 1][0] - p[0]) * t, p[1] + (line[i - 1][1] - p[1]) * t, SHAPES.holes)))));
  check("none when it would be too long, or one end is outside", inside.way([-26, -9], [26, -9], 20) === null && inside.way([-26, -9], [60, 0]) === null);
  const two = new Inside([rect(0, 0, 10, 10), rect(20, 0, 30, 10)]);
  check("none between two pieces of cloth", two.way([5, 5], [25, 5]) === null);
}

part("letters in order");
{
  // two lines of bars: seven and five, the second line below the first
  const bar = (x, y) => [[x, y], [x + 3, y], [x + 3, y + 12], [x, y + 12]], word = [...[0, 6, 12, 18, 24, 30, 36].map((x) => bar(x, 0)), ...[6, 12, 18, 24, 30].map((x) => bar(x, 20))];
  const pieces = (list) => list.map((outer) => ({ is: { outer, holes: [] } })), order = (how, list = word, mixed = list.slice().reverse()) => readingOrder(pieces(mixed), list, how).map((p) => list.indexOf(p.is.outer)).join(" ");
  check("as they are read", order("read") === "0 1 2 3 4 5 6 7 8 9 10 11", order("read"));
  check("the other way round", order("back") === "11 10 9 8 7 6 5 4 3 2 1 0", order("back"));
  check("from the middle, the lowest line first", order("middle") === "9 10 11 8 7 3 4 5 6 2 1 0", order("middle"));
  const round = Array.from({ length: 9 }, (_, i) => { const a = (i / 9) * T, x = 20 * Math.cos(a), y = 20 * Math.sin(a); return bar(x, y); });
  check("round a circle too", order("read", round) === "0 1 2 3 4 5 6 7 8" && order("middle", round) === "4 5 6 7 8 3 2 1 0", order("middle", round));
  check("no wish, no change", readingOrder(pieces(word), word, "").length === 12 && readingOrder(pieces(word), word, "").every((p, i) => p.is.outer === word[i]));
  // in a design: where each letter is begun
  const starts = (read) => { const g = generate({ objects: [object(word, { type: "satin" }, { kind: "text", ...(read ? { read } : {}) })], settings: { sewing: 2 } }), seen = []; for (const [x, y, c] of g.pattern.stitches) if (c === 0) { const i = word.findIndex((r) => x / 10 > r[0][0] - 0.6 && x / 10 < r[1][0] + 0.6 && y / 10 > r[0][1] - 0.6 && y / 10 < r[2][1] + 0.6); if (i >= 0 && !seen.includes(i)) seen.push(i); } return seen.join(" "); };
  check("the engine sews them so", starts("read") === "0 1 2 3 4 5 6 7 8 9 10 11" && starts("middle") === "9 10 11 8 7 3 4 5 6 2 1 0", starts("middle"));
}

part("the shortest stitch");
{
  const wavy = [Array.from({ length: 400 }, (_, i) => { const a = (i / 400) * T, r = 14 + 0.5 * Math.sin(24 * a); return [r * Math.cos(a), r * Math.sin(a)]; })];
  const line = (settings) => generate({ objects: [object(wavy, { type: "none" }, { stroke: { type: "run", color: "#000000", len: 0.8 } })], settings: { sewing: 2, ...settings } });
  const usual = line({}), long = line({ shortest: 1.2 }), under = (g, mm) => checkStitches(Float64Array.from(g.pattern.stitches.flat()), { shortMm: mm }).tooShort;
  check("stitches under it are gone, but for ties", under(usual, 1.1) > 50 && under(long, 1.1) <= 8, `${under(usual, 1.1)} before, ${under(long, 1.1)} after`);
  const off = Math.max(...stitchesOf(long).map(([, q]) => distanceToRings(q[0], q[1], wavy)));
  check("the line stays where it is", off < 0.35, off.toFixed(2));
  check("no stitch gets too long", Math.max(...stitchesOf(sew(SHAPES.square, { type: "wide", params: { wide: { longest: 12 } } }, { sewing: 2, shortest: 1.5 })).map(([p, q]) => dist(p, q))) <= 12.15);
  check("a wrong value does nothing", JSON.stringify(line({ shortest: "x" }).pattern.stitches) === JSON.stringify(usual.pattern.stitches));
}

console.log(failed ? `\n${failed} FAILED, ${total - failed} passed` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
