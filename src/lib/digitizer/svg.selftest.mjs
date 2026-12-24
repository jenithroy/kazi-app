/** Checks for drawings in SVG files as shapes (svgShapes.js). Run with `node src/lib/digitizer/svg.selftest.mjs`. */
import { readColour, readPath, readSvg, readTransform, readXml, svgObjects } from "./svgShapes.js";
import { engineDesign, newDesign, worldRings } from "./model.js";
import { generate } from "../embroidery/stitch/engine.js";
import { checkStitches } from "../embroidery/stitch/checks.js";
import { pointInRings } from "../embroidery/geometry/poly.js";

let passed = 0, failed = 0;
const check = (name, yes, more = "") => { if (yes) passed++; else { failed++; console.log("FAIL", name, more); } };
const area = (rings) => rings.reduce((s, r) => s + r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2, 0);
const near = (a, b, t = 0.02) => Math.abs(a - b) <= t * Math.max(1, Math.abs(b)), MM = 25.4 / 96;
const svg = (inside, head = `width="100mm" height="100mm" viewBox="0 0 100 100"`) => `<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x"><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${head}>${inside}</svg>`;
const one = (inside, head) => readSvg(svg(inside, head)).shapes, size = (s) => Math.abs(area(s.rings));

check("a tree is read", readXml(`<svg a="1 &amp; 2"><g id='x'><path/></g><!-- <rect/> --></svg>`).kids[0].kids[0].tag === "path" && readXml(`<svg a="1 &amp; 2"/>`).attrs.a === "1 & 2");
{ let said = ""; try { readSvg("<html><body>no</body></html>"); } catch (e) { said = e.message; } check("another file is refused in plain words", /no SVG drawing/.test(said), said); }
// shapes
for (const [name, inside, want] of [
  ["a rectangle", `<rect x="10" y="10" width="40" height="20"/>`, 800], ["a round-cornered one", `<rect width="40" height="20" rx="5"/>`, 800 - (4 - Math.PI) * 25], ["a circle", `<circle cx="50" cy="50" r="10"/>`, Math.PI * 100], ["an ellipse", `<ellipse cx="50" cy="50" rx="20" ry="10"/>`, Math.PI * 200],
  ["a polygon", `<polygon points="0,0 30,0 30,40"/>`, 600], ["a path, absolute", `<path d="M10 10L50 10L50 30L10 30Z"/>`, 800], ["a path, relative and short", `<path d="m10,10h40v20h-40z"/>`, 800], ["numbers without spaces", `<path d="M.5.5l10-0 0 10-10 0z"/>`, 100],
  ["a cubic curve", `<path d="M0 0C0 40 40 40 40 0Z"/>`, 0.6 * 40 * 40], ["a smooth cubic", `<path d="M0 0C0 10 10 10 10 0S20 -10 20 0L20 30L0 30Z"/>`, 600], ["a square curve", `<path d="M0 0Q20 40 40 0Z"/>`, (2 / 3) * 40 * 20], ["an arc with run-together flags", `<path d="M0 50a50 50 0 01100 0z"/>`, (Math.PI * 2500) / 2],
  ["a hole that runs the other way", `<path d="M0 0H40V40H0ZM10 10V30H30V10Z"/>`, 1200], ["a hole by the even-odd rule", `<path fill-rule="evenodd" d="M0 0H40V40H0ZM10 10H30V30H10Z"/>`, 1200], ["the same way round is no hole", `<path d="M0 0H40V40H0ZM10 10H30V30H10Z"/>`, 1600],
  ["moved and scaled", `<g transform="translate(10 10) scale(2)"><rect width="10" height="10"/></g>`, 400], ["turned", `<rect width="10" height="20" transform="rotate(30 5 5)"/>`, 200], ["a matrix", `<rect width="10" height="10" transform="matrix(1 0 0.5 2 0 0)"/>`, 200],
  ["used from the definitions", `<defs><rect id="r" width="10" height="10"/></defs><use xlink:href="#r" x="20"/><use href="#r" x="40"/>`, 100], ["a symbol", `<symbol id="s"><rect width="10" height="10"/></symbol><use href="#s"/>`, 100],
]) { const s = one(inside); check(name, s.length > 0 && near(size(s[0]), want, 0.01), s.length ? size(s[0]).toFixed(1) + " for " + want.toFixed(1) : "nothing"); }
check("two uses are two shapes", one(`<defs><rect id="r" width="10" height="10"/></defs><use href="#r"/><use href="#r" x="40"/>`).length === 2);
check("a use of itself ends", one(`<g id="a"><rect width="5" height="5"/><use href="#a"/></g>`).length >= 1);
check("a broken path is read as far as it makes sense", readPath("M0 0L10 0L10 10L oops").length === 1 && readPath("M0 0L10 0L10 10L oops")[0].pts.length === 3 && readPath("nonsense").length === 0 && readPath(null).length === 0);
check("a nonsense transform does nothing", readTransform("spin(3) scale()").join() === "1,0,0,1,0,0");
// sizes
{ const px = readSvg(svg(`<rect width="96" height="96"/>`, `viewBox="0 0 96 96"`)), inch = readSvg(svg(`<rect width="10" height="10"/>`, `width="2in" height="2in" viewBox="0 0 10 10"`)); check("pixels", near(size(px.shapes[0]), 25.4 ** 2) && !px.sized, size(px.shapes[0])); check("inches", near(size(inch.shapes[0]), 50.8 ** 2) && inch.sized); check("no size and no box", readSvg(svg(`<rect width="96" height="96"/>`, "")).shapes.length === 1 && MM > 0); }
// colours
for (const [text, want] of [["#abc", "#aabbcc"], ["#A1B2C3", "#a1b2c3"], ["rgb(255, 0, 10)", "#ff000a"], ["rgb(100% 0% 50%)", "#ff0080"], ["rgba(1,2,3,0)", null], ["hsl(120, 100%, 25%)", "#008000"], ["navy", "#000080"], ["none", null], ["currentColor", "#123456"], ["#12345600", null]]) check(`the colour ${text}`, readColour(text, "#123456") === want, readColour(text, "#123456"));
{ const s = one(`<style>.a{fill:#112233}#b{fill:red;stroke:blue;stroke-width:2} rect{fill:lime}</style><rect class="a" width="9" height="9"/><rect id="b" width="9" height="9"/><rect width="9" height="9"/><rect style="fill: #445566 !important" class="a" width="9" height="9"/><g fill="teal"><circle r="5"/></g><circle r="5"/>`);
  check("rules, styles and what is handed down", s.map((q) => q.fill).join() === "#112233,#ff0000,#00ff00,#445566,#008080,#000000", s.map((q) => q.fill).join()); check("a line round a filled shape", s[1].stroke === "#0000ff" && near(s[1].width, 2), JSON.stringify([s[1].stroke, s[1].width])); }
check("a gradient is its middle colour", one(`<linearGradient id="g"><stop stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient><linearGradient id="h" href="#g"/><rect fill="url(#h)" width="9" height="9"/>`)[0].fill === "#808080");
check("what is not seen is not sewn", one(`<rect display="none" width="9" height="9"/><rect opacity="0" width="9" height="9"/><g style="display:none"><rect width="9" height="9"/></g><rect visibility="hidden" width="9" height="9"/><rect fill="none" width="9" height="9"/>`).length === 0);
{ const r = readSvg(svg(`<text x="5" y="5">Hello</text><image href="http://example.com/a.png" width="5" height="5"/><script>alert(1)</script><rect width="9" height="9"/>`)); check("what was left out is counted", r.left.text === 1 && r.left.pictures === 1 && r.shapes.length === 1, JSON.stringify(r.left)); }
{ const l = one(`<polyline fill="none" stroke="red" stroke-width="1" points="0,0 10,10 20,0"/><path fill="none" stroke="#00f" d="M0 0H10V10Z"/><line x1="0" y1="0" x2="9" y2="0" stroke="black"/>`); check("lines are lines", l.length === 3 && l.every((s) => s.open && !s.fill) && l[1].rings[0].length === 4, JSON.stringify(l.map((s) => [s.open, s.rings[0].length]))); }
// as shapes of the design
{ const r = svgObjects(svg(`<rect fill="#fff" width="100" height="100"/><circle id="Sun" cx="50" cy="50" r="30" fill="gold"/><circle cx="50" cy="50" r="15" fill="crimson"/><path d="M20 90H80" fill="none" stroke="navy" stroke-width="2"/><path d="M20 95H80" fill="none" stroke="navy" stroke-width="0.4"/><path d="M10 5H90" fill="none" stroke="teal" stroke-width="9"/>`), { hoop: { w: 120, h: 120 } }), o = r.objects;
  check("the paper is left out", r.ground && o.length === 5, `${o.length}`); check("in real size, in the middle", !r.scaled && near(o[0].transform.x + 0, 0, 0.5), JSON.stringify(o[0].transform)); check("names", o[0].name === "Sun" && /^Drawing 1$/.test(o[1].name), o.map((q) => q.name).join());
  check("what lies under is not sewn twice, but reaches under a little", near(Math.abs(area(worldRings(o[0]))), Math.PI * (900 - 14.6 ** 2), 0.01), Math.abs(area(worldRings(o[0]))).toFixed(0)); check("a line is satin, a hair line one thread, a very wide one an area", o[2].stroke.type === "satin" && o[2].stroke.width === 2 && o[3].stroke.type === "bean" && !o[4].open && o[4].fill.type === "auto", o.map((q) => [q.open, q.stroke.type, q.fill.type].join(":")).join(" "));
  const g = generate(engineDesign(newDesign({ hoop: { w: 120, h: 120 }, objects: o }))), c = checkStitches(g.pattern, { hoop: { w: 120, h: 120 } }); check("it is sewn", g.pattern.stitches.length > 2000 && c, g.pattern.stitches.length);
  const w = worldRings(o[0]); check("the middle of the sun is open", !pointInRings(w[0].reduce((s, p) => s + p[0], 0) / w[0].length, w[0].reduce((s, p) => s + p[1], 0) / w[0].length, w)); }
{ const r = svgObjects(svg(`<rect width="900" height="300"/>`, `viewBox="0 0 900 300"`), { hoop: { w: 100, h: 100 } }), w = worldRings(r.objects[0]).flat(); check("a drawing without a size fills the hoop", r.scaled && near(Math.max(...w.map((p) => p[0])), 45, 0.01), Math.max(...w.map((p) => p[0]))); }
check("an empty drawing gives nothing", svgObjects(svg("")).objects.length === 0);
{ const t = performance.now(), many = svgObjects(svg(Array.from({ length: 1500 }, (_, i) => `<circle cx="${(i * 37) % 100}" cy="${(i * 61) % 100}" r="3" fill="#${((i * 9973) % 4096).toString(16).padStart(3, "0")}"/>`).join(""))); check("1500 overlapping shapes in a few seconds", many.objects.length > 300 && performance.now() - t < 6000, `${many.objects.length} in ${(performance.now() - t).toFixed(0)} ms`); }
console.log(failed ? `${failed} FAILED, ${passed} passed` : `all ${passed} svg checks passed`);
process.exit(failed ? 1 : 0);
