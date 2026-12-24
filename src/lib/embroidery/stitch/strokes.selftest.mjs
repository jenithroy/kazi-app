/**
 * Checks of satin for the strokes of a flat picture (strokes.js) and of the gaps and holes it has to keep open (geometry/gaps.js). The shapes are our own drawings.
 * Run: node src/lib/embroidery/stitch/strokes.selftest.mjs
 */
import { differenceRings, unionShapes } from "../geometry/clip.js";
import { islandsOf, ringArea, signedArea } from "../geometry/poly.js";
import { openHoles, tightShare } from "../geometry/gaps.js";
import { checkStitches } from "./checks.js";
import { generate } from "./engine.js";
import { coverageOf } from "./quality.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const bar = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
const oval = (x, y, a, b, n = 72) => Array.from({ length: n }, (_, i) => [x + a * Math.cos((i / n) * 2 * Math.PI), y + b * Math.sin((i / n) * 2 * Math.PI)]);
const ring = (x, y, a, b, w) => differenceRings([oval(x, y, a, b)], [oval(x, y, a - w, b - w)]);
const at = (rings, dx, dy = 0, k = 1) => rings.map((r) => r.map(([x, y]) => [x * k + dx, y * k + dy]));

/** A shape as the page makes it from a flat picture: with the thin line along its edge that closes the ends of the rows. */
let made = 0;
const shape = (rings, more = {}) => ({ id: `s${++made}`, name: `shape ${made}`, kind: "shape", visible: true, rings, transform: { x: 0, y: 0, sx: 1, sy: 1, rot: 0 }, source: "image", flat: true, fill: { type: "auto", color: "#1d3b8a", angle: 45, inset: 0.3 }, stroke: { type: "run", color: "#1d3b8a", width: 0.4, len: 3, position: "center", inset: 0.2 }, ...more });
const sew = (objects, settings = {}) => generate({ objects, settings: { sewing: 2, ...settings } });
const kinds = (g, o) => [...new Set(g.info.filter((i) => !o || i.objectId === o.id).map((i) => i.kind))].join("+");
const stitches = (g) => g.pattern.stitches.length;

part("gaps and holes");
{
  const comb = (slot) => unionShapes([bar(0, 0, 12, 2), ...[0, 1, 2, 3].map((i) => bar(i * (2 + slot), 0, i * (2 + slot) + 2, 9))]);
  check("slots of 0.4 mm are tight", tightShare(comb(0.4), 0.6) > 0.3, tightShare(comb(0.4), 0.6).toFixed(2));
  check("gaps of 1.2 mm are not", tightShare(comb(1.2), 0.6) < 0.05, tightShare(comb(1.2), 0.6).toFixed(2));
  check("two shapes close together count as well", tightShare([...bar(0, 0, 3, 9), ...bar(3.4, 0, 6.4, 9)], 0.6) > 0.3);
  const size = (outer, hole) => { const is = islandsOf(differenceRings(outer, hole))[0], s = [is.outer, ...is.holes], o = openHoles(s); return [ringArea(s[1]), ringArea(o[1]), signedArea(s[1]) > 0 === signedArea(o[1]) > 0]; };
  const thick = size(bar(0, 0, 6, 6), bar(2, 2.6, 4, 3.4)), thin = size(bar(0, 0, 3.2, 2), bar(0.6, 0.6, 2.6, 1.4)), big = size(bar(0, 0, 9, 9), bar(2, 2, 7, 7));
  check("a small hole in thick strokes is opened up", thick[1] > 1.3 * thick[0] && thick[1] < 1.8 * thick[0] && thick[2], thick.join());
  check("next to thin strokes it stays", Math.abs(thin[1] - thin[0]) < 0.01, thin.join());
  check("a big hole stays", Math.abs(big[1] - big[0]) < 0.01, big.join());
}

const petal = differenceRings([oval(0, 0, 9, 20)], [oval(0.2, 0.6, 8, 18.4)]);
part("strokes of a logo");
{
  const cases = { "a ring 3 mm wide": ring(0, 0, 20, 20, 3), "a petal, thin and thick": petal, "a square frame": differenceRings(bar(0, 0, 40, 40), bar(2.5, 2.5, 37.5, 37.5)), "a bar": bar(0, 0, 30, 3), "an L": unionShapes([bar(0, 0, 3, 24), bar(0, 21, 18, 24)]) };
  for (const [name, rings] of Object.entries(cases)) {
    const o = shape(rings), g = sew([o]), c = checkStitches(g.pattern.stitches.flat()), paths = [[]];
    for (const [x, y, cmd] of g.pattern.stitches) { if (cmd === 0) paths[paths.length - 1].push([x / 10, y / 10]); else paths.push([]); }
    const cov = coverageOf(paths.filter((p) => p.length > 1), rings, { threadMm: 0.45, res: 8 });
    check(`${name}: satin, all of it covered, no line along the edge`, kinds(g) === "satin" && cov.covered > 0.97, `${kinds(g)} ${cov.covered.toFixed(3)}`);
    check(`${name}: no crowded holes, no long stitch`, !c.piledUp.some((p) => p.holes > 18) && !c.tooLong, `${c.piledUp.map((p) => p.holes)} long ${c.tooLong}`);
  }
  const wide = shape(bar(0, 0, 40, 25)), blob = shape([oval(0, 0, 6, 5)]), g = sew([wide]);
  check("a wide field is filled, and keeps the line along its edge", kinds(g) === "tatami" && stitches(g) > stitches(sew([{ ...wide, stroke: { type: "none" } }])), kinds(g));
  check("a blob is filled", kinds(sew([blob])) === "tatami", kinds(sew([blob])));
  const o = shape(petal), rows = kinds(sew([{ ...o, flat: undefined }]));
  check("a patch of a photograph is not looked at", rows !== "satin", rows);
  const before = (more) => JSON.stringify(sew([{ ...o, ...more }, shape(at(ring(0, 0, 5, 7, 2), 30))], { sewing: 1 }).pattern.stitches);
  check("in a design made before nothing changes", before({}) === before({ flat: undefined }));
  check("rows that a person chose stay rows", kinds(sew([{ ...o, fill: { ...o.fill, type: "tatami" } }])) === "tatami");
  check("a line along the edge in another colour stays", stitches(sew([{ ...o, stroke: { ...o.stroke, color: "#c8102e" } }])) > stitches(sew([o])) + 40);
}

part("a flower drawn with a brush");
{
  // Four petals side by side: outlines that swell and thin out, one of them thinner than the others, one taken for four letters that touch.
  const leaf = (w, h, thick, thin) => differenceRings([oval(0, 0, w, h)], [oval((thin - thick) / 2, 0, w - (thick + thin) / 2, h - (thick + thin) / 2)]);
  const read = (k, size) => ({ letters: { block: 3, stroke: 0.7 * k, cap: size * k, n: 4, refined: 1, size: size * k } });
  const flower = (k, more = {}) => [[leaf(5, 13, 1.35, 0.3), 0], [leaf(5, 12, 1.1, 0.2), 12], [leaf(4.6, 11, 1.3, 0.3), 24], [leaf(5, 13, 1.35, 0.35), 36]].map(([r, x], i) => shape(at(r, x * k, 0, k), i === 1 ? more : {}));
  const how = (list) => { const g = sew(list); return list.map((o) => kinds(g, o)).join(); }, all = (list, kind) => how(list).split(",").every((k) => k === kind);
  check("all of them are satin, the thinnest too", all(flower(1), "satin"), how(flower(1)));
  check("and when it was taken for four small letters that touch", all(flower(1, read(1, 5)), "satin"), how(flower(1, read(1, 5))));
  check("lettering that small by itself is not satin", !how([shape(leaf(5, 12, 1.1, 0.2), read(1, 5))]).includes("satin"));
  check("so small that they are thin lines, all of them are lines", all(flower(0.6), "line") && all(flower(0.6, read(0.6, 8)), "line"), `${how(flower(0.6))} ${how(flower(0.6, read(0.6, 8)))}`);
  check("a brush stroke by itself is satin, though thin on average", how([shape(leaf(5, 13, 1.25, 0.1))]) === "satin", how([shape(leaf(5, 13, 1.25, 0.1))]));
  const wire = [0, 12, 24].map((x) => shape(ring(x, 0, 5, 12, 0.55)));
  check("rings as thin as a wire stay lines", new Set(how(wire).split(",")).size === 1 && how(wire).startsWith("line"), how(wire));
  // (holes of 0.7 mm in a stroke of 1.6 mm: the columns on both sides close them)
  const cut = (n, more) => how([shape(differenceRings(bar(0, 0, 30, 1.6), Array.from({ length: n }, (_, i) => oval(2 + (26 * i) / (n - 1), 0.8, 0.35, 0.35, 24))), more)]);
  check("two holes that no thread leaves open do not turn a stroke into rows", cut(2) === "satin", cut(2));
  check("a row of them does: they are what the drawing is about", !cut(16).includes("satin"), cut(16));
  check("and so do two in a word that is one piece: they are those of its letters", !cut(2, read(1, 9)).includes("satin"), cut(2, read(1, 9)));
}

part("words in a picture");
{
  const O = ring(3, -4, 3, 4, 1.1), I = bar(0, -8, 1.2, 0), N = unionShapes([bar(0, -8, 1.2, 0), bar(4.4, -8, 5.6, 0), [[[0, -8], [1.5, -8], [5.6, 0], [4.1, 0]]]]), T = unionShapes([bar(0, -8, 6, -6.8), bar(2.4, -8, 3.6, 0)]);
  const line = (y, k, size, more = {}) => { let x = 0; return [[N, 5.6], [I, 1.2], [O, 6], [T, 6], [O, 6], [N, 5.6]].map(([r, w]) => { const o = shape(at(r, x, y, k), { letters: { block: 0, stroke: 1.15 * k, cap: 8 * k, n: 12, refined: 1, size }, ...more }); x += (w + 1.4) * k; return o; }); };
  const big = line(0, 1, 8), small = line(12, 0.6, 4.8), g = sew([...big, ...small]), of = (list) => [...new Set(list.map((o) => kinds(g, o)))].join();
  check("letters of 8 mm are satin, all of them", of(big) === "satin", of(big));
  check("the line of 4.8 mm under them is rows, all of it", !of(small).includes("satin") && !of(small).includes(","), of(small));
  const stems = [0, 3, 6, 9].map((x) => shape(at(I, x), { letters: big[0].letters })), dots = stems.map((_, i) => shape([oval(0.6 + 3 * i, -9.6, 0.75, 0.75, 24)], { letters: big[0].letters })), bare = dots.map((o) => ({ ...o, stroke: { type: "none" }, fill: { ...o.fill, inset: undefined } }));
  check("the dots of four i belong to their word: filled to their edge, without a line around them", stitches(sew([...stems, ...dots])) === stitches(sew([...stems, ...bare])), `${stitches(sew([...stems, ...dots]))} ${stitches(sew([...stems, ...bare]))}`);
  const shrunk = big.map((o) => ({ ...o, transform: { ...o.transform, sx: 0.6, sy: 0.6 } }));
  check("made smaller by hand they are rows as well", !kinds(sew(shrunk)).includes("satin"), kinds(sew(shrunk)));
  const slab = (x) => differenceRings(bar(x, -9, x + 4.2, 0), bar(x + 1.85, -7, x + 2.35, -2)), heavy = [0, 4.5, 9, 13.5].map((x) => shape(slab(x), { letters: { block: 0, stroke: 1.9, cap: 9, n: 4, refined: 1, size: 9 } }));
  check("a heavy narrow face is filled: satin would close its slots", kinds(sew(heavy)) === "tatami", kinds(sew(heavy)));
  // a big word is not found as lettering: its letters are shapes that look alike and stand side by side
  const E = unionShapes([bar(0, -15, 4.6, 0), bar(0, -15, 13, -11), bar(0, -9.4, 9, -5.8), bar(0, -4, 13, 0)]), S5 = unionShapes([bar(0, -15, 4.4, 0), bar(-2, -15, 6.4, -11.4), bar(-2, -3.6, 6.4, 0)]), J = bar(0, -15, 4.2, 0);
  const row = [[E, 0], [S5, 17], [J, 25], [E, 31]].map(([r, x]) => shape(at(r, x))), w = sew(row), all = new Set(row.map((o) => kinds(w, o)));
  check("the letters of a big word are sewn alike", all.size === 1, [...all].join());
  check("one of them alone may be satin", kinds(sew([row[2]])) === "satin", kinds(sew([row[2]])));
}

console.log(`\n${failed ? `${failed} of ${total} FAILED` : `all ${total} checks passed`}`);
process.exit(failed ? 1 : 0);
