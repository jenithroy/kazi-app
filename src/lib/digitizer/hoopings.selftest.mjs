/**
 * Checks of a design sewn in parts on a smaller hoop (hoopings.js, stitch/window.js). Run: node src/lib/digitizer/hoopings.selftest.mjs
 */
import { bboxOf, islandsOf, pointInRings, ringArea } from "../embroidery/geometry/poly.js";
import { intersectRings } from "../embroidery/geometry/clip.js";
import { generate } from "../embroidery/stitch/engine.js";
import { unsewnPatches } from "../embroidery/stitch/rescue.js";
import { clipRuns } from "../embroidery/stitch/window.js";
import { CMD } from "../embroidery/pattern.js";
import { CROSS_COLOR, SPLIT, planHoopings, sewHoopings, spread } from "./hoopings.js";
import { summarize } from "./stats.js";
import { engineDesign, makeObject, newDesign, worldRings } from "./model.js";
import { run } from "./engineCore.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const T = 2 * Math.PI;
const rect = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
const oval = (x, y, a, b = a, n = 60) => [Array.from({ length: n }, (_, i) => [x + a * Math.cos((i / n) * T), y + b * Math.sin((i / n) * T)])];
const shape = (rings, color = "#1d3b8a", fill = {}, more = {}) => makeObject({ rings, fill: { type: "tatami", color, ...fill }, ...more });
const design = (...objects) => engineDesign(newDesign({ hoop: { w: 400, h: 400 }, objects }));
/** The lines sewn: [[x, y], ...] in mm for each piece of thread that is not a cross. */
function linesOf(flat, threads, keep = (hex) => hex !== CROSS_COLOR) {
  const out = [], hex = (t) => `#${[t.r, t.g, t.b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  let k = 0, cur = [];
  const end = () => { if (cur.length > 1 && keep(hex(threads[k]))) out.push(cur); cur = []; };
  for (let i = 0; i < flat.length; i += 3) {
    const c = flat[i + 2], p = [flat[i] / 10, flat[i + 1] / 10];
    if (c === CMD.STITCH) cur.push(p); else { end(); if (c === CMD.COLOR_CHANGE) k++; }
  }
  end();
  return out;
}
const flatOf = (g) => Int32Array.from(g.pattern.stitches.flat());
const count = (lines) => lines.reduce((n, l) => n + l.length, 0);
/** Is every stitch of a place inside its hoop? */
const inHoop = (q, hoop) => linesOf(q.flat, q.threads, () => true).every((l) => l.every(([x, y]) => Math.abs(x - q.x) <= hoop.w / 2 + 0.06 && Math.abs(y - q.y) <= hoop.h / 2 + 0.06));

part("where the hoops go");
{
  check("one is enough", spread(-40, 40, 100, 20).join() === "0");
  const two = spread(-80, 80, 100, 14, 20, 6), three = spread(-140, 140, 120, 14, 20, 6), tight = spread(-90.4, 90.4, 100, 14, 20, 6);
  check("two cover it and share a strip", two.length === 2 && two[0] - 50 <= -80 && two[1] + 50 >= 80 && two[0] + 50 - (two[1] - 50) >= 20, two.join());
  check("three, spread evenly", three.length === 3 && Math.abs(three[1]) < 0.06 && three[0] - 60 <= -140 && three[0] + 60 - (three[1] - 60) >= 20, three.join());
  check("two still do when they have to share less", tight.length === 2 && tight[0] - 50 <= -90.3 && tight[0] + 50 - (tight[1] - 50) >= 14, tight.join());
  const one = planHoopings(design(shape(rect(-30, -20, 30, 20))).objects, { w: 100, h: 100 });
  check("a design that fits is one place, with no crosses", one.places.length === 1 && one.places[0].objects.length === 1 && !one.crosses.length && !one.cut.length);
  check("nothing to sew, nowhere to put it", planHoopings([], { w: 100, h: 100 }).places.length === 0);
}

part("shapes that fit stay whole");
{
  const d = design(shape(rect(-80, -30, -20, 30)), shape(oval(0, 0, 12), "#c4122f"), shape(rect(25, -30, 80, 30))), p = planHoopings(d.objects, { w: 100, h: 100 });
  check("two places, nothing cut", p.places.length === 2 && !p.cut.length);
  const ids = p.places.flatMap((q) => q.objects.map((o) => o.id)).filter((id) => !id.startsWith("crosses"));
  check("each shape once, and the very same shape", ids.length === 3 && new Set(ids).size === 3 && p.places.every((q) => q.objects.every((o) => o.name === "Crosses" || d.objects.includes(o))));
  const s = sewHoopings(d, { w: 100, h: 100 });
  check("every stitch in its hoop", s.places.every((q) => inHoop(q, s.hoop)));
}

part("a shape that fits nowhere is cut");
for (const [name, fill] of [["flat", { angle: 0 }], ["flat, slanted", { angle: 30 }], ["flat, along the seam", { angle: 90 }], ["wide satin", { type: "wide" }], ["cross stitch", { type: "cross" }], ["nets", { type: "net" }]]) {
  const o = shape(rect(-80, -14, 80, 14), "#1d3b8a", fill), d = design(o), hoop = { w: 100, h: 60 }, s = sewHoopings(d, hoop), whole = generate(d), all = linesOf(flatOf(whole), whole.pattern.threads), parts = s.places.map((q) => linesOf(q.flat, q.threads));
  check(`${name}: two places, one shape cut`, s.places.length === 2 && s.cut.length === 1 && s.cut[0] === o.id && s.places.every((q) => q.cut === 1));
  check(`${name}: every stitch in its hoop`, s.places.every((q) => inHoop(q, hoop)));
  const n = count(all), m = count(parts.flat());
  check(`${name}: about as many stitches as in one`, m > n * 0.97 && m < n * 1.12, `${n} to ${m}`);
  // round the seam: no more bare cloth than the whole shape has there
  const near = rect(-22, -13.4, 22, 13.4), bare = (lines) => unsewnPatches(near, lines.filter((l) => l.some(([x]) => Math.abs(x) < 26)), { half: 0.24, erode: 0.1, minArea: 0.05, cell: 0.06 }).total || 0, a = bare(all), b = bare(parts.flat());
  check(`${name}: nothing bare at the seam that was not`, b <= a + 0.25, `${a.toFixed(2)} to ${b.toFixed(2)}`);
  // the seam is no straight line: where the first part ends
  const ends = new Map();
  for (const l of parts[0]) for (const [x, y] of l) { const k = Math.round(y / 0.8); ends.set(k, Math.max(ends.get(k) ?? -99, x)); }
  const list = [...ends.values()].filter((x) => x > -20);
  if (name === "flat") check("the seam is not a straight line, and stays within what the hoops share", Math.max(...list) - Math.min(...list) > 0.8 && Math.max(...list) - Math.min(...list) < 3.2, `${Math.min(...list)} ${Math.max(...list)}`);
}
{
  const o = shape(rect(-80, -14, 80, 14)), s = sewHoopings(design(o), { w: 100, h: 60 }), cuts = s.places.map((q) => summarize(q.flat, q.threads).trims);
  check("few thread cuts in a part", cuts.every((n) => n <= 8), cuts.join());
}

part("what lies on top is sewn later");
{
  const back = shape(rect(-80, -40, 80, 40), "#ffffff"), left = shape(rect(-30, -20, -4, 20), "#c4122f"), across = shape(oval(0, 0, 12), "#1d8a3b"), dot = shape(oval(-8, 0, 2.5), "#000000"), far = shape(oval(60, 0, 10), "#e0a000");
  const list = [back, left, across, dot, far], d = design(...list), p = planHoopings(d.objects, { w: 100, h: 100 });
  const placeOf = (id, x, y) => p.places.findIndex((q) => q.objects.some((o) => o.id === id && (!o.clip || ((o.clip.x0 ?? -1e3) <= x && (o.clip.x1 ?? 1e3) >= x && (o.clip.y0 ?? -1e3) <= y && (o.clip.y1 ?? 1e3) >= y)) && pointInRings(x, y, worldRings(o))));
  let bad = 0, seen = 0;
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) for (let x = -80; x <= 80; x += 1.7) for (let y = -40; y <= 40; y += 1.7) {
    if (!pointInRings(x, y, worldRings(list[i])) || !pointInRings(x, y, worldRings(list[j]))) continue;
    seen++;
    if (placeOf(list[i].id, x, y) > placeOf(list[j].id, x, y)) bad++;
  }
  check("in every spot of every pair", bad === 0 && seen > 500, `${bad} of ${seen}`);
  check("only the background is cut", p.cut.join() === back.id, p.cut.length);
  // a big outline round everything, on top: what lies free inside it stays whole
  const frame = makeObject({ rings: [rect(-78, -38, 78, 38)[0], rect(-74, -34, 74, 34)[0]], fill: { type: "tatami", color: "#1d3b8a" } }), q = planHoopings(design(shape(oval(0, 0, 12)), shape(oval(-55, 0, 12)), frame).objects, { w: 100, h: 100 });
  check("a frame on top cuts nothing but itself", q.cut.join() === frame.id, q.cut.length);
  // letters on a background: the seam goes between them
  const ground = shape(rect(-80, -20, 80, 20), "#ffffff"), bars = Array.from({ length: 16 }, (_, i) => shape(rect(-79 + i * 10, -10, -72 + i * 10, 10), "#1d3b8a")), g = planHoopings(design(ground, ...bars).objects, { w: 100, h: 60 });
  check("a seam goes between the shapes on a background", g.cut.join() === ground.id && g.places.length === 2, g.cut.length);
  // three on each other that no single place can hold, one over the other
  const chain = [shape(rect(-70, -10, -10, 10)), shape(rect(-20, -10, 40, 10), "#c4122f"), shape(rect(-50, -6, 5, 6), "#1d8a3b")], r = planHoopings(design(...chain).objects, { w: 100, h: 100 });
  const at = (id) => r.places.findIndex((z) => z.objects.some((o) => o.id === id && !o.clip));
  check("shapes on each other: in order, or cut", r.cut.length > 0 || (at(chain[0].id) <= at(chain[2].id) && at(chain[1].id) <= at(chain[2].id)));
}

part("a text");
{
  const bar = (x) => rect(x, -10, x + 5, 10)[0], word = Array.from({ length: 16 }, (_, i) => bar(-80 + i * 10)), o = makeObject({ kind: "text", rings: word, text: { value: "IIIIIIIIIIIIIIII" }, fill: { type: "auto", color: "#1d3b8a" } }), d = design(o), p = planHoopings(d.objects, { w: 100, h: 60 });
  check("no letter is cut", !p.cut.length && p.places.length === 2 && p.places.every((q) => q.objects.every((x) => !x.clip)));
  check("every letter once", p.places.flatMap((q) => q.objects.filter((x) => x.kind === "text").flatMap((x) => x.rings)).length === 16);
  check("in the order they are read", p.places.every((q) => { const xs = q.objects.filter((x) => x.kind === "text").flatMap((x) => worldRings(x).map((r) => r[0][0])); return xs.every((x, i) => !i || x > xs[i - 1]); }));
}

part("the crosses");
{
  const d = design(shape(rect(-80, -20, 80, 20))), hoop = { w: 100, h: 100 }, p = planHoopings(d.objects, hoop), s = sewHoopings(d, hoop), [a, b] = s.places;
  check("two, in both hoops, off the design", p.crosses.length === 2 && !p.places[1].over && p.crosses.every(([x, y]) => p.places.every((q) => x - SPLIT.arm >= q.box[0] && x + SPLIT.arm <= q.box[2] && y - SPLIT.arm >= q.box[1] && y + SPLIT.arm <= q.box[3]) && Math.abs(y) > 20 + SPLIT.arm), JSON.stringify(p.crosses));
  check("far apart", Math.hypot(p.crosses[0][0] - p.crosses[1][0], p.crosses[0][1] - p.crosses[1][1]) >= 40);
  const hex = (t) => `#${[t.r, t.g, t.b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  check("last in the first place, first in the second", hex(a.threads[a.threads.length - 1]) === CROSS_COLOR && hex(b.threads[0]) === CROSS_COLOR && hex(b.threads[b.threads.length - 1]) !== CROSS_COLOR);
  const same = (q) => linesOf(q.flat, q.threads, (h) => h === CROSS_COLOR).map((l) => bboxOf([l]).map((v) => v.toFixed(0)).join()).sort().join(" ");
  check("at the same spots", same(a) === same(b) && same(a).split(" ").length === 4, same(a));
  const first = b.stops[0];
  check("the machine stands still after them", first && first.jobs[0].what === "look" && b.flat[first.at * 3 + 2] === CMD.STOP && b.flat[first.at * 3 + 5] === CMD.COLOR_CHANGE && !a.stops.length);
  const steps = summarize(b.flat, b.threads, { stops: b.stops }).steps;
  check("and the list of steps says so", steps.length === 2 && !steps[0].stop && steps[1].stop && steps[1].stop.jobs[0].what === "look");
  const beside = planHoopings(design(shape(rect(-80, -40, 80, 40))).objects, { w: 100, h: 100 });
  check("ten millimetres beside the design are enough for them", !beside.places[1].over && beside.crosses.every(([, y]) => Math.abs(y) - SPLIT.arm > 40.4), JSON.stringify(beside.crosses));
  const full = planHoopings(design(shape(rect(-80, -50, 80, 50))).objects, { w: 100, h: 102 });
  check("no room beside the design: they come to lie on it, and it says so", full.places[1].over && full.crosses.length === 2);
}

part("a big design");
{
  const list = [shape(rect(-150, -150, 150, 150), "#f0e0c0", { spacing: 1.2 })];
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) list.push(shape(oval(-128 + i * 32, -128 + j * 32, 11), i % 2 ? "#1d3b8a" : "#c4122f"));
  const t0 = performance.now(), d = design(...list), hoop = { w: 130, h: 180 }, p = planHoopings(d.objects, hoop), ms = performance.now() - t0;
  check("nine or fewer places", p.places.length === 6, p.places.length);
  check("only the background is cut", p.cut.length === 1, p.cut.length);
  check("each circle once", p.places.flatMap((q) => q.objects.filter((o) => o.name !== "Crosses" && !o.clip)).length === 81);
  check("each place after the first is put by one before it", p.places.every((q, i) => (i ? q.from !== null && q.from < i : q.from === null)));
  check("planned quickly", ms < 3000, ms.toFixed(0));
  const area = p.places.flatMap((q) => q.objects.filter((o) => o.clip).map((o) => { const c = o.clip, w = rect(c.x0 ?? -999, c.y0 ?? -999, c.x1 ?? 999, c.y1 ?? 999); return intersectRings(worldRings(o), w).reduce((s, r) => s + ringArea(r), 0); })).reduce((s, v) => s + v, 0);
  check("the parts of the background make all of it", area >= 90000 && area < 90000 * 1.03, area.toFixed(0));
}

part("one long stitch pattern through a window");
{
  const row = [[-50, 0], [50, 0]], [r] = clipRuns([{ pts: row, kind: "x", join: true, connectMax: 9 }], { x0: -10, x1: 10, y0: null, y1: null });
  check("a stitch is cut at both sides", r && r.pts.length === 2 && Math.abs(r.pts[0][0] + 10) < 1.2 && Math.abs(r.pts[1][0] - 10) < 1.2 && r.kind === "x" && r.join === true, JSON.stringify(r));
  check("outside, nothing", clipRuns([{ pts: [[20, 0], [30, 0], [30, 5]] }], { x0: -10, x1: 10, y0: null, y1: null }).length === 0);
  check("open on all sides, as it was", JSON.stringify(clipRuns([{ pts: [[0, 0], [3, 1], [5, 5]] }], { x0: null, x1: null, y0: null, y1: null })[0].pts) === "[[0,0],[3,1],[5,5]]");
  const back = clipRuns([{ pts: [[0, 0], [30, 0], [30, 9], [0, 9]] }], { x0: null, x1: 10, y0: null, y1: null });
  check("out and back in far away: two pieces", back.length === 2);
}

part("as the page asks for it");
{
  const d = design(shape(rect(-80, -20, 80, 20)), shape(oval(0, 0, 9), "#c4122f")), { result, transfer } = run("parts", { design: d, options: { hoop: { w: 100, h: 100 } } });
  check("the parts, their stitches ready to hand over", result.places.length === 2 && transfer.length === 2 && result.places.every((q) => q.flat instanceof Int32Array && q.threads.length >= 2));
  check("the same again", JSON.stringify(run("parts", { design: d, options: { hoop: { w: 100, h: 100 } } }).result.places.map((q) => [...q.flat])) === JSON.stringify(result.places.map((q) => [...q.flat])));
  check("the pieces of a shape are not lost", islandsOf(d.objects[0].rings).length === 1);
}

console.log(failed ? `\n${failed} of ${total} FAILED` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
