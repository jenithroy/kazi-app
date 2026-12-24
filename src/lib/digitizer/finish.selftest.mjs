/** Checks of what is done last with a design: colour versions, thread charts and hoops of a person's own, stops, quilting lines, and hoops put by hand. Run: node src/lib/digitizer/finish.selftest.mjs */
import { generate } from "../embroidery/stitch/engine.js";
import { CMD } from "../embroidery/pattern.js";
import { bboxOf, pointInRings } from "../embroidery/geometry/poly.js";
import { makeAround } from "./around.js";
import { stopText } from "./cloth.js";
import { evenly, holdsUp, leastShare, movedHoop, planHoopings, sewHoopings, spread } from "./hoopings.js";
import { engineDesign, makeObject, newDesign, parseDesign, serializeDesign, worldRings } from "./model.js";
import { hoopOf } from "./myHoops.js";
import { cleanSew, withSew } from "./sewing.js";
import { nearestOf, readChart } from "./threadCharts.js";
import { addWay, chooseWay, coloursOf, matched, recoloured, removeWay, renameWay, swappedRound, threadsIn, toned, tonedDesign, waysNow } from "./ways.js";

let ok = 0;
const bad = [], check = (name, yes, more = "") => { if (yes) ok++; else bad.push(`${name} ${more}`); };
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], piece = (name, x, y, w, h, color, more = {}) => makeObject({ name, rings: [box(x, y, w, h)], fill: { type: "tatami", color, ...more.fill }, stroke: more.stroke });
const A = piece("A", -30, -10, 20, 20, "#aa0000"), B = piece("B", 10, -10, 20, 20, "#0000aa", { stroke: { type: "satin", color: "#aa0000", width: 2 } }), base = newDesign({ hoop: { w: 100, h: 100 }, fabricColor: "#ffffff", objects: [A, B] });
const paint = (d, id, color) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, fill: { ...o.fill, color } } : o)) }), fills = (d) => d.objects.map((o) => o.fill.color).join();

// colour versions
{
  let d = addWay(base); const [one, two] = d.ways.list; check("the first time there are two: as it was, and the new one", d.ways.list.length === 2 && d.ways.now === two.id && fills(d) === fills(base));
  d = { ...paint(d, A.id, "#00aa00"), fabricColor: "#111111" }; const back = chooseWay(d, one.id);
  check("back to the first: its colours and its cloth", fills(back) === fills(base) && back.fabricColor === "#ffffff"); const again = chooseWay(back, two.id); check("and the second has what was changed in it", fills(again) === "#00aa00,#0000aa" && again.fabricColor === "#111111", fills(again));
  const C = piece("C", 0, 30, 5, 5, "#00aa00"), more = chooseWay({ ...again, objects: [...again.objects, C] }, one.id); check("a shape made since takes the colour that goes with its own", more.objects[2].fill.color === "#aa0000", more.objects[2].fill.color);
  const third = addWay(again, "Night"); check("a name of one's own", third.ways.list[2].name === "Night" && renameWay(third, third.ways.now, "Day").ways.list[2].name === "Day");
  const less = removeWay(third, third.ways.now); check("without the one it is in: it goes to the next", less.ways.list.length === 2 && less.ways.list.some((w) => w.id === less.ways.now)); const last = removeWay(less, less.ways.list.find((w) => w.id !== less.ways.now).id); check("one alone is no version", !last.ways && last.objects.length === 2);
  const file = parseDesign(serializeDesign(again)); check("they are in the saved file", file.ways.list.length === 2 && fills(chooseWay(file, one.id)) === fills(base)); check("a file with something else there opens", parseDesign(JSON.stringify({ v: 1, objects: [], ways: { list: "x" } })).ways === undefined);
  check("the design in hand is never touched", fills(base) === "#aa0000,#0000aa" && !base.ways); check("the lines have colours too", chooseWay({ ...d, objects: d.objects.map((o) => (o.id === B.id ? { ...o, stroke: { ...o.stroke, color: "#123456" } } : o)) }, one.id).objects[1].stroke.color === "#aa0000");
  const two2 = makeObject({ name: "T", rings: [box(0, 0, 5, 5)], fill: { type: "blend", color: "#111111", params: { blend: { colour2: "#222222" } } } }); check("and second threads", coloursOf(two2).includes("#222222") && recoloured(two2, (c) => (c === "#222222" ? "#333333" : c)).fill.params.blend.colour2 === "#333333");
  check("photographs keep theirs", tonedDesign({ ...base, objects: [{ ...A, photo: { x: 1 } }] }, null, { hue: 90 }).objects[0].fill.color === "#aa0000"); check("what is current is written into the list", waysNow(d).list[1].by[A.id].includes("#00aa00"));
}
// all colours at once
check("red turned a third round is green", toned("#ff0000", { hue: 120 }) === "#00ff00", toned("#ff0000", { hue: 120 })); check("grey has no colour to turn", toned("#808080", { hue: 77 }) === "#808080"); check("lighter to white, darker to black, paler to grey", toned("#336699", { light: 100 }) === "#ffffff" && toned("#336699", { light: -100 }) === "#000000" && new Set(toned("#336699", { strong: -100 }).slice(1).match(/../g)).size === 1); check("nothing asked, nothing changed", ["#336699", "#c8102e", "#fefefe", "#000000"].every((c) => toned(c, {}) === c));
check("handed on", fills(swappedRound(base)) === "#0000aa,#aa0000" && threadsIn(base).join() === "#aa0000,#0000aa"); check("only the chosen ones", fills(tonedDesign(base, [A.id], { light: -100 })) === "#000000,#0000aa"); check("locked shapes stay", fills(tonedDesign({ ...base, objects: [{ ...A, locked: true }, B] }, null, { light: -100 })) === "#aa0000,#000000");

// a chart of one's own
{
  const c = readChart("\ufeffNo;Name;Hex\n1147;Christmas red;#C8102E\n1000;White;#ffffff\n1147;Christmas red;#C8102E\n\n"); check("semicolons, a heading, the same twice", JSON.stringify(c) === JSON.stringify([{ name: "1147 Christmas red", hex: "#c8102e" }, { name: "1000 White", hex: "#ffffff" }]), JSON.stringify(c));
  check("red, green and blue in cells of their own", readChart("Sky\t120\t180\t230\t901")[0].hex === "#78b4e6" && readChart("Sky\t120\t180\t230\t901")[0].name === "Sky 901", JSON.stringify(readChart("Sky\t120\t180\t230\t901"))); check("spaces", readChart("0020 Black 14161a")[0].hex === "#14161a"); check("a number of six digits is not taken for the colour", readChart("123456,Lemon,#fff200")[0].name === "123456 Lemon"); check("no colours in it", readChart("Dear all,\nsee you").length === 0);
  const m = matched(base, c); check("matched to it", fills(m) === `#c8102e,${nearestOf(c, "#0000aa").hex}`, fills(m)); check("the nearest is found", nearestOf(c, "#fefefe").name === "1000 White" && nearestOf(c, "#ffffff").distance === 0);
}
check("a hoop is found by its size", hoopOf(130, 180)?.id === "small" && hoopOf(131, 180) === null);

// a stop before a shape
{
  check("kept when it is one", JSON.stringify(cleanSew({ before: "stop", say: "Lay the foam" })) === '{"before":"stop","say":"Lay the foam"}' && cleanSew({ say: "x" }) === undefined && !withSew(withSew(A, { before: "stop", say: "x" }), { before: null }).sew);
  const sewn = (d) => generate(engineDesign(d)), without = sewn(base), r = sewn({ ...base, objects: [A, withSew(B, { before: "stop", say: "Lay the foam" })] }), at = r.pattern.stitches.findIndex((s) => s[2] === CMD.STOP);
  check("the machine stands still", at > 0 && r.pattern.stitches[at][2] === CMD.STOP && r.stops.length === 1 && r.stops[0].at === at, JSON.stringify(r.stops)); check("and says what for", stopText(r.stops[0]) === "Lay the foam.", stopText(r.stops[0])); check("without words of one's own it names the shape", /before B\.$/.test(stopText({ at: 5, jobs: [{ id: B.id, name: "B", what: "hand" }] })));
  const seam = (p) => p.pattern.stitches.filter((s) => s[2] === CMD.STITCH).length; check("the stitches are the same ones", Math.abs(seam(r) - seam(without)) < 12, `${seam(r)} ${seam(without)}`); const first = sewn({ ...base, objects: [withSew(A, { before: "stop" }), { ...B, visible: false }] }); check("before the very first: told at the start", first.stops.length === 1 && first.stops[0].at === 0 && /^Before it starts/.test(stopText(first.stops[0])), JSON.stringify(first.stops));
}
// quilting lines and the holding line
{
  const e = makeAround(base, "echo", [A.id, B.id], {}, "#000000"), o = e.objects.find((q) => e.made.includes(q.id)), all = worldRings(o), b = bboxOf(all), into = [A, B].map(worldRings);
  check("out to 5 mm from the hoop", o.open && b.every((v, i) => Math.abs(v) <= 45.01 && Math.abs(v) > 39 && Math.sign(v) === (i < 2 ? -1 : 1)), JSON.stringify(b)); check("never over the shapes", all.every((l) => l.every(([x, y]) => !into.some((r) => pointInRings(x, y, r))))); check("sewn last", e.objects[e.objects.length - 1] === o);
  const less = makeAround(base, "echo", [A.id, B.id], { size: "box", out: 10, step: 3 }, "#000000"), c = bboxOf(worldRings(less.objects.find((q) => less.made.includes(q.id)))); check("or to a box round the shapes", c[0] >= -40.1 && c[2] <= 41.1 && c[1] >= -21.1 && c[3] <= 21.1 && c[2] > 37, JSON.stringify(c));
  const s = generate(engineDesign({ ...base, objects: e.objects })); check("it can be sewn", s.pattern.stitches.length > 400 && !s.warnings.some((w) => w.objectId === o.id));
  const h = makeAround(base, "hold", [A.id, B.id], {}, "#000000"), line = h.objects.find((q) => h.made.includes(q.id)); check("the holding line comes first", h.objects[0] === line && line.stroke.len === 7); const first = generate(engineDesign({ ...base, objects: h.objects })).pattern.stitches.find((q) => q[2] === CMD.STITCH); check("also in the stitches", Math.abs(first[1]) >= 150 || Math.abs(first[0]) >= 350, JSON.stringify(first));
  const tight = makeAround({ ...base, hoop: { w: 64, h: 40 } }, "hold", [A.id, B.id], { margin: 20 }, "#000000"), t = bboxOf(worldRings(tight.objects[0])); check("never outside the hoop", t[2] <= 30.01 && t[3] <= 18.01, JSON.stringify(t));
}
// hoops put by hand
{
  const size = 100, at = spread(-120, 120, size, leastShare(size)); check("these can be used", holdsUp(at, -120, 120, size) && !holdsUp(at, -160, 120, size) && !holdsUp([0, 0], -10, 10, size) && !holdsUp("x", 0, 1, size));
  let fine = true; for (let i = 0; i < at.length; i++) for (let v = -400; v <= 400; v += 7) if (!holdsUp(movedHoop(at, i, v, -120, 120, size), -120, 120, size)) fine = false; check("wherever one is pulled, all of the design stays covered", fine); check("a small move is taken as it is", movedHoop([-60, 0, 60], 1, 5, -90, 90, size)[1] === 5, movedHoop([-60, 0, 60], 1, 5, -90, 90, size).join());
  check("more hoops than it takes", evenly(4, -120, 120, size).length === 4 && holdsUp(evenly(4, -120, 120, size), -120, 120, size) && evenly(1, -120, 120, size).length === 3 && holdsUp(evenly(2, -10, 10, size), -10, 10, size), evenly(4, -120, 120, size).join());
  const wide = engineDesign(newDesign({ hoop: { w: 300, h: 100 }, objects: [piece("L", -110, -20, 60, 40, "#aa0000"), piece("M", -20, -20, 40, 40, "#00aa00"), piece("R", 60, -20, 50, 40, "#0000aa")] })), auto = planHoopings(wide.objects, { w: 100, h: 100 }), moved = movedHoop(auto.xs, 0, auto.xs[0] - 6, auto.box[0], auto.box[2], 100), mine = planHoopings(wide.objects, { w: 100, h: 100, xs: moved, ys: auto.ys });
  check("the parts are where the hoops were put", mine.places[0].x === moved[0] && mine.xs === moved, JSON.stringify([auto.xs, moved])); check("hoops that no longer cover the design are left out", planHoopings(wide.objects, { w: 100, h: 100, xs: [0], ys: [0] }).places.length === auto.places.length);
  const sewn = sewHoopings(wide, { w: 100, h: 100, xs: moved, ys: auto.ys }); check("no needle outside its hoop", sewn.places.every((p) => { for (let i = 0; i < p.flat.length; i += 3) if (p.flat[i + 2] === CMD.STITCH && (Math.abs(p.flat[i] / 10 - p.x) > 50.05 || Math.abs(p.flat[i + 1] / 10 - p.y) > 50.05)) return false; return true; }));
}

if (bad.length) { console.log(bad.map((b) => `FAIL ${b}`).join("\n")); console.log(`${ok} passed, ${bad.length} FAILED`); process.exit(1); }
console.log(`all ${ok} finish checks passed`);
