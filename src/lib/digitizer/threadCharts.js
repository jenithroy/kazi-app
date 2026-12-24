/**
 * Thread charts of a person's own: the list that comes with the thread they buy, read from a text or a spreadsheet file. The page has only its own plain chart (../embroidery/thread/chart.js): the
 * charts of the makers are theirs, so whoever has one brings it.
 */
import { hexToRgb, rgbToHex, THREADS, threadName, toLab } from "../embroidery/thread/chart.js";
import { keptId, keptList } from "./kept.js";

const HEX = /^#?[0-9a-f]{6}$/i, MOST = 1500;
const byte = (v) => /^\d{1,3}$/.test(v) && Number(v) <= 255;

/**
 * The threads in a text, one on each line: a number, a name and the colour, in any order, with tabs, semicolons or commas between them. The colour is "#c8102e", or red, green and blue from 0 to 255
 * side by side. Lines without a colour (a heading) are passed over.
 */
export function readChart(text) {
  const out = [], seen = new Set();
  for (const line of String(text || "").replace(/^\ufeff/, "").split(/\r?\n/)) {
    if (out.length >= MOST || !line.trim()) continue;
    const cells = (line.includes("\t") ? line.split("\t") : line.includes(";") ? line.split(";") : line.includes(",") ? line.split(",") : line.trim().split(/\s+/)).map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim());
    let hex = null, used = [];
    // (a number of six digits can be the thread's own: a colour with a # comes first, then one with a letter in it, then the last that could be one)
    const marked = cells.findIndex((c) => /^#[0-9a-f]{6}$/i.test(c)), lettered = cells.findIndex((c) => HEX.test(c) && /[a-f]/i.test(c) && /\d/.test(c)), at = marked >= 0 ? marked : lettered;
    if (at >= 0) { hex = cells[at]; used = [at]; } else {
      for (let i = cells.length - 3; i >= 0; i--) if (byte(cells[i]) && byte(cells[i + 1]) && byte(cells[i + 2])) { hex = rgbToHex(+cells[i], +cells[i + 1], +cells[i + 2]); used = [i, i + 1, i + 2]; break; }
      if (!hex) { const last = cells.findLastIndex((c, i) => i > 0 && HEX.test(c)); if (last > 0) { hex = cells[last]; used = [last]; } }
    }
    if (!hex) continue;
    hex = `#${hex.replace("#", "").toLowerCase()}`;
    const name = cells.filter((c, i) => c && !used.includes(i)).join(" ").replace(/\s+/g, " ").slice(0, 60) || hex, key = `${name}|${hex}`;
    if (!seen.has(key)) { seen.add(key); out.push({ name, hex }); }
  }
  return out;
}

const whole = (c) => {
  if (!c || typeof c !== "object" || typeof c.id !== "string" || !Array.isArray(c.threads)) return null;
  const threads = c.threads.filter((t) => t && typeof t.name === "string" && /^#[0-9a-f]{6}$/.test(t.hex)).slice(0, MOST).map((t) => ({ name: t.name.slice(0, 60), hex: t.hex }));
  return threads.length ? { id: c.id.slice(0, 40), label: String(c.label || "").trim().slice(0, 40) || "My chart", threads, ...(c.on ? { on: true } : {}) } : null;
};
const store = keptList("kazi.digitizer.charts", whole, 12);
export const allCharts = store.all, watchCharts = store.watch;
/** Keep a chart, and use it from now on. Returns whether the browser kept it. */
export const keepChart = (label, threads) => store.put([...store.all().map(({ on: _on, ...c }) => c), { id: keptId("chart"), label, threads, on: true }]);
export const forgetChart = (id) => store.put(store.all().filter((c) => c.id !== id));
/** The chart to pick from: the id of one of them, or null for the page's own. */
export const chooseChart = (id) => store.put(store.all().map(({ on: _on, ...c }) => (c.id === id ? { ...c, on: true } : c)));
export const chartNow = () => store.all().find((c) => c.on) || null;
/** The threads to pick from now. */
export const threadsNow = () => chartNow()?.threads || THREADS;

const labs = new WeakMap();
/** The thread of a list that is nearest to a colour: { name, hex, distance }. */
export function nearestOf(threads, hex) {
  let list = labs.get(threads);
  if (!list) { list = threads.map((t) => { const c = hexToRgb(t.hex); return toLab(c.r, c.g, c.b); }); labs.set(threads, list); }
  const c = hexToRgb(hex), [l, a, b] = toLab(c.r, c.g, c.b);
  let best = 0, bd = Infinity;
  list.forEach((q, i) => { const d = Math.hypot(q[0] - l, q[1] - a, q[2] - b); if (d < bd) { bd = d; best = i; } });
  return { ...threads[best], distance: bd };
}
/** What a colour is called: by the chart in use when there is one, with its number. */
export function nameOf(hex) {
  const chart = chartNow();
  if (!chart) return threadName(hex);
  const n = nearestOf(chart.threads, hex);
  return n.distance < 0.5 ? n.name : `${n.name} (close)`;
}
