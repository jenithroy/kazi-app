/**
 * Checks for the way the page and the engine's workers talk (engineClient.js, engine.worker.js, progress.js): progress, giving up a job that has been overtaken, work that can wait,
 * the quick look at a picture, and that a job done in steps gives exactly what it gives in one go. The real worker code runs here on Node's own thread, behind a small stand-in for `Worker`.
 *   node src/lib/digitizer/worker.selftest.mjs
 */
import { generate, generateSteps } from "../embroidery/stitch/engine.js";
import { createMemory } from "../embroidery/stitch/memory.js";
import { lookAt, traceImage, traceSteps } from "../embroidery/trace/index.js";
import { contentBox, traceOptions } from "./convert.js";
import { createProgress } from "./progress.js";
import { engineDesign, makeObject, newDesign } from "./model.js";

let pass = 0, fail = 0;
const ok = (name, yes, more = "") => { if (yes) pass++; else { fail++; console.log(`FAIL ${name}${more === "" ? "" : `: ${more}`}`); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ── a stand-in for the browser's Worker: the worker's file, loaded afresh for each (one after the other, so that each knows which one it is) ── */
const log = []; // everything the page sent and got: [direction, message without its payload]
const owner = new Map(); // the id of a job -> the worker that has it
let made = 0, loading = Promise.resolve(), loaded = null;
// (Node hands on the messages of a channel in one go, without a look at anything else in between; a browser takes them one at a time)
globalThis.MessageChannel = class { constructor() { this.port1 = {}; this.port2 = { postMessage: (data) => setImmediate(() => this.port1.onmessage({ data })) }; } };
globalThis.self = { addEventListener: (_, hear) => loaded.start(hear), postMessage: (data) => owner.get(data.id).tell(structuredClone(data)) };
class Worker {
  constructor(url) {
    const n = ++made;
    this.inbox = [];
    loading = loading.then(() => { loaded = this; return import(`${url.href}?copy=${n}`); });
  }
  start(hear) { this.hear = hear; for (const m of this.inbox.splice(0)) this.give(m); }
  give(m) { setImmediate(() => { if (!this.dead) this.hear({ data: m }); }); }
  tell(m) { setImmediate(() => { if (this.dead) return; log.push(["from", { id: m.id, at: m.at, dropped: m.dropped, error: m.error, done: "result" in m }]); this.onmessage({ data: m }); }); }
  postMessage(data, transfer = []) {
    log.push(["to", data.drop != null ? { drop: data.drop } : { id: data.id, type: data.type }]);
    if (data.id) owner.set(data.id, this);
    const m = structuredClone(data, { transfer });
    if (this.hear) this.give(m); else this.inbox.push(m);
  }
  terminate() { this.dead = true; }
}

/* ── steps ── */
const ring = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const shape = (i, x, y, type = "tatami") => ({ ...makeObject({ name: `s${i}`, kind: "shape", rings: [ring(x, y, 14, 11)], fill: { type, color: i % 2 ? "#aa3322" : "#224466" } }), id: `s${i}` });
/** Big discs side by side with fine stitching: some milliseconds each. */
const heavy = (n, density = 100) => { const d = design(0); return { ...d, settings: { ...d.settings, density }, objects: Array.from({ length: n }, (_, i) => ({ ...makeObject({ name: `h${i}`, kind: "shape", rings: [Array.from({ length: 240 }, (_, k) => { const a = (k / 240) * 2 * Math.PI, r = 17 + 2 * Math.sin(9 * a); return [r * Math.cos(a) - 180 + 40 * (i % 10), r * Math.sin(a) - 120 + 40 * Math.floor(i / 10)]; })], fill: { type: "tatami", spacing: 0.3, color: i % 2 ? "#aa3322" : "#224466" } }), id: `h${i}` })) }; };
const design = (n, more = {}) => ({ ...newDesign({ hoop: { w: 200, h: 200 }, objects: Array.from({ length: n }, (_, i) => shape(i, -90 + 16 * (i % 11), -80 + 13 * Math.floor(i / 11))) }), ...more });
{
  const d = engineDesign(design(12)), once = generate(d), steps = generateSteps(d), told = [];
  let r = steps.next();
  while (!r.done) { told.push(r.value); r = steps.next(); }
  ok("stitches in steps are the stitches in one go", same(r.value.pattern.stitches, once.pattern.stitches));
  ok("it says how far it is after every shape", told.length >= 12, told.length);
  ok("what it says goes from 0 to 1 and never back", told.every((v, i) => v >= 0 && v <= 1 && (!i || v >= told[i - 1])), told.map((v) => v.toFixed(2)).join(" "));

  // given up half way, then done again: what was sewn is still known, and the answer is the same
  const memory = createMemory(), half = generateSteps(d, {}, memory);
  for (let i = 0; i < 8; i++) half.next();
  half.return();
  const again = generate(d, {}, memory);
  ok("given up half way and done again: the same stitches", same(again.pattern.stitches, once.pattern.stitches));
  ok("  and what was sewn before is not sewn again", memory.counts.found >= 5, JSON.stringify(memory.counts));
}

/* ── a picture ── */
/** A picture of w x h: a blue disc and a red bar on white. */
const picture = (w, h, disc = [0.4, 0.5, 0.25], bar = [0.7, 0.3, 0.12, 0.45]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, u = x / w, v = y / h, blue = Math.hypot((u - disc[0]) * w, (v - disc[1]) * h) < disc[2] * h, red = u >= bar[0] && u < bar[0] + bar[2] && v >= bar[1] && v < bar[1] + bar[3];
    data.set(blue ? [20, 60, 160, 255] : red ? [200, 30, 40, 255] : [255, 255, 255, 255], i);
  }
  return { width: w, height: h, data };
};
{
  const img = picture(900, 600), options = traceOptions({}, 0.1), full = traceImage(img, options), look = lookAt(img, options);
  const box = (t) => Object.values(contentBox(t, { originX: 0, originY: 0, mmPerPx: 0.1, fabric: "#ffffff" }));
  ok("the quick look finds the same kind of picture", look.stats.kind === full.stats.kind, `${look.stats.kind} ${full.stats.kind}`);
  ok("  the same colours", look.palette.filter((p) => !p.background).length === full.palette.filter((p) => !p.background).length);
  ok("  and the same place for what is stitched, to 0.4 mm", box(look).every((v, i) => Math.abs(v - box(full)[i]) < 0.4), `${box(look).map((v) => v.toFixed(2))} and ${box(full).map((v) => v.toFixed(2))}`);
  const steps = traceSteps(img, options), told = []; let r = steps.next();
  while (!r.done) { told.push(r.value); r = steps.next(); }
  ok("a picture read in steps is the picture read in one go", same(r.value.shapes, full.shapes) && same(r.value.palette, full.palette));
  ok("  and it says how far it is", told.length > 8 && told.every((v, i) => v >= 0 && v <= 1 && (!i || v >= told[i - 1])), told.map((v) => v.toFixed(2)).join(" "));
}

/* ── the store of what is going on ── */
{
  let t = 0; const p = createProgress(() => t), seen = []; const stop = p.subscribe(() => seen.push(p.get().map((j) => `${j.what}:${j.at}`).join(",")));
  p.set(1, "trace"); t = 50; p.set(1, "trace", 0.5); p.set(1, "trace", 0.5); p.set(2, "generate"); p.end(1); p.end(1); p.end(2);
  ok("the store tells every change once", same(seen, ["trace:null", "trace:0.5", "trace:0.5,generate:null", "generate:null", ""]), JSON.stringify(seen));
  p.set(3, "trace"); t = 90; p.set(3, "trace", 0.2); ok("  and keeps when a job began", p.get()[0].since === 50, p.get()[0].since); stop(); p.end(3); ok("  and forgets who has left", seen.length === 7, seen.length);
}

/* ── the page and the worker ── */
globalThis.Worker = Worker;
const { createEngine } = await import("./engineClient.js");
{
  const e = createEngine(), stale = (p) => p.then(() => "answered", (err) => (err.stale ? "stale" : err.message));
  const alone = generate(engineDesign(design(3)));
  const flat = (p) => p.pattern.stitches.flat();
  const small = await e.generate(engineDesign(design(3)), {});
  ok("stitches made in the worker are the stitches made here", same([...small.flat], flat(alone)));

  // started early
  const w = createEngine(), before = made; w.warm(); w.warm();
  ok("warm starts both workers, once", made === before + 2, made - before);
  await w.generate(engineDesign(design(1)), {}); await w.quantize(picture(60, 40), { maxColors: 4 }); ok("  and the jobs go to those", made === before + 2, made - before); w.dispose();

  // a long job is overtaken: the worker lets it go and does the newer one
  const big = heavy(60); log.length = 0;
  const first = stale(e.generate(engineDesign(big), {})); await wait(60);
  const second = e.generate(engineDesign(design(4)), {}), third = e.generate(engineDesign(design(5)), {}), old = stale(second);
  const res = await third;
  ok("the newest of three jobs is answered", same([...res.flat], flat(generate(engineDesign(design(5))))));
  ok("  the ones before it are not", (await first) === "stale" && (await old) === "stale");
  ok("  the first was given up half way", log.some(([w, m]) => w === "from" && m.dropped), JSON.stringify(log.filter(([, m]) => m.at == null)));
  ok("  and the one in between never went to the worker", log.filter(([w, m]) => w === "to" && m.type === "generate").length === 2);

  // progress
  const at = []; const stop = e.progress.subscribe(() => { const j = e.progress.get().find((x) => x.what === "generate"); if (j && j.at != null) at.push(j.at); });
  await e.generate(engineDesign(heavy(240, 93)), {}); stop();
  ok("a long job says how far it is", at.length >= 2 && at.every((v, i) => !i || v >= at[i - 1]), at.map((v) => v.toFixed(2)).join(" "));
  ok("  and nothing is going on when it is done", e.progress.get().length === 0);

  // work that can wait
  const order = [];
  const quiet = e.whenQuiet().then(() => order.push("quiet")), busy = e.generate(engineDesign(heavy(30, 88)), {}).then(() => order.push("stitches"));
  await Promise.all([quiet, busy]); ok("work that can wait begins after the stitches", same(order, ["stitches", "quiet"]), order.join());

  // the parts of a design for a smaller hoop wait for the design's own stitches
  const parts = e.parts(engineDesign({ ...design(0), objects: heavy(40, 80).objects }), { w: 150, h: 150 }).then((r) => { order.push("parts"); return r; }); await wait(20);
  await e.generate(engineDesign({ ...design(6), settings: { density: 91 } }), {}).then(() => order.push("stitches again")); const r = await parts;
  ok("a job that can wait lets a newer, urgent one go first", same(order.slice(2), ["stitches again", "parts"]) && r.places.length > 1, order.join());

  // a picture nobody wants any more
  const img = () => picture(1500, 1000), reading = stale(e.trace(img(), traceOptions({}, 0.06), "picture", "t1")); await wait(120); e.giveUp("picture");
  ok("a picture that is given up is not answered", (await reading) === "stale");
  const seen = await e.look(img(), traceOptions({}, 0.06), "picture"), read = await e.trace(img(), traceOptions({}, 0.06), "picture", "t2");
  ok("  and the next one is", seen.stats.kind === "logo" && read.shapes.length === 2, `${seen.stats.kind} ${read.shapes.length}`);
  ok("  with its answer kept in the worker", !(await e.areas("t2")).gone && (await e.areas("t1")).gone);

  // an error reaches the page, and the worker goes on
  const wrong = await stale(e.generate(engineDesign(newDesign({ objects: [shape(0, 0, 0)].map((o) => ({ ...o, rings: [ring(-900, -900, 1800, 1800)], fill: { ...o.fill, spacing: 0.1 } })) })), {}));
  ok("a design that is far too big is turned down", /million stitches/.test(wrong), wrong);
  ok("  and the worker still works", (await e.generate(engineDesign(design(2)), {})).flat.length > 100);
  e.dispose();
}
{
  // a worker that says nothing is given up on, one that says how far it is is not (these two only talk, so that a busy computer changes nothing)
  const real = globalThis.Worker;
  globalThis.Worker = class { postMessage({ id }) { let n = 0; const tell = () => { n++; if (n > 8) this.onmessage({ data: { id, result: "done" } }); else { this.onmessage({ data: { id, at: n / 9 } }); setTimeout(tell, 30); } }; setTimeout(tell, 30); } terminate() {} };
  const e = createEngine({ limitMs: 80 }), at = performance.now(), long = await e.generate(engineDesign(design(2)), {}).then((r) => r, (err) => err.message);
  ok("a long job that says how far it is may take longer than the limit", long === "done" && performance.now() - at > 160, `${long} after ${Math.round(performance.now() - at)} ms`);
  e.dispose();
  globalThis.Worker = class { postMessage() {} terminate() {} };
  const s = createEngine({ limitMs: 80 }), msg = await s.generate(engineDesign(design(2)), {}).then(() => "answered", (err) => err.message);
  ok("a worker that says nothing is stopped", /took too long/.test(msg), msg); s.dispose(); globalThis.Worker = real;
}
console.log(`${fail ? "FAILED" : "all"} ${pass} checks passed${fail ? `, ${fail} failed` : ""}`);
process.exit(fail ? 1 : 0);
