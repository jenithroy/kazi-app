/**
 * Checks of the rules new designs are sewn by (`sewing` 2 in engine.js): one way through a letter without a cut (branch.js), bare spots (bare.js), whole words alike (word.js); and that a design
 * without the number gives the stitches it always gave. The letters are our own drawings. Run: node src/lib/embroidery/stitch/letters.selftest.mjs
 */
import { unionShapes, differenceRings } from "../geometry/clip.js";
import { bboxOf, distanceToRings, islandsOf, pointInRings } from "../geometry/poly.js";
import { coverBare, splitLong } from "./bare.js";
import { closest } from "./word.js";
import { coverageOf } from "./quality.js";
import { unsewnPatches } from "./rescue.js";
import { satinIsland } from "./satin.js";
import { generate } from "./engine.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const bar = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
const poly = (...p) => [p];
const oval = (x, y, a, b, n = 72) => Array.from({ length: n }, (_, i) => [x + a * Math.cos((i / n) * 2 * Math.PI), y + b * Math.sin((i / n) * 2 * Math.PI)]);
const ring = (x, y, a, b, w, thin = w) => differenceRings([oval(x, y, a, b)], [oval(x, y, a - w, b - thin)]);
const half = (r, x) => differenceRings(r, bar(-99, -99, x, 99));

// Letters 14 mm high (y down, foot at 0), strokes about 2.6 mm.
const L = {
  I: bar(0, -14, 2.6, 0),
  r: unionShapes([bar(0, -10, 2.6, 0), differenceRings(half(ring(3.4, -5.4, 5, 5, 2.6), 1.2), bar(-9, -5.6, 20, 9))]),
  b: unionShapes([bar(0, -14, 2.6, 0), ring(4.4, -4.8, 4.8, 4.8, 2.4)]),
  d: unionShapes([bar(6.8, -14, 9.4, 0), ring(5, -4.8, 4.8, 4.8, 2.4)]),
  E: unionShapes([bar(0, -14, 2.6, 0), bar(0, -14, 8, -11.6), bar(0, -8.2, 7, -5.8), bar(0, -2.4, 8, 0)]),
  A: unionShapes([poly([4.2, -14], [7, -14], [2.8, 0], [0, 0]), poly([4.2, -14], [7, -14], [11.2, 0], [8.4, 0]), bar(2, -5.6, 9, -3.4)]),
  B: unionShapes([bar(0, -14, 3, 0), half(ring(2, -10.4, 7, 3.6, 3.2, 1.1), 2), half(ring(2, -3.9, 8, 3.9, 3.6, 1.1), 2)]), // (thick at the side, thin above and below)
  O: ring(6, -7, 6, 7, 2.6),
  T: unionShapes([bar(0, -14, 10, -11.4), bar(3.7, -14, 6.3, 0)]),
  N: unionShapes([bar(0, -14, 2.5, 0), bar(8, -14, 10.5, 0), poly([0, -14], [2.9, -14], [10.5, 0], [7.6, 0])]),
};
const letters = Object.entries(L);
const word = (list, gap = 1.6) => { let x = 0; const out = []; for (const c of list) { const b = bboxOf(L[c]); out.push(...L[c].map((r) => r.map(([px, py]) => [px - b[0] + x, py]))); x += b[2] - b[0] + gap; } return out; };
const text = (rings, more = {}) => ({ id: "w", name: "word", kind: "text", visible: true, rings, transform: { x: 0, y: 0, sx: 1, sy: 1, rot: 0 }, fill: { type: "auto", color: "#1d3b8a", ...more } });
const sew = (rings, sewing, more) => generate({ objects: [text(rings, more)], settings: { sewing } });
const cutsOf = (g) => g.pattern.stitches.filter((s) => s[2] === 2).length;
const pathsOf = (g) => { const out = []; let cur = []; for (const [x, y, c] of g.pattern.stitches) { if (c === 0) cur.push([x / 10, y / 10]); else { if (cur.length > 1) out.push(cur); cur = [[x / 10, y / 10]]; } } if (cur.length > 1) out.push(cur); return out; };
const bareOf = (rings, paths, least = 0.12, half = 0.3) => unsewnPatches(rings, paths, { half, erode: 0.12, minArea: least, cell: 0.1 });
const outBy = (shape, pts) => Math.max(0, ...pts.map((p) => (pointInRings(p[0], p[1], shape) ? 0 : distanceToRings(p[0], p[1], shape))));

part("one way through a letter");
for (const [name, rings] of letters) {
  const is = islandsOf(rings)[0], shape = [is.outer, ...is.holes], box = bboxOf(shape), start = [box[0] - 1, box[3]], goal = [box[2] + 1, box[3] - 3], s = satinIsland(shape, { branch: true, start, goal }), all = s.parts.flat();
  check(`${name}: one piece of thread`, s.parts.length === 1 && s.paths.length === 1, s.parts.length);
  const far = Math.max(...s.paths[0].map((p, i, l) => (i ? Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0)));
  check(`${name}: no stitch over 7.6 mm, none past the edge by more than a thread`, far < 7.6 && outBy(shape, s.paths[0]) < 0.45, `${far.toFixed(1)} ${outBy(shape, s.paths[0]).toFixed(2)}`);
  // every run has satin over it that is sewn later
  let open = 0;
  all.forEach((p, i) => { if (p.top) return; const later = all.slice(i + 1).filter((q) => q.top).map((q) => q.pts); for (let k = 1; k < p.pts.length; k++) { const m = [(p.pts[k][0] + p.pts[k - 1][0]) / 2, (p.pts[k][1] + p.pts[k - 1][1]) / 2]; let near = 9; for (const t of later) for (let j = 1; j < t.length; j++) { const a = t[j - 1], b = t[j], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = Math.max(0, Math.min(1, ((m[0] - a[0]) * (b[0] - a[0]) + (m[1] - a[1]) * (b[1] - a[1])) / (l * l))); near = Math.min(near, Math.hypot(a[0] + (b[0] - a[0]) * u - m[0], a[1] + (b[1] - a[1]) * u - m[1])); } if (near > 0.6) open++; } });
  check(`${name}: every run lies under satin`, open <= 1, open);
  const last = s.paths[0][s.paths[0].length - 1], first = s.paths[0][0];
  check(`${name}: from the side it comes in to the side it leaves`, Math.hypot(first[0] - start[0], first[1] - start[1]) < 6 && last[0] > (box[0] + box[2]) / 2 - 1.5, `${first.map((v) => v.toFixed(1))} to ${last.map((v) => v.toFixed(1))}`);
}

part("bare spots");
for (const [name, rings] of letters) {
  const is = islandsOf(rings)[0], shape = [is.outer, ...is.holes], s = satinIsland(shape, { branch: true, start: [0, 0], spacing: 0.2 }), before = bareOf(shape, s.tops, 0.1, 0.22), c = coverBare(s, shape, { spacing: 0.2 }), after = bareOf(shape, c.tops, 0.1, 0.22);
  check(`${name}: ${before.length ? `${before.length} bare, none after` : "nothing bare"}`, after.length === 0 && c.paths.length === s.paths.length, after.map((p) => p.area.toFixed(2)).join());
  check(`${name}: the satin that was there is as it was`, s.tops.every((t, i) => JSON.stringify(t) === JSON.stringify(c.tops[i])) && (before.length === 0 || c !== s));
  const wide = satinIsland(shape, { branch: true, start: [0, 0], spacing: 0.5 }), extra = coverBare(wide, shape, { spacing: 0.5 }).tops.slice(wide.tops.length).flat().length;
  check(`${name}: open satin stays open`, extra <= 24, extra);
}
{
  const bareOld = letters.filter(([, rings]) => { const is = islandsOf(rings)[0], shape = [is.outer, ...is.holes]; return bareOf(shape, satinIsland(shape, {}).tops, 0.2).length > 0; }).map((l) => l[0]);
  check("letters have bare spots by the old rules (so these are real cases)", bareOld.length >= 2, bareOld.join());
  const long = splitLong([[0, 0], [15, 0], [15, 3]]);
  check("a long stitch gets needle holes on the way", long.length === 5 && long.every((p, i) => !i || Math.hypot(p[0] - long[i - 1][0], p[1] - long[i - 1][1]) <= 7));
}

part("words");
{
  const rings = word("bABdEr"), now = sew(rings, 2), old = sew(rings, 1), w = rings;
  check("all the letters are satin", now.info.every((i) => i.kind === "satin") && now.info.length === 6, now.info.map((i) => i.kind).join());
  check("no thread is cut inside a letter", cutsOf(now) <= 6 && cutsOf(old) >= 12, `${cutsOf(now)} now, ${cutsOf(old)} before`);
  check("nothing bare, and it was", bareOf(w, pathsOf(now), 0.2).length === 0 && bareOf(w, pathsOf(old), 0.2).length > 0, bareOf(w, pathsOf(now), 0.2).length);
  check("not many more stitches", now.pattern.stitches.length < old.pattern.stitches.length * 1.5, `${old.pattern.stitches.length} to ${now.pattern.stitches.length}`);
  const big = word("bOE").map((r) => r.map(([x, y]) => [x * 2.4, y * 2.4])), wide = sew(big, 2);
  check("strokes that are too wide: the whole word is filled", wide.info.every((i) => i.kind === "tatami"), wide.info.map((i) => i.kind).join());
  const dot = [...word("Ir"), oval(0.9, -17, 1.3, 1.3, 40)], d = sew(dot, 2);
  check("a dot does not make a word a fill", d.info.filter((i) => i.kind === "satin").length === 2 && d.info.length === 3, d.info.map((i) => i.kind).join());
  check("asked for a fill, it is a fill", sew(rings, 2, { type: "tatami" }).info.every((i) => i.kind === "tatami"));
  check("the nearest place of the next letter", JSON.stringify(closest([[0, 0], [2, 0]], [[9, 9], [3, 0]])) === "[3,0]");
  check("the same again", JSON.stringify(sew(rings, 2).pattern.stitches) === JSON.stringify(now.pattern.stitches));
}

part("the arms of a K, however they slant");
{
  // (a middle line that slants by about 45° is two pixels thick from step to step, and the whole arm was taken for one junction and lost)
  const K = (deg, s) => { const a = (deg * Math.PI) / 180, w = 1.7 * s, c = Math.cos(a), n = Math.sin(a), len = 6.5 * s, x = 1.1 * s, arm = (d) => [[x, -4.2 * s], [x + len * c, -4.2 * s + d * len * n]].flatMap(([px, py], i) => (i ? [[px - (w / 2) * n * d, py + (w / 2) * c], [px + (w / 2) * n * d, py - (w / 2) * c]] : [[px + (w / 2) * n * d, py - (w / 2) * c], [px - (w / 2) * n * d, py + (w / 2) * c]])); return unionShapes([bar(0, -8 * s, w, 0), [arm(-1)], [arm(1)]]); };
  const short = [];
  let old = 0;
  for (const s of [0.62, 0.8, 1, 1.5]) for (let deg = 36; deg <= 56; deg += 2) {
    const is = islandsOf(K(deg, s))[0], shape = [is.outer, ...is.holes], a = (deg * Math.PI) / 180, tips = [-1, 1].map((d) => [1.1 * s + 6.2 * s * Math.cos(a), -4.2 * s + d * 6.2 * s * Math.sin(a)]);
    const far = (sat) => Math.max(...tips.map((t) => Math.min(...sat.tops.flat().map((q) => Math.hypot(q[0] - t[0], q[1] - t[1])))));
    if (far(satinIsland(shape, { branch: true, spacing: 0.2 })) > 1.2 * s) short.push(`${deg}° x${s}`);
    if (far(satinIsland(shape, { spacing: 0.2 })) > 1.2 * s) old++;
  }
  check("both arms are satin to their ends", !short.length, short.join());
  check("(by the old rules some were lost)", old > 0, old);
}

part("small letters");
{
  const sized = (rings, cap, k) => ({ ...text(rings.map((r) => r.map(([x, y]) => [x * k, y * k]))), cap }), go = (o) => generate({ objects: [o], settings: { sewing: 2 } }), kinds = (g) => [...new Set(g.info.map((i) => i.kind))].join("+");
  const w = word("bdOE");
  for (const [cap, want] of [[5, "tatami"], [6.4, "tatami"], [6.5, "satin"], [8, "satin"], [10, "satin"]]) check(`${cap} mm: ${want === "satin" ? "satin columns" : "rows"}`, kinds(go(sized(w, cap, cap / 14))) === want, kinds(go(sized(w, cap, cap / 14))));
  check("a text made smaller by hand counts as small", kinds(go({ ...sized(w, 14, 1), transform: { x: 0, y: 0, sx: 0.4, sy: 0.4, rot: 0 } })) === "tatami");
  // A narrow heavy face: satin would close its holes, so it is filled, and the holes stay. (When they are wide enough for it, satin again.)
  const narrow = (h) => differenceRings(bar(0, -h, 0.42 * h, 0), bar(0.17 * h, -0.8 * h, 0.25 * h, -0.2 * h)), three = (h) => [0, 0.55 * h, 1.1 * h].flatMap((x) => narrow(h).map((r) => r.map((q) => [q[0] + x, q[1]])));
  for (const h of [7, 8.5, 10]) {
    const g = go({ ...text(three(h)), cap: h }), hole = [bar(0.17 * h, -0.8 * h, 0.25 * h, -0.2 * h)[0]], shut = coverageOf(pathsOf(g), hole, { threadMm: 0.4, res: 12 }).covered;
    check(`a narrow face of ${h} mm: ${h < 8 ? "filled, " : ""}its holes are open`, (h > 8 || kinds(g) === "tatami") && shut < 0.8, `${kinds(g)} ${shut.toFixed(2)}`);
  }
  // No stitch goes straight through the hole of a letter.
  const eight = unionShapes([ring(3, -10.6, 3, 3.4, 1.7), ring(3, -3.9, 3.6, 3.9, 1.9)]), cross = [];
  for (const cap of [4, 5, 6, 7, 8, 10]) for (const rings of [eight, L.O, L.b, L.B]) {
    const k = cap / 14, small = rings.map((r) => r.map(([x, y]) => [x * k, y * k])), holes = islandsOf(small)[0].holes;
    for (const path of pathsOf(go({ ...text(small), cap }))) for (let i = 1; i < path.length; i++) { const m = [(path[i][0] + path[i - 1][0]) / 2, (path[i][1] + path[i - 1][1]) / 2]; for (const h of holes) if (pointInRings(m[0], m[1], [h]) && distanceToRings(m[0], m[1], [h]) > 0.3) cross.push(`${cap} mm at ${m.map((v) => v.toFixed(1))}`); }
  }
  check("no thread across the hole of a letter, 4 to 10 mm", !cross.length, cross.slice(0, 4).join("; "));
  const g = go(sized(word("bABdEr"), 8, 8 / 14)), st = g.pattern.stitches, tiny = st.filter((s, i) => i && s[2] === 0 && st[i - 1][2] === 0 && Math.hypot(s[0] - st[i - 1][0], s[1] - st[i - 1][1]) < 3).length;
  check("hardly a stitch under 0.3 mm", tiny <= 0.02 * st.length, `${tiny} of ${st.length}`);
}

part("designs that were made before");
{
  const rings = word("bABdEr"), none = generate({ objects: [text(rings)] }), one = sew(rings, 1);
  check("a design without the number is sewn by the old rules", JSON.stringify(none.pattern.stitches) === JSON.stringify(one.pattern.stitches));
}

console.log(failed ? `\n${failed} of ${total} FAILED` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
