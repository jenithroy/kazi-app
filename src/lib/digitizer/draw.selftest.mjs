/** Checks for what is drawn by hand (draw.js). Run with `node src/lib/digitizer/draw.selftest.mjs`. */
import { column, endNear, freehand, goOn, holesAsPoints, isStitches, stitchRuns, stitchShapes, strokePoints } from "./draw.js";
import { nodesOf } from "./points.js";
import { engineDesign, makeObject, newDesign, parseDesign, serializeDesign } from "./model.js";
import { joinShapes } from "./shapes.js";
import { generate } from "../embroidery/stitch/engine.js";
import { CMD } from "../embroidery/pattern.js";
import { ringArea } from "../embroidery/geometry/poly.js";

let passed = 0, failed = 0;
const check = (name, yes, more = "") => { if (yes) passed++; else { failed++; console.log("FAIL", name, more); } };
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const noise = (i) => ((Math.sin(i * 12.9898) * 43758.5453) % 1) * 0.12;
const flatOf = (g) => g.pattern.stitches.flatMap((s) => [s[0], s[1], s[2]]);

{ // a stroke
  const wave = Array.from({ length: 200 }, (_, i) => [i * 0.2 + noise(i), 6 * Math.sin(i * 0.06) + noise(i + 500)]), line = freehand(wave, { k: 6 });
  check("a stroke becomes a line", line && line.length > 10);
  check("it begins and ends where it was drawn", dist(line[0], wave[0]) < 0.01 && dist(line[line.length - 1], wave[199]) < 0.01);
  const off = Math.max(...line.map((p) => Math.min(...wave.map((q) => dist(p, q)))));
  check("it stays near the pointer's way", off < 0.8, off.toFixed(2));
  const little = strokePoints(wave, 0.2).length, much = strokePoints(wave, 1.4).length;
  check("more smoothing, fewer points", much < little, `${much} ${little}`);
  const corner = [...Array.from({ length: 40 }, (_, i) => [i * 0.5, 0]), ...Array.from({ length: 40 }, (_, i) => [19.5, i * 0.5])], sharp = strokePoints(corner, 0.5).filter((p) => !p[2]);
  check("a sharp corner stays a corner", sharp.some((p) => dist(p, [19.5, 0]) < 1), JSON.stringify(sharp));
  const round = Array.from({ length: 121 }, (_, i) => { const a = (i / 120) * 2 * Math.PI; return [10 * Math.cos(a), 10 * Math.sin(a)]; }), disc = freehand(round, { k: 6, closed: true });
  check("a closed stroke becomes an outline", disc && Math.abs(ringArea(disc) / (Math.PI * 100) - 1) < 0.05, disc && ringArea(disc).toFixed(1));
  check("a dot is nothing", freehand([[0, 0], [0.1, 0], [0.1, 0.1]], { k: 6 }) === null && freehand([[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]], { k: 6, closed: true }) === null);
}
{ // satin by pairs
  const straight = [[0, 0, 0], [0, 6, 0], [10, 0, 0], [10, 6, 0], [20, 0, 0], [20, 6, 0]], zig = [[0, 0, 0], [0, 6, 0], [10, 6, 0], [10, 0, 0], [20, 0, 0], [20, 6, 0]], a = column(straight), b = column(zig);
  check("pairs make a column", a && Math.abs(ringArea(a.ring) - 120) < 0.01 && a.guides.length === 3, a && ringArea(a.ring));
  check("clicked across and back: the same column", b && Math.abs(ringArea(b.ring) - 120) < 0.01 && b.guides.every(([p, q]) => p[0] === q[0]), JSON.stringify(b && b.guides));
  const tip = column([...straight, [26, 3, 0]]);
  check("an odd last point is a tip", tip && tip.guides.length === 3 && tip.ring.filter((p) => dist(p, [26, 3]) < 1e-9).length === 1, JSON.stringify(tip));
  check("two points are nothing yet", column(straight.slice(0, 2)) === null);
  const o = makeObject({ name: "s", rings: [a.ring], fill: { type: "pairs", color: "#224466" } }), at = o.transform, own = { ...o, fill: { ...o.fill, underlay: "none", guides: a.guides.map((g) => g.map(([x, y]) => [x - at.x, y - at.y])) } };
  const g = generate(engineDesign(newDesign({ objects: [own] }))), st = g.pattern.stitches.filter((s) => s[2] === CMD.STITCH), wide = st.slice(1).filter((s, i) => Math.abs(s[1] - st[i][1]) > 45);
  check("the stitches go across from side to side", wide.length > 40, wide.length);
  check("they lie as close as asked", Math.abs(st.length / (20 / 0.18) - 1) < 0.35, st.length);
}
{ // going on with a line
  const line = [[0, 0], [10, 0]];
  check("at the end", JSON.stringify(goOn(line, "last", [[10, 0], [15, 5]])) === "[[0,0],[10,0],[15,5]]");
  check("at the beginning", JSON.stringify(goOn(line, "first", [[0, 0], [-5, 5], [-9, 5]])) === "[[-9,5],[-5,5],[0,0],[10,0]]");
  const e = endNear([line, [[30, 0], [40, 0]]], [29, 0.5], 2);
  check("the nearest end is found", e && e.line === 1 && e.end === "first");
  check("nothing in reach, nothing found", endNear([line], [5, 0], 2) === null);
}
{ // stitches as they are
  const shape = makeObject({ name: "leaf", rings: [[[0, 0], [30, 0], [30, 12], [0, 12]]], fill: { type: "tatami", color: "#aa3300" }, stroke: { type: "run", color: "#003355" } });
  const g = generate(engineDesign(newDesign({ objects: [shape] }))), flat = flatOf(g), list = stitchShapes(flat, g.pattern.threads, "leaf");
  check("one shape for each thread", list.length === 2 && list.every(isStitches), list.length);
  check("they have the threads' colours", list[0].stroke.color.toLowerCase() === "#aa3300" && list[1].stroke.color.toLowerCase() === "#003355", list.map((o) => o.stroke.color).join());
  const holes = (f) => stitchRuns(f).map((t) => t.runs.map((r) => r.map((p) => p.map((v) => Math.round(v * 10)).join()).join(" ")));
  const again = generate(engineDesign(newDesign({ objects: list }))), was = holes(flat), now = holes(flatOf(again));
  check("sewn again they are the same stitches", JSON.stringify(was) === JSON.stringify(now), `${was.flat().length} runs, ${now.flat().length} runs`);
  const back = parseDesign(serializeDesign(newDesign({ objects: list })));
  check("they are kept in the design's file", back.objects.length === 2 && back.objects[0].stroke.type === "single" && back.objects[0].rings.every((r, i) => r.length === list[0].rings[i].length && r.every((p, k) => dist(p, list[0].rings[i][k]) < 0.006)));
  holesAsPoints(list[0]);
  check("every needle hole is a point", list[0].rings.every((l) => nodesOf(l, false).length === l.length));
}
{ // lines sewn as one
  const lines = [[[0, 0], [20, 0]], [[10, -8], [10, 8]], [[0, 0], [0, 10]]].map((l, i) => ({ ...makeObject({ name: `l${i}`, rings: [l], fill: { type: "none" }, stroke: { type: "run", color: "#111111" } }), open: true }));
  const one = joinShapes(lines), sew = (o) => { const f = flatOf(generate(engineDesign(newDesign({ objects: o })))); let cuts = 0; for (let i = 2; i < f.length; i += 3) if (f[i] === CMD.TRIM) cuts++; return { cuts, runs: stitchRuns(f)[0].runs }; };
  check("joined lines stay lines, and two that share an end are one", one && one.open && one.rings.length === 2, one && one.rings.length);
  const linked = sew([{ ...one, stroke: { ...one.stroke, type: "linked" } }]), apart = sew(lines);
  check("they are sewn without a cut between them", linked.runs.length === 1 && apart.runs.length > 1, `${linked.runs.length} ${apart.runs.length}`);
}
console.log(failed ? `${failed} FAILED, ${passed} passed` : `all ${passed} draw checks passed`);
process.exit(failed ? 1 : 0);
