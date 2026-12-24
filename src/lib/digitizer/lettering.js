/**
 * The shape of a text: words along an arc, round a circle, on a wave or a drawn line, or squeezed into a form (an arch, a flag, a pennant). Letters come in as outlines in
 * millimetres (text.js draws and traces them once) and go out placed, so a slider can bend them without drawing them again. Pure sums, no page.
 *
 * What a text keeps on its object besides the words and the font (all optional): width (% of the font's own), slant (degrees), wordGap (mm), shape (an id of TEXT_SHAPES) and
 * shapes[id] (that shape's own settings), line (the drawn line of "line", in the object's own frame), order (the letters sewn as they are read, "back" or from the "middle"),
 * letters[n] (what a person changed by hand on the n-th letter: see `changed`), weight (how thick thread letters are, % of their height).
 */
import { intersectRings, unionShapes } from "../embroidery/geometry/clip.js";
import { bboxOf, cumulativeLength, islandsOf, simplifyPolyline, simplifyRing } from "../embroidery/geometry/poly.js";

/** The orders a text can be sewn in, for the panel. */
export const LETTER_ORDER = [
  { value: "", label: "Shortest way" },
  { value: "read", label: "Left to right" },
  { value: "back", label: "Right to left" },
  { value: "middle", label: "From the middle" },
];

/** The outlines of a text on straight lines, put in the order they are read: line by line, and from left to right in each. (The letters of any other text are laid in that order.) */
export function readingRings(rings, text) {
  const gap = (text.size / 0.72) * (text.lineHeight || 1.15), list = islandsOf(rings).map((is) => { const b = bboxOf([is.outer]); return { is, x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 }; });
  // The middles of the letters of all lines lie one line gap apart, but for a comma here and a hyphen there: the place most of them agree on is where the lines are.
  const c = list.reduce((s, l) => s + Math.cos((2 * Math.PI * l.y) / gap), 0), n = list.reduce((s, l) => s + Math.sin((2 * Math.PI * l.y) / gap), 0), at = (Math.atan2(n, c) / (2 * Math.PI)) * gap;
  for (const l of list) l.line = Math.round((l.y - at) / gap);
  return list.sort((a, b) => a.line - b.line || a.x - b.x).flatMap(({ is }) => [is.outer, ...is.holes]);
}

/** Letters (each: rings, and their box) put next to each other so that each fills its share of a round or pointed form whose half height at x is `edge(x)`, from -`side` to `side` (heights of the whole). */
function fillForm(list, cap, side, gap, edge, open) {
  const w = (2 * side - gap * (list.length - 1)) / list.length;
  return list.map(({ rings, box: [x0, y0, x1, y1] }, i) => rings.map((r) => (open ? simplifyPolyline : simplifyRing)(finer(r, Math.max(0.2, (y1 - y0) * 0.03), open).map(([x, y]) => {
    const u = -side + i * (w + gap) + ((x - x0) / (x1 - x0 || 1)) * w;
    return [u * cap, (((y - y0) / (y1 - y0 || 1)) * 2 - 1) * edge(u) * cap];
  }), 0.012)));
}
/** A letter scaled to `h` mm high, its left side at x and its middle at y. */
const scaled = ({ rings, box: [x0, y0, x1, y1] }, h, x, y) => { const k = h / (y1 - y0 || 1); return { w: (x1 - x0) * k, rings: rings.map((r) => r.map(([px, py]) => [x + (px - x0) * k, y + (py - (y0 + y1) / 2) * k])) }; };

const num = (key, label, value, min, max, step, digits, unit, hint) => ({ key, label, kind: "number", value, min, max, step, digits, unit, hint });
const flag = (key, label, value = false) => ({ key, label, kind: "toggle", value });
const pick = (key, label, ...options) => ({ key, label, kind: "choice", value: options[0][0], options: options.map(([value, text, title]) => ({ value, label: text, title })) });
const BEND = flag("bendLetters", "Bend the letters too");
const amount = (value = 45) => num("amount", "How much", value, 0, 100, 1, 0, "%");

/**
 * A "path" says where the letters stand: at(x, dy, s, info) gives the place and the turn (radians) of the spot x mm from the middle of a line whose baseline is dy mm below the first
 * one. A monogram "sets" each letter by itself: set(letters, cap, s) gives them back in their places. A "form" moves every point: form(u, v, a) with u from -1 (left) to 1, v from 0 (top) to 1 (bottom) and a from 0 to 1 gives [u, v] again.
 */
export const TEXT_SHAPES = [
  { id: "straight", label: "Straight", params: [] },
  {
    id: "arc", label: "Arc", params: [num("bend", "Bend", 90, -340, 340, 1, 0, "°"), BEND],
    at(x, dy, s, { width, cap }) {
      const f = (s.bend * Math.PI) / 180;
      if (Math.abs(f) < 0.02 || !width) return { p: [x, dy], a: 0 };
      // (bent downwards the tops come together: there the letters are spaced at half their height, not at their feet)
      const r = width / Math.abs(f), up = f > 0, R = Math.max(1, up ? r - dy : r + dy), t = x / (up ? R : Math.max(1, R - cap / 2));
      return up ? { p: [R * Math.sin(t), r - R * Math.cos(t)], a: t } : { p: [R * Math.sin(t), R * Math.cos(t) - r], a: -t };
    },
  },
  {
    id: "circle", label: "Circle", fixed: true, params: [num("diameter", "Diameter", 60, 5, 600, 1, 0, "mm"), pick("side", "Words", ["top", "Over the top", "A second line goes under the bottom"], ["bottom", "Under the bottom"]), flag("spread", "Spread all round"), BEND],
    /** The first line stands on the circle, the second hangs under it between the same two circles, as on a badge. */
    at(x, dy, s, { cap, line, lineGap }) {
      const under = (s.side === "bottom") !== (line % 2 === 1), ring = Math.floor(line / 2) * lineGap, R0 = s.diameter / 2;
      if (!under) { const R = Math.max(1, R0 - ring), t = x / R; return { p: [R * Math.sin(t), -R * Math.cos(t)], a: t, r: R }; }
      const R = Math.max(1, R0 + cap - ring), r = Math.max(1, R - cap / 2), t = x / r;
      return { p: [R * Math.sin(t), R * Math.cos(t)], a: -t, r };
    },
  },
  {
    id: "wave", label: "Wave", params: [num("height", "Height", 6, -40, 40, 0.5, 1, "mm"), num("waves", "Waves", 1, 0.5, 5, 0.5, 1, ""), BEND],
    at(x, dy, s, { width }) {
      const k = (2 * Math.PI * s.waves) / Math.max(1, width), v = k * x, slope = s.height * 0.5 * k * Math.cos(v);
      return { p: [x, dy + s.height * 0.5 * Math.sin(v)], a: Math.atan(slope) };
    },
  },
  { id: "down", label: "Downwards", params: [num("step", "Letter step", 118, 60, 250, 1, 0, "%")] },
  {
    id: "line", label: "Along a line", fixed: true, params: [num("lift", "Above the line", 0, -40, 40, 0.5, 1, "mm"), BEND],
    at(x, dy, s, { line: _l, walk, start }) {
      const q = walk(start + x), a = Math.atan2(q.d[1], q.d[0]), y = dy - s.lift;
      return { p: [q.p[0] - q.d[1] * y, q.p[1] + q.d[0] * y], a };
    },
  },
  { id: "arch", label: "Arch", params: [amount()], form: (u, v, a) => [u, 1 - (1 - v) * (1 + a * 1.4 * (1 - u * u))] },
  { id: "bridge", label: "Bridge", params: [amount()], form: (u, v, a) => [u, v * (1 - a * 0.75 * (1 - u * u))] },
  { id: "hang", label: "Bowl", params: [amount()], form: (u, v, a) => [u, v * (1 + a * 1.4 * (1 - u * u))] },
  { id: "bulge", label: "Bulge", params: [amount()], form: (u, v, a) => [u, 0.5 + (v - 0.5) * (1 + a * 1.4 * (1 - u * u))] },
  { id: "pinch", label: "Pinch", params: [amount()], form: (u, v, a) => [u, 0.5 + (v - 0.5) * (1 - a * 0.75 * (1 - u * u))] },
  { id: "pennant", label: "Pennant", params: [amount(60), flag("left", "Small end on the left")], form: (u, v, a, s) => [u, 0.5 + (v - 0.5) * (1 - a * 0.8 * ((s.left ? 1 - u : 1 + u) / 2))] },
  { id: "rise", label: "Rising", params: [amount(60), flag("left", "Small end on the left", true)], form: (u, v, a, s) => [u, 1 - (1 - v) * (1 - a * 0.75 * ((s.left ? 1 - u : 1 + u) / 2))] },
  { id: "tilt", label: "Leaning back", params: [amount(), flag("down", "Towards you")], form: (u, v, a, s) => [u * (1 - a * 0.65 * (s.down ? v : 1 - v)), v] },
  { id: "flag", label: "Flag", params: [amount(), num("waves", "Waves", 1, 0.5, 4, 0.5, 1, "")], form: (u, v, a, s) => [u, v - a * 0.6 * Math.sin(Math.PI * (u + 1) * s.waves)] },
  { id: "slope", label: "Slope", params: [num("amount", "How much", 30, -100, 100, 1, 0, "%")], form: (u, v, a, s, w) => [u, v - a * u * 0.5 * w] },
  { id: "seal", label: "Monogram, round", params: [num("gap", "Between the letters", 3, 0, 15, 0.5, 1, "%")], set: (list, cap, s, open) => fillForm(list, cap, 0.48, s.gap / 100, (x) => Math.sqrt(Math.max(0, 0.25 - x * x)), open) },
  { id: "gem", label: "Monogram, diamond", params: [num("gap", "Between the letters", 3, 0, 15, 0.5, 1, "%")], set: (list, cap, s, open) => fillForm(list, cap, 0.5, s.gap / 100, (x) => 0.5 - 0.8 * Math.abs(x), open) },
  {
    id: "middle", label: "Monogram, big middle", params: [num("small", "Small letters", 62, 25, 100, 1, 0, "%"), num("gap", "Between the letters", 8, -20, 60, 1, 0, "%"), pick("stand", "Small letters", ["centre", "In the middle"], ["foot", "On the line"], ["head", "At the top"])],
    set(list, cap, s) {
      const big = list.length === 2 ? 1 : (list.length - 1) >> 1;
      let x = 0;
      return list.map((l, i) => { const h = i === big ? cap : (cap * s.small) / 100, y = s.stand === "foot" ? (cap - h) / 2 : s.stand === "head" ? (h - cap) / 2 : 0, p = scaled(l, h, x, y); x += p.w + (cap * s.gap) / 100; return p.rings; });
    },
  },
  {
    id: "stack", label: "Monogram, stacked", params: [num("gap", "Between the letters", 8, 0, 40, 1, 0, "%")],
    set(list, cap, s) {
      const gap = (cap * s.gap) / 100, first = scaled(list[0], cap, 0, 0), n = list.length - 1, h = (cap - gap * (n - 1)) / Math.max(1, n);
      return [first.rings, ...list.slice(1).map((l, i) => scaled(l, h, first.w + gap, -cap / 2 + h / 2 + i * (h + gap)).rings)];
    },
  },
];
export const textShape = (id) => TEXT_SHAPES.find((s) => s.id === id) || TEXT_SHAPES[0];
/** The letters of a monogram: at most so many are set. */
const INITIALS = 5;

/** The settings of a text's shape, each in its range. */
export function shapeSettings(text) {
  const shape = textShape(text.shape), own = (text.shapes && text.shapes[shape.id]) || {}, out = {};
  for (const p of shape.params) {
    const v = own[p.key];
    out[p.key] = p.kind === "number" ? (Number.isFinite(v) ? Math.min(p.max, Math.max(p.min, v)) : p.value) : p.kind === "toggle" ? (typeof v === "boolean" ? v : p.value) : p.options.some((o) => o.value === v) ? v : p.value;
  }
  return out;
}

const share = (v, d, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Letters that are not a font of the computer: thread letters (lines, threadLetters.js) and alphabets of a person's own (myLetters.js). */
export const ownGlyphs = (font) => /^(thread|mine):/.test(String(font));
/** Thread letters are open lines, all others outlines. */
export const openLetters = (t) => String(t.font).startsWith("thread:");
/** Has a person moved, turned or sized single letters? */
export const changedLetters = (t) => !!t.letters && Object.keys(t.letters).length > 0;

/** Has a text nothing of all this? Then it is drawn and traced in one go, as it always was. */
export const plainText = (t) => !ownGlyphs(t.font) && !changedLetters(t) && (!t.shape || t.shape === "straight") && share(t.width, 100, 30, 300) === 100 && !share(t.slant, 0, -45, 45) && !share(t.wordGap, 0, -20, 100);

/** Letters that join (handwriting, Arabic, the Indian scripts) are bent along the line as one piece: turned one by one they would come apart. */
export const joinsLetters = (t) => !textShape(t.shape).set && (t.font === "script" || /[\u0600-\u07ff\u08a0-\u08ff\u0900-\u0dff\u0f00-\u0fff\u1000-\u109f]/.test(t.value || ""));

/** A line to walk along: at s mm from its start the point and the way it goes; straight on beyond its ends. */
export function walkLine(line) {
  const pts = line.filter((p, i) => !i || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 1e-6), cum = cumulativeLength(pts), L = cum[cum.length - 1] || 0;
  const spot = (s) => {
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
    return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t];
  };
  const way = (s) => { const e = Math.min(1.5, L / 4), a = spot(Math.max(0, Math.min(L - 1e-6, s - e))), b = spot(Math.min(L, Math.max(1e-6, s + e))), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const at = (s) => { const c = Math.max(0, Math.min(L, s)), p = spot(c), d = way(c); return { p: [p[0] + d[0] * (s - c), p[1] + d[1] * (s - c)], d }; };
  return { length: L, at };
}

/** A line's letters, each with the marks that belong to it (a Devanagari syllable stays in one piece). */
export function graphemes(line) {
  if (typeof Intl !== "undefined" && Intl.Segmenter) return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(line)].map((x) => x.segment);
  return [...line];
}
/** The letters of a text that are sewn, in reading order: what the numbers in text.letters count. (Of letters that join, a whole line is one piece.) */
export const seenLetters = (t) => String(t.value || "").split("\n").flatMap((line) => (joinsLetters(t) ? (line.trim() ? [line] : []) : graphemes(line).filter((ch) => ch.trim())));
/** The changes of single letters after the words or the font were changed: those of the letters that are still there, counted from both ends. */
export function keepLetters(was, now) {
  if (!changedLetters(was)) return undefined;
  if (joinsLetters(was) !== joinsLetters(now)) return undefined;
  const a = seenLetters(was), b = seenLetters(now), out = {};
  let p = 0, s = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  for (const [key, v] of Object.entries(was.letters)) { const n = Number(key); if (n < p) out[n] = v; else if (n >= a.length - s) out[n + b.length - a.length] = v; }
  return Object.keys(out).length ? out : undefined;
}
/** One letter as a person wants it: `size` (%) on its foot, `turn` (degrees) round its middle, then moved by dx and dy (mm). */
export function changed(rings, { dx = 0, dy = 0, turn = 0, size = 100 } = {}) {
  const [x0, y0, x1, y1] = bboxOf(rings), k = Math.min(10, Math.max(0.1, size / 100)), cx = (x0 + x1) / 2, cy = y1 - ((y1 - y0) / 2) * k, f = (turn * Math.PI) / 180, c = Math.cos(f), s = Math.sin(f);
  return rings.map((r) => r.map(([x, y]) => { const u = (x - cx) * k, v = y1 + (y - y1) * k - cy; return [cx + u * c - v * s + dx, cy + u * s + v * c + dy]; }));
}

/** A ring with a point at least every `step` mm, so that it can be bent. */
function finer(ring, step, open = false) {
  const out = open ? [ring[0]] : [];
  if (open) { for (let i = 1; i < ring.length; i++) { const a = ring[i - 1], b = ring[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); } return out; }
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/** Letters that lie on each other made one piece of cloth (as they are, they would leave a hole where they cross). The others stay as they are, in order. */
function joinTouching(letters) {
  const boxes = letters.map((l) => bboxOf(l)), group = letters.map((_, i) => i), root = (i) => (group[i] === i ? i : (group[i] = root(group[i])));
  for (let i = 0; i < letters.length; i++) for (let k = i + 1; k < letters.length; k++) {
    const a = boxes[i], b = boxes[k];
    if (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3] && root(i) !== root(k) && intersectRings(letters[i], letters[k]).length) group[root(k)] = root(i);
  }
  const out = [];
  letters.forEach((l, i) => {
    if (root(i) !== i) return;
    const mine = letters.filter((_, k) => root(k) === i);
    out.push(mine.length > 1 ? unionShapes(mine).map((r) => simplifyRing(r, 0.004)) : l);
  });
  return out;
}

/**
 * @param {{ parts: { x: number, adv: number, rings: number[][][], space?: boolean }[], width: number }[]} lines  the letters of every line, each from its own start on the baseline
 *   (y down, so a letter stands above 0), `x` where it starts in its line and `adv` how far the next one is
 * @param {object} text  the text's settings: size (height of a capital), lineHeight, align and what is listed at the top
 * @returns {{ rings: number[][][], fixed: boolean }}  `fixed`: the shape has its own middle (a circle, a drawn line), so it must not be centred on its box
 */
export function layText(lines, text) {
  const open = openLetters(text), { letters, fixed, bend } = place(lines, text), whole = (rings) => rings.filter((r) => r.length >= (open ? 2 : 3)), one = (list) => (open ? list : joinTouching(list)).flat();
  if (!changedLetters(text)) { const rings = one(letters.map((l) => l.rings)); return { rings: whole(bend && rings.length ? rings.map(bend(rings)) : rings), fixed }; }
  // (the letters that were not touched stay where they are, so the whole is not centred again)
  return { rings: whole(one(settled(letters, text, fixed, bend).map((l) => l.rings))), fixed: true };
}

/** The letters of a text one by one, in the frame of its object: [{ n, rings, home }], `home` as they are without what was changed by hand. */
export function layLetters(lines, text) {
  const { letters, fixed, bend } = place(lines, text);
  return settled(letters, text, fixed, bend);
}
function settled(letters, text, fixed, bend) {
  const all = letters.flatMap((l) => l.rings);
  if (!all.length) return [];
  const on = bend ? bend(all) : null, bent = letters.map((l) => ({ n: l.n, rings: on ? l.rings.map(on) : l.rings })), b = bboxOf(bent.flatMap((l) => l.rings)), cx = fixed ? 0 : (b[0] + b[2]) / 2, cy = fixed ? 0 : (b[1] + b[3]) / 2;
  return bent.map(({ n, rings }) => { const home = rings.map((r) => r.map(([x, y]) => [x - cx, y - cy])), c = text.letters && text.letters[n]; return { n, home, rings: c ? changed(home, c) : home }; });
}

/** Where every letter stands: { letters: [{ n, rings }], fixed, bend } (`bend`: given all rings, what moves a ring into the form of the words; null for shapes that are not a form). */
function place(lines, text) {
  const open = openLetters(text), smooth = open ? simplifyPolyline : simplifyRing;
  let count = 0;
  const shape = textShape(text.shape), s = shapeSettings(text), cap = text.size, em = cap / 0.72, gap = share(text.spacing, 0, -20, 100), words = share(text.wordGap, 0, -20, 100), wide = share(text.width, 100, 30, 300) / 100;
  const lean = Math.tan((share(text.slant, 0, -45, 45) * Math.PI) / 180), lineGap = em * share(text.lineHeight, 1.15, 0.5, 4);
  // How far along its line each letter stands, with the gaps and the width asked for.
  const rows = lines.map(({ parts }) => {
    let x = 0;
    const list = parts.map((p) => { const adv = p.adv * wide + (p.space ? words : 0), at = x; x += adv + gap; return { ...p, at, adv, n: p.space ? -1 : count++ }; });
    return { list, width: Math.max(0, x - (parts.length ? gap : 0)) };
  });
  if (shape.set) {
    const list = rows.flatMap((r) => r.list).filter((p) => p.rings.length).slice(0, INITIALS).map((p) => { const rings = p.rings.map((r) => r.map(([x, y]) => [x * wide - y * lean, y])); return { n: p.n, rings, box: bboxOf(rings) }; });
    return { letters: list.length ? shape.set(list, cap, s, open).map((rings, i) => ({ n: list[i].n, rings })) : [], fixed: false, bend: null };
  }
  const drawn = shape.id === "line" && Array.isArray(text.line) && text.line.length > 1 ? walkLine(text.line) : null;
  if (shape.id === "circle" && s.spread) {
    for (const [i, r] of rows.entries()) {
      const round = 2 * Math.PI * shape.at(0, 0, s, { cap, line: i, lineGap }).r, n = r.list.length;
      const more = n > 1 ? (round - r.width - gap) / n : 0;
      if (more > 0) { r.list.forEach((p, k) => { p.at += more * k; }); r.width += more * (n - 1); }
    }
  }
  const width = Math.max(0.1, ...rows.map((r) => r.width)), letters = [];
  const own = (p) => p.rings.map((r) => r.map(([x, y]) => [x * wide - y * lean, y]));
  rows.forEach(({ list, width: w }, i) => {
    const left = text.align === "left" ? -width / 2 : text.align === "right" ? width / 2 - w : -w / 2, dy = i * lineGap;
    if (shape.id === "down") {
      const step = (s.step / 100) * cap, x0 = (i - (rows.length - 1) / 2) * em * share(text.lineHeight, 1.15, 0.5, 4);
      list.forEach((p, k) => { if (p.rings.length) letters.push({ n: p.n, rings: own(p).map((r) => r.map(([x, y]) => [x0 + x - p.adv / 2, y + k * (step + gap)])) }); });
      return;
    }
    const at = shape.at && !(shape.id === "line" && !drawn) ? shape.at.bind(shape) : (x, d) => ({ p: [x, d], a: 0 });
    const info = { width, cap, line: i, lineGap, walk: drawn && drawn.at, start: drawn ? (text.align === "left" ? width / 2 : text.align === "right" ? drawn.length - width / 2 : drawn.length / 2) : 0 };
    for (const p of list) {
      if (!p.rings.length) continue;
      const bent = shape.at && (s.bendLetters || p.joined);
      if (bent) {
        letters.push({ n: p.n, rings: own(p).map((r) => smooth(finer(r, 0.5, open).map(([x, y]) => { const q = at(left + p.at + x, dy, s, info), c = Math.cos(q.a), n = Math.sin(q.a); return [q.p[0] - n * y, q.p[1] + c * y]; }), 0.012)) });
        continue;
      }
      const q = at(left + p.at + p.adv / 2, dy, s, info), c = Math.cos(q.a), n = Math.sin(q.a), h = p.adv / 2;
      letters.push({ n: p.n, rings: own(p).map((r) => r.map(([x, y]) => [q.p[0] + c * (x - h) - n * y, q.p[1] + n * (x - h) + c * y])) });
    }
  });
  const bend = shape.form && ((rings) => {
    const [x0, y0, x1, y1] = bboxOf(rings), W = x1 - x0 || 1, H = y1 - y0 || 1, a = (s.amount ?? 0) / 100;
    return (r) => smooth(finer(r, 0.5, open).map(([x, y]) => { const [u, v] = shape.form(((x - x0) / W) * 2 - 1, (y - y0) / H, a, s, W / H); return [x0 + ((u + 1) / 2) * W, y0 + v * H]; }), 0.012);
  });
  return { letters: letters.filter((l) => l.rings.length), fixed: !!shape.fixed && !(shape.id === "line" && !drawn), bend: bend || null };
}
