/**
 * Our own alphabet for small words: every letter is drawn as the line a pen would make, not as an outline, so the thread can follow it. Sewn as narrow satin, or as a plain line when it is very
 * small (columns.js, linked.js). A capital is 10 high and stands on y = 10; small letters are drawn 6.6 high here and hang to 13, and are made a little bigger (`body`), so that a thread leaves
 * them open. Drawn for this page.
 */
import { readPath } from "./svgShapes.js";

export const THREAD = "thread:plain";
export const isThread = (font) => String(font).startsWith("thread:");

const BOWL = "C5.1 4.3 4.1 3.4 2.8 3.4C1.1 3.4 0 4.8 0 6.7C0 8.6 1.1 10 2.8 10C4.1 10 5.1 9.1 5.4 7.5", BOWL2 = "C.3 4.3 1.3 3.4 2.6 3.4C4.3 3.4 5.4 4.8 5.4 6.7C5.4 8.6 4.3 10 2.6 10C1.3 10 .3 9.1 0 7.5", ARCH = "M0 6.1C.3 4.3 1.3 3.4 2.6 3.4C4.2 3.4 5 4.4 5 6.1V10";
const RING = "M4.4 10C1.8 10 0 8 0 5C0 2 1.8 0 4.4 0C7 0 8.8 2 8.8 5C8.8 8 7 10 4.4 10Z";
const DRAWN = {
  A: "M0 10L3.8 0L7.6 10M1.254 6.7H6.346", B: "M0 4.8H3.5A2.4 2.4 0 0 0 3.5 0H0V10H3.7A2.6 2.6 0 0 0 3.7 4.8H3.5", C: "M7.8 2.2C7 .8 5.8 0 4.4 0C1.8 0 0 2 0 5C0 8 1.8 10 4.4 10C5.8 10 7 9.2 7.8 7.8", D: "M0 0V10H2.6C5.6 10 7.4 8 7.4 5C7.4 2 5.6 0 2.6 0Z",
  E: "M5.8 0H0V10H5.8M0 4.9H5", F: "M5.6 0H0V10M0 4.9H4.7", G: "M7.8 2.2C7 .8 5.8 0 4.4 0C1.8 0 0 2 0 5C0 8 1.8 10 4.4 10C6.8 10 8.3 8.4 8.3 5.4H5", H: "M0 0V10M7 0V10M0 4.9H7", I: "M0 0V10", J: "M4.6 0V7.2C4.6 9 3.7 10 2.3 10C1.2 10 .4 9.4 0 8.4",
  K: "M0 0V10M6.2 0L0 6.1M2.35 3.788L6.6 10", L: "M0 0V10H5.4", M: "M0 10V0L4.2 7.2L8.4 0V10", N: "M0 10V0L7 10V0", O: RING, P: "M0 10V0H3.4A2.75 2.75 0 0 1 3.4 5.5H0", Q: `${RING}M5.4 7L8.7 10.5`, R: "M0 10V0H3.4A2.75 2.75 0 0 1 3.4 5.5H0M3.2 5.5L6.4 10",
  S: "M5.8 1.9C5.3 .7 4.3 0 3 0C1.4 0 .3 1 .3 2.5C.3 5.6 6.1 4.2 6.1 7.4C6.1 9 4.8 10 3.1 10C1.6 10 .5 9.3 0 8", T: "M0 0H7.2M3.6 0V10", U: "M0 0V6.4C0 8.7 1.3 10 3.5 10C5.7 10 7 8.7 7 6.4V0", V: "M0 0L3.7 10L7.4 0", W: "M0 0L2.7 10L5.4 1.8L8.1 10L10.8 0", X: "M0 0L7 10M7 0L0 10", Y: "M0 0L3.5 5.3L7 0M3.5 5.3V10", Z: "M0 0H6.6L0 10H6.6",
  a: `M5.4 3.4V10M5.4 5.9${BOWL}`, b: `M0 0V10M0 5.9${BOWL2}`, c: "M4.9 4.9C4.5 3.9 3.8 3.4 2.8 3.4C1.1 3.4 0 4.8 0 6.7C0 8.6 1.1 10 2.8 10C3.8 10 4.5 9.5 4.9 8.5", d: `M5.4 0V10M5.4 5.9${BOWL}`, e: "M0 6.7H5.4C5.4 4.8 4.4 3.4 2.75 3.4C1.1 3.4 0 4.8 0 6.7C0 8.6 1.1 10 2.9 10C3.8 10 4.6 9.7 5.2 9.1",
  f: "M3.7 .3C3.4 .1 3 0 2.7 0C1.7 0 1.2 .7 1.2 1.9V10M0 3.4H3.3", g: `M5.4 3.4V10.6C5.4 12.2 4.4 13 2.8 13C1.7 13 .8 12.6 .3 11.9M5.4 5.9${BOWL}`, h: `M0 0V10${ARCH}`, i: "M0 3.8V10M0 -.9V-.5", j: "M1.7 3.8V11.1C1.7 12.4 1.1 13 0 13M1.7 -.9V-.5", k: "M0 0V10M4.8 3.4L0 7.6M1.85 5.981L5 10", l: "M0 0V8.4C0 9.5 .5 10 1.5 10",
  m: "M0 3.4V10M0 6.1C.3 4.3 1.1 3.4 2.2 3.4C3.5 3.4 4.2 4.4 4.2 6.1V10M4.2 6.1C4.5 4.3 5.3 3.4 6.4 3.4C7.7 3.4 8.4 4.4 8.4 6.1V10", n: `M0 3.4V10${ARCH}`, o: "M2.8 10C1.1 10 0 8.6 0 6.7C0 4.8 1.1 3.4 2.8 3.4C4.5 3.4 5.6 4.8 5.6 6.7C5.6 8.6 4.5 10 2.8 10Z", p: `M0 3.4V13M0 5.9${BOWL2}`, q: `M5.4 3.4V13M5.4 5.9${BOWL}`,
  r: "M0 3.4V10M0 6.1C.3 4.3 1.2 3.4 2.4 3.4C2.8 3.4 3.1 3.5 3.4 3.6", s: "M4.9 4.4C4.4 3.7 3.6 3.4 2.6 3.4C1.2 3.4 .2 4 .2 5C.2 7.1 5.2 6.1 5.2 8.3C5.2 9.4 4.1 10 2.6 10C1.4 10 .5 9.6 0 8.9", t: "M1.3 1.1V8.2C1.3 9.4 1.8 10 2.8 10C3.2 10 3.5 9.9 3.8 9.7M0 3.4H3.5", u: "M5 3.4V10M0 3.4V7.3C0 9 .8 10 2.4 10C3.7 10 4.7 9.1 5 7.3",
  v: "M0 3.4L2.6 10L5.2 3.4", w: "M0 3.4L2 10L4 4.6L6 10L8 3.4", x: "M0 3.4L4.8 10M4.8 3.4L0 10", y: "M5.2 3.4L2.1 11.3C1.7 12.4 1.1 13 0 13M0 3.4L2.688 9.8", z: "M0 3.4H4.6L0 10H4.6",
  0: "M3 10C1 10 0 8 0 5C0 2 1 0 3 0C5 0 6 2 6 5C6 8 5 10 3 10Z", 1: "M0 2.2L2.4 0V10", 2: "M.2 2.7C.4 1 1.5 0 3 0C4.7 0 5.8 1.1 5.8 2.7C5.8 5 0 7 0 10H5.9", 3: "M.3 1.8C.8 .6 1.7 0 2.9 0C4.5 0 5.5 .9 5.5 2.4C5.5 3.8 4.5 4.7 2.9 4.7H1.9M2.9 4.7C4.8 4.7 6 5.7 6 7.3C6 9 4.7 10 2.9 10C1.5 10 .5 9.3 0 8.1", 4: "M4.5 10V0L0 7H6.2",
  5: "M5.4 0H.9L.4 4.5C1 3.9 1.8 3.6 2.8 3.6C4.7 3.6 5.9 4.9 5.9 6.7C5.9 8.7 4.6 10 2.7 10C1.4 10 .5 9.4 0 8.3", 6: "M5.4 1.4C4.9 .5 4.2 0 3.2 0C1.1 0 0 2.2 0 5.9C0 8.6 1.1 10 3 10C4.8 10 5.9 8.7 5.9 6.9C5.9 5.1 4.8 3.9 3.1 3.9C1.5 3.9 .4 4.9 .01 6.4", 7: "M0 0H5.9L2 10",
  8: "M2.95 4.7C1.4 4.7 .4 3.8 .4 2.4C.4 .9 1.4 0 2.95 0C4.5 0 5.5 .9 5.5 2.4C5.5 3.8 4.5 4.7 2.95 4.7ZM2.95 4.7C1.2 4.7 0 5.8 0 7.3C0 9 1.2 10 2.95 10C4.7 10 5.9 9 5.9 7.3C5.9 5.8 4.7 4.7 2.95 4.7Z", 9: "M.5 8.6C1 9.5 1.7 10 2.7 10C4.8 10 5.9 7.8 5.9 4.1C5.9 1.4 4.8 0 2.9 0C1.1 0 0 1.3 0 3.1C0 4.9 1.1 6.1 2.8 6.1C4.4 6.1 5.5 5.1 5.89 3.6",
  ".": "M0 9.4V10", ",": "M.6 9.3L0 11.4", ":": "M0 4.4V5M0 9.4V10", ";": "M.6 4.4V5M.6 9.3L0 11.4", "!": "M0 0V6.8M0 9.4V10", "?": "M0 2.3C.3 .9 1.2 0 2.6 0C4.1 0 5.1 1 5.1 2.4C5.1 4.5 2.6 4.6 2.6 7M2.6 9.4V10", "¿": "M5.1 10.7C4.8 12.1 3.9 13 2.5 13C1 13 0 12 0 10.6C0 8.5 2.5 8.4 2.5 6M2.5 3.6V3", "¡": "M0 13V6.2M0 3.6V3",
  "'": "M0 0V2.4", "\"": "M0 0V2.4M2.2 0V2.4", "-": "M0 6H3.2", "_": "M0 11.6H6", "+": "M0 6H5.6M2.8 3.2V8.8", "=": "M0 4.5H5.6M0 7.5H5.6", "/": "M0 11L4.2 -.6", "\\": "M0 -.6L4.2 11", "(": "M2 -.6C.7 1.1 0 3 0 5.1C0 7.2 .7 9.1 2 10.8", ")": "M0 -.6C1.3 1.1 2 3 2 5.1C2 7.2 1.3 9.1 0 10.8", "[": "M2 -.5H0V10.7H2", "]": "M0 -.5H2V10.7H0",
  "&": "M7.2 10L1.5 3.7C.4 2.3 1.2 0 3.1 0C5 0 5.6 2.2 4.1 3.5L1.7 5.4C-.6 7.2 .2 10 2.9 10C5.1 10 6.3 8.3 6.6 6", "#": "M2.6 .4L1.4 9.6M6 .4L4.8 9.6M.4 3.3H7M0 6.7H6.6", "%": "M7.4 0L1.2 10M1.8 0C3 0 3.6 .9 3.6 2.2C3.6 3.5 3 4.4 1.8 4.4C.6 4.4 0 3.5 0 2.2C0 .9 .6 0 1.8 0ZM6.8 5.6C8 5.6 8.6 6.5 8.6 7.8C8.6 9.1 8 10 6.8 10C5.6 10 5 9.1 5 7.8C5 6.5 5.6 5.6 6.8 5.6Z",
  "*": "M2.4 0V5M.2 1.2L4.6 3.8M4.6 1.2L.2 3.8", "°": "M1.5 3C.6 3 0 2.4 0 1.5C0 .6 .6 0 1.5 0C2.4 0 3 .6 3 1.5C3 2.4 2.4 3 1.5 3Z", "@": "M6.3 3.2V6.4C6.3 7.6 6.9 8.2 7.7 8.2C8.9 8.2 9.6 7 9.6 5C9.6 2 7.8 0 4.9 0C1.9 0 0 2.1 0 5.2C0 8.3 1.9 10.4 4.9 10.4C6 10.4 7 10.1 7.8 9.6M6.3 5.7C6.3 7.1 5.5 8 4.4 8C3.3 8 2.6 7.1 2.6 5.7C2.6 4.3 3.3 3.4 4.4 3.4C5.5 3.4 6.3 4.3 6.3 5.7",
  "$": "M5.8 2.6C5.3 1.6 4.3 1 3 1C1.4 1 .3 1.8 .3 3.1C.3 5.6 6.1 4.5 6.1 7.1C6.1 8.4 4.8 9.2 3.1 9.2C1.6 9.2 .5 8.6 0 7.5M3.05 -.4V10.6", "€": "M7.4 1.9C6.6 .7 5.6 0 4.4 0C2.3 0 1.1 2 1.1 5C1.1 8 2.3 10 4.4 10C5.6 10 6.6 9.3 7.4 8.1M0 3.8H5.4M0 6.2H5", "£": "M5.8 2.2C5.4 .8 4.6 0 3.5 0C2.1 0 1.3 1 1.3 2.6C1.3 5 2.6 7.4 .3 10H6M0 5.2H4.4",
  "ß": "M0 10V2.6C0 .9 1 0 2.5 0C3.9 0 4.8 .8 4.8 2.1C4.8 3.6 3 3.7 3 4.9C3 6.3 5.6 6.3 5.6 8.2C5.6 9.3 4.7 10 3.5 10C2.9 10 2.4 9.8 2 9.5", "æ": "M4.6 6.7H9C9 4.8 8.2 3.4 6.8 3.4C5.4 3.4 4.6 4.8 4.6 6.7C4.6 8.6 5.4 10 6.9 10C7.8 10 8.5 9.6 8.9 8.7M4.6 6.7C4.6 4.6 3.8 3.4 2.5 3.4C1 3.4 0 4.8 0 6.7C0 8.6 1 10 2.5 10C3.8 10 4.6 8.8 4.6 6.7", "Æ": "M10 0H4.6L0 10M5.4 0V10H10M5.4 4.9H9.2M1.54 6.7H5.4",
  "ø": "M2.8 10C1.1 10 0 8.6 0 6.7C0 4.8 1.1 3.4 2.8 3.4C4.5 3.4 5.6 4.8 5.6 6.7C5.6 8.6 4.5 10 2.8 10ZM.2 10.4L5.4 3", "Ø": `${RING}M.8 10.6L8 -.6`, "œ": "M5.2 6.7H9.8C9.8 4.8 9 3.4 7.5 3.4C6 3.4 5.2 4.8 5.2 6.7C5.2 8.6 6 10 7.6 10C8.5 10 9.2 9.6 9.7 8.7M5.2 6.7C5.2 4.6 4.2 3.4 2.7 3.4C1 3.4 0 4.8 0 6.7C0 8.6 1 10 2.7 10C4.2 10 5.2 8.8 5.2 6.7", "đ": `M5.4 0V10M5.4 5.9${BOWL}M3.4 1.6H7`, "Đ": "M0 0V10H2.6C5.6 10 7.4 8 7.4 5C7.4 2 5.6 0 2.6 0ZM-1.4 4.9H2.8", "ł": "M.8 0V8.4C.8 9.5 1.3 10 2.3 10M0 5.4L2.4 4", "Ł": "M.8 0V10H6.2M0 6L3.4 4", "ı": "M0 3.4V10",
};
/** Small letters a little bigger than they are drawn above: 7.1 high and wider, with the parts that stand over them pushed together to match. */
const body = ([x, y]) => [x * 1.06, y >= 10 ? y : y >= 3.4 ? 10 - (10 - y) * (7.1 / 6.6) : (y * 2.9) / 3.4];
const SAME = { "’": "'", "‘": "'", "´": "'", "`": "'", "“": "\"", "”": "\"", "„": "\"", "–": "-", "—": "-", "−": "-", "·": ".", "…": "...", "×": "x" };
/** Marks over and under a letter, round x = 0; those above end at y = 0 and are lifted over the letter. */
const MARKS = { "\u0300": ["M-1 -2L.7 -.3"], "\u0301": ["M1 -2L-.7 -.3"], "\u0302": ["M-1.5 -.3L0 -2L1.5 -.3"], "\u030c": ["M-1.5 -2L0 -.3L1.5 -2"], "\u0303": ["M-1.8 -.5C-1.2 -1.7 -.6 -1.6 0 -1.1C.6 -.6 1.2 -.5 1.8 -1.7"], "\u0308": ["M-1.3 -1.2V-.6M1.3 -1.2V-.6"], "\u0307": ["M0 -1.2V-.6"], "\u0304": ["M-1.6 -.9H1.6"], "\u0306": ["M-1.5 -2C-1.2 -.9 -.7 -.4 0 -.4C.7 -.4 1.2 -.9 1.5 -2"], "\u030a": ["M0 -.2C-.7 -.2 -1.2 -.7 -1.2 -1.4C-1.2 -2.1 -.7 -2.6 0 -2.6C.7 -2.6 1.2 -2.1 1.2 -1.4C1.2 -.7 .7 -.2 0 -.2Z"], "\u030b": ["M-.2 -2L-1.3 -.3M1.6 -2L.5 -.3"], "\u0327": ["M0 10C1 10.6 1.4 11.2 1.2 12C1 12.8 .1 13 -.8 12.7", true], "\u0328": ["M.6 10C-.4 10.8 -.7 11.6 -.4 12.3C-.1 13 .8 13 1.6 12.6", true] };
/** How much closer than its box a letter may stand to its neighbour, on the left and on the right (round and leaning sides). */
const CLOSE = { A: [0.9, 0.9], C: [0.3, 0.2], D: [0, 0.3], F: [0, 0.8], G: [0.3, 0], J: [0.4, 0], K: [0, 0.4], L: [0, 0.9], O: [0.3, 0.3], P: [0, 0.6], Q: [0.3, 0.3], R: [0, 0.3], S: [0.2, 0.2], T: [0.9, 0.9], V: [0.9, 0.9], W: [0.7, 0.7], X: [0.4, 0.4], Y: [1, 1], Z: [0.1, 0.1], a: [0.2, 0], b: [0, 0.2], c: [0.2, 0.3], d: [0.2, 0], e: [0.2, 0.2], f: [0.3, 0.7], g: [0.2, 0], j: [0.6, 0], k: [0, 0.4], l: [0, 0.2], o: [0.2, 0.2], p: [0, 0.2], q: [0.2, 0], r: [0, 0.6], s: [0.2, 0.2], t: [0.3, 0.2], v: [0.6, 0.6], w: [0.5, 0.5], x: [0.4, 0.4], y: [0.6, 0.6], z: [0.1, 0.1], 0: [0.2, 0.2], 1: [0.3, 0], 4: [0.3, 0.2], 7: [0.1, 0.6], "-": [0.2, 0.2], ".": [0.2, 0.2], ",": [0.2, 0.2] };

const made = new Map();
/** One letter: its lines (on the baseline, 10 high, y down), its width, and how close it may stand; null for one the alphabet does not have. */
export function threadGlyph(ch) {
  if (made.has(ch)) return made.get(ch);
  const [base, ...marks] = [...(DRAWN[ch] ? ch : ch.normalize("NFD"))].map((c) => SAME[c] || c);
  let out = null;
  if (DRAWN[base] || (base.length > 1 && base === "...")) {
    const drawn = base === "..." ? "M0 9.4V10M2.6 9.4V10M5.2 9.4V10" : (base === "i" || base === "j") && marks.length ? DRAWN[base].replace(/M[\d.]+ -\.9V-\.5/, "") : DRAWN[base];
    const small = /^[a-zßæøœđłı]$/.test(base), lines = readPath(drawn, 0.02).map((l) => (l.closed ? [...l.pts, l.pts[0]] : l.pts)).map((l) => (small ? l.map(body) : l)), xs = lines.flat().map((p) => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs), top = Math.min(...lines.flat().map((p) => p[1])), mid = base === "j" ? 1.8 : (x0 + x1) / 2;
    let high = top - 2.3;
    for (const m of marks) { const mark = MARKS[m]; if (!mark) continue; for (const l of readPath(mark[0], 0.02)) lines.push((l.closed ? [...l.pts, l.pts[0]] : l.pts).map(([x, y]) => [x + mid, mark[1] ? y : y + high])); if (!mark[1]) high -= 2.6; }
    out = { lines: lines.map((l) => l.map(([x, y]) => [x - x0, y - 10])), w: x1 - x0, close: CLOSE[base] || [0, 0] };
  }
  made.set(ch, out);
  return out;
}

/** How thick the strokes are for letters so many mm high: a share of the height, and never less than a needle can make. */
export const threadWidth = (size, weight = 15) => Math.round(Math.max(0.7, Math.min(7, (size * weight) / 100)) * 100) / 100;
/** Below this height (mm) the letters are plain lines: satin that narrow only makes knots. */
export const THREAD_LINE = 3.8;
/** The line stitch a text in thread letters is sewn in. */
export const threadStitch = (size, weight) => (size < THREAD_LINE ? { type: "linked", params: { linked: { len: Math.max(1.2, Math.min(2, size * 0.45)), thread: size < 3 ? "twice" : "bold" } } } : { type: "column", width: threadWidth(size, weight), params: { column: { width: threadWidth(size, weight), density: 0.38, square: true } } });

/** A text as lines of letters, as layText (lettering.js) takes them: in mm, each from its own start on the baseline. Letters stand apart so that the thread between them can be cut. */
export function threadLines(text, letters) {
  const k = text.size / 10, thick = text.size < THREAD_LINE ? 0.45 : threadWidth(text.size, text.weight), clear = 0.5 + text.size * 0.18, missing = new Set();
  const lines = String(text.value || "").split("\n").map((line) => {
    let prev = null;
    const parts = [];
    for (const ch of letters(line)) {
      if (!ch.trim()) { parts.push({ space: true, adv: Math.max(1.4, 3.6 * k), rings: [] }); prev = null; continue; }
      const g = threadGlyph(ch);
      if (!g) { missing.add(ch); continue; }
      if (prev) prev.adv -= Math.min(g.close[0] * k, clear * 0.5);
      prev = { adv: g.w * k + thick + clear - Math.min(g.close[1] * k, clear * 0.5), rings: g.lines.map((l) => l.map(([x, y]) => [x * k + (thick + clear) / 2, y * k])) };
      parts.push(prev);
    }
    return { parts };
  });
  return { lines, missing: [...missing] };
}
export const THREAD_CHARS = Object.keys(DRAWN);
