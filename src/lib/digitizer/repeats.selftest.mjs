/**
 * Checks of the copies (repeats.js), the frames and ornaments (frames.js) and the monograms (lettering.js). Run: node src/lib/digitizer/repeats.selftest.mjs
 */
import { bboxOf, islandsOf, pointInRings, ringArea } from "../embroidery/geometry/poly.js";
import { intersectRings } from "../embroidery/geometry/clip.js";
import { settingsFor } from "../embroidery/stitch/types/index.js";
import { MOTIFS } from "../embroidery/stitch/types/art/motifs.js";
import { run } from "./engineCore.js";
import { canFill, FRAMES, frameShapes, ornamentShapes, PLACES } from "./frames.js";
import { layText, TEXT_SHAPES } from "./lettering.js";
import { engineDesign, makeObject, newDesign, objectBox, worldRings } from "./model.js";
import { howMany, mirrored, pathOf, REPEATS, repeat, repeatSettings, sewnBox, turned } from "./repeats.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;
const disc = (x, y, r, n = 96) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * 2 * Math.PI), y + r * Math.sin((i / n) * 2 * Math.PI)]);
const flagShape = (x, y) => [[x, y], [x + 12, y + 3], [x + 4, y + 7], [x + 4, y + 16], [x, y + 16]]; // (no two sides alike, so a mirror image cannot be mistaken)
const obj = (rings, more = {}) => ({ ...makeObject({ name: "A", rings, fill: { type: "tatami", color: "#b3282d", angle: 30 } }), ...more });
const sew = (objects) => run("generate", { design: engineDesign(newDesign({ hoop: { w: 300, h: 300 }, objects })), options: {} }).result;
const midOf = (o) => { const b = objectBox(o); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
/** The largest distance from a point of one shape to the same point of the other after `move`. */
const apart = (a, b, move = (p) => p) => { let m = 0; worldRings(a).forEach((r, i) => r.forEach((p, k) => { const q = worldRings(b)[i][k], t = move(p); m = Math.max(m, Math.hypot(t[0] - q[0], t[1] - q[1])); })); return m; };
const crossed = (a) => ((a % 180) + 180) % 180;

part("turned and mirrored, with the rows");
{
  const a = obj([flagShape(10, 5)]), t = turned(a, 40, 0, 0), m = mirrored(a, -3);
  check("turned about a point of the hoop", apart(a, t, ([x, y]) => { const c = Math.cos(0.6981317), s = Math.sin(0.6981317); return [x * c - y * s, x * s + y * c]; }) < 1e-6 && t.fill.angle === 70, t.fill.angle);
  check("mirrored about an upright line", apart(a, m, ([x, y]) => [-6 - x, y]) < 1e-9 && m.fill.angle === 150, m.fill.angle);
  check("mirrored twice is as it was", apart(a, mirrored(m, -3)) < 1e-9 && mirrored(m, -3).fill.angle === 30);
  const rowsOf = (o) => { const s = sew([o]).flat, bins = new Map(); let p = null; for (let i = 0; i < s.length; i += 3) { if (s[i + 2]) { p = null; continue; } if (p) { const l = Math.hypot(s[i] - p[0], s[i + 1] - p[1]); if (l > 18) { const k = Math.round(crossed((Math.atan2(s[i + 1] - p[1], s[i] - p[0]) * 180) / Math.PI) / 4); bins.set(k, (bins.get(k) || 0) + l); } } p = [s[i], s[i + 1]]; } return [...bins].sort((x, y) => y[1] - x[1])[0][0] * 4; };
  const big = obj([disc(0, 0, 15)]);
  check("the sewn rows really lie that way", near(rowsOf(big), 30, 4) && near(rowsOf(turned(big, 40, 0, 0)), 70, 4) && near(rowsOf(mirrored(big, 0)), 150, 4), [rowsOf(big), rowsOf(turned(big, 40, 0, 0)), rowsOf(mirrored(big, 0))].join(" "));
  const net = obj([disc(0, 0, 10)], { fill: { type: "net", color: "#111111", angle: 45, params: { net: { gap: 5, turn: 20 } } } });
  check("a net's own turn goes with it", turned(net, 175, 0, 0).fill.params.net.turn === -165 && mirrored(net, 0).fill.params.net.turn === -20 && turned(net, 10, 0, 0).fill.params.net.gap === 5);
  const bent = obj([disc(0, 0, 10)], { fill: { type: "curved", color: "#111111", angle: 10, params: { curved: { bend: 40 } } } });
  check("rows that bend, bend the other way in the mirror", mirrored(bent, 0).fill.params.curved.bend === -40 && turned(bent, 30, 0, 0).fill.params.curved.bend === undefined || turned(bent, 30, 0, 0).fill.params.curved.bend === 40);
  const blanket = { ...obj([[[0, 0], [30, 0]]]), open: true, fill: { type: "none" }, stroke: { type: "blanket", color: "#111111", params: {} } }, below = (o) => { const f = sew([o]).flat; let lo = 0, hi = 0; for (let i = 0; i < f.length; i += 3) if (!f[i + 2]) { lo = Math.min(lo, f[i + 1]); hi = Math.max(hi, f[i + 1]); } return hi + lo; };
  check("the teeth of a blanket stitch stay on the same side of the picture", Math.sign(below(blanket)) === Math.sign(below(mirrored(blanket, 0))) && below(blanket) !== 0, `${below(blanket)} ${below(mirrored(blanket, 0))}`);
  const leaf = obj([[[0, 0], [5, -1.5], [10, 0], [5, 1.5]]], { fill: { type: "auto", color: "#1f6a3a", angle: 45 } });
  check("a small leaf is left to the engine, which lays rows across it", turned(leaf, 70, 0, 0).fill.angle === 45);
}

part("mirror");
{
  const a = obj([flagShape(10, 5)]), o = (x) => repeatSettings("mirror", x), one = repeat("mirror", [a], o({ gap: 6 }));
  check("to the right, so far away", one.copies.length === 1 && near(objectBox(one.copies[0])[0], 22 + 6) && apart(a, one.copies[0], ([x, y]) => [50 - x, y]) < 1e-9 && one.first[0] === a);
  const left = repeat("mirror", [a], o({ side: "before", gap: -2 })).copies[0], under = repeat("mirror", [a], o({ way: "down", gap: 4 })).copies[0], four = repeat("mirror", [a], o({ way: "both", about: "hoop" })).copies;
  check("to the left, over the edge", near(objectBox(left)[2], 12), objectBox(left)[2]);
  check("downwards, not turned round", near(objectBox(under)[1], 25) && apart(a, under, ([x, y]) => [x, 46 - y]) < 1e-9);
  check("four about the middle of the hoop", four.length === 3 && [[-1, 1], [1, -1], [-1, -1]].every(([x, y]) => four.some((c) => apart(a, c, (p) => [x * p[0], y * p[1]]) < 1e-9)));
  const half = obj([[[0, -10], [12, -10], [12, 10], [0, 10], [3, 0]]]), j = repeat("mirror", [half], o({ about: "edge", side: "before", gap: -0.02, join: true }));
  check("joined with its mirror image into one shape", j.copies.length === 0 && j.first.length === 1 && j.first[0].id === half.id && islandsOf(worldRings(j.first[0])).length === 1 && near(objectBox(j.first[0])[0], -11.98) && near(objectBox(j.first[0])[2], 12), JSON.stringify(objectBox(j.first[0])));
  const no = repeat("mirror", [half], o({ gap: 5, join: true }));
  check("where they do not touch they stay two", no.copies.length === 1 && no.first[0] === half);
  const line = { ...obj([[[0, 0], [10, 5], [12, 15]]]), open: true, fill: { type: "none" }, stroke: { type: "satin", color: "#111111", width: 2 } }, l2 = repeat("mirror", [line], repeatSettings("mirror", { about: "hoop", join: true }));
  check("two lines whose ends meet become one", l2.first[0].rings.length === 1 && l2.copies.length === 0 && l2.first[0].open);
}

part("rows, a ring, along a line");
{
  const a = obj([flagShape(-40, -40)]), b = obj([disc(-34, -20, 3)], { name: "B" }), g = repeat("grid", [a, b], repeatSettings("grid", { cols: 4, rows: 3, gapX: 2, gapY: 3 }));
  check("a grid of two shapes at a time", g.copies.length === 22 && new Set(g.copies.map((c) => c.id)).size === 22 && g.first[0] === a);
  const all = sewnBox([a, b, ...g.copies]), cell = sewnBox([a, b]);
  check("as big as it should be", near(all[2] - all[0], 4 * (cell[2] - cell[0]) + 6) && near(all[3] - all[1], 3 * (cell[3] - cell[1]) + 6), all.map((v) => v.toFixed(1)).join());
  const s = repeat("grid", [a], repeatSettings("grid", { cols: 2, rows: 2, gapX: 0, gapY: 0, shift: true })).copies;
  check("every other row half a step aside", near(objectBox(s[1])[0], -34) && near(objectBox(s[0])[0], -28), s.map((c) => objectBox(c)[0]).join());
  const leaf = obj([flagShape(-6, -60)]), r = repeat("ring", [leaf], repeatSettings("ring", { count: 6, radius: 40 })), C = [midOf(leaf)[0], midOf(leaf)[1] + 40];
  check("a ring: all as far from the middle, evenly", r.copies.length === 5 && r.copies.every((c) => near(Math.hypot(midOf(c)[0] - C[0], midOf(c)[1] - C[1]), 40, 1.5)) && near(r.copies[2].transform.rot - leaf.transform.rot, 180) && r.copies[0].fill.angle === 90, r.copies.map((c) => c.fill.angle).join());
  const arc = repeat("ring", [leaf], repeatSettings("ring", { count: 5, radius: 40, sweep: 120 })).copies;
  check("part of a ring ends where it should", near(arc[3].transform.rot, 120));
  const still = repeat("ring", [leaf], repeatSettings("ring", { count: 4, radius: 30, turn: false })).copies;
  check("or none of them turned", still.every((c) => c.transform.rot === 0 && c.fill.angle === 30) && near(midOf(still[1])[1] - midOf(leaf)[1], 60));
  const kal = repeat("ring", [obj([flagShape(30, 20)])], repeatSettings("ring", { count: 6, middle: "hoop", flip: true })), src = obj([flagShape(30, 20)]), phi = Math.atan2(midOf(src)[0], -midOf(src)[1]);
  check("every other one mirrored: about the line to the middle", (() => { const q = kal.copies[0], a2 = Math.PI / 3; return apart(src, q, ([x, y]) => { const c = Math.cos(2 * phi), n = Math.sin(2 * phi), mx = -x * c - y * n, my = -x * n + y * c; return [mx * Math.cos(a2) - my * Math.sin(a2), mx * Math.sin(a2) + my * Math.cos(a2)]; }) < 1e-6; })());
  const line = { ...obj([[[-60, 30], [0, 30], [0, 90]]]), open: true }, path = pathOf([leaf, line]);
  check("the open line is the one they are set along", path && path.obj === line && !path.closed && near(path.length, 120));
  const al = repeat("along", [leaf], repeatSettings("along", { count: 5 }), path);
  check("from its start to its end, turned with it", al.copies.length === 4 && near(midOf(al.first[0])[0], -60, 0.05) && near(midOf(al.first[0])[1], 30, 0.05) && al.first[0].id === leaf.id && al.copies[3].fill.angle === crossed(120) && near(al.copies[3].transform.rot, 90), al.copies.map((c) => c.transform.rot.toFixed(0)).join());
  const st = repeatSettings("along", { by: "step", step: 25, beside: 10, turn: false, ends: 5 }), al2 = repeat("along", [leaf], st, path);
  check("so far apart, beside it, and free at the ends", howMany("along", st, path) === 5 && al2.copies.length === 4 && near(midOf(al2.first[0])[0], -50, 0.05) && near(midOf(al2.first[0])[1], 20, 0.05) && al2.copies.every((c) => c.transform.rot === 0), JSON.stringify(midOf(al2.first[0])));
  const round = pathOf([leaf, obj([disc(0, 0, 50)])]), al3 = repeat("along", [leaf], repeatSettings("along", { count: 12 }), round);
  check("round the outline of the biggest shape", round.closed && al3.copies.length === 11 && [al3.first[0], ...al3.copies].every((c) => near(Math.hypot(...midOf(c)), 50, 2)));
  check("copies do not follow the picture", repeat("grid", [{ ...a, source: "image" }], repeatSettings("grid", {})).copies.every((c) => c.source === undefined));
  for (const kind of Object.keys(REPEATS)) for (const wild of [{}, null, { count: 1e9, cols: NaN, rows: -4, gapX: "x", radius: Infinity, sweep: -5, step: 0 }]) {
    const o = repeatSettings(kind, wild), n = howMany(kind, o, path), res = repeat(kind, [leaf], o, path);
    check(`${kind}: ${wild ? Object.keys(wild).length ? "wild settings" : "the usual settings" : "no settings"} give so many as said`, res.copies.length === n - 1 && n >= 1 && n <= 1600 && res.copies.every((c) => Number.isFinite(c.transform.x + c.transform.y + c.transform.rot)), `${res.copies.length} ${n}`);
  }
  check("copies are sewn like the first", (() => { const f = sew([a]).flat.length, m = sew([a, ...repeat("grid", [a], repeatSettings("grid", { cols: 3, rows: 1 })).copies]).flat.length; return m > f * 2.9 && m < f * 3.2; })()); // (the run to where the next one begins is part of each)
}

part("a copy that would lie on a shape that is there");
{
  const mid = makeObject({ name: "m", rings: [[[-10, -8], [10, -8], [10, 8], [-10, 8]]], fill: { type: "tatami", angle: 0, color: "#1d3b8a" } }), side = makeObject({ name: "s", rings: [[[20, -4], [30, -4], [30, 4], [20, 4]]], fill: { type: "tatami", angle: 0, color: "#1d3b8a" } }), corner = makeObject({ name: "c", rings: [[[-10, -8], [10, -8], [10, 8]]], fill: { type: "tatami", color: "#1d3b8a" } });
  const hoop = { about: "hoop", way: "across" }, boxes = (l) => l.map((o) => bboxOf(worldRings(o)).map((v) => Math.round(v)).join());
  check("mirrored about the middle: only what is not even on both sides", (() => { const c = repeat("mirror", [mid, side], repeatSettings("mirror", hoop)).copies; return c.length === 1 && boxes(c)[0] === "-30,-4,-20,4"; })());
  check("the same box, another shape: it is a copy", repeat("mirror", [corner], repeatSettings("mirror", hoop)).copies.length === 1);
  check("four ways, on the upright line: one copy below", (() => { const top = makeObject({ name: "t", rings: [[[-5, -30], [5, -30], [5, -20], [-5, -20]]], fill: { type: "tatami", color: "#1d3b8a" } }), c = repeat("mirror", [top], repeatSettings("mirror", { about: "hoop", way: "both" })).copies; return c.length === 1 && boxes(c)[0] === "-5,20,5,30"; })());
  check("a square turned about its own middle by quarters: no copy at all", (() => { const sq = makeObject({ name: "q", rings: [[[-6, -6], [6, -6], [6, 6], [-6, 6]]], fill: { type: "tatami", color: "#1d3b8a" } }); return repeat("ring", [sq], repeatSettings("ring", { middle: "hoop", count: 4 })).copies.length === 0 && repeat("ring", [sq], repeatSettings("ring", { middle: "hoop", count: 8 })).copies.length === 1; })());
  const t0 = Date.now(), many = repeat("grid", [mid], repeatSettings("grid", { cols: 37, rows: 40 })).copies.length;
  check("1,480 copies in under a second", many === 1479 && Date.now() - t0 < 1000, `${many} in ${Date.now() - t0} ms`);
}

part("frames");
{
  const words = [[[-30, -6], [30, -6], [30, 6], [-30, 6]]], round = [disc(5, 3, 20)];
  for (const f of FRAMES) for (const [name, rings] of [["words", words], ["a disc", round], ["nothing", []]]) {
    const o = { form: f.id, own: {}, margin: 3, count: 1, gap: 2 }, list = frameShapes(rings, o, { w: 100, h: 80 }), out = list.find((l) => !l.open), ok = list.length > 0 && list.every((l) => l.rings.length && l.rings.every((r) => r.length > 1 && r.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))));
    check(`${f.label} round ${name}: drawn`, ok);
    if (f.open || f.leaves || !rings.length) continue;
    const grown = rings[0].map(([x, y]) => [x, y]);
    check(`${f.label} round ${name}: one outline, with ${name} inside it`, out.rings.length === 1 && islandsOf(out.rings).length === 1 && grown.every((p) => pointInRings(p[0], p[1], out.rings)), out.rings.length);
    const far = (from, to) => Math.min(...from.map((p) => Math.min(...to.map((q, i) => { const a = to[(i + 1) % to.length], dx = a[0] - q[0], dy = a[1] - q[1], t = Math.max(0, Math.min(1, ((p[0] - q[0]) * dx + (p[1] - q[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - q[0] - t * dx, p[1] - q[1] - t * dy); }))));
    const d = Math.min(far(rings[0], out.rings[0]), far(out.rings[0], rings[0]));
    check(`${f.label} round ${name}: 3 mm free, and no more than it needs`, d > 2.7 && d < 3.8, d.toFixed(2));
    const g = sew([{ ...makeObject({ rings: out.rings, fill: { type: "none" }, stroke: { type: "satin", color: "#222222", width: 2, corner: "mitre" } }) }]);
    check(`${f.label} round ${name}: can be sewn`, g.flat.length > 600 && !g.warnings.length && g.checks.tooLong === 0 && g.checks.piledCount <= 4, JSON.stringify(g.checks).slice(0, 120));
  }
  const three = frameShapes(words, { form: "oval", own: {}, margin: 2, count: 3, gap: 4 });
  check("three lines, each further out", three.length === 3 && three.every((l, i) => !i || ringArea(l.rings[0]) > ringArea(three[i - 1].rings[0])) && three[1].name === "Oval 2");
  for (const f of FRAMES) for (const p of f.params) for (const v of [p.min, p.max]) { const l = frameShapes(round, { form: f.id, own: { [p.key]: v }, margin: 2, count: 1, gap: 2 }); check(`${f.label}, ${p.label.toLowerCase()} ${v}: drawn`, l.length > 0 && l.every((x) => x.rings.length && x.rings.flat().every((q) => Number.isFinite(q[0] + q[1])))); }
  const w = frameShapes(round, { form: "wreath", own: { count: 10 }, margin: 2, count: 1, gap: 2 }), leaves = w.find((l) => l.solid).rings;
  check("a wreath: twenty leaves that leave the middle free", leaves.length === 20 && !intersectRings(leaves, round).length, leaves.length);
}

part("ornaments");
{
  const box = [[[-20, -10], [20, -10], [20, 10], [-20, 10]]], all = PLACES.map((p) => p[0]).join(" "), list = ornamentShapes(box, { art: "heart", size: 8, places: all, distance: 3, face: "same" });
  check("nine places", list.length === 9 && near(bboxOf(list[1].rings)[3], -13, 0.8) && near(bboxOf(list[5].rings)[0], 23, 0.8), list.length);
  check("one in the middle of an empty hoop", (() => { const b = bboxOf(ornamentShapes([], { art: "star", size: 10, places: "m", distance: 3, face: "same" })[0].rings); return near(b[0], -b[2], 0.4) && near(b[3] - b[1], 10, 1.2); })());
  const tip = ornamentShapes(box, { art: "arrow", size: 10, places: "l r", distance: 2, face: "mirror" }).map((o) => { const xs = o.rings[0].map((p) => p[0]), m = (Math.min(...xs) + Math.max(...xs)) / 2; return Math.sign(o.rings[0][o.rings[0].length - 1][0] - m); });
  check("the right one a mirror image of the left", tip[0] === 1 && tip[1] === -1, tip.join());
  check("those that can be filled are closed outlines", ["heart", "star", "daisy", "drop", "square"].every(canFill) && MOTIFS.filter((m) => canFill(m.id)).every((m) => { const p = m.pts, a = p[0], b = p[p.length - 1]; return Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02 && islandsOf([p]).length === 1; }));
  check("those that are not: a ring sewn one and a half times, a line that crosses itself, a drawing of several lines", !["ring", "starline", "infinity", "fish", "wave"].some(canFill));
}

part("monograms");
{
  const L = (w) => ({ adv: w + 1, rings: [[[0, 0], [w, 0], [w, -10], [0, -10]]] }), lay = (shape, n, own = {}) => layText([{ parts: [L(8), L(6), L(9), L(4), L(7), L(5)].slice(0, n) }], { size: 40, shape, shapes: { [shape]: own }, align: "center" }).rings;
  for (const id of ["seal", "gem", "middle", "stack"]) for (const n of [1, 2, 3, 4]) {
    const r = lay(id, n), b = bboxOf(r);
    check(`${id} of ${n}: ${n} letters, as high as asked, none on another`, r.length === n && b[3] - b[1] > 40 * (id === "seal" || id === "gem" ? (n === 2 ? 0.9 : 0.96) : 0.999) && b[3] - b[1] < 40.1 && r.every((x, i) => r.every((y, k) => k <= i || !intersectRings([x], [y]).some((q) => ringArea(q) > 0.01))), `${r.length} ${(b[3] - b[1]).toFixed(2)}`);
  }
  check("round: within the circle, and close to it", lay("seal", 3).flat().every((p) => Math.hypot(...p) < 20.05) && lay("seal", 3).flat().filter((p) => Math.hypot(...p) > 19.6).length > 20);
  check("diamond: within the diamond", lay("gem", 3).flat().every(([x, y]) => Math.abs(y) <= 20 - 0.8 * Math.abs(x) + 0.05));
  const m = lay("middle", 3, { small: 50, stand: "foot" }).map((r) => bboxOf([r]));
  check("big middle: the others half as high, on the line", near(m[0][3] - m[0][1], 20) && near(m[1][3] - m[1][1], 40) && near(m[0][3], m[1][3]) && near(m[2][3], m[1][3]));
  check("more letters than a monogram has: the first five", lay("seal", 6).length === 5);
  check("no letters: nothing, and no error", layText([{ parts: [] }], { size: 40, shape: "seal" }).rings.length === 0 && TEXT_SHAPES.filter((s) => s.set).length === 4);
  check("settings hold for a wild value", settingsFor(TEXT_SHAPES.find((s) => s.id === "seal"), { gap: 1e9 }).gap === 15);
}

console.log(failed ? `\n${failed} of ${total} FAILED` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
