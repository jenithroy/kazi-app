/**
 * Checks of the shape tools (shapes.js): joining, cutting out, the knife, borders, a background. Run: node src/lib/digitizer/shapes.selftest.mjs
 */
import { bboxOf, islandsOf, pointInRings, ringArea } from "../embroidery/geometry/poly.js";
import { intersectRings, unionShapes } from "../embroidery/geometry/clip.js";
import { generate } from "../embroidery/stitch/engine.js";
import { coverageOf } from "../embroidery/stitch/quality.js";
import { engineDesign, makeObject, newDesign, objectBox, objectCorners, worldRings } from "./model.js";
import { area, backgroundShape, borderObject, borderShapes, commonShape, cutOut, cutWithKnife, divideShapes, joinShapes, knifeLine, recentre, removeHidden, roundRect, sewnShape, withShape } from "./shapes.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;
const box = (x, y, w, h) => [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]];
const disc = (x, y, r, n = 120) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * 2 * Math.PI), y + r * Math.sin((i / n) * 2 * Math.PI)]);
const obj = (rings, more = {}) => ({ ...makeObject({ rings, fill: { color: "#cc2222" } }), ...more });
const turned = (o, rot, sx = 1, sy = 1, x = 0, y = 0) => ({ ...o, transform: { x, y, sx, sy, rot } });
const A = (o) => area(worldRings(o));
const same = (a, b, tol = 1e-6) => a.length === b.length && a.every((r, i) => r.length === b[i].length && r.every((p, k) => Math.abs(p[0] - b[i][k][0]) < tol && Math.abs(p[1] - b[i][k][1]) < tol));

part("an object's own frame");
{
  const o = turned({ ...obj([box(4, 3, 10, 6)]), rings: [box(4, 3, 10, 6)], fill: { type: "turning", color: "#111111", guides: [[[0, 0], [4, 4]], [[8, 0], [8, 6]]], centre: [5, 2] } }, 30, 1.5, -0.8, 12, -7), c = recentre(o);
  check("putting it back on the middle moves nothing on the cloth", same(worldRings(o), worldRings(c)));
  const all = (q) => worldRings({ ...q, rings: [...q.fill.guides, [q.fill.centre]] });
  check("the direction lines and the centre come along", same(all(o), all(c)) && c.fill.guides !== o.fill.guides);
  const b = bboxOf(c.rings);
  check("its frame is on its middle", near(b[0], -b[2], 1e-9) && near(b[1], -b[3], 1e-9));
  const w = withShape({ ...o, kind: "text", text: { value: "x" } }, [disc(1, 2, 5)]);
  check("another shape given in the hoop is put there exactly, and words are a shape then", same(worldRings(w), [disc(1, 2, 5)], 1e-9) && w.kind === "shape" && !w.text && w.transform.rot === 30);
}

part("joining and what shapes have in common");
{
  const a = obj([box(0, 0, 20, 20)], { name: "Big", kind: "rect" }), b = turned(obj([box(0, 0, 10, 10)]), 45, 1, 1, 12, 0), j = joinShapes([b, a]);
  check("two shapes become one, with the look of the biggest", j && j.name === "Big" && j.kind === "shape" && islandsOf(j.rings).length === 1 && A(j) > 400 && A(j) < 500, j && A(j).toFixed(1));
  check("two that do not touch become one object of two pieces", islandsOf(joinShapes([a, obj([disc(30, 0, 4)])]).rings).length === 2);
  check("one shape alone is nothing to join", joinShapes([a]) === null);
  const ring = obj([disc(0, 0, 15), disc(0, 0, 8)]), filled = joinShapes([ring, obj([disc(0, 0, 9)])]);
  check("a hole filled by the other shape is gone", filled.rings.length === 1 && near(A(filled), Math.PI * 225, 1));
  const line = (pts) => ({ ...obj([pts]), open: true }), sq = joinShapes([line([[0, 0], [10, 0]]), line([[10, 10], [10.2, 0]]), line([[0, 10], [10, 10.1]]), line([[0, 0.2], [0, 10]])]);
  check("lines whose ends meet become one line", sq.open && sq.rings.length === 1 && sq.rings[0].length === 5, JSON.stringify(sq.rings));
  check("lines that do not meet stay two lines of one object", joinShapes([line([[0, 0], [10, 0]]), line([[0, 5], [10, 5]])]).rings.length === 2);
  const c = commonShape([a, obj([box(10, 0, 20, 10)], { name: "Top" })]);
  check("what two shapes have in common, with the look of the one on top", c.name === "Top" && near(A(c), 100), A(c));
  check("nothing in common: nothing", commonShape([a, obj([disc(50, 0, 5)])]) === null);
}

part("cutting one shape out of the others");
{
  const base = turned(obj([box(0, 0, 30, 20)]), 20, 1, 1, 5, 5), cutter = obj([disc(5, 5, 5)]), far = obj([disc(60, 0, 5)]), m = cutOut(cutter, [base, far, cutter]);
  check("a hole where the cutter was, nothing else touched", m.size === 1 && near(A(m.get(base)), 600 - A(cutter), 0.1) && m.get(base).rings.length === 2 && m.get(base).transform.rot === 20);
  check("a shape wholly under the cutter is gone", cutOut(cutter, [obj([disc(5, 5, 3)])]).values().next().value === null);
  check("two shapes that only touch are left alone", cutOut(obj([box(-10, 0, 20, 20)]), [obj([box(10, 0, 20, 20)])]).size === 0);
  const line = { ...obj([[[-20, 5], [30, 5]]]), open: true }, l = cutOut(cutter, [line]).get(line);
  check("a line is cut where the cutter lies on it", l.rings.length === 2 && near(worldRings(l)[0][1][0], 0, 0.02) && near(worldRings(l)[1][0][0], 10, 0.02), JSON.stringify(worldRings(l)));
}

part("shapes cut along each other");
{
  const a = obj([box(0, 0, 20, 20)], { name: "a" }), b = obj([box(10, 10, 20, 20)], { name: "b" }), c = obj([disc(5, 5, 4)], { name: "c" }), p = divideShapes([a, b, c]);
  const sum = p.reduce((s, q) => s + A(q.object), 0), whole = area(unionShapes([a, b, c].map(worldRings)));
  check("nothing is lost and nothing lies double", near(sum, whole, 0.1) && p.every((q, i) => p.every((r, k) => k <= i || area(intersectRings(worldRings(q.object), worldRings(r.object))) < 0.05)), `${sum.toFixed(2)} ${whole.toFixed(2)}`);
  check("an overlap has the look of the shape on top", p.filter((q) => q.from === c).every((q) => q.object.fill === c.fill || q.object.fill.color === c.fill.color) && p.some((q) => q.from === b && /overlap/.test(q.object.name)));
  check("every piece has its own id, one of each keeps the old one", new Set(p.map((q) => q.object.id)).size === p.length && [a, b, c].every((o) => p.some((q) => q.object.id === o.id)));
}

part("what lies hidden");
{
  const low = obj([box(0, 0, 40, 40)]), top = obj([disc(0, 0, 10)]), m = removeHidden([low, top], [top], 1);
  check("the shape under another gets a hole, a little smaller than the one on top", m.size === 1 && near(A(m.get(low)), 1600 - Math.PI * 81, 1.5), m.size && A(m.get(low)).toFixed(1));
  check("a shape hidden completely is taken away", removeHidden([obj([disc(0, 0, 5)]), top], [top], 1).values().next().value === null);
  const left = obj([box(-10, 0, 20, 30)]), right = obj([box(10, 0, 20, 30)]), under = obj([box(0, 0, 10, 10)]);
  check("two shapes side by side hide what is under the line between them", removeHidden([under, left, right], [left, right], 1).get(under) === null);
  check("a net or a loose fill hides nothing", removeHidden([low, { ...top, fill: { ...top.fill, type: "net" } }], [{}, top]).size === 0 && (() => { const t = { ...top, fill: { ...top.fill, spacing: 2 } }; return removeHidden([low, t], [t]).size === 0; })());
  check("locked and hidden shapes are not cut", removeHidden([{ ...low, locked: true }, top], [top]).size === 0 && removeHidden([low, { ...top, visible: false }], [top]).size === 0);
}

part("the knife");
{
  const sq = turned(obj([box(0, 0, 20, 20)], { name: "Square" }), 0, 2, 1, 10, 0), two = cutWithKnife(sq, [[10, -30], [10, 30]]);
  check("a square is cut in two", two && two.length === 2 && near(A(two[0]) + A(two[1]), 800, 0.5) && near(A(two[0]), 400, 0.5), two && two.map(A).join());
  check("each piece is where it was, about its own middle", two.every((o) => { const b = bboxOf(o.rings); return near(b[0], -b[2], 1e-6); }) && two.some((o) => near(objectBox(o)[2], 9.995, 0.01)) && two.some((o) => near(objectBox(o)[0], 10.005, 0.01)));
  check("the first keeps the id, the names are numbered", two[0].id === sq.id && two[1].id !== sq.id && two[1].name === "Square 2");
  check("a cut that stops inside cuts nothing", cutWithKnife(sq, [[10, -30], [10, 3]]) === null && cutWithKnife(sq, [[50, 50], [60, 60]]) === null);
  check("a line that starts inside, leaves, and goes right through further on cuts only there", cutWithKnife(sq, [[0, 0], [0, 20], [20, 20], [20, -20]]).length === 2);
  const ring = obj([disc(0, 0, 15), disc(0, 0, 8)]);
  check("a ring cut right across is two halves", cutWithKnife(ring, [[-30, 0.3], [30, 0.3]]).length === 2);
  check("a ring cut at one side is still one piece, so nothing happens", cutWithKnife(ring, [[0, 0], [30, 0]]) === null);
  const word = obj([box(-20, 0, 8, 10), box(0, 0, 8, 10), box(20, 0, 8, 10)], { name: "Word", kind: "text", text: { value: "III" } }), w = cutWithKnife(word, [[-10, 1], [10, 1]]);
  check("only the letter that was cut comes apart", w.length === 3 && w[0].rings.length === 2 && w[0].id === word.id && !w[0].text && near(w.reduce((s, o) => s + A(o), 0), 240, 0.3));
  const wave = Array.from({ length: 60 }, (_, i) => [-25 + i * 0.85, 4 * Math.sin(i / 5)]), c = cutWithKnife(obj([disc(0, 0, 20)]), knifeLine(wave));
  check("a curved cut", c && c.length === 2 && near(A(c[0]) + A(c[1]), Math.PI * 400, 2), c && c.length);
  check("a nearly straight line is made straight, a curved one stays curved", knifeLine([[0, 0], [10, 0.3], [20, -0.2], [30, 0]]).length === 2 && knifeLine(wave).length > 30);
  const four = cutWithKnife(obj([box(0, 0, 40, 10)]), [[-30, 20], [-10, -20], [0, 20], [10, -20], [30, 20]]);
  check("a zigzag through a bar gives five pieces", four && four.length === 5, four && four.length);
  const l = { ...obj([[[0, 0], [30, 0], [30, 20]]]), open: true }, lc = cutWithKnife(l, [[10, -5], [10, 5]]);
  check("an open line is cut in two lines that end where the knife went", lc.length === 2 && lc.every((o) => o.open) && near(worldRings(lc[0])[0][1][0], 10) && worldRings(lc[1])[0].length === 3);
  const only = (more = {}) => ({ ...obj([box(0, 0, 20, 20)], { name: "Border" }), fill: { type: "none" }, stroke: { type: "satin", width: 3, color: "#222222", position: "center", ...more } }), long = (o) => worldRings(o).reduce((s, r) => s + r.slice(1).reduce((q, p, i) => q + Math.hypot(p[0] - r[i][0], p[1] - r[i][1]), 0), 0);
  const oc = cutWithKnife(only(), [[-20, 2], [20, 2]]);
  check("a shape that is only an outline comes apart into open lines", oc.length === 2 && oc.every((o) => o.open && o.rings.length === 1) && near(long(oc[0]) + long(oc[1]), 80, 0.01) && oc.every((o) => { const r = worldRings(o)[0]; return near(r[0][1], 2) && near(r[r.length - 1][1], 2); }), oc && oc.map(long).join());
  const o1 = cutWithKnife(only({ position: "outside" }), [[0, 0], [20, 0]]);
  check("cut at one side it is opened there, and is sewn where it was", o1.length === 1 && o1[0].open && o1[0].name === "Border" && near(long(o1[0]), 92, 0.05) && near(worldRings(o1[0])[0][0][0], 11.5), o1 && long(o1[0]).toFixed(2));
  const o2 = cutWithKnife({ ...only(), rings: [disc(0, 0, 10), disc(0, 0, 5)] }, [[-20, 7], [20, 7]]);
  check("the inner line that was not touched stays whole", o2.length === 3 && o2.some((o) => { const r = worldRings(o)[0]; return near(r[0][0], r[r.length - 1][0], 1e-6) && near(r[0][1], r[r.length - 1][1], 1e-6); }) && cutWithKnife(only(), [[-5, 0], [5, 0]]) === null, o2 && o2.length);
  const g = turned({ ...obj([box(0, 0, 20, 20)]), fill: { type: "turning", color: "#222222", guides: [[[-9, 9], [9, 9]], [[-9, -9], [9, -4]]] } }, 15), gc = cutWithKnife(g, [[0, -30], [1, 30]]);
  const abs = (o) => worldRings({ ...o, rings: o.fill.guides });
  check("the pieces keep the direction lines where they were", gc.length === 2 && gc.every((o) => same(abs(o), abs(g), 1e-6)));
  // What was cut still sews as closed cloth: no bare line where the knife went.
  const sewn = (objects) => { const out = [], s = generate(engineDesign(newDesign({ objects }))).pattern.stitches; let run = []; for (const [x, y, c] of s) { if (c === 0) run.push([x / 10, y / 10]); else { if (run.length > 1) out.push(run); run = c === 1 ? [[x / 10, y / 10]] : []; } } if (run.length > 1) out.push(run); return out; };
  const whole = obj([disc(0, 0, 18)]), halves = cutWithKnife(whole, [[-30, -10], [30, 14]]), seam = [[[-16, -5.4], [16, 7.4], [15.7, 8.2], [-16.3, -4.6]]];
  const before = coverageOf(sewn([whole]), seam, { threadMm: 0.42 }).covered, after = coverageOf(sewn(halves), seam, { threadMm: 0.42 }).covered;
  check("the two halves close up again when they are sewn", after > 0.97 && after > before - 0.02, `${before.toFixed(3)} ${after.toFixed(3)}`);
}

part("borders, backing and background");
{
  const c = obj([disc(0, 0, 10, 240)]), b = borderShapes([c], { distance: 3 });
  check("one border 3 mm out", b.length === 1 && near(area(b[0]), Math.PI * 169, 1), area(b[0]).toFixed(1));
  const three = borderShapes([c], { distance: 2, count: 3, gap: 1.5 });
  check("three of them, evenly spaced", three.length === 3 && [12, 13.5, 15].every((r, i) => near(Math.sqrt(area(three[i]) / Math.PI), r, 0.03)));
  const ins = borderShapes([c], { distance: -2, count: 9, gap: 2 });
  check("inside they stop where there is no room left", ins.length === 4 && near(Math.sqrt(area(ins[3]) / Math.PI), 2, 0.05), ins.length);
  const s = obj([box(0, 0, 20, 10)]);
  check("sharp corners stay four points, round ones are arcs, flat ones have eight", borderShapes([s], { distance: 3, corners: "sharp" })[0][0].length === 4 && borderShapes([s], { distance: 3 })[0][0].length > 20 && borderShapes([s], { distance: 3, corners: "flat" })[0][0].length === 8);
  const pair = [obj([disc(-12, 0, 10)]), obj([disc(12, 0, 10)])];
  check("one border round two shapes, or one each", islandsOf(borderShapes(pair, { distance: 3 })[0]).length === 1 && borderShapes(pair, { distance: 3, together: false }).length === 2);
  check("shapes near each other share a border without a dent", islandsOf(borderShapes(pair, { distance: 1, bridge: 8 })[0]).length === 1 && islandsOf(borderShapes(pair, { distance: 1 })[0]).length === 2);
  const ring = obj([disc(0, 0, 15), disc(0, 0, 8)]);
  check("holes only when asked", borderShapes([ring], { distance: 2 })[0].length === 1 && borderShapes([ring], { distance: 2, holes: true })[0].length === 2);
  const o = obj([box(0, 0, 20, 20)], { stroke: { type: "satin", width: 4, position: "center", color: "#000000" } });
  check("a satin outline counts as part of the shape", near(bboxOf(sewnShape(o))[2], 12, 0.01));
  const line = { ...obj([[[0, 0], [20, 0], [20, 10]]]), open: true, stroke: { type: "satin", width: 3, color: "#000000" } }, st = sewnShape(line), lb = bboxOf(st);
  check("a border round a line follows the strip it covers", st.length === 1 && near(lb[1], -1.5, 0.03) && near(lb[2], 21.5, 0.03) && near(lb[0], -1.5, 0.05), lb.join());
  check("the border as a line, and as a piece of cloth cover under it", borderObject(b[0], { stitch: "satin", width: 3 }).stroke.width === 3 && borderObject(b[0]).fill.type === "none" && borderObject(b[0], { stitch: "fill" }).fill.type === "tatami");
  const bg = backgroundShape([c], { size: { w: 100, h: 60 }, gap: 1, shape: "rect" });
  check("a background leaves the design free", near(area(bg), 6000 - Math.PI * 121, 2) && !pointInRings(0, 0, bg), area(bg).toFixed(1));
  check("round the design only", near(bboxOf(backgroundShape([c], { margin: 7 }))[2], 17, 0.01) && near(bboxOf(backgroundShape([c], { margin: 7, shape: "follow" }))[2], 17, 0.02));
  check("a rectangle with round corners is as big as asked", near(bboxOf([roundRect(-10, -5, 10, 5, 3)])[2], 10) && near(ringArea(roundRect(-10, -5, 10, 5, 3)), 200 - (4 - Math.PI) * 9, 0.3));
}

console.log(failed ? `\n${failed} of ${total} checks FAILED` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
