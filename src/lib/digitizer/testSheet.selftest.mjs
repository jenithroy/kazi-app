/**
 * Checks for the two designs to sew before the first real order (testSheet.js). The letters are plain bars here: the page draws the real ones.
 *   node src/lib/digitizer/testSheet.selftest.mjs
 */
import { checkStitches } from "../embroidery/stitch/checks.js";
import { generate } from "../embroidery/stitch/engine.js";
import { FABRICS, fabricValues } from "../embroidery/stitch/presets.js";
import { FILL_STITCHES, LINE_STITCHES } from "../embroidery/stitch/types/index.js";
import { flatten } from "./flat.js";
import { engineDesign, objectBox, parseDesign, serializeDesign } from "./model.js";
import { summarize } from "./stats.js";
import { testSheet } from "./testSheet.js";
import { TEST_SHEETS } from "./testSheetList.js";

let pass = 0, fail = 0;
const ok = (name, yes, more = "") => { if (yes) pass++; else { fail++; console.log(`FAIL ${name}${more === "" ? "" : `: ${more}`}`); } };
const word = async (t) => [...t.value].flatMap((c, i) => { const x = i * t.size * 0.75, w = t.size * 0.2; return c === " " ? [] : [[[x, 0], [x + w, 0], [x + w, t.size], [x, t.size]]]; });

for (const { id } of TEST_SHEETS) for (const fabric of Object.keys(FABRICS)) {
  const d = await testSheet(id, word, fabric), g = generate(engineDesign(d)), flat = flatten(g.pattern.stitches), c = checkStitches(flat), name = `${id} on ${fabric}`;
  const s = summarize(flat, g.pattern.threads, { stops: g.stops });
  ok(`${name}: for that fabric`, d.fabric === fabric);
  ok(`${name}: two threads, one change, no stop`, s.colours === 2 && s.colorChanges === 1 && !g.stops.length, JSON.stringify([s.colours, s.colorChanges]));
  ok(`${name}: no crowded needle holes`, !c.piledCount || c.piledUp[0].holes <= 18, JSON.stringify(c.piledUp));
  ok(`${name}: nothing left out`, !g.warnings.some((w) => /left out|instead/.test(w.message)), g.warnings.map((w) => w.message).join(" "));
  ok(`${name}: sewn in under 45 minutes`, s.minutes < 45, s.minutes);
  if (fabric !== "woven") continue;
  const boxes = d.objects.map((o) => [o.name, objectBox(o)]);
  ok(`${name}: all of it inside the hoop`, boxes.every(([, b]) => b[0] > -d.hoop.w / 2 + 2 && b[1] > -d.hoop.h / 2 + 2 && b[2] < d.hoop.w / 2 - 2 && b[3] < d.hoop.h / 2 - 2), JSON.stringify(boxes.find(([, b]) => b[0] < -73 || b[1] < -73 || b[2] > 73 || b[3] > 73)));
  const hit = boxes.flatMap(([n, a], i) => boxes.slice(i + 1).filter(([, b]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).map(([m]) => `${n} / ${m}`));
  ok(`${name}: no piece lies on another`, !hit.length, hit.slice(0, 5).join(", "));
  // (a file keeps thousandths of a millimetre, so a needle hole may be a little to the side; none may be somewhere else)
  const again = generate(engineDesign(parseDesign(serializeDesign(d)))).pattern.stitches, off = again.map((st, i) => (g.pattern.stitches[i] ? Math.hypot(st[0] - g.pattern.stitches[i][0], st[1] - g.pattern.stitches[i][1]) / 10 : 99));
  ok(`${name}: the same stitches from a saved file`, again.length === g.pattern.stitches.length && Math.max(...off) < 0.8, `${again.length} for ${g.pattern.stitches.length}, ${Math.max(...off)} mm off`);
}
{
  const own = fabricValues("towel" in FABRICS ? "towel" : "woven", 2), d = await testSheet("settings", word, "towel" in FABRICS ? "towel" : "woven");
  const at = (n) => d.objects.find((o) => o.name === `Amount of thread ${n}%`).fill.spacing;
  ok("the square for 100% has the fabric's own density", Math.abs(at(100) - own.fill.spacing) < 0.001, at(100));
  ok("  and the others are shares of it", [80, 90, 110, 125].every((n) => Math.abs(at(n) - (own.fill.spacing * 100) / n) < 0.001), [80, 90, 110, 125].map(at).join(" "));
}
{
  const d = await testSheet("stitches", word), fills = new Set(d.objects.map((o) => o.fill.type)), lines = new Set(d.objects.filter((o) => o.open).map((o) => o.stroke.type));
  ok("every fill that needs no hands is on the stitch test", FILL_STITCHES.every((t) => (t.steps || t.hidden ? !fills.has(t.id) : fills.has(t.id))), FILL_STITCHES.filter((t) => !t.steps && !t.hidden && !fills.has(t.id)).map((t) => t.id).join());
  ok("  and every line", LINE_STITCHES.every((t) => (t.steps || t.hidden ? !lines.has(t.id) : lines.has(t.id))), LINE_STITCHES.filter((t) => !t.steps && !t.hidden && !lines.has(t.id)).map((t) => t.id).join());
}
console.log(`${fail ? "FAILED" : "all"} ${pass} checks passed${fail ? `, ${fail} failed` : ""}`);
process.exit(fail ? 1 : 0);
