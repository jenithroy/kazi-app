/**
 * Checks of satin on shapes too wide for one stitch across: it is sewn in satin rows, each split where a stitch would get too long, and never as a plain fill that looks as if satin had not been
 * picked. Run: node src/lib/embroidery/stitch/wide.selftest.mjs
 */
import { generate } from "./engine.js";
import { coverageOf } from "./quality.js";
import { checkStitches } from "./checks.js";
import { CMD } from "../pattern.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const circle = (r, n = 90) => Array.from({ length: n }, (_, i) => [r * Math.cos((i / n) * 2 * Math.PI), r * Math.sin((i / n) * 2 * Math.PI)]);
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
const star = (R, k = 5, q = 0.5) => Array.from({ length: 2 * k }, (_, i) => { const a = (i / (2 * k)) * 2 * Math.PI - Math.PI / 2, r = i % 2 ? R * q : R; return [r * Math.cos(a), r * Math.sin(a)]; });
const T = { x: 0, y: 0, sx: 1, sy: 1, rot: 0 };
const shape = (rings, fill = {}, more = {}) => ({ id: "a", name: "A", visible: true, rings, transform: T, fill: { type: "satin", color: "#1c4fa0", ...fill }, stroke: { type: "none" }, ...more });
const sew = (objects, sewing = 2) => generate({ settings: { sewing }, objects: [].concat(objects) }, {});
/** The paths between cuts, in millimetres. */
function pathsOf(g) {
  const paths = [];
  let path = null;
  for (const [x, y, cmd] of g.pattern.stitches) { if (cmd !== CMD.STITCH) path = null; else if (path) path.push([x / 10, y / 10]); else paths.push((path = [[x / 10, y / 10]])); }
  return paths;
}
const steps = (paths) => paths.flatMap((p) => p.slice(1).map((q, i) => [q[0] - p[i][0], q[1] - p[i][1]]));
const kinds = (g) => g.info.map((i) => i.kind).join();
const said = (g) => g.warnings.filter((w) => w.kind === "satin-rows");
/** The way most of the long stitches go, in degrees from 0 to 180. */
function way(paths) {
  let c = 0, s = 0;
  for (const [x, y] of steps(paths)) { const l = Math.hypot(x, y); if (l < 3) continue; const a = 2 * Math.atan2(y, x); c += l * Math.cos(a); s += l * Math.sin(a); }
  return ((Math.atan2(s, c) * 90) / Math.PI + 180) % 180;
}

part("wide shapes get satin rows");
const WIDE = { "a square of 40 mm": [rect(40, 40)], "a disc of 30 mm": [circle(15)], "a star": [star(22)], "a ring 15 mm wide": [circle(24), circle(9).reverse()] };
for (const [name, rings] of Object.entries(WIDE)) {
  const g = sew(shape(rings)), plain = sew(shape(rings, { type: "tatami" })), paths = pathsOf(g), all = steps(paths).map(([x, y]) => Math.hypot(x, y)), cov = coverageOf(paths, rings, { threadMm: 0.42 });
  check(`${name}: satin rows`, kinds(g) === "wide", kinds(g));
  check(`${name}: not what a plain fill sews`, JSON.stringify(g.pattern.stitches) !== JSON.stringify(plain.pattern.stitches));
  check(`${name}: long stitches, as satin has`, all.filter((l) => l > 4).length > all.length * 0.5, `${all.filter((l) => l > 4).length} of ${all.length}`);
  check(`${name}: none longer than a machine sews`, Math.max(...all) <= 7.6, Math.max(...all).toFixed(1));
  check(`${name}: the cloth is covered, and nothing lies outside`, cov.covered > 0.95 && cov.spill < 0.02, `${cov.covered.toFixed(3)} ${cov.spill.toFixed(3)}`);
  check(`${name}: holes do not heap up`, checkStitches(g.pattern.stitches.flat()).piledCount <= 2);
  check(`${name}: the page is told once, quietly`, said(g).length === 1 && said(g)[0].quiet === true && said(g)[0].objectId === "a", JSON.stringify(said(g)));
}

part("its settings count");
const square = [rect(40, 40)], turned = (angle) => way(pathsOf(sew(shape(square, { angle }))));
for (const a of [0, 30, 90, 135]) { const d = Math.abs(turned(a) - a) % 180; check(`angle ${a}: the rows lie that way`, Math.min(d, 180 - d) < 8, turned(a).toFixed(0)); }
const count = (spacing) => sew(shape(square, { satin: { spacing } })).pattern.stitches.length;
check("a closer density gives more stitches", count(0.3) > count(0.6) * 1.4, `${count(0.3)} and ${count(0.6)}`);
check("without an underlay there are fewer stitches", sew(shape(square, { satin: { underlay: "none" } })).pattern.stitches.length < sew(shape(square)).pattern.stitches.length);

part("the rest stays as it was");
const bar = sew(shape([rect(30, 4)]));
check("a narrow bar: one stitch from side to side", kinds(bar) === "satin" && !said(bar).length, kinds(bar));
const both = sew([shape([rect(30, 4)], {}, { id: "narrow" }), shape(square, {}, { id: "broad", transform: { ...T, y: 40 } })]);
check("next to each other each is sewn its own way", kinds(both) === "satin,wide" && said(both).length === 1 && said(both)[0].objectId === "broad", kinds(both));
for (const [name, rings] of Object.entries(WIDE)) {
  const g = sew(shape(rings), 1), why = g.warnings.filter((w) => w.kind === "satin-plain" || w.kind === "satin-gaps");
  check(`${name}, by the older rules: as before`, !kinds(g).includes("wide") && !said(g).length, kinds(g));
  check(`${name}, by the older rules: the page is told why satin does not show`, kinds(g).includes("satin") || why.length === 1, JSON.stringify(g.warnings));
}
check("a narrow bar by the older rules: satin, and nothing to tell", kinds(sew(shape([rect(30, 4)]), 1)) === "satin" && !sew(shape([rect(30, 4)]), 1).warnings.length);
for (const type of ["auto", "tatami"]) { const g = sew(shape(square, { type })); check(`${type}: a plain fill, and nothing is said`, !kinds(g).includes("wide") && !said(g).length, kinds(g)); }
check("the same shape gives the same stitches", JSON.stringify(sew(shape(square)).pattern) === JSON.stringify(sew(shape(square)).pattern));

console.log(failed ? `\n${failed} of ${total} FAILED` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
