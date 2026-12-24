/** Checks of the shapes of a text (lettering.js), with plain block letters. Run: node src/lib/digitizer/lettering.selftest.mjs */
import { bboxOf, islandsOf, ringArea } from "../embroidery/geometry/poly.js";
import { TEXT_SHAPES, joinsLetters, layText, plainText, shapeSettings, walkLine } from "./lettering.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;
/** A block letter 8 mm wide and 10 mm high standing on the baseline, 1 mm of air on each side. */
const block = (w = 8, h = 10) => ({ adv: w + 2, rings: [[[1, 0], [1, -h], [1 + w, -h], [1 + w, 0]]] }), space = { adv: 5, space: true, rings: [] };
const line = (n) => ({ parts: Array.from({ length: n }, () => block()) });
const T = (more = {}) => ({ value: "x", font: "sans", size: 10, spacing: 0, lineHeight: 1.44, align: "center", ...more });
const lay = (lines, more) => layText(lines, T(more)).rings;
const mid = (r) => { const b = bboxOf([r]); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
const centre = (r) => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
const flat = (rings) => rings.every((r) => ringArea(r) > 0.01 && r.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])));

part("letters in a row");
{
  const r = lay([line(4)], {}), b = bboxOf(r);
  check("four letters side by side, about the middle", r.length === 4 && near(b[0], -19) && near(b[2], 19) && near(b[1], -10) && near(b[3], 0), b);
  check("gaps between letters and words, and the width", near(bboxOf(lay([line(4)], { spacing: 2 }))[2], 22) && near(bboxOf(lay([{ parts: [block(), space, block()] }], { wordGap: 6 }))[2], 14.5) && near(bboxOf(lay([line(4)], { width: 150 }))[2], 28.5));
  const s = lay([line(1)], { slant: 20 })[0], sb = bboxOf([s]);
  check("a slant moves the tops, not the feet", near(sb[2] - sb[0], 8 + 10 * Math.tan(Math.PI / 9)) && near(ringArea(s), 80));
  const two = [line(4), line(2)], left = lay(two, { align: "left" }), right = lay(two, { align: "right" });
  check("a second line hangs below the first, left, right or in the middle", near(mid(left[4])[0], mid(left[0])[0]) && near(mid(right[5])[0], mid(right[3])[0]) && near(mid(left[4])[1] - mid(left[0])[1], (10 / 0.72) * 1.44));
  const over = lay([line(3)], { spacing: -3 });
  check("letters that lie on each other become one piece without holes", islandsOf(over).length === 1 && over.length === 1, over.length);
}

part("along an arc and round a circle");
{
  const up = lay([line(5)], { shape: "arc", shapes: { arc: { bend: 180 } } }), W = 50, R = W / Math.PI;
  check("an arc of 180 degrees: the first and the last letter stand on their side", up.length === 5 && near(centre(up[0])[1] - centre(up[2])[1], (R + 5) * (1 - Math.cos((72 * Math.PI) / 180)), 0.05), `${centre(up[0])[1] - centre(up[2])[1]}`);
  check("the letters keep their shape", up.every((r) => near(ringArea(r), 80, 0.01)));
  const down = lay([line(5)], { shape: "arc", shapes: { arc: { bend: -70 } } });
  check("bent the other way the ends go up", down.length === 5 && centre(down[0])[1] < centre(down[2])[1] - 4 && near(mid(down[2])[0], 0));
  check("no bend is a straight line", near(bboxOf(lay([line(5)], { shape: "arc", shapes: { arc: { bend: 0 } } }))[3], 0));
  const bent = lay([line(5)], { shape: "arc", shapes: { arc: { bend: 180, bendLetters: true } } });
  check("with the letters bent too their feet follow the arc", bent.every((r) => { const feet = r.filter((p) => near(Math.hypot(p[0], p[1] - R), R, 0.03)); return feet.length >= 3; }));
  const badge = lay([line(6), line(4)], { shape: "circle", shapes: { circle: { diameter: 80 } } }), d = badge.map((r) => r.map((p) => Math.hypot(...p)));
  check("on a badge both lines lie between the same two circles", d.slice(0, 6).every((q) => near(Math.min(...q), 40, 0.25) && Math.max(...q) < 50.5) && d.slice(6).every((q) => Math.min(...q) > 39.5 && near(Math.max(...q), 50.2, 0.5)), d.map((q) => `${Math.min(...q).toFixed(1)}-${Math.max(...q).toFixed(1)}`).join(" "));
  check("the first goes over the top, the second under the bottom, both from left to right", centre(badge[0])[1] < 0 && centre(badge[0])[0] < centre(badge[5])[0] && centre(badge[6])[1] > 0 && centre(badge[6])[0] < centre(badge[9])[0]);
  const round = lay([line(8)], { shape: "circle", shapes: { circle: { diameter: 80, spread: true } } }), a = round.map((r) => { const c = centre(r); return Math.atan2(c[1], c[0]); }).sort((x, y) => x - y), gaps = a.map((v, i) => (i ? v - a[i - 1] : v - a[a.length - 1] + 2 * Math.PI));
  check("spread all round: every letter as far from the next", gaps.every((g) => near(g, Math.PI / 4, 0.01)), gaps.map((g) => g.toFixed(2)).join(" "));
  check("a circle keeps its own middle", layText([line(3)], T({ shape: "circle" })).fixed && !layText([line(3)], T({ shape: "arc" })).fixed);
}

part("on a wave, downwards, along a drawn line");
{
  const w = lay([line(8)], { shape: "wave", shapes: { wave: { height: 8, waves: 1 } }, spacing: 3 });
  check("a wave goes up first and then down", w.length === 8 && centre(w[1])[1] < -5 && centre(w[6])[1] > -5 && Math.abs(centre(w[1])[1] - centre(w[6])[1]) > 6);
  const v = lay([line(3)], { shape: "down", shapes: { down: { step: 130 } } });
  check("downwards: one under the other, upright", v.length === 3 && v.every((r) => near(mid(r)[0], 0)) && near(mid(v[1])[1] - mid(v[0])[1], 13));
  const drawn = [[0, 0], [30, 0], [60, 30]], l = layText([line(3)], T({ shape: "line", line: drawn, align: "left" }));
  check("along a drawn line, from its start, in the line's own place", l.fixed && near(mid(l.rings[0])[0], 5) && near(bboxOf([l.rings[0]])[3], 0, 0.05), l.rings[0].join(" "));
  const e = layText([line(3)], T({ shape: "line", line: drawn, align: "right" })).rings, last = centre(e[2]);
  check("or up to its end, turned with it", last[0] > 45 && last[1] < 30 && near(ringArea(e[2]), 80, 0.01));
  const far = walkLine(drawn).at(-10), past = walkLine(drawn).at(walkLine(drawn).length + 10);
  check("words longer than the line go straight on", near(far.p[0], -10) && near(far.p[1], 0) && past.p[0] > 66 && past.p[1] > 36);
  check("with no line drawn yet they stand straight", near(bboxOf(lay([line(3)], { shape: "line" }))[3], 0));
}

part("the forms");
for (const s of TEXT_SHAPES.filter((q) => q.form)) {
  const r = lay([line(6)], { shape: s.id }), none = lay([line(6)], { shape: s.id, shapes: { [s.id]: { amount: 0 } } }), b = bboxOf(none);
  check(`${s.label}: changes the words, whole letters, nothing upside down`, r.length === 6 && flat(r) && r.every((q, i) => !i || centre(q)[0] > centre(r[i - 1])[0]) && Math.max(...r.map((q, i) => Math.abs(ringArea(q) - ringArea(none[i])))) + Math.max(...r.map((q, i) => Math.abs(centre(q)[1] - centre(none[i])[1]))) > 1);
  check(`${s.label}: with nothing of it the words are straight`, near(b[0], -29) && near(b[3], 0, 0.03) && near(b[1], -10, 0.03));
}

part("settings");
{
  check("the usual settings when there are none, and none outside its range", shapeSettings({ shape: "arc" }).bend === 90 && shapeSettings({ shape: "arc", shapes: { arc: { bend: 9999, bendLetters: "yes" } } }).bend === 340 && shapeSettings({ shape: "arc", shapes: { arc: { bendLetters: "yes" } } }).bendLetters === false && Object.keys(shapeSettings({ shape: "nonsense" })).length === 0);
  check("a text as it always was is known as one", plainText({ value: "a" }) && plainText({ shape: "straight", width: 100, slant: 0 }) && !plainText({ width: 90 }) && !plainText({ shape: "arc" }) && !plainText({ wordGap: 2 }));
  check("letters that join are known", joinsLetters({ font: "script", value: "a" }) && joinsLetters({ value: "काज़ी" }) && !joinsLetters({ font: "sans", value: "KAZI" }));
  let broke = "";
  for (const s of TEXT_SHAPES) for (const lines of [[], [{ parts: [] }], [{ parts: [space] }], [line(1)], [line(1), { parts: [] }, line(3)]]) for (const more of [{}, { spacing: -50 }, { width: NaN, slant: 999, lineHeight: 0 }]) {
    try { const r = lay(lines, { shape: s.id, ...more }); if (r.some((q) => q.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1])))) broke = `${s.id}: not a number`; } catch (e) { broke = `${s.id}: ${e.message}`; }
  }
  check("no words, one letter, empty lines and wild numbers do not break it", !broke, broke);
}

console.log(failed ? `\n${failed} of ${total} checks FAILED` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
