/** Self-test of the drawings people make themselves: node src/lib/digitizer/art.selftest.mjs */
import { asMotif, isOwn, joinsUp, OWN_LIMITS, wholeArt } from "../embroidery/stitch/types/art/own.js";
import { ART, ART_GROUPS } from "../embroidery/stitch/types/index.js";
import { bestRows } from "../embroidery/stitch/types/art/patterns.js";
import { checkStitches } from "../embroidery/stitch/checks.js";
import { run } from "./engineCore.js";
import { canFill } from "./frames.js";
import { makeAround } from "./around.js";
import { canCarve, carveIn, carveLines, cleanCarve, withCarving } from "./carve.js";
import { recentre } from "./shapes.js";
import { allArt, artById, artIn, bringArt, removeArt, saveArt, usedArt, watchArt } from "./myArt.js";
import { breakApart, engineDesign, makeObject, newDesign, parseDesign, serializeDesign } from "./model.js";

let n = 0, failed = 0;
const check = (name, ok, got) => { n++; if (!ok) { failed++; console.log(`FAIL ${name}${got === undefined ? "" : `: ${got}`}`); } };
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { if (globalThis.full) throw new Error("full"); store.set(k, v); } };

const disc = [Array.from({ length: 60 }, (_, i) => [18 * Math.cos((i / 60) * 2 * Math.PI), 18 * Math.sin((i / 60) * 2 * Math.PI)])];
const TILE = { id: "my-tile", label: "Tile", w: 10, h: 8, shift: 0.5, lines: [[[0, 4], [5, 1], [10, 4]], [[5, 1], [5, 7]]] };
const BOX = { id: "my-box", label: "Box", w: 10, h: 10, lines: [[[2, 2], [8, 2], [8, 8], [2, 8], [2, 2]]] };

console.log("a drawing"); {
  check("a whole one comes through as it is", JSON.stringify(wholeArt(TILE).lines) === JSON.stringify(TILE.lines) && wholeArt(TILE).shift === 0.5);
  for (const [name, a] of [["nothing", null], ["a list", []], ["a text", "x"], ["no lines", { ...TILE, lines: [] }], ["lines of one point", { ...TILE, lines: [[[1, 1]]] }], ["a wrong name", { ...TILE, id: "waves" }], ["points that are no numbers", { ...TILE, lines: [[["a", 1], [null, 2]]] }]]) check(`${name}: no drawing`, wholeArt(a) === null);
  const big = wholeArt({ ...TILE, w: 1e9, h: -4, shift: 7, label: "x".repeat(500), lines: Array.from({ length: 900 }, () => TILE.lines[0]) });
  check("its numbers are held to sane ones", big.w === OWN_LIMITS.max && big.h === OWN_LIMITS.min && big.shift === 0 && big.label.length === 40 && big.lines.length === OWN_LIMITS.lines);
  check("only names of our making", isOwn("my-a1") && !isOwn("waves") && !isOwn("my-") && !isOwn("my-A B") && !isOwn(TILE));
  const m = asMotif(TILE), b = asMotif(BOX);
  check("one that meets both sides goes on into the next", joinsUp(TILE) && m.in === 1 && Math.abs(m.pts[0][0] + 0.5) < 0.01 && Math.abs(m.pts[m.pts.length - 1][0] - 0.5) < 0.01);
  check("one that does not is about 1 wide", !joinsUp(BOX) && b.in === undefined && Math.abs(Math.max(...b.pts.map((p) => p[0])) - 0.5) < 0.02);
  check("a closed outline can be filled, lines cannot", canFill(BOX) && !canFill(TILE));
  const many = { ...TILE, id: "my-many", lines: Array.from({ length: 280 }, (_, i) => Array.from({ length: 14 }, (_, k) => [(i % 20) / 2 + k / 60, Math.floor(i / 20) / 2 + ((k * 7) % 5) / 12])) }, t0 = performance.now(), pts = asMotif(wholeArt(many)).pts;
  check("the fullest one is worked out quickly", pts.length > 1000 && performance.now() - t0 < 2500, `${pts.length} points, ${(performance.now() - t0).toFixed(0)} ms`);
}

console.log("the library"); {
  let told = 0;
  const stop = watchArt(() => told++), a = saveArt({ ...TILE, id: undefined }).art, b = saveArt({ ...BOX, id: undefined }).art;
  check("a new one gets a name of its own and comes first", isOwn(a.id) && a.id !== b.id && allArt()[0].id === b.id && allArt().length === 2);
  saveArt({ ...a, label: "Changed" });
  check("a changed one stays in its place", allArt()[1].label === "Changed" && allArt().length === 2);
  check("those who watch are told", told === 3, told);
  check("nothing drawn: not saved", saveArt({ label: "Empty", w: 5, h: 5, lines: [] }) === null && allArt().length === 2);
  globalThis.full = true;
  const f = saveArt({ ...BOX, id: undefined, label: "No room" });
  globalThis.full = false;
  check("no room in the browser: said so, and there until the page is closed", f.kept === false && artById(f.art.id));
  removeArt(f.art.id); removeArt(b.id); removeArt(a.id); stop();
  check("taken away", allArt().length === 0);
}

console.log("in a design"); {
  const a = saveArt({ ...TILE }).art, box = saveArt({ ...BOX }).art;
  const objects = [makeObject({ rings: disc, fill: { type: "patterned", params: { patterned: { art: a.id } } } }), makeObject({ rings: disc, fill: { type: "none" }, stroke: { type: "motif", params: { motif: { art: box.id, size: 6 } } } })];
  const d = bringArt(newDesign({ objects }), objects);
  check("the design gets a copy of what its shapes use", Object.keys(d.art).sort().join() === "my-box,my-tile" && artIn(objects).size === 2);
  check("and nothing twice", bringArt(d, objects) === d);
  const sent = engineDesign(d);
  check("the engine gets the drawings, not their names", sent.objects[0].fill.params.patterned.art.lines && sent.objects[1].stroke.params.motif.art.lines);
  const again = parseDesign(serializeDesign(d));
  check("saved in the file and read again", JSON.stringify(again.art["my-tile"].lines) === JSON.stringify(a.lines));
  removeArt(a.id); removeArt(box.id);
  check("and still there when the computer has them no more", engineDesign(again).objects[0].fill.params.patterned.art.id === "my-tile");
  check("a drawing no shape uses is not saved", usedArt({ ...d, objects: [objects[0]] })["my-box"] === undefined && usedArt({ ...d, objects: [] }) === undefined);
  check("a file with a broken drawing opens", parseDesign(JSON.stringify({ v: 1, objects: [], art: { x: { id: "my-x", lines: "no" }, y: 4 } })).art === undefined);
  check("without the drawing: sewn as the usual one, no error", run("generate", { design: engineDesign({ ...d, art: undefined }) }).result.flat.length > 300);
  const plain = newDesign({ objects: [makeObject({ rings: disc })] });
  check("a design without own drawings goes to the engine as before", engineDesign(plain).objects[0].fill === plain.objects[0].fill);
  const orn = makeAround({ ...newDesign(), art: { [box.id]: box } }, "ornament", [], { art: box.id, size: 20, places: "m", distance: 3, face: "same", solid: true }, "#112233");
  check("as an ornament: filled in, 20 mm wide", orn && orn.objects[0].fill.type === "auto" && Math.abs(Math.max(...orn.objects[0].rings[0].map((p) => p[0])) - 10) < 0.2 && artIn(orn.objects).has(box.id));
}

console.log("sewn"); {
  const lines = (type, art, more = {}) => run("generate", { design: engineDesign({ ...newDesign({ objects: [makeObject({ rings: disc, fill: { type, params: { [type]: { art: art.id, ...more } } } })] }), art: { [art.id]: art } }) }).result;
  for (const art of [TILE, BOX].map(wholeArt)) for (const type of ["patterned", "linework", "motif"]) {
    const g = lines(type, art), st = []; for (let i = 0; i < g.flat.length; i += 3) st.push([g.flat[i], g.flat[i + 1], g.flat[i + 2]]);
    check(`${art.label} as ${type}: sewn, no heap of holes`, st.length > 80 && checkStitches(st.flat()).piledCount <= 4, `${st.length} stitches, ${checkStitches(st.flat()).piledCount} heaps`);
  }
  const s = run("swatches", { list: [{ box: [0, 0, 20, 14], objects: [{ id: "s", rings: [[[1, 1], [19, 1], [19, 13], [1, 13]]], fill: { type: "patterned", color: "#225588", params: { patterned: { art: TILE } } } }] }], pxPerMm: 6 }).result[0];
  check("a small picture of it", s.width === 124 && s.height === 88 && s.data.length === 124 * 88 * 4 && s.stitches > 100, `${s.width} x ${s.height}`);
}

console.log("pressed into a fill"); {
  const near = (a, b, e = 1e-6) => Math.abs(a - b) < e, where = (o) => carveLines(carveIn(o.fill.carve[0], o.transform)).flat(2);
  const sheet = makeObject({ rings: [[[-20, -15], [20, -15], [20, 15], [-20, 15]]], fill: { type: "tatami", color: "#123456", angle: 0 } });
  for (const [name, tr] of [["moved", { x: 9, y: -4 }], ["turned and bigger", { sx: 2, sy: 2, rot: 30 }], ["mirrored across", { sx: -1.5, sy: 1.5, rot: 20 }], ["mirrored down", { sx: 1, sy: -1, rot: -40, x: 3 }], ["both ways", { sx: -1, sy: -1, rot: 10 }]]) {
    const full = { x: 0, y: 0, sx: 1, sy: 1, rot: 0, ...tr }, put = { art: "bird", x: 7, y: -3, size: 12, turn: 25 }, own = carveIn(put, full, true), back = carveIn(own, full);
    check(`${name}: comes back where it was put`, near(back.x, 7) && near(back.y, -3) && near(back.size, 12) && near((((back.turn - 25) % 360) + 360) % 360 % 360, 0, 1e-6) && !back.flip, JSON.stringify(back));
    const o = { ...sheet, transform: full, fill: { ...sheet.fill, carve: [own] } }, sewnAt = withCarving(o).fill.carve.lines.flat(2), want = carveLines(put).flat(2);
    check(`${name}: its lines lie where the stamp was shown`, sewnAt.length === want.length && sewnAt.every((v, i) => near(v, want[i], 1e-6)));
  }
  const two = makeObject({ rings: [[[-30, -10], [-5, -10], [-5, 10], [-30, 10]], [[5, -10], [30, -10], [30, 10], [5, 10]]], fill: { type: "auto", color: "#123456", carve: [{ art: "heart", x: -17, y: 0, size: 10, turn: 0 }] } });
  const was = where(two), parts = breakApart(two);
  check("a shape split in two: the drawing stays on the cloth", parts.length === 2 && where(parts[0]).every((v, i) => near(v, was[i], 1e-6)));
  const off = recentre({ ...two, rings: two.rings.slice(0, 1) });
  check("a new middle: it stays too", where(off).every((v, i) => near(v, was[i], 1e-6)));
  const d = newDesign({ objects: [{ ...sheet, fill: { ...sheet.fill, carve: [{ art: "square", x: 0, y: 0, size: 16, turn: 0 }] } }] }), e = engineDesign(d).objects[0];
  check("the engine gets lines, and a plain field round them", e.fill.type === "patterned" && e.fill.carve.plain === true && e.fill.carve.lines.length >= 1);
  const flat = run("generate", { design: engineDesign(d) }).result.flat, holes = []; for (let i = 0; i < flat.length; i += 3) if (flat[i + 2] === 0) holes.push([flat[i] / 10, flat[i + 1] / 10]);
  const side = 16 * 0.42, on = holes.filter(([x, y]) => Math.abs(Math.abs(x) - side) < 0.12 && Math.abs(y) < side - 0.5).length, beside = holes.filter(([x, y]) => Math.abs(Math.abs(x) - side - 0.6) < 0.12 && Math.abs(y) < side - 0.5).length;
  check("the needle goes down along the drawing, and not beside it", on > 50 && beside < on * 0.15, `${on} on it, ${beside} beside it`);
  check("only fills made of rows take one", canCarve(sheet) && !canCarve({ ...sheet, open: true }) && !canCarve({ ...sheet, fill: { type: "satin" } }));
  check("another fill keeps it but is sewn without", withCarving({ ...d.objects[0], fill: { ...d.objects[0].fill, type: "satin" } }).fill.carve === undefined);
  check("a file with nonsense in it", cleanCarve([{ art: "heart", x: "a" }, null, { art: "nothing", x: 1, y: 1, size: 4 }, { art: "heart", x: 1, y: 1, size: 4 }]).length === 1 && cleanCarve("x") === undefined && parseDesign(serializeDesign(d)).objects[0].fill.carve.length === 1);
}

console.log("ours"); {
  for (const set of ["patterns", "motifs"]) {
    const ids = ART[set].map((a) => a.id), names = ART[set].map((a) => a.label);
    check(`${set}: every one has a name of its own`, new Set(ids).size === ids.length && new Set(names).size === names.length, names.filter((x, i) => names.indexOf(x) !== i).join());
    check(`${set}: each in one group`, ART_GROUPS[set].flatMap((g) => g.items).length === ids.length && ART_GROUPS[set].every((g) => g.items.length >= 6));
  }
  check("at least 100 patterns and 150 motifs", ART.patterns.length >= 100 && ART.motifs.length >= 150, `${ART.patterns.length}, ${ART.motifs.length}`);
  for (const a of ART.patterns) check(`${a.label}: rows can show it`, Number.isFinite(bestRows(a)) && a.lines.flat(2).every(Number.isFinite) && a.w >= 1 && a.h >= 1);
  const long = (l) => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0);
  for (const m of ART.motifs) {
    const all = m.lines.reduce((s, l) => s + long(l), 0), xs = m.pts.map((p) => p[0]), ys = m.pts.map((p) => p[1]);
    check(`${m.label}: one line, not much gone over twice`, m.pts.length > 2 && long(m.pts) > all * 0.78 && long(m.pts) < all * 2.05, (long(m.pts) / all).toFixed(2));
    check(`${m.label}: about 1 wide, round the middle`, Math.min(...xs) > -0.62 && Math.max(...xs) < 0.62 && Math.min(...ys) > -0.6 && Math.max(...ys) < 0.6 && Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > 0.75);
    if (m.in) check(`${m.label}: begins left and ends right at the same height`, Math.abs(m.pts[0][0] + 0.5) < 0.09 && Math.abs(m.pts[m.pts.length - 1][0] - 0.5) < 0.09 && Math.abs(m.pts[0][1] - m.pts[m.pts.length - 1][1]) < 0.03);
  }
}
console.log(failed ? `${failed} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(failed ? 1 : 0);
