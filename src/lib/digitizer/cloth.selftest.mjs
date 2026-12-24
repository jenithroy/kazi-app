/**
 * Checks of the cloth in a design (cloth.js) and of the machine's stops on their way out: the list of steps (stats.js), the files (exporter.js), the drawing for a cutting machine.
 * Run: node src/lib/digitizer/cloth.selftest.mjs
 */
import { CMD } from "../embroidery/pattern.js";
import { bboxOf, ringArea } from "../embroidery/geometry/poly.js";
import { readPattern, writePattern } from "../embroidery/formats/index.js";
import { run } from "./engineCore.js";
import { bringForward, centreStitches, toPattern } from "./exporter.js";
import { productionSheetHtml } from "./sheet.js";
import { engineDesign, makeObject, newDesign, parseDesign, serializeDesign } from "./model.js";
import { summarize } from "./stats.js";
import { clothPieces, cutterDrawing, patchesOf, piecesOf, stopText } from "./cloth.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const disc = (x, y, r, n = 96) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * 2 * Math.PI), y + r * Math.sin((i / n) * 2 * Math.PI)]);
const edge = (color, width = 3.2) => ({ type: "satin", color, width, position: "center", corner: "mitre" });
const shape = (name, rings, type, color, own = {}) => makeObject({ name, rings, fill: { type, color, params: { [type]: own } }, stroke: edge(color) });
const sew = (design) => run("generate", { design: engineDesign(design), options: {} }).result;
const count = (list, c) => list.filter((s) => s[2] === c).length;

const sun = shape("Sun", [disc(20, 10, 12)], "applique", "#b3282d", { cloth: "#f2c14e" }), leaf = shape("Leaf", [disc(-20, 10, 9)], "applique", "#1f6a3a"), gap = shape("Window", [disc(0, -22, 8)], "cutwork", "#1f4e79", { bars: "none" });
const wire = { ...makeObject({ name: "Wire", rings: [[[-30, 32], [0, 38], [30, 32]]], fill: { type: "none" }, stroke: { type: "cord", color: "#333333", params: { cord: { width: 3 } } } }), open: true };
const ground = makeObject({ name: "Ground", rings: [disc(0, 0, 6)], fill: { type: "tatami", color: "#777777" } });
const design = newDesign({ name: "Cloth", hoop: { w: 120, h: 120 }, objects: [ground, sun, leaf, gap, wire] }), st = sew(design);

part("what lies in the hoop, and from when");
{
  check("a piece of cloth in its colour, a hole without one, a cord as wide as it is", piecesOf(sun)[0].color === "#f2c14e" && piecesOf(gap)[0].what === "cut" && piecesOf(gap)[0].color === null && piecesOf(wire)[0].what === "cord");
  const cord = piecesOf(wire)[0].rings, b = bboxOf(cord);
  check("the cord's strip is 3 mm wide and lies on its line", cord.length === 1 && Math.abs(ringArea(cord[0]) / 61.2 - 3) < 0.25 && Math.abs(b[3] - 39.5) < 0.1, `${ringArea(cord[0]).toFixed(1)} ${b[3].toFixed(2)}`);
  check("an ordinary shape has none", piecesOf(ground).length === 0);
  const list = patchesOf(design, st.stops);
  check("each is there from its own stop on", list.length === 4 && list.every((p, i) => !i || p.at >= list[i - 1].at) && list.every((p) => st.flat[p.at * 3 + 2] === CMD.STOP), list.map((p) => p.at).join(" "));
  check("a hidden shape is not in the hoop", patchesOf(design, sew({ ...design, objects: design.objects.map((o) => (o === sun ? { ...o, visible: false } : o)) }).stops).length === 3);
}

part("what the person at the machine is told");
{
  const said = st.stops.map(stopText);
  check("one sentence for each kind of work, with the names", said.length === 2 && /^Lay the pieces of cloth for (Sun and Leaf|Leaf and Sun)\. Cut the cloth out inside the lines of Window\. Lay the cord on Wire\.$/.test(said[0]) && /^Trim the cloth close to the line on (Sun and Leaf|Leaf and Sun)\.$/.test(said[1]), said.join(" | "));
  check("many shapes are counted, not listed", stopText({ at: 9, jobs: "abcdef".split("").map((name) => ({ what: "lay", name })) }) === "Lay the pieces of cloth for 6 shapes.");
  check("work before the machine starts says so", stopText({ at: 0, jobs: [{ what: "lay", name: "Sun" }] }).startsWith("Before it starts: Lay the cloth for Sun."));
  check("a stop in a file that was opened", stopText({ at: 5, jobs: [] }) === "The machine stops here.");
  const sum = summarize(st.flat, st.threads, { stops: st.stops });
  check("the steps add up to all stitches, and each stop is in front of one", sum.steps.reduce((a, s) => a + s.stitches, 0) === sum.stitches && sum.steps.filter((s) => s.stop).length === 2 && sum.stops === 2);
  check("the threads are counted as before", sum.blocks.reduce((a, s) => a + s.stitches, 0) === sum.stitches && sum.blocks.length === st.threads.length);
  check("a stop takes a person's time", sum.minutes > summarize(st.flat.filter((_, i) => st.flat[Math.floor(i / 3) * 3 + 2] !== CMD.STOP), st.threads).minutes + 2.9);
  const html = productionSheetHtml(design, sum, "data:,", {});
  check("the sheet has them in their place", (html.match(/class="stop"/g) || []).length === 2 && html.indexOf("Lay the pieces") < html.indexOf("Trim the cloth"));
  check("names are not taken for page code", !productionSheetHtml(design, { ...sum, steps: [{ ...sum.steps[0], stop: { at: 3, jobs: [{ what: "lay", name: "<img src=x>" }] } }] }, "data:,", {}).includes("<img src=x>"));
}

part("the stops in every kind of file");
{
  const placed = centreStitches(st), stops = count(toPattern(design, placed).stitches, CMD.STOP), changes = st.threads.length - 1;
  for (const id of ["dst", "exp", "vp3", "xxx", "jef", "pes", "pec", "u01"]) for (const forward of [false, true]) {
    const out = forward ? bringForward(placed, design.hoop) : placed, pat = toPattern(design, out, id), name = `${id}${forward ? ", hoop to the front" : ""}`;
    check(`${name}: a thread for every change`, pat.threads.length === count(pat.stitches, CMD.COLOR_CHANGE) + 1 && pat.threads.every(Boolean), `${pat.threads.length} for ${count(pat.stitches, CMD.COLOR_CHANGE)}`);
    check(`${name}: no two halts at one place`, id === "u01" || !pat.stitches.some((s, i) => i && (s[2] === CMD.STOP || s[2] === CMD.COLOR_CHANGE) && (pat.stitches[i - 1][2] === CMD.STOP || pat.stitches[i - 1][2] === CMD.COLOR_CHANGE)));
    let back = null;
    try { back = readPattern(id, writePattern(id, pat, {})); } catch (e) { check(`${name}: written and read again`, false, e.message); continue; }
    const holes = (list) => list.filter((s) => s[2] === CMD.STITCH).length, halts = count(back.stitches, CMD.STOP) + count(back.stitches, CMD.COLOR_CHANGE);
    check(`${name}: the machine stands still as often as it should`, halts >= changes + 1 && halts <= changes + stops, `${halts}, ${changes} changes and ${stops} stops`);
    const a = pat.stitches.filter((s) => s[2] === CMD.STITCH), b = back.stitches.filter((s) => s[2] === CMD.STITCH), d = [a[0][0] - b[0][0], a[0][1] - b[0][1]];
    check(`${name}: every stitch where it was`, holes(back.stitches) >= holes(pat.stitches) && Math.hypot(a[a.length - 1][0] - b[b.length - 1][0] - d[0], a[a.length - 1][1] - b[b.length - 1][1] - d[1]) <= 2, `${holes(pat.stitches)} and ${holes(back.stitches)}`);
  }
  const out = bringForward(placed, design.hoop), all = toPattern(design, out).stitches;
  check("the hoop stands at the front at every stop", out.stops.length === 2 && out.stops.every((s) => all[s.at][2] === CMD.STOP && all[s.at][0] === 0 && all[s.at][1] === -450 && all[s.at - 2][2] === CMD.TRIM), JSON.stringify(out.stops.map((s) => all[s.at])));
  check("the stitches are the same", JSON.stringify(all.filter((s) => s[2] === CMD.STITCH)) === JSON.stringify(toPattern(design, placed).stitches.filter((s) => s[2] === CMD.STITCH)));
  const plain = sew({ ...design, objects: [ground] });
  check("a design without stops is not touched", bringForward(plain, design.hoop) === plain && !plain.stops.length);
}

part("the pieces for a cutting machine");
{
  const d = cutterDrawing(design), sizes = clothPieces(design).map((p) => `${p.name} ${p.w.toFixed(1)}`);
  check("two pieces, in real size", d.count === 2 && sizes.join(", ") === "Sun 24.0, Leaf 18.0" && /width="[\d.]+mm" height="[\d.]+mm"/.test(d.svg), sizes.join(", "));
  const nums = [...d.svg.matchAll(/d="([^"]+)"/g)].map((m) => { const v = m[1].match(/-?[\d.]+/g).map(Number), xs = v.filter((_, i) => i % 2 === 0); return [Math.min(...xs), Math.max(...xs)]; });
  check("they lie next to each other", nums.length === 2 && nums[1][0] > nums[0][1] + 3 && Math.abs(nums[0][1] - nums[0][0] - 24) < 0.05, JSON.stringify(nums));
  check("none in a design without appliqué", cutterDrawing({ ...design, objects: [ground, gap] }) === null);
}

part("saved and opened again");
{
  const again = parseDesign(serializeDesign(design)), g = sew(again);
  check("the same stitches (a file keeps thousandths of a millimetre, so one can land 0.1 mm off) and stops", g.flat.length === st.flat.length && g.flat.every((v, i) => Math.abs(v - st.flat[i]) <= 1) && JSON.stringify(g.stops.map((s) => s.jobs.map((j) => j.what + j.name))) === JSON.stringify(st.stops.map((s) => s.jobs.map((j) => j.what + j.name))));
}

console.log(failed ? `\n${failed} of ${total} FAILED` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
