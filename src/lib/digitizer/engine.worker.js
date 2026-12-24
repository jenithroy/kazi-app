/**
 * The Digitizer's Web Worker: see engineCore.js.
 * In: a job { id, type, payload, later } (`later`: only when there is nothing else to do), or { drop: id } (nobody waits for that job any more).
 * Out: { id, at } now and then (how far the job is, 0 to 1), and once { id, result }, { id, error } or { id, dropped: true }.
 *
 * It does one job at a time, in steps. Every few hundredths of a second it stops for a moment to see what has come in, so on a slow computer too a job that has been
 * overtaken is given up at once, and small pictures for a gallery wait while stitches are made.
 */
import { steps } from "./engineCore.js";

/** How long it works before it looks up, and how long it is quiet about how far it is (milliseconds). */
const BREATH_MS = 40, TELL_MS = 120;

const jobs = []; // what has come in and is not finished, the oldest first
let working = false;

// A message to itself comes back after the ones that are waiting: a pause without the few milliseconds a timer adds.
const gate = new MessageChannel();
let through = null;
gate.port1.onmessage = () => through();
const breathe = () => new Promise((resolve) => { through = resolve; gate.port2.postMessage(0); });

self.addEventListener("message", ({ data }) => {
  if (data.drop == null) jobs.push({ ...data, steps: null, told: performance.now() });
  else { const job = jobs.find((j) => j.id === data.drop); if (job) job.dropped = true; }
  if (!working) work();
});

/** Work on one job until it is done (true), dropped (true), or has to wait for a more urgent one (false). */
async function workOn(job) {
  if (!job.steps) job.steps = steps(job.type, job.payload);
  for (;;) {
    const start = performance.now();
    let r;
    do r = job.steps.next(); while (!r.done && performance.now() - start < BREATH_MS);
    if (r.done) { self.postMessage({ id: job.id, result: r.value.result }, r.value.transfer || []); return true; }
    if (performance.now() - job.told >= TELL_MS) { job.told = performance.now(); self.postMessage({ id: job.id, at: r.value }); }
    await breathe();
    if (job.dropped) return true;
    if (job.later && jobs.some((j) => !j.later)) return false;
  }
}

async function work() {
  working = true;
  while (jobs.length) {
    const job = jobs.find((j) => j.dropped) || jobs.find((j) => !j.later) || jobs[0];
    let over = true;
    try {
      if (!job.dropped) over = await workOn(job);
      if (job.dropped) self.postMessage({ id: job.id, dropped: true });
    } catch (err) {
      self.postMessage({ id: job.id, error: String((err && err.message) || err) });
    }
    if (over) jobs.splice(jobs.indexOf(job), 1);
    await breathe();
  }
  working = false;
}
