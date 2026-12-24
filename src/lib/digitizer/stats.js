/**
 * The numbers a person wants about a finished stitch design: how many stitches, which colours in what order, how big, how
 * long it will take. Read straight from the flat stitch array the engine returns ([x, y, cmd] triples, 0.1 mm units).
 */
import { CMD } from "../embroidery/pattern.js";

/** A rough sewing speed of one head, stitches a minute, and the time a colour change and a trim take, in minutes. */
export const MACHINE = { spm: 700, colorChange: 0.5, trim: 0.06, jump: 0.015, stop: 1.5 }; // (stop: a person lays or trims cloth)

/**
 * @param {Int32Array} flat  the stitches
 * @param {object} o  standIn (the colours are not the file's own), stops (what a person does at each stop: the engine's list)
 * @returns {object} the numbers; `blocks` has one entry for each thread as it is loaded, `steps` one for each time the machine is started: { thread, stitches, stop (what is done before it, or null) }
 */
export function summarize(flat, threads, { standIn = false, stops = [] } = {}) {
  const n = flat.length / 3;
  const blocks = [];
  let cur = { index: 0, stitches: 0, jumps: 0, trims: 0, lengthMm: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let px = null, py = null;
  let stitches = 0, jumps = 0, trims = 0, changes = 0, halts = 0;
  const steps = [];
  let before = stops.length && !stops[0].at ? stops[0] : null, since = 0;
  const step = () => { if (since) { steps.push({ thread: threads[blocks.length] || null, stitches: since, stop: before }); before = null; since = 0; } };
  for (let i = 0; i < n; i++) {
    const x = flat[i * 3], y = flat[i * 3 + 1], c = flat[i * 3 + 2];
    if (c === CMD.STITCH) {
      stitches++; cur.stitches++; since++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (px !== null) cur.lengthMm += Math.hypot(x - px, y - py) / 10;
      px = x; py = y;
    } else if (c === CMD.JUMP) { jumps++; cur.jumps++; px = null; }
    else if (c === CMD.TRIM) { trims++; cur.trims++; }
    else if (c === CMD.STOP) { halts++; step(); before = stops.find((s) => s.at === i) || { at: i, jobs: [] }; px = null; }
    else if (c === CMD.COLOR_CHANGE) {
      step();
      blocks.push(cur);
      changes++;
      cur = { index: blocks.length, stitches: 0, jumps: 0, trims: 0, lengthMm: 0 };
      px = null;
    }
  }
  step();
  if (cur.stitches || !blocks.length) blocks.push(cur);
  const has = stitches > 0;
  const minutes = has ? stitches / MACHINE.spm + changes * MACHINE.colorChange + trims * MACHINE.trim + jumps * MACHINE.jump + halts * MACHINE.stop : 0;
  const needles = new Set(blocks.map((b, i) => (threads[i] ? `${threads[i].r},${threads[i].g},${threads[i].b}` : `#${i}`))).size;
  return {
    stitches,
    colours: standIn ? blocks.length : needles, // different colours (needles); blocks.length counts every change of thread, and a colour sewn again later is a block again
    jumps,
    trims,
    colorChanges: changes,
    stops: halts,
    steps,
    widthMm: has ? (maxX - minX) / 10 : 0,
    heightMm: has ? (maxY - minY) / 10 : 0,
    bounds: has ? [minX / 10, minY / 10, maxX / 10, maxY / 10] : null,
    threadMetres: blocks.reduce((s, b) => s + b.lengthMm, 0) / 1000,
    minutes,
    blocks: blocks.map((b, i) => ({ ...b, thread: threads[i] || null })),
  };
}

export function formatMinutes(m) {
  if (!m) return "–";
  if (m < 1) return "under a minute";
  const h = Math.floor(m / 60), r = Math.round(m % 60);
  return h ? `${h} h ${r} min` : `${Math.round(m)} min`;
}
