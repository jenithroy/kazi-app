/** Checks for the picture tools: light and contrast (tune.js), two colours made one (trace/join.js), a colour sewn as lines (colourWays.js, stitch/middle.js). Run with `node src/lib/digitizer/picture.selftest.mjs`. */
import { isTuned, tuneCurve, tunePixels } from "./tune.js";
import { asFill, asLine, choicesOf, isLined, placesOf, sewColourAs, waysNow } from "./colourWays.js";
import { objectsFromTrace, traceOptions } from "./convert.js";
import { engineDesign, makeObject, newDesign } from "./model.js";
import { traceImage } from "../embroidery/trace/index.js";
import { middleLines } from "../embroidery/stitch/middle.js";
import { generate } from "../embroidery/stitch/engine.js";
import { CMD } from "../embroidery/pattern.js";
import { ringArea } from "../embroidery/geometry/poly.js";

let passed = 0, failed = 0;
const check = (name, yes, more = "") => { if (yes) passed++; else { failed++; console.log("FAIL", name, more); } };
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]), length = (l) => l.reduce((s, p, i) => s + (i ? dist(p, l[i - 1]) : 0), 0);

{ // light
  const c = tuneCurve({ light: 60 }), d = tuneCurve({ light: -60 }), k = tuneCurve({ contrast: 60 });
  check("black and white stay when the light changes", c[0] === 0 && c[255] === 255 && d[0] === 0 && d[255] === 255);
  check("lighter is lighter, darker is darker", c[128] > 150 && d[128] < 100, `${c[128]} ${d[128]}`);
  check("contrast parts the greys", k[90] < 60 && k[165] > 195 && Math.abs(k[128] - 128) < 3, `${k[90]} ${k[165]}`);
  const px = new Uint8ClampedArray([200, 100, 100, 255]), same = px.slice();
  check("nothing set, nothing done", !isTuned({ light: 0 }) && tunePixels(px, {}) === px && px.every((v, i) => v === same[i]));
  tunePixels(px, { vivid: -100 }); check("colour all the way down is grey", px[0] === px[1] && px[1] === px[2] && px[3] === 255, px.join());
  check("nonsense does no harm", tuneCurve({ light: NaN, contrast: Infinity })[10] === 10);
}
/** A picture: a white ground, a red and an orange half of one disc side by side, a thin blue ring stroke beside them. */
function picture() {
  const W = 320, H = 200, data = new Uint8ClampedArray(W * H * 4).fill(255);
  const put = (x, y, c) => { const i = (y * W + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (Math.hypot(x - 100, y - 100) < 70) put(x, y, x < 100 ? [200, 30, 40] : [240, 150, 30]);
    const r = Math.hypot(x - 245, y - 100); if (r > 42 && r < 49) put(x, y, [20, 60, 160]);
  }
  return { width: W, height: H, data };
}
{ // two colours made one
  const opts = (s) => traceOptions({ kind: "logo", ...s }, 0.3), read = (s) => traceImage(picture(), opts(s)), shapes = (t) => objectsFromTrace(t, { originX: 0, originY: 0, mmPerPx: 0.3 });
  const a = shapes(read({})), real = (r) => r.palette.filter((p) => !p.background && !p.enclosed && !p.skipped), red = real(a).find((p) => /^#(b|c|d)/.test(p.own) && p.own[3] < "6"), orange = real(a).find((p) => /^#(e|f)/.test(p.own));
  check("three colours are found", real(a).length === 3 && red && orange, JSON.stringify(a.palette.map((p) => p.own)));
  if (red && orange) {
    const b = shapes(read({ joins: [{ from: red.own, to: orange.own }] })), left = real(b);
    check("joined: two are left, the second as it was", left.length === 2 && left.some((p) => p.own === orange.own) && !left.some((p) => p.own === red.own), JSON.stringify(b.palette.map((p) => p.own)));
    const disc = b.objects.filter((o) => o.pal === left.find((p) => p.own === orange.own).index), area = disc.reduce((s, o) => s + ringArea(o.rings[0]), 0), want = Math.PI * 21 * 21;
    check("their two areas are one shape without a seam", disc.length === 1 && Math.abs(area / want - 1) < 0.04, `${disc.length} shapes, ${area.toFixed(0)} of ${want.toFixed(0)} mm2`);
    const c = shapes(read({ joins: [{ from: "#00ff00", to: orange.own }] })); check("a colour that is not there joins nothing", real(c).length === 3);
    const blue = real(a).find((p) => p !== red && p !== orange), e = shapes(read({ joins: [{ from: red.own, to: orange.own }, { from: orange.own, to: blue.own }] })); check("one after the other: all three are one", real(e).length === 1 && real(e)[0].own === blue.own, JSON.stringify(real(e).map((p) => p.own)));
    // fill or line, kept by colour
    const lined = sewColourAs(a.objects.map((o) => ({ ...o, source: "image" })), blue.index, "line"), ways = waysNow(lined);
    check("a colour is sewn as lines", ways.get(blue.index) === "line" && ways.get(red.index) === "fill", JSON.stringify([...ways]));
    const ring = lined.find((o) => o.pal === blue.index), whole = lined.map((o) => (o.pal === red.index ? asLine(o) : o)).find((o) => o.pal === red.index);
    check("a thin shape by its middle, a wide one by its edge", ring.stroke.position === "middle" && whole.stroke.position === "center" && ring.stroke.color === ring.fill.color, `${ring.stroke.position} ${whole.stroke.position}`);
    check("and filled again as it was", !isLined(asFill(ring)) && JSON.stringify(asFill(ring).fill) === JSON.stringify(a.objects.find((o) => o.pal === blue.index).fill));
    const kept = choicesOf(a.palette, new Set([red.index]), new Set(), lined), again = read({ detail: 0.4 }).palette;
    check("the choices are found again in another reading", placesOf(again, kept.off).size === 1 && placesOf(again, kept.line).size === 1 && Math.abs(again[[...placesOf(again, kept.off)][0]].r - 200) < 14, JSON.stringify(kept));
  }
}
{ // down the middle
  const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], T = 2 * Math.PI, circle = (r) => Array.from({ length: 90 }, (_, i) => [r * Math.cos((i / 90) * T), r * Math.sin((i / 90) * T)]);
  const bar = middleLines([box(0, 0, 30, 1.5)]); check("a bar is one line along it", bar.length === 1 && Math.abs(length(bar[0]) - 30) < 1.6 && bar[0].every((p) => Math.abs(p[1] - 0.75) < 0.2), `${bar.length} ${bar[0] && length(bar[0]).toFixed(1)}`);
  const ring = middleLines([circle(10), circle(9)]); check("a ring is one closed line", ring.length === 1 && dist(ring[0][0], ring[0][ring[0].length - 1]) < 0.5 && Math.abs(length(ring[0]) - T * 9.5) < 2, `${ring.length} ${ring[0] && length(ring[0]).toFixed(1)}`);
  const plus = middleLines([[[-10, -0.6], [-0.6, -0.6], [-0.6, -10], [0.6, -10], [0.6, -0.6], [10, -0.6], [10, 0.6], [0.6, 0.6], [0.6, 10], [-0.6, 10], [-0.6, 0.6], [-10, 0.6]]]); check("a cross is its arms", plus.length >= 2 && Math.abs(plus.reduce((s, l) => s + length(l), 0) - 40) < 4, `${plus.length} ${plus.reduce((s, l) => s + length(l), 0).toFixed(1)}`);
  check("a dot is not lost", middleLines([box(0, 0, 0.8, 0.8)]).length === 1);
  for (const type of ["run", "bean", "satin", "chain", "linked"]) {
    const o = makeObject({ name: "s", rings: [box(0, 0, 30, 1.6)], fill: { type: "none" }, stroke: { type, color: "#113355", width: 1.2, len: 2.5, position: "middle" } }), g = generate(engineDesign(newDesign({ objects: [o] }))), ys = g.pattern.stitches.filter((s) => s[2] === CMD.STITCH).map((s) => s[1] / 10);
    check(`${type} sews it down the middle`, ys.length > 8 && Math.abs(ys.reduce((a, b) => a + b, 0) / ys.length - 0.8) < 0.25 && Math.max(...ys) - Math.min(...ys) < (type === "satin" ? 1.7 : type === "chain" ? 3.2 : 0.7), `${ys.length} stitches, ${(Math.max(...ys) - Math.min(...ys)).toFixed(2)} mm high`);
  }
}
console.log(failed ? `${failed} FAILED, ${passed} passed` : `all ${passed} picture checks passed`);
process.exit(failed ? 1 : 0);
