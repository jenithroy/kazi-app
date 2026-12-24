/**
 * The page's door to the engine. Jobs go to a Web Worker and come back as promises; a job that has been overtaken (a newer one
 * of the same `key` was sent) is thrown away, so the screen never shows an old answer after a new one. For a `key` only one
 * job is ever with the worker: a newer one tells the worker to give the old one up, and only the newest waits, so dragging a slider
 * that starts a job at every step costs one job in flight plus the last one, not one for every step.
 * The worker says now and then how far a long job is (`progress`). When it has said nothing for two minutes it is given up on: the worker
 * is stopped (it may be stuck) and a fresh one starts with the next job, so the page never waits for ever, and a slow computer gets all
 * the time it needs. The other worker, and the jobs it has, are left alone.
 * Where there is no Worker (the tests, very old browsers) the same functions run on the page's own thread.
 * There are two Workers: one makes stitches (`generate`), the other does everything else.
 *
 * Reading a picture: `trace` with a `keep` token leaves the tracer's answer in the worker (the page gets a summary of it), and
 * `shapes` makes the design's objects from that answer for the colours chosen (see engineCore.js). `release` lets answers go.
 * The outlines of a design go to the worker, and the shapes come back, as typed arrays (packRings.js): they are handed over, not copied.
 */
import { packObjects, unpackObjectsAsync } from "./packRings.js";
import { createProgress } from "./progress.js";

const JOB_LIMIT_MS = 120000;
/** How long there must have been nothing to do before work that can wait begins (milliseconds). */
const QUIET_MS = 500;

export function createEngine({ limitMs = JOB_LIMIT_MS } = {}) {
  let worker = null; // reads pictures: it keeps the tracer's answers and makes the shapes from them
  let stitchWorker = null; // makes the stitches, so that a long stitch job never makes a colour switch wait behind it
  let seq = 0;
  const pending = new Map(); // id -> { type, resolve, reject, key, side, later } for the jobs the workers have
  const latest = new Map(); // key -> the id of the newest job sent with it
  const lanes = new Map(); // key -> { busy, next, side } : the id of the job of this key that a worker has (0: none), and the one job waiting behind it
  const watch = { read: 0, stitch: 0 }; // the clock that runs while a worker has something to do and says nothing
  const progress = createProgress();
  let inline = null;

  // Work that can wait (small pictures in a panel) begins when the engine has been at rest for a moment.
  let resting = [], rest = 0;
  const atRest = () => {
    clearTimeout(rest);
    if (resting.length && ![...pending.values()].some((p) => !p.later)) rest = setTimeout(() => { const list = resting; resting = []; for (const go of list) go(); }, QUIET_MS);
  };

  const runsInline = () => typeof Worker === "undefined" || globalThis.__DIGITIZER_INLINE__ === true;
  const stale = () => Object.assign(new Error("A newer job replaced this one."), { stale: true });

  /** Which of the two workers does this kind of job go to? */
  const sideOf = (type) => (type === "generate" || type === "parts" ? "stitch" : "read");

  /** Stop one worker ("read" or "stitch") and fail everything that was waiting for it; the other goes on. The next job for it starts a fresh one. */
  function failSide(side, err) {
    clearTimeout(watch[side]);
    if (side === "stitch") { if (stitchWorker) { stitchWorker.terminate(); stitchWorker = null; } }
    else if (worker) { worker.terminate(); worker = null; }
    for (const [id, p] of pending) {
      if (p.side !== side) continue;
      settled(id);
      p.reject(err);
    }
    for (const [key, lane] of lanes) {
      if (lane.side !== side) continue;
      if (lane.next) lane.next.reject(err);
      lanes.delete(key);
    }
  }
  const failAll = (err) => { failSide("read", err); failSide("stitch", err); };

  /** A worker was given something, or was heard: its two minutes begin again (or stop, when it has nothing left to do). */
  function heard(side) {
    clearTimeout(watch[side]);
    if ([...pending.values()].some((p) => p.side === side)) watch[side] = setTimeout(() => failSide(side, new Error("That took too long and was stopped. Try a smaller picture, or fewer, larger and less dense shapes.")), limitMs);
  }

  /** A job is no longer with a worker. */
  function settled(id) {
    const p = pending.get(id);
    pending.delete(id);
    progress.end(id);
    atRest();
    return p;
  }

  /** Give the worker a job (the lane of its key, if it has one, is busy until the answer is back). */
  function post(job) {
    const side = sideOf(job.type);
    pending.set(job.id, { type: job.type, resolve: job.resolve, reject: job.reject, key: job.key, side, later: job.later });
    if (!job.later) progress.set(job.id, job.type);
    atRest();
    try {
      ensure(job.type).postMessage({ id: job.id, type: job.type, payload: job.payload, later: job.later }, job.transfer);
      heard(side);
    } catch (err) {
      settled(job.id);
      heard(side);
      release(job.key);
      job.reject(err);
    }
  }

  /** Nobody waits for the job of this key any more: the one behind it goes, and the worker gives up the one it has. */
  function giveUp(key) {
    const lane = lanes.get(key);
    if (!lane || !lane.busy) return;
    if (lane.next) { lane.next.reject(stale()); lane.next = null; }
    latest.set(key, 0);
    const mine = lane.side === "stitch" ? stitchWorker : worker;
    if (mine) mine.postMessage({ drop: lane.busy });
  }

  /** The worker is done with a job of this key: start the one waiting behind it. */
  function release(key) {
    const lane = key && lanes.get(key);
    if (!lane) return;
    const next = lane.next;
    lane.next = null;
    lane.busy = next ? next.id : 0;
    if (next) post(next);
  }

  function ensure(type) {
    const stitches = sideOf(type) === "stitch";
    if (stitches ? stitchWorker : worker) return stitches ? stitchWorker : worker;
    const mine = new Worker(new URL("./engine.worker.js", import.meta.url), { type: "module" });
    if (stitches) stitchWorker = mine; else worker = mine;
    mine.onmessage = ({ data }) => {
      const p = pending.get(data.id);
      if (!p) return;
      if (data.at != null) { if (!p.later) progress.set(data.id, p.type, data.at); heard(p.side); return; }
      settled(data.id);
      heard(p.side);
      if (data.dropped) p.reject(stale());
      else if (data.error) p.reject(new Error(data.error));
      else p.resolve(data.result);
      release(p.key);
    };
    mine.onerror = (ev) => {
      // A crash in a worker fails what was waiting for THAT worker (the other goes on); the next job for it starts a fresh one.
      if ((stitches ? stitchWorker : worker) === mine) failSide(stitches ? "stitch" : "read", new Error(ev.message || "The stitch engine stopped."));
    };
    return mine;
  }

  /** Let the worker forget tracer answers kept for the page (best effort: it forgets the oldest on its own). */
  function forget(tokens) {
    if (tokens.length) call("release", { tokens }).catch(() => {});
  }

  /**
   * Run a job. With `key`, an older job of that key still on its way is ignored (its promise rejects with { stale: true }).
   * With `pack`, the outlines of the `payload.design` go to a Worker as typed arrays (on the page's own thread the design is used as it is).
   * With `later`, the worker does it only when it has nothing else to do.
   */
  function call(type, payload, { transfer = [], key, pack = false, later = false } = {}) {
    const id = ++seq;
    if (key) latest.set(key, id);
    const overtaken = () => {
      if (!key || latest.get(key) === id) return false;
      if (payload && payload.keep != null) forget([payload.keep]); // an answer nobody will use must not stay in the worker
      return true;
    };
    const settle = (value) => (overtaken() ? Promise.reject(stale()) : Promise.resolve(value));

    if (runsInline()) {
      inline = inline || import("./engineCore.js");
      return inline.then((core) => settle(core.run(type, payload).result));
    }
    if (type === "release" && !worker) return Promise.resolve(true); // no worker yet: nothing is kept
    let sent = payload, handed = transfer;
    if (pack) {
      const packed = packObjects(payload.design.objects);
      sent = { design: { ...payload.design, objects: [] }, packed, options: payload.options };
      handed = [packed.ringCounts.buffer, packed.ringLens.buffer, packed.coords.buffer];
    }
    return new Promise((resolve, reject) => {
      const job = {
        id, type, payload: sent, transfer: handed, key, later,
        resolve: (v) => (overtaken() ? reject(stale()) : resolve(v)),
        reject,
      };
      if (!key) { post(job); return; }
      let lane = lanes.get(key);
      if (!lane) { lane = { busy: 0, next: null, side: sideOf(type) }; lanes.set(key, lane); }
      if (!lane.busy) { lane.busy = id; post(job); return; }
      giveUp(key);
      latest.set(key, id);
      lane.next = job;
    });
  }

  return {
    /** What the engine is busy with and how far it is (progress.js). The page may put its own long jobs in it. */
    progress,
    /** Start both workers now, so that the first picture does not wait until their code is loaded. */
    warm() { if (!runsInline()) { ensure("trace"); ensure("generate"); } },
    /** Resolves when the engine has had nothing to do for a moment: for work that can wait. */
    whenQuiet: () => new Promise((resolve) => { resting.push(resolve); atRest(); }),
    /** The answer to the job with this key is not wanted any more (it rejects with { stale: true }). */
    giveUp,
    generate: (design, options) => call("generate", { design, options }, { key: "generate", pack: true }),
    /** The stitches of some shapes on their own: it does not take the place of the design's own stitches. */
    alone: (design) => call("generate", { design, options: {} }, { key: "alone", pack: true }),
    /** The design in parts for a hoop that is smaller than it: { hoop, cut, crosses, places } (hoopings.js). */
    parts: (design, hoop) => call("parts", { design, options: { hoop } }, { key: "parts", pack: true, later: true }),
    /** A quick look at a picture before it is read: { palette, shapes: [{ color, bbox }], stats: { kind } } (see lookAt in ../embroidery/trace/index.js). */
    look: (image, options, key = "trace") => call("look", { image, options }, { transfer: [image.data.buffer], key }),
    /**
     * `key` names what the trace is for (the picture, or one text object), so tracing one does not throw away another's answer.
     * `keep` (a token the caller makes up) leaves the answer in the worker for `shapes` and returns a summary of it without the outlines.
     */
    trace: (image, options, key = "trace", keep) => call("trace", { image, options, keep }, { transfer: [image.data.buffer], key }),
    /**
     * The design's objects made from a kept tracer answer: { objects, palette, rank, details } (rank: [colour, place] pairs; details: how many fine lines and
     * dots went in, or null), or { gone: true } when the worker no longer has the answer.
     * job: { token, skip, include, snap, fabric, originX, originY, mmPerPx, before, fresh, maxColors, detailThick } (see convert.js objectsFromTrace).
     */
    shapes: async (job) => {
      const out = await call("shapes", job, { key: "shapes" });
      if (out.gone) return out;
      return { objects: await unpackObjectsAsync(out.packed), palette: out.palette, rank: out.rank, details: out.details || null };
    },
    /** The areas of a picture that was read: { list, near } for `new Areas` (areas.js), or { gone: true } when the worker no longer has the answer. */
    areas: async (token) => {
      const out = await call("areas", { token });
      return out.gone ? out : { list: await unpackObjectsAsync(out.packed), near: out.near };
    },
    /** The line along the middle of a shape: { lines, width } (mm). */
    middle: (rings) => call("middle", { rings }),
    release: (tokens) => forget(tokens),
    quantize: (image, options) => call("quantize", { image, options }, { transfer: [image.data.buffer], key: "quantize" }),
    /** The threads that suit a photograph, dark to light: ["#rrggbb"]. `snap` as in convert.js threadPicker. `use` names what they are for: a newer job for the same use replaces an older one. */
    photoColours: (photo, n, snap, use = "looks") => call("photoColours", { photo, n, snap }, { key: `photoColours:${use}` }),
    /** A photograph sewn small in every style: [{ id, width, height, data }]. */
    photoLooks: (photo, options) => call("photoLooks", { photo, options }, { key: "photoLooks", later: true }),
    /** Small sewn pictures of every stitch, for the gallery: [{ kind, id, width, height, data }]. */
    samples: (options) => call("samples", options || {}),
    /** Shapes sewn small, to look at: { list: [{ objects, box }], pxPerMm } gives [{ width, height, data, stitches }]. A newer call takes the place of one still waiting. */
    swatches: (options) => call("swatches", options, { key: "swatches" }),
    dispose() { failAll(Object.assign(new Error("closed"), { stale: true })); resting = []; clearTimeout(rest); },
  };
}
