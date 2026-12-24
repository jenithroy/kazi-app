/**
 * Checks of satin lines with clean corners (corners.js). Run: node src/lib/embroidery/stitch/corners.selftest.mjs
 */
import { cornersOf, fromCorner, satinCorners } from "./corners.js";
import { outlineRuns } from "./outline.js";
import { generate } from "./engine.js";
import { createMemory } from "./memory.js";
import { coverageOf } from "./quality.js";
import { differenceRings, offsetRings } from "../geometry/clip.js";
import { distanceToRings, pointInRings } from "../geometry/poly.js";

let total = 0, failed = 0;
const part = (name) => console.log(`\n${name}`);
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const circle = (r, n = 90) => Array.from({ length: n }, (_, i) => [r * Math.cos((i / n) * 2 * Math.PI), r * Math.sin((i / n) * 2 * Math.PI)]);
const star = (R, k = 5, q = 0.42) => Array.from({ length: 2 * k }, (_, i) => { const a = (i / (2 * k)) * 2 * Math.PI - Math.PI / 2, r = i % 2 ? R * q : R; return [r * Math.cos(a), r * Math.sin(a)]; });
const dee = [[-6, -8], ...Array.from({ length: 41 }, (_, i) => { const a = -Math.PI / 2 + (i / 40) * Math.PI; return [-6 + 12 * Math.cos(a), 8 * Math.sin(a)]; }), [-6, 8]];
const rect = [[-9, -6], [9, -6], [9, 6], [-9, 6]], ell = [[-9, -9], [-3, -9], [-3, 3], [9, 3], [9, 9], [-9, 9]], tri = [[0, -9], [9, 7], [-9, 7]];
/** As a tracer gives it: a point every 0.3 mm, each off by a hair. */
const traced = (ring, noise = 0.02) => { let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; }, out = []; ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.3)); for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n + rnd() * 2 * noise, a[1] + ((b[1] - a[1]) * k) / n + rnd() * 2 * noise]); }); return out; };
const steps = (p) => p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1]));
const pile = (p) => { const m = new Map(); let most = 0; for (const [x, y] of p) { const k = `${Math.floor(x / 0.5)},${Math.floor(y / 0.5)}`, n = (m.get(k) || 0) + 1; m.set(k, n); most = Math.max(most, n); } return most; };

part("finding corners");
for (const [name, ring, n] of [["star", star(10), 10], ["rectangle", rect, 4], ["L", ell, 6], ["D", dee, 2], ["circle", circle(8), 0], ["circle of 3 mm", circle(1.5, 40), 0]]) {
  check(`${name}: ${n}`, cornersOf(ring, true).length === n, cornersOf(ring, true).length);
  check(`${name} as traced: ${n}`, cornersOf(traced(ring), true).length === n, cornersOf(traced(ring), true).length);
}
check("a line begins at the corner nearest to the needle", fromCorner(rect, [8, 7], 2)[0].join() === "9,6" && fromCorner(circle(5), [0, 9], 2)[0].join() === "5,0");

part("the rows at the corners");
for (const [name, ring] of Object.entries({ star: star(10), rect, tri, ell, dee, circle: circle(8), "traced star": traced(star(12)) })) for (const width of [1.2, 2.4, 5]) for (const corner of ["mitre", "lap"]) {
  const pts = satinCorners(ring, { closed: true, half: width / 2, corner });
  const band = differenceRings(offsetRings([ring], width / 2, { join: "miter", miterLimit: 2 }), offsetRings([ring], -width / 2, { join: "miter", miterLimit: 6 })), c = coverageOf([pts], band, { threadMm: 0.42 }), len = steps(pts);
  const far = Math.max(...pts.map((p) => distanceToRings(p[0], p[1], [ring])));
  const ok = c.covered > 0.915 && Math.max(...len) < width + 0.9 && pile(pts) <= 4 && far < (width / 2 + 0.13) * 2.25;
  check(`${name} ${width} mm ${corner}: closed, no long stitch, no pile of holes, no spike`, ok, `covered ${(c.covered * 100).toFixed(1)} longest ${Math.max(...len).toFixed(1)} pile ${pile(pts)} far ${far.toFixed(1)}`);
}
{
  const old = outlineRuns([star(10)], { type: "satin", width: 2.4 })[0], now = outlineRuns([star(10)], { type: "satin", width: 2.4, corner: "mitre" })[0], band = [offsetRings([star(10)], 1.2, { join: "miter", miterLimit: 2 }), offsetRings([star(10)], -1.2, { join: "miter", miterLimit: 6 })], b = differenceRings(...band);
  const cov = (p) => coverageOf([p], b, { threadMm: 0.42 }).covered;
  check("the points of a star are fuller than they were", cov(now) > cov(old) + 0.05, `${cov(old).toFixed(3)} ${cov(now).toFixed(3)}`);
  const open = satinCorners([[-10, 0], [0, 0], [0, 10]], { half: 1.2 });
  check("an open line keeps its ends and turns its corner", Math.abs(open[0][0] + 10) < 0.05 && Math.abs(open[open.length - 1][1] - 10) < 0.05 && open.some((p) => p[0] > 0.7 && p[1] < -1.1) && open.some((p) => p[0] > 1.1 && p[1] < -0.7), open.slice(0, 2).join(" "));
  check("on a tight bend the holes on the inside are not closer than a thread", (() => { const p = satinCorners(circle(3), { closed: true, half: 2.4 }), inner = p.filter((q) => Math.hypot(...q) < 1.2); return inner.every((q, i) => !i || Math.hypot(q[0] - inner[i - 1][0], q[1] - inner[i - 1][1]) > 0.05) && pile(p) <= 5; })());
}

part("in a design");
{
  const obj = (stroke) => ({ settings: { fabric: "woven" }, objects: [{ id: "a", rings: [rect], transform: { x: 0, y: 0, sx: 1, sy: 1, rot: 0 }, fill: { type: "none" }, stroke: { type: "satin", color: "#cc0000", width: 3, ...stroke } }] });
  const n = (d, m) => generate(d, {}, m).pattern.stitches.map((s) => s.join()).join(" ");
  check("a design without the setting sews as it always did", n(obj({})) === n(obj({ corner: undefined })) && n(obj({})) === n(obj({ corner: "nonsense" })) && n(obj({})) !== n(obj({ corner: "mitre" })));
  const m = createMemory(), a = n(obj({ corner: "mitre" }), m), b = n(obj({ corner: "lap" }), m), c = n(obj({}), m);
  check("what is remembered knows the setting", a === n(obj({ corner: "mitre" })) && b === n(obj({ corner: "lap" })) && c === n(obj({})) && new Set([a, b, c]).size === 3);
  const out = generate(obj({ corner: "mitre" })).pattern.stitches.filter((s) => s[2] === 0).map(([x, y]) => [x / 10, y / 10]);
  check("nothing is sewn away from the line", out.every((p) => distanceToRings(p[0], p[1], [rect]) < 2.4 || pointInRings(p[0], p[1], [rect]) === false && distanceToRings(p[0], p[1], [rect]) < 2.4));
}

console.log(failed ? `\n${failed} of ${total} checks FAILED` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
