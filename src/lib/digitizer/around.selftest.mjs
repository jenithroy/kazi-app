/**
 * Checks of the things made round shapes (around.js): that they keep their settings, are made again rightly, stay where they were put, and leave alone what was changed by hand.
 * Run: node src/lib/digitizer/around.selftest.mjs
 */
import { bboxOf, pointInRings } from "../embroidery/geometry/poly.js";
import { AROUND, follow, makeAround, remakeAround, setOf, wholeOpts } from "./around.js";
import { FRAMES } from "./frames.js";
import { cloneObjects, makeObject, moveObject, newDesign, parseDesign, serializeDesign, withTransform, worldRings } from "./model.js";
import { mirrored } from "./repeats.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const box = (w, h, x = 0, y = 0) => [[[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]]];
const letters = (w, h, x = 0, y = 0, color = "#1d3b8a") => makeObject({ name: "ABC", kind: "text", rings: box(w, h, x, y), fill: { type: "auto", color }, text: { value: "ABC" } });
const design = (objects, more = {}) => newDesign({ hoop: { w: 200, h: 200 }, objects, ...more });
const start = (kind, objs, own = {}, last = "#d0262c", more = {}) => { const d = design(objs, more), n = makeAround(d, kind, objs.map((o) => o.id), own, last); return n && { ...n, d: { ...d, objects: n.objects } }; };
const by = (d, id) => d.objects.find((o) => o.id === id);
const wide = (d, ids) => { const b = bboxOf(ids.flatMap((id) => worldRings(by(d, id)))); return [b[2] - b[0], b[3] - b[1], (b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
const near = (a, b, t = 0.02) => Math.abs(a - b) <= t;

part("settings stay with what was made");
for (const kind of Object.keys(AROUND)) {
  const s = start(kind, [letters(40, 12)]), one = setOf(s.d, s.made);
  check(`${kind}: found again from all of it, and from one piece`, one && one.kind === kind && setOf(s.d, s.made.slice(-1))?.made.join() === s.made.join());
  check(`${kind}: its settings`, one && Object.keys(AROUND[kind]).every((k) => JSON.stringify(one.opts[k]) === JSON.stringify(AROUND[kind][k])));
  const file = parseDesign(serializeDesign(s.d)), again = setOf(file, s.made);
  check(`${kind}: and in a saved design`, !!again && JSON.stringify(again) === JSON.stringify(one));
  check(`${kind}: not when the letters are chosen too`, setOf(s.d, [s.d.objects.find((o) => o.text).id, ...s.made]) === null);
  const more = remakeAround(s.d, one, kind === "ornament" ? { size: 14 } : kind === "echo" ? { inset: 0 } : { margin: AROUND[kind].margin + 5, distance: 6 });
  check(`${kind}: made again bigger, the same pieces`, more && more.made.join() === s.made.join() && wide({ objects: more.objects }, more.made)[0] > wide(s.d, s.made)[0] + 1);
  check(`${kind}: with the settings it had, it is what it was`, (() => { const o = remakeAround({ ...s.d, objects: more.objects }, setOf({ ...s.d, objects: more.objects }, more.made), one.opts), a = wide({ objects: o.objects }, o.made), b = wide(s.d, s.made); return a.every((v, i) => near(v, b[i])); })());
}
for (const f of FRAMES) {
  const s = start("frame", [letters(40, 12)], { form: f.id, count: 2 }), file = parseDesign(serializeDesign(s.d));
  check(`${f.label}: found again after saving`, !!setOf(file, [s.made[0]]) && setOf(file, s.made).opts.form === f.id);
}

part("what was changed by hand");
{
  const s = start("frame", [letters(40, 12)], { form: "oval", count: 2 }), [a, b] = s.made, change = (id, fn) => ({ ...s.d, objects: s.d.objects.map((o) => (o.id === id ? fn(o) : o)) });
  check("a point moved by 0.15 mm: a shape like any other", setOf(change(a, (o) => ({ ...o, rings: o.rings.map((r) => r.map((p, i) => (i === 40 ? [p[0] + 0.1, p[1] + 0.11] : p))) })), [a]) === null);
  check("made bigger by a handle: the same", setOf(change(a, (o) => withTransform(o, { sx: 1.2 })), [b]) === null);
  check("turned: the same", setOf(change(b, (o) => withTransform(o, { rot: 10 })), [b]) === null);
  check("one line deleted: the same", setOf({ ...s.d, objects: s.d.objects.filter((o) => o.id !== a) }, [b]) === null);
  check("another colour, another name: still a frame", !!setOf(change(a, (o) => ({ ...o, name: "x", stroke: { ...o.stroke, color: "#000000", width: 4 } })), [a]));
  const look = change(a, (o) => ({ ...o, stroke: { ...o.stroke, color: "#00ff00", width: 4 } })), next = remakeAround(look, setOf(look, [a]), { count: 3 });
  check("made again: colour and width stay, a new line is like the last one", next.made.length === 3 && by(next, a).stroke.color === "#00ff00" && by(next, a).stroke.width === 4 && by(next, next.made[2]).stroke.width === 2.5);
  const gone = { ...s.d, objects: s.d.objects.filter((o) => !o.text) };
  check("without its letters: a shape like any other", setOf(gone, [a]) === null);
  const m = mirrored(by(s.d, a), 0);
  check("mirrored: a shape like any other", setOf(change(a, () => m), [a]) === null);
}

part("where it stands");
{
  const s = start("frame", [letters(40, 12, 10, 5)], { form: "round" }), id = s.d.objects.find((o) => o.text).id, all = s.made, move = (d, ids, x, y) => ({ ...d, objects: d.objects.map((o) => (ids.includes(o.id) ? moveObject(o, x, y) : o)) }), again = (d, patch = { margin: 8 }) => { const n = remakeAround(d, setOf(d, all), patch); return wide({ objects: n.objects }, n.made); };
  check("round the letters", near(wide(s.d, all)[2], 10) && near(wide(s.d, all)[3], 5));
  check("moved by hand: it stays there", near(again(move(s.d, all, 3, -2))[2], 13) && near(again(move(s.d, all, 3, -2))[3], 3));
  check("moved with its letters: round them", near(again(move(s.d, [id, ...all], 30, 8))[2], 40) && near(again(move(s.d, [id, ...all], 30, 8))[3], 13));
  check("letters set 1 mm higher in it: they stay so", near(again(move(s.d, [id], 0, -1))[3], 5));
  const b = start("border", [letters(40, 12)]), l = b.d.objects.find((o) => o.text).id, moved = move(b.d, [l], 6, 0), n = remakeAround(moved, setOf(moved, b.made), {});
  check("a border goes where its shape went", near(wide({ objects: n.objects }, n.made)[2], 6));
  const two = start("frame", [letters(20, 10, -20), letters(20, 10, 20)], { form: "round" }), first = two.d.objects[0].id, t = move(two.d, [first], -10, 0), tn = remakeAround(t, setOf(t, two.made), {});
  check("round two shapes, one of them moved: round both", near(wide({ objects: tn.objects }, tn.made)[2], -5) && near(wide({ objects: tn.objects }, tn.made)[0], wide(two.d, two.made)[0] + 10, 1.5));
}

part("other letters");
{
  const s = start("frame", [letters(40, 12)], { form: "circle", count: 2 }), id = s.d.objects.find((o) => o.text).id, words = (d, w, h) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, rings: box(w, h) } : o)) });
  const longer = follow(words(s.d, 70, 12), [id]), out = worldRings(by(longer, s.made[0]));
  check("a longer word: the frame grows with it, and everything is inside", wide(longer, s.made)[0] > wide(s.d, s.made)[0] + 20 && box(70, 12)[0].every((p) => pointInRings(p[0], p[1], out)));
  const back = follow(words(longer, 40, 12), [id]);
  check("and back again", wide(back, s.made).every((v, i) => near(v, wide(s.d, s.made)[i])));
  const same = words(s.d, 40, 12);
  check("the same letters: nothing is touched", follow(same, [id]) === same);
  check("other shapes: nothing is touched", follow(s.d, ["zz"]) === s.d);
  const hand = { ...s.d, objects: s.d.objects.map((o) => (o.id === s.made[0] ? withTransform(o, { sx: 1.1 }) : o)) }, h = words(hand, 70, 12);
  check("a frame changed by hand is left alone", follow(h, [id]) === h);
  const up = { ...s.d, objects: s.d.objects.map((o) => (s.made.includes(o.id) ? moveObject(o, 0, 2) : o)) }, u = follow(words(up, 70, 12), [id]);
  check("a frame that was moved stays 2 mm lower", near(wide(u, s.made)[3], 2));
  check("the order of sewing stays", longer.objects.map((o) => o.id).join() === s.d.objects.map((o) => o.id).join());
}

part("copies");
{
  const s = start("frame", [letters(40, 12)], { form: "oval", count: 2 }), all = s.d.objects, c = cloneObjects(all), d = { ...s.d, objects: [...all, ...c] }, mine = c.filter((o) => o.around).map((o) => o.id), one = setOf(d, mine);
  check("copied with its letters: a frame of the copy", one && one.from.length === 1 && one.from[0] === c.find((o) => o.text).id && one.set !== setOf(d, s.made).set);
  const n = remakeAround(d, one, { margin: 10 }), w = wide({ objects: n.objects }, n.made);
  check("and changing it leaves the first alone", near(w[2], 4) && near(w[3], 4) && by({ objects: n.objects }, s.made[0]) === by(d, s.made[0]));
  check("copied alone, or in part: a shape like any other", cloneObjects(all.filter((o) => o.around)).every((o) => !o.around) && cloneObjects(all.slice(0, 2)).every((o) => !o.around));
  const alone = makeAround(design([]), "ornament", [], { places: "m", size: 40 }, "#d0262c"), twin = cloneObjects(alone.objects);
  check("an ornament on its own can be changed, and so can its copy", !!setOf({ objects: alone.objects }, alone.made) && !!setOf({ objects: twin }, [twin[0].id]) && setOf({ objects: twin }, [twin[0].id]).set !== setOf({ objects: alone.objects }, alone.made).set);
}

part("colours and order");
{
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16), f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); }, ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  for (const [ink, cloth] of [["#14161a", "#ffffff"], ["#ffffff", "#f4f1ea"], ["#ffffff", "#14161a"], ["#1d3b8a", "#f4f1ea"], ["#d0262c", "#ffffff"], ["#f4c820", "#16255c"], ["#8c9096", "#ffffff"]]) {
    const s = start("frame", [letters(40, 12, 0, 0, ink)], { as: "patch" }, ink, { fabricColor: cloth }), p = by(s.d, s.made[0]);
    check(`${ink} on ${cloth}: a badge of ${p.fill.color}, on which it can be read`, ratio(ink, p.fill.color) >= 3 && p.fill.type === "tatami" && p.stroke.type === "satin");
    check(`${ink} on ${cloth}: sewn before the letters`, s.d.objects[0].id === s.made[0] && !!s.d.objects[1].text);
  }
  const s = start("frame", [letters(40, 12)], { as: "patch", count: 3 }), size = s.made.map((id) => wide(s.d, [id])[0]);
  check("a badge with lines: the filled piece is the biggest and the first, the lines lie on it", by(s.d, s.made[0]).fill.type === "tatami" && by(s.d, s.made[1]).fill.type === "none" && size[0] > size[1] && size[1] > size[2] && s.d.objects.slice(0, 3).map((o) => o.id).join() === s.made.join());
  const one = start("frame", [letters(40, 12)], { as: "patch" }), more = remakeAround(one.d, setOf(one.d, one.made), { count: 2 });
  check("a line added to a badge is a line", by(more, more.made[1]).fill.type === "none" && by(more, more.made[1]).stroke.type === "satin");
  const line = start("frame", [letters(40, 12)]), fill = remakeAround(line.d, setOf(line.d, line.made), { as: "patch" }), p = by(fill, fill.made[0]);
  check("a line made into a badge: its edge keeps the colour of the line, and it goes under the letters", p.stroke.color === by(line.d, line.made[0]).stroke.color && fill.objects[0] === p);
  const b = { ...line.d, objects: fill.objects }, again = remakeAround(b, setOf(b, fill.made), { as: "line" });
  check("and back: a line on top", by(again, again.made[0]).fill.type === "none" && again.objects[again.objects.length - 1].id === again.made[0] && by(again, again.made[0]).stroke.color === p.stroke.color);
  const w = start("frame", [letters(40, 12)], { form: "wreath", as: "patch" });
  check("a wreath is never a badge", w.d.objects[0].text && w.made.length === 2);
}

part("broken files");
{
  const w = wholeOpts("frame", { form: 5, count: 1e9, margin: NaN, gap: "3", owns: null, color: "red", color2: "#abcdef" });
  check("settings of the wrong sort are the usual ones, numbers stay in range", w.form === "round" && w.count === 12 && w.margin === 4 && w.gap === 3 && typeof w.owns === "object" && w.owns !== null && !w.color && w.color2 === "#abcdef");
  const s = start("frame", [letters(40, 12)]), bad = (change) => { const j = JSON.parse(serializeDesign(s.d)); change(j.objects.find((o) => o.around)); const d = parseDesign(JSON.stringify(j)); return setOf(d, s.made) === null && follow(d, [s.d.objects.find((o) => o.text).id]) === d; };
  check("a mark that is not there", bad((o) => { delete o.around.mark; }));
  check("a kind that does not exist", bad((o) => { o.around.kind = "zz"; }));
  check("a number of pieces that is wrong", bad((o) => { o.around.n = 7; }));
  check("around is only a word", bad((o) => { o.around = "frame"; }));
}

console.log(failed ? `\n${failed} of ${total} FAILED` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
