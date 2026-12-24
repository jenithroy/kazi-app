/**
 * Checks for the added stitches (types/index.js). Run with `node src/lib/embroidery/stitch/types/selftest.mjs`, or one part of it with the part's name behind it:
 * fills, sizes, settings, shown, shownlines, gap, corners, lines, cloth, rest, memory. Shapes are drawn in code; every stitch in the lists is sewn by the real engine and must hold to the same rules, so a new stitch is
 * checked as soon as it is listed: the cloth is covered where the stitch says it is solid, nothing lies outside the shape or across a hole, no stitch is longer
 * than a machine can make or than its own setting, holes do not heap up in one place, wrong settings do no harm, every setting the panel shows changes the stitches, and the same input gives the
 * same stitches.
 */
import { generate } from "../engine.js";
import { coverageOf } from "../quality.js";
import { checkStitches } from "../checks.js";
import { CMD } from "../../pattern.js";
import { offsetRings } from "../../geometry/clip.js";
import { pointInRings, transformRings } from "../../geometry/poly.js";
import { createMemory } from "../memory.js";
import { packPicture } from "../photo/index.js";
import { ART, FILL_STITCHES, guessFill, LINE_STITCHES, settingsFor } from "./index.js";

const only = process.argv[2];
let failed = 0, passed = 0;
const check = (name, cond, extra = "") => { if (cond) passed++; else { failed++; console.log("FAIL", name, extra); } };
const part = (name, fn) => { if (only && only !== name) return; const was = [passed, failed], t = performance.now(); fn(); console.log(failed === was[1] ? "ok  " : "BAD ", name, `${passed - was[0]} checks, ${((performance.now() - t) / 1000).toFixed(1)} s`); };

const T = 2 * Math.PI;
const circle = (cx, cy, r, n = 72) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * T), cy + r * Math.sin((i / n) * T)]);
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const star = (R, r, k = 5) => Array.from({ length: k * 2 }, (_, i) => { const a = (i / (k * 2)) * T - Math.PI / 2, q = i % 2 ? r : R; return [q * Math.cos(a), q * Math.sin(a)]; });
const SHAPES = {
  disc: [circle(0, 0, 14)],
  ring: [circle(0, 0, 16), circle(3, 1, 7)],
  U: [[[-14, -14], [-6, -14], [-6, 6], [6, 6], [6, -14], [14, -14], [14, 14], [-14, 14]]],
  star: [star(17, 7)],
  frame: [rect(-16, -12, 32, 24), rect(-10, -6, 20, 12)],
  pair: [circle(-10, 0, 7), rect(4, -8, 12, 16)],
};
const LINES = {
  wave: Array.from({ length: 60 }, (_, i) => [i * 0.6, 6 * Math.sin(i * 0.12)]),
  corner: [[0, 20], [0, 0], [25, 0]],
  short: [[0, 0], [2.5, 0]],
};

/** What the needle did: every stitch as [x0, y0, x1, y1, colour], and the paths between cuts. */
function sewn(design) {
  const g = generate(design), st = [], paths = [];
  let last = null, c = 0, path = null;
  for (const [x, y, cmd] of g.pattern.stitches) {
    if (cmd === CMD.COLOR_CHANGE) { c++; last = null; continue; }
    if (cmd !== CMD.STITCH) { last = null; continue; }
    const p = [x / 10, y / 10];
    if (last) { st.push([last[0], last[1], p[0], p[1], c]); path.push(p); } else paths.push((path = [p]));
    last = p;
  }
  return { g, st, paths, colours: c + 1 };
}
const fillOf = (id, own, more = {}) => ({ id: "a", rings: more.rings || SHAPES.disc, fill: { type: id, color: "#b3282d", params: { [id]: own }, ...(more.fill || {}) }, ...(more.obj || {}) });
const lineOf = (id, own, more = {}) => ({ id: "a", fill: { type: "none" }, stroke: { type: id, color: "#1f4e79", params: { [id]: own }, ...(more.stroke || {}) }, ...(more.line ? { rings: [more.line], open: true } : { rings: more.rings || SHAPES.disc }) });
const len = (s) => Math.hypot(s[2] - s[0], s[3] - s[1]);
const longestOf = (st) => st.reduce((m, s) => Math.max(m, len(s)), 0);
const bad = (g) => g.pattern.stitches.some((s) => !Number.isFinite(s[0]) || !Number.isFinite(s[1]));
const sum = (ringsets) => ringsets.reduce((a, r) => { let s = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return a + s / 2; }, 0);
const areaOf = (rings) => { let a = 0; rings.forEach((r) => { const s = Math.abs(sum([r])); a += rings.some((o) => o !== r && pointInRings(r[0][0], r[0][1], [o])) ? -s : s; }); return a; };

part("fills", () => {
  for (const t of FILL_STITCHES) if (!t.steps) for (const [name, rings] of Object.entries(SHAPES)) {
    const { g, st, paths } = sewn({ objects: [fillOf(t.id, {}, { rings })] });
    const label = `${t.id} on ${name}`;
    check(`${label}: sewn, all numbers finite`, st.length > 10 && !bad(g), st.length);
    check(`${label}: no stitch a machine cannot make`, longestOf(st) <= 12.1, longestOf(st).toFixed(1));
    const plain = g.warnings.some((w) => w.kind === "plain");
    if (t.id === "motif" && (name === "U" || name === "frame")) { check(`${label}: a motif bigger than the shape is wide says so`, plain); continue; }
    check(`${label}: not filled plainly instead`, !plain, JSON.stringify(g.warnings));
    const cov = coverageOf(paths, rings, { threadMm: 0.42 });
    if (t.solid || t.id === "raised") check(`${label}: cloth covered`, cov.covered > 0.95, cov.covered.toFixed(3));
    check(`${label}: nothing outside`, cov.spill < (t.id === "cross" ? 0.04 : 0.02), cov.spill.toFixed(3)); // (crosses are whole squares)
    // a stitch may lean over an edge by the pull compensation, but never lie across a hole or a gap
    const wide = offsetRings(rings, t.id === "cross" ? 2.1 : 0.9, { join: "round" });
    const over = st.filter((s) => { for (let k = 1; k < 8; k++) { const u = k / 8; if (!pointInRings(s[0] + (s[2] - s[0]) * u, s[1] + (s[3] - s[1]) * u, wide)) return true; } return false; });
    check(`${label}: no thread across a hole`, !over.length, `${over.length}, first ${over[0] && over[0].map((v) => v.toFixed(1))}`);
    const q = checkStitches(g.pattern.stitches.flat());
    check(`${label}: holes do not heap up`, q.piledCount <= 2, q.piledCount);
    const guess = guessFill(t, null, areaOf(rings), { spacing: 0.4, stitchLen: 3.2 });
    check(`${label}: the count is guessed about right`, guess > st.length * 0.4 && guess < st.length * 3.2 + 100, `${guess.toFixed(0)} for ${st.length}`);
  }
});

// The same forms from tiny to big, by the rules of new designs: where rows or rings come together the needle holes must not heap up, whatever the size.
part("sizes", () => {
  const oval = (r) => circle(0, 0, r, 90).map(([x, y]) => [x * 1.4, y * 0.8]);
  const FORMS = { disc: (r) => [circle(0, 0, r, 90)], oval: (r) => [oval(r)], square: (r) => [rect(-r, -r, 2 * r, 2 * r)], star: (r) => [star(r * 1.2, r * 0.55)] };
  for (const t of FILL_STITCHES) if (!t.steps) for (const [name, make] of Object.entries(FORMS)) for (const r of [3, 4.5, 6, 8, 11, 14, 18]) {
    const rings = make(r), { g, paths } = sewn({ settings: { sewing: 2 }, objects: [fillOf(t.id, {}, { rings })] }), c = checkStitches(g.pattern.stitches.flat()), label = `${t.id}, ${name} of ${r} mm`;
    check(`${label}: no more than 18 holes in a millimetre and a half square`, !c.piledUp.length || c.piledUp[0].holes <= 18, JSON.stringify(c.piledUp[0]));
    if (t.solid && r > 4) { const cov = coverageOf(paths, rings, { threadMm: 0.42 }); check(`${label}: cloth covered`, cov.covered > 0.93, cov.covered.toFixed(3)); }
  }
});

part("settings", () => {
  // every setting at both ends and every choice, one at a time
  for (const [list, make, rings] of [[FILL_STITCHES, fillOf, [circle(0, 0, 11)]], [LINE_STITCHES, lineOf, [star(15, 8)]]]) for (const t of list) for (const p of t.params) {
    const values = p.kind === "number" ? [p.min, p.max] : p.kind === "choice" ? p.options.map((o) => o.value) : p.kind === "toggle" ? [!p.value] : p.kind === "art" ? ART[p.set].map((a) => a.id) : ["#00ff00"];
    for (const v of values) {
      const t0 = performance.now(), { g, st } = sewn({ objects: [make(t.id, { [p.key]: v }, { rings, fill: { underlay: "none" } })] }), ms = performance.now() - t0;
      const label = `${list === FILL_STITCHES ? "fill" : "line"} ${t.id} with ${p.key} ${v}`;
      check(`${label}: sewn`, st.length > 2 && !bad(g), st.length);
      check(`${label}: no stitch over 12.1 mm`, longestOf(st) <= 12.1, longestOf(st).toFixed(1));
      check(`${label}: quick`, ms < 2500, ms.toFixed(0) + " ms");
      if (p.key === "longest" && v < 10) check(`${label}: no stitch longer than asked`, longestOf(st) <= v + 0.35, longestOf(st).toFixed(2));
    }
  }
  // wrong values count as not set
  for (const t of [...FILL_STITCHES, ...LINE_STITCHES]) {
    const usual = JSON.stringify(settingsFor(t, null));
    for (const w of [NaN, Infinity, null, "", "abc", [], {}, -1e9 * NaN]) check(`${t.id}: ${String(w)} counts as not set`, JSON.stringify(settingsFor(t, Object.fromEntries(t.params.map((p) => [p.key, w])))) === usual);
    const far = settingsFor(t, Object.fromEntries(t.params.map((p) => [p.key, 1e9])));
    for (const p of t.params) if (p.kind === "number") check(`${t.id}: ${p.key} is held to its limit`, far[p.key] === p.max, far[p.key]);
  }
});

/**
 * What the panel shows must do something, and what it leaves out (`when` in index.js) must not: with everything as it comes, and with each choice and switch the other way.
 * `make`: the same stitch on a few shapes, for a setting may need a wide one, or a long one, to show.
 */
function eachDoesSomething(list, about, at, make) {
  for (const t of list) {
    const known = new Map(), base = settingsFor(t, null), states = [{}];
    const look = (own, general, i) => {
      const key = JSON.stringify([own, general, i]);
      if (!known.has(key)) { const g = generate({ settings: { sewing: 2 }, objects: [make[i](t.id, own, general)] }); let h = 7; for (const s of g.pattern.stitches) h = (h * 31 + s[0] * 7 + s[1] * 13 + s[2]) | 0; known.set(key, `${h} ${g.pattern.stitches.length} ${JSON.stringify(g.stops || null)}`); }
      return known.get(key);
    };
    const changes = (set, own, general = {}) => make.some((_, i) => look({ ...set, ...own }, general, i) !== look(set, {}, i));
    const choices = (p) => (p.kind === "toggle" ? [!p.value] : p.options.map((o) => o.value).filter((v) => v !== p.value));
    for (const p of t.params) if ((p.kind === "choice" || p.kind === "toggle") && (!p.when || p.when(base, at))) for (const v of choices(p)) states.push({ [p.key]: v });
    if (t.params.some((p) => p.kind === "art" && p.set === "motifs")) states.push({ art: "heart" }, { art: "vine" });
    for (const set of states) {
      const s = settingsFor(t, set), label = `${t.id}${about}, ${Object.keys(set).length ? JSON.stringify(set) : "as it comes"}`;
      for (const p of t.params) {
        if (p.kind === "colour" || p.key in set) continue;
        const v = s[p.key], step = (p.max - p.min) * 0.3, shown = !p.when || p.when(s, at);
        const values = p.kind === "number" ? [v + step, v - step, p.max, p.min].map((x) => Math.min(p.max, Math.max(p.min, Math.round(x / p.step) * p.step))) : p.kind === "art" ? ["heart", "star", "waves", "bricks"] : choices(p);
        const works = values.some((x) => changes(set, { [p.key]: x, ...(x && p.brings ? p.brings(s) : null) }));
        check(`${label}: ${p.key} ${shown ? "changes something" : "is left out, so it must change nothing"}`, works === !!shown);
      }
      for (const key of t.uses || []) check(`${label}: the general ${key} changes something`, { angle: [0, 20, 90], spacing: [0.3, 0.7, 1.5], stitchLen: [1.5, 2.5, 6], pullComp: [0, 0.6, 1] }[key].some((v) => changes(set, {}, { [key]: v })));
    }
  }
}
const lobes = [Array.from({ length: 60 }, (_, i) => { const a = (i / 60) * T, r = 15 + 4 * Math.sin(3 * a); return [r * Math.cos(a), r * Math.sin(a)]; })];
part("shown", () => eachDoesSomething(FILL_STITCHES, "", {}, [[rect(-16, -14, 33, 27)], lobes, [rect(-1.6, -17, 3.2, 34)]].map((rings) => (id, own, general) => fillOf(id, own, { rings, fill: general }))));
part("shownlines", () => {
  const list = LINE_STITCHES.filter((t) => !t.hidden);
  eachDoesSomething(list, " along a line", { open: true }, [LINES.wave, LINES.corner, [[-20, -3], [22, 4]]].map((line) => (id, own) => lineOf(id, own, { line })));
  eachDoesSomething(list, " round a shape", { open: false }, [lobes, [rect(-16, -14, 33, 27)]].map((rings) => (id, own) => lineOf(id, own, { rings })));
});

part("gap", () => {
  // motifs that run into one another stay one line when they stand apart: along the way between them, round the corners, and closed when the line is
  const design = (own, more) => ({ settings: { sewing: 2 }, objects: [lineOf("motif", own, more)] });
  const places = { wave: { line: LINES.wave }, corner: { line: LINES.corner }, star: { rings: [star(17, 7)] }, disc: {}, box: { rings: [rect(-16, -9, 32, 18)] } };
  for (const id of ["leaf", "vine", "petalrow", "ribbon", "eyelets"]) for (const [name, more] of Object.entries(places)) {
    check(`${id} on ${name}: a gap of 0 is no gap`, JSON.stringify(generate(design({ art: id, apart: 0 }, more)).pattern) === JSON.stringify(generate(design({ art: id }, more)).pattern));
    for (const apart of [0.5, 2, 5, 12]) for (const bold of [false, true]) {
      const { g, st, paths } = sewn(design({ art: id, apart, bold }, more)), label = `${id} on ${name}, ${apart} mm apart${bold ? ", heavy" : ""}`, all = paths.flat(), first = all[0], last = all[all.length - 1];
      check(`${label}: one line`, paths.length === 1 && !bad(g), paths.length);
      check(`${label}: no stitch much longer than asked`, longestOf(st) <= 2.6, longestOf(st).toFixed(2));
      if (!more.line) check(`${label}: it closes`, Math.hypot(first[0] - last[0], first[1] - last[1]) < 2.4, Math.hypot(first[0] - last[0], first[1] - last[1]).toFixed(2));
      if (more.line && id === "leaf") check(`${label}: from one end to the other`, [[first, more.line[0]], [last, more.line[more.line.length - 1]]].every(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.2));
    }
  }
});

part("corners", () => {
  // the thread between motifs that stand apart never runs past a corner and back, wherever its holes happen to fall
  for (const id of ["leaf", "petalrow", "ribbon"]) for (let k = 0; k < 12; k++) {
    const w = 30 + k * 0.7, h = 19 + k * 0.4, { paths } = sewn({ settings: { sewing: 2 }, objects: [lineOf("motif", { art: id, apart: 12 }, { rings: [rect(-w / 2, -h / 2, w, h)] })] }), all = paths.flat();
    const back = all.filter((p, i) => { const a = all[i - 1], b = all[i + 1]; if (!a || !b || Math.hypot(Math.abs(p[0]) - w / 2, Math.abs(p[1]) - h / 2) > 3.5) return false; const ux = p[0] - a[0], uy = p[1] - a[1], vx = b[0] - p[0], vy = b[1] - p[1]; return ux * vx + uy * vy < -0.5 * Math.hypot(ux, uy) * Math.hypot(vx, vy); });
    check(`${id} round a box of ${w.toFixed(1)} mm: no spike at a corner`, !back.length, back.map((p) => p.map((v) => v.toFixed(1)).join()).join(" "));
  }
});

part("lines", () => {
  for (const t of LINE_STITCHES) {
    if (t.id !== "buttonhole") for (const [name, line] of Object.entries(LINES)) { // (a buttonhole runs from end to end of the line, straight: see the part "cloth")
      const { g, st } = sewn({ objects: [lineOf(t.id, {}, { line })] });
      check(`line ${t.id} on ${name}: sewn`, st.length > 1 && !bad(g), st.length);
      check(`line ${t.id} on ${name}: no long stitch`, longestOf(st) <= (t.id === "single" ? 12.1 : 7.5), longestOf(st).toFixed(1));
      const reach = t.extent(settingsFor(t, null)) + 1.2, far = st.filter((s) => !line.some((p, i) => i && nearSegment(s[2], s[3], line[i - 1], p) <= reach));
      check(`line ${t.id} on ${name}: stays by its line`, !far.length, far.length);
    }
    for (const [name, rings] of Object.entries(SHAPES)) for (const position of name === "ring" ? ["center", "inside", "outside"] : ["center"]) {
      const { g, st } = sewn({ objects: [lineOf(t.id, {}, { rings, stroke: { position } })] });
      check(`line ${t.id} round ${name} (${position}): sewn`, st.length > 10 && !bad(g), st.length);
      check(`line ${t.id} round ${name} (${position}): no long stitch`, longestOf(st) <= (t.id === "single" ? 12.1 : 8.5), longestOf(st).toFixed(1));
      const q = checkStitches(g.pattern.stitches.flat());
      check(`line ${t.id} round ${name} (${position}): holes do not heap up`, q.piledCount <= (["blanket", "back", "stem", "buttonhole"].includes(t.id) ? 12 : 4), q.piledCount); // (buttonholes set round a small ring lie across each other)
    }
  }
});
function nearSegment(x, y, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0; return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy); }

/** Appliqué, cutwork, cords and buttonholes: sewn in steps, with a stop wherever a person has something to do, and as few stops as the design allows. */
part("cloth", () => {
  const cover = { stroke: { type: "satin", color: "#7b1e2b", width: 3.2, corner: "mitre", position: "center" } }, ap = (own = {}, more = {}) => fillOf("applique", own, { obj: { name: "A", ...cover, ...more.obj }, ...more });
  const does = (g) => g.stops.map((s) => s.jobs.map((j) => `${j.what} ${j.name}`).join(", ")).join(" | "), stopsIn = (g) => g.pattern.stitches.filter((s) => s[2] === CMD.STOP).length;
  /** The stitches between two stops, as [x0, y0, x1, y1]. */
  const goes = (g) => { const out = [[]]; let last = null; for (const [x, y, c] of g.pattern.stitches) { if (c === CMD.STOP) { out.push([]); last = null; } else if (c !== CMD.STITCH) last = null; else { const p = [x / 10, y / 10]; if (last) out[out.length - 1].push([...last, ...p]); last = p; } } return out; };
  const off = (s, r = 14) => Math.hypot(s[2], s[3]) - r; // how far outside the disc a stitch ends
  {
    const g = generate({ objects: [ap()] }), [a, b, c] = goes(g);
    check("trimmed on the machine: lay, then trim", does(g) === "lay A | trim A" && stopsIn(g) === 2 && g.stops.every((s) => g.pattern.stitches[s.at][2] === CMD.STOP), does(g));
    check("the first line lies half a millimetre outside the edge", a.length > 20 && a.every((s) => Math.abs(off(s) - 0.5) < 0.25 || Math.abs(off(s)) < 1), a.slice(0, 5).map((s) => off(s).toFixed(2)).join(" "));
    check("the cloth is sewn down inside the edge", b.length > 20 && b.every((s) => off(s) < -0.3 && off(s) > -1.1));
    check("then held over its raw edge, and covered", c.filter((s) => off(s) > 1.5).length > 100 && c.filter((s) => off(s) < -1.5).length > 100 && c.every((s) => off(s) < 1.87));
    const reach = offsetRings(SHAPES.disc, 1.87), inner = offsetRings(SHAPES.disc, -1.87); // (half its width and the pull compensation)
    check("nothing looks out from under the cover", [...a, ...b, ...c].every((s) => pointInRings(s[2], s[3], reach) && !pointInRings(s[2], s[3], inner)));
    check("no crowd of needle holes where the steps start", checkStitches(g.pattern.stitches.flat()).piledCount === 0, checkStitches(g.pattern.stitches.flat()).piledCount);
  }
  check("cut out before: one stop", does(generate({ objects: [ap({ piece: "cut" })] })) === "lay A");
  check("without the zigzag the cover waits for the scissors", does(generate({ objects: [ap({ hold: "none" })] })) === "lay A | trim A");
  { const g = generate({ objects: [ap({ place: false, piece: "cut" })] }); check("with no first line the cloth is laid before the machine starts", g.stops.length === 1 && g.stops[0].at === 0 && stopsIn(g) === 0, does(g)); }
  for (const position of ["inside", "outside"]) for (const [name, rings] of Object.entries(SHAPES)) {
    const g = generate({ objects: [ap({}, { rings, obj: { stroke: { ...cover.stroke, position } } })] });
    check(`with its edge ${position}, on ${name}: sewn with two stops`, stopsIn(g) === 2 && !bad(g) && g.pattern.stitches.length > 200, stopsIn(g));
  }
  {
    // three pieces side by side in two colours, a fourth on top of the first, and a fill apart from them
    const place = (x, id, more = {}) => ({ ...ap({}, { rings: [circle(0, 0, 6)] }), id, name: id, transform: { x, y: 0, sx: 1, sy: 1, rot: 0 }, ...more }), blue = { fill: { type: "applique", color: "#1f4e79" }, stroke: { ...cover.stroke, color: "#1f4e79" } };
    const three = generate({ objects: [place(-20, "one"), place(0, "two", blue), place(20, "three"), { id: "f", name: "f", rings: [circle(0, 20, 5)], fill: { type: "tatami", color: "#e8b83a" } }] });
    check("pieces that do not touch share their stops", does(three) === "lay one, lay two, lay three | trim one, trim two, trim three" || (three.stops.length === 2 && three.stops.every((s) => s.jobs.length === 3)), does(three));
    const g2 = goes(three), first = g2[1].slice(0, 60);
    check("loose cloth is sewn down at once, before anything else", first.every((s) => [-20, 0, 20].some((x) => { const d = Math.hypot(s[2] - x, s[3]); return d > 4.4 && d < 6; })));
    const on = generate({ objects: [place(-20, "one"), place(-15, "over", blue)] });
    check("a piece that lies on another waits until that one is done", does(on) === "lay one | trim one | lay over | trim over", does(on));
  }
  for (const bars of ["none", "bars", "net"]) for (const [name, rings] of Object.entries(SHAPES)) {
    const g = generate({ objects: [fillOf("cutwork", { bars, gap: 6 }, { rings, obj: { name: "H", ...cover } })] }), [a, b] = goes(g);
    check(`a hole (${bars}) in ${name}: one stop, to cut it`, does(g) === "cut H" && !bad(g), does(g));
    check(`a hole (${bars}) in ${name}: nothing sewn in it before it is cut`, a.length > 20 && a.every((s) => !pointInRings(s[2], s[3], offsetRings(rings, -0.05))));
    const open = offsetRings(rings, -1.9, { join: "miter" }), held = b.filter((s) => pointInRings((s[0] + s[2]) / 2, (s[1] + s[3]) / 2, open)).length;
    check(`a hole (${bars}) in ${name}: ${bars === "none" ? "open" : "with threads across"}`, bars === "none" ? held <= 2 : held > 30, held);
  }
  { const g = generate({ objects: [lineOf("cord", {}, { line: LINES.wave })] }), [a, b] = goes(g); check("a cord: a line, a stop, a zigzag that misses it", does(g) === "cord " && a.length > 5 && b.every((s) => { const d = Math.min(...LINES.wave.slice(1).map((p, i) => distSeg(s[2], s[3], LINES.wave[i], p))); return d > 1.5; }), does(g)); }
  for (const style of ["straight", "round", "keyhole"]) {
    const g = generate({ objects: [lineOf("buttonhole", { style }, { line: [[-10, 0], [10, 0]] })] }), s = goes(g)[0], rows = s.filter((q) => len(q) > 1.2);
    check(`a buttonhole (${style}): the slit stays free`, s.length > 100 && !s.some((q) => { for (let u = 0; u <= 1; u += 0.1) { const x = q[0] + (q[2] - q[0]) * u, y = q[1] + (q[3] - q[1]) * u; if (Math.abs(x) < 9 && Math.abs(y) < 0.3) return true; } return false; }), s.length);
    check(`a buttonhole (${style}): both sides alike`, Math.abs(rows.filter((q) => q[3] > 0 && q[1] > 0).length - rows.filter((q) => q[3] < 0 && q[1] < 0).length) < rows.length * 0.08, rows.length);
  }
  { const g = sewn({ objects: [lineOf("buttonhole", { layout: "row", count: 5, size: 12 }, { line: [[0, 0], [60, 0]] })] }), at = [0, 15, 30, 45, 60]; check("five buttonholes in a row, evenly set out, across the line", g.paths.length === 5 && at.every((x) => g.paths.some((p) => { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - x) < 0.4 && Math.max(...ys) - Math.min(...ys) > 14; })), g.paths.length); }
  // hidden moves: an open fill or loose rows hide nothing, cloth hides what was sewn before it
  { const net = { ...fillOf("net", {}, { rings: [rect(-30, -10, 60, 20)] }), id: "n" }, dot = (x) => ({ id: `d${x}`, rings: [circle(x, 0, 2.5)], fill: { type: "tatami", color: "#1f4e79" } }), across = (o) => sewn({ objects: [dot(-9), dot(9), o] }).st.filter((s) => s[4] === 0 && Math.abs(s[2]) < 6).length;
    check("no thread is dragged across cloth that a net leaves bare", across(net) === 0, across(net));
    check("under a solid fill it is", across({ ...net, fill: { type: "tatami", color: "#b3282d" } }) > 2); }
  for (const [name, line, more] of [["a bent line", LINES.corner, {}], ["a short line", [[0, 0], [4, 0]], {}], ["a long line", [[-30, -10], [30, 10]], { density: 0.3 }]]) {
    const { st, g } = sewn({ objects: [lineOf("buttonhole", more, { line })] }), a = line[0], b = line[line.length - 1];
    check(`a buttonhole on ${name}: straight from end to end`, st.length > 40 && !bad(g) && st.every((s) => nearSegment(s[2], s[3], a, b) < 4.2) && longestOf(st) < 6, longestOf(st).toFixed(1));
  }
  { const g = generate({ objects: [{ ...lineOf("buttonhole", {}, { line: LINES.short }), name: "B" }] }); check("a line too short for a buttonhole is said to be left out", g.pattern.stitches.filter((s) => s[2] === CMD.STITCH).length === 0 && g.warnings.some((w) => w.kind === "short-line" && w.objectId === "a")); }
});
function distSeg(x, y, a, b) { return nearSegment(x, y, a, b); }

part("rest", () => {
  const all = [...FILL_STITCHES.map((t) => [t, fillOf]), ...LINE_STITCHES.map((t) => [t, lineOf])];
  const ids = FILL_STITCHES.map((t) => t.id);
  check("no two fills share an id", new Set(ids).size === ids.length && new Set(LINE_STITCHES.map((t) => t.id)).size === LINE_STITCHES.length);
  for (const [t, make] of all) {
    const d = () => ({ objects: [make(t.id, {}, { rings: SHAPES.star })] });
    check(`${t.id}: the same twice`, JSON.stringify(generate(d()).pattern.stitches) === JSON.stringify(generate(d()).pattern.stitches));
    // small and thin pieces are sewn one way or another, or said to be left out
    for (const [name, rings] of Object.entries({ speck: [rect(0, 0, 0.7, 0.7)], tiny: [rect(0, 0, 2, 2)], sliver: [rect(0, 0, 22, 0.8)] })) {
      const g = generate({ objects: [make(t.id, {}, { rings })] });
      check(`${t.id} on a ${name}: sewn or mentioned`, !bad(g) && (g.pattern.stitches.some((s) => s[2] === CMD.STITCH) || g.warnings.length > 0));
    }
  }
  // size: a shape twice as big keeps its row spacing (settings are in mm on the cloth)
  for (const t of FILL_STITCHES.filter((t) => t.solid)) {
    const one = sewn({ objects: [fillOf(t.id, {})] }), two = sewn({ objects: [fillOf(t.id, {}, { rings: transformRings(SHAPES.disc, [2, 0, 0, 2, 0, 0]) })] });
    check(`${t.id}: a bigger shape gets more stitches, not looser ones`, two.st.length > one.st.length * 2.4, `${one.st.length} and ${two.st.length}`);
  }
  // an unknown stitch (from a newer version) is sewn like "auto"
  const plain = generate({ objects: [{ id: "a", rings: SHAPES.U, fill: { type: "auto", color: "#111111" } }] });
  check("an unknown fill is sewn like auto", JSON.stringify(generate({ objects: [{ id: "a", rings: SHAPES.U, fill: { type: "later", color: "#111111" } }] }).pattern.stitches) === JSON.stringify(plain.pattern.stitches));
  // two colours: both are used, one after the other
  const b = sewn({ objects: [fillOf("blend", { colour2: "#f2c14e" })] });
  check("a blend has two threads", b.colours === 2 && b.g.pattern.threads.length === 2, b.colours);
  // cross stitch: the same leg on top everywhere
  const x = sewn({ objects: [fillOf("cross", { cell: 2, strands: 1 })] }), top = new Map();
  for (const s of x.st) if (len(s) > 1.5) { const n = Math.max(1, Math.round(len(s) / 2.83)); for (let k = 0; k < n; k++) { const u = (k + 0.5) / n; top.set(`${Math.round((s[0] + (s[2] - s[0]) * u) * 2)},${Math.round((s[1] + (s[3] - s[1]) * u) * 2)}`, Math.sign((s[2] - s[0]) * (s[3] - s[1]))); } }
  const ways = [...top.values()].filter(Boolean);
  check("cross stitch: the same leg on top", ways.length > 40 && new Set(ways).size === 1, `${ways.filter((v) => v > 0).length} and ${ways.filter((v) => v < 0).length}`);
  // stipple never crosses itself
  for (const variant of [1, 2, 3]) {
    const w = sewn({ objects: [fillOf("stipple", { variant })] }).st;
    let hits = 0;
    for (let i = 0; i < w.length; i++) for (let j = i + 2; j < w.length; j++) if (cross(w[i], w[j])) hits++;
    check(`stipple ${variant} does not cross itself`, hits <= 1, hits);
  }
  // drawn lines: rows turn to lie along them, and the centre can be put anywhere
  const g1 = sewn({ objects: [fillOf("turning", {}, { rings: [rect(-20, -8, 40, 16)], fill: { guides: [[[-15, -6], [-15, 6]], [[15, -6], [18, 6]]] } })] });
  const upright = g1.st.filter((s) => s[0] < -10 && len(s) > 2);
  check("turning rows lie along the drawn line", upright.length > 20 && upright.filter((s) => Math.abs(s[2] - s[0]) < Math.abs(s[3] - s[1]) * 0.45).length > upright.length * 0.8, upright.length);
  for (const id of ["curved", "turning"]) for (const guides of [[], [[]], [[[0, 0]]], [[[0, 0], [0, 0]]], [[[-10, -5], [0, 8], [10, -5]]], [[[NaN, 1], [2, 3]]]]) { const r = sewn({ objects: [fillOf(id, {}, { fill: { guides } })] }); check(`${id} with odd lines ${JSON.stringify(guides)}`, r.st.length > 50 && !bad(r.g)); }
  for (const id of ["radial", "ripple"]) for (const c of [[0, 0], [40, 0], [14, 0], [NaN, 0]]) { const r = sewn({ objects: [fillOf(id, {}, { fill: { centre: c } })] }); check(`${id} about ${c}`, r.st.length > 20 && !bad(r.g) && longestOf(r.st) <= 12.1, r.st.length); }
});
/** A design that is changed again and again with a memory must come out, every time, as a fresh engine makes it. */
part("memory", () => {
  const kinds = ["auto", "tatami", "contour", "net", "patterned", "blend", "cross", "wide"], px = new Uint8ClampedArray(24 * 16 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7) % 256));
  const at = (x, y, rot = 0) => ({ x, y, sx: 1, sy: 1, rot });
  let objects = kinds.map((type, i) => ({ id: `o${i}`, name: type, visible: true, rings: i % 2 ? SHAPES.star : [circle(0, 0, 9)], transform: at((i % 4) * 15 - 22, Math.floor(i / 4) * 15 - 8), fill: { type, color: ["#b3282d", "#1f4e79", "#e8b83a"][i % 3], params: {} }, stroke: i % 3 ? { type: "none" } : { type: "satin", width: 1.5, color: "#222222" } }));
  objects.push({ id: "p", name: "photo", visible: true, rings: [rect(-9, -6, 18, 12)], transform: at(0, 22), fill: { type: "none" }, stroke: { type: "none" }, photo: { ...packPicture({ width: 24, height: 16, data: px }), style: "threads", colours: ["#222222", "#888888", "#eeeeee"] } });
  let settings = {}, seed = 5;
  const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; }, memory = createMemory(), copy = (x) => JSON.parse(JSON.stringify(x));
  const all = (g) => JSON.stringify([g.pattern.stitches, g.pattern.threads, g.warnings, g.info]);
  let same = 0;
  for (let i = 0; i < 26; i++) {
    const k = rnd(objects.length), put = (f) => { objects = objects.map((o, j) => (j === k ? f(o) : o)); };
    const what = i ? rnd(8) : -1;
    if (what === 0) put((o) => (o.photo ? { ...o, photo: { ...o.photo, style: ["oneline", "lines", "cross"][rnd(3)] } } : { ...o, fill: { ...o.fill, type: kinds[rnd(kinds.length)] } }));
    if (what === 1) put((o) => ({ ...o, fill: { ...o.fill, spacing: 0.4 + rnd(4) / 10 } }));
    if (what === 2) put((o) => ({ ...o, transform: { ...o.transform, x: o.transform.x + rnd(7) - 3, rot: rnd(3) * 20 } }));
    if (what === 3) put((o) => ({ ...o, fill: { ...o.fill, color: ["#ff0000", "#1f4e79"][rnd(2)] } }));
    if (what === 4) put((o) => ({ ...o, visible: !o.visible }));
    if (what === 5) settings = { ...settings, fabric: ["woven", "knit", "towel"][rnd(3)] };
    if (what === 6) put((o) => ({ ...o, stroke: { type: ["run", "chain", "none"][rnd(3)], color: "#222222" } }));
    if (what === 7) objects = [...objects.slice(k), ...objects.slice(0, k)];
    if (all(generate(copy({ objects, settings }), {}, memory)) === all(generate(copy({ objects, settings })))) same++;
  }
  check("with a memory every change comes out as without one", same === 26, same);
  generate(copy({ objects, settings }), {}, memory);
  check("and what has not changed is not sewn again", memory.counts.made === 0 && memory.counts.found > 0, JSON.stringify(memory.counts));
});
function cross(a, b) { const d = (p, q, x, y) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]); const p = [a[0], a[1]], q = [a[2], a[3]], u = [b[0], b[1]], v = [b[2], b[3]]; const e = 1e-3; const s1 = d(p, q, u[0], u[1]), s2 = d(p, q, v[0], v[1]), s3 = d(u, v, p[0], p[1]), s4 = d(u, v, q[0], q[1]); return ((s1 > e && s2 < -e) || (s1 < -e && s2 > e)) && ((s3 > e && s4 < -e) || (s3 < -e && s4 > e)); }

console.log(failed ? `${failed} FAILED, ${passed} passed` : `all ${passed} checks passed`);
process.exit(failed ? 1 : 0);
