/**
 * Checks of the areas of a picture that a person clicks to make shapes from (areas.js). The picture is drawn in code.
 * Run: node src/lib/digitizer/areas.selftest.mjs
 */
import { traceImage } from "../embroidery/trace/index.js";
import { bboxOf, ringArea } from "../embroidery/geometry/poly.js";
import { Areas, areasOf, middleLines, placeFor } from "./areas.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };

// A white page with a navy disc, a light blue half in it, a red bar across both, and a second navy square by itself.
const W = 300, H = 220, data = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const disc = Math.hypot(x - 100, y - 110) < 80, c = disc && Math.abs(y - 110) < 12 ? [200, 40, 45] : disc ? (x < 100 ? [25, 45, 110] : [70, 105, 180]) : x > 220 && x < 280 && y > 80 && y < 140 ? [25, 45, 110] : [255, 255, 255];
  data.set([...c, 255], (y * W + x) * 4);
}
const traced = traceImage({ width: W, height: H, data }, { mmPerPx: 0.4 }), found = areasOf(traced), areas = new Areas(found.list, found.near);
const box = (rings) => bboxOf(rings).map(Math.round), near = (a, b, d = 2) => a.every((v, i) => Math.abs(v - b[i]) <= d);

part("what is under the pointer");
const dark = areas.at(60, 70), light = areas.at(140, 70), red = areas.at(100, 110), square = areas.at(250, 110);
check("each part of the picture is an area", new Set([dark, light, red, square]).size === 4 && Math.min(dark, light, red, square) >= 0, [dark, light, red, square].join());
check("the page is none", areas.at(5, 5) === -1 || traced.palette[areas.list[areas.at(5, 5)].color].background);
check("outside the picture there is nothing", areas.at(-20, 400) === -1);

part("what goes with it");
check("alone it is itself", areas.group(dark).join() === String(dark));
const both = areas.group(dark, 30);
check("close colours takes the lighter blue that touches it, not the red bar and not the square", both.includes(light) && !both.includes(red) && !both.includes(square), both.join());
check("nothing under the pointer: an empty list", areas.group(-1, 30).length === 0 && areas.alike(-1).length === 0);
check("the same colour everywhere: the square too", areas.alike(dark).includes(square) && !areas.alike(dark).includes(light), areas.alike(dark).join());

part("the outline of several areas together");
{
  const top = [dark, light], one = areas.rings(top), sum = top.reduce((s, i) => s + ringArea(areas.list[i].rings[0]), 0);
  check("one outline, the line between them is gone", one.length === 1 && Math.abs(ringArea(one[0]) - sum) < 0.02 * sum, `${one.length} rings`);
  check("as wide as both", near(box(one), [box(areas.list[dark].rings)[0], box(one)[1], box(areas.list[light].rings)[2], box(one)[3]]));
  check("its colour is that of the bigger one", [areas.list[dark].color, areas.list[light].color].includes(areas.colour(top)));
  check("a single area keeps its own points", areas.rings([red]) === areas.list[red].rings);
}

part("the line along the middle of a thin part");
{
  const long = (pts) => pts.reduce((s, p, i) => s + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
  for (const deg of [0, 30, 45, 47, 90]) {
    const a = (deg * Math.PI) / 180, at = (x, y) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)], m = middleLines([[at(0, 0), at(30, 0), at(30, 1.2), at(0, 1.2)]]);
    check(`a bar of 30 mm at ${deg} degrees: one line, nearly as long`, m.lines.length === 1 && long(m.lines[0]) > 28 && long(m.lines[0]) < 31.5, `${m.lines.length}: ${m.lines.map((l) => long(l).toFixed(1))}`);
    check("... and it knows how wide the bar is", Math.abs(m.width - 1.2) < 0.25, m.width.toFixed(2));
  }
}

part("where a new shape goes in the order of sewing");
{
  const o = (b, more = {}) => ({ b, ...more }), boxOf = (x) => x.b, list = [o([0, 0, 100, 100]), o([20, 20, 40, 40]), o([0, 0, 5, 5], { layer: "detail" })];
  check("under what lies inside it", placeFor(list, o([10, 10, 60, 60]), boxOf) === 1);
  check("above what it lies in, under the fine lines", placeFor(list, o([70, 70, 80, 80]), boxOf) === 2);
  check("into an empty design", placeFor([], o([0, 0, 1, 1]), boxOf) === 0);
}

console.log(`\n${failed ? `${failed} of ${total} FAILED` : `all ${total} checks passed`}`);
process.exit(failed ? 1 : 0);
