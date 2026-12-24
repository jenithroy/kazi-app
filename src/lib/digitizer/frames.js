/**
 * Frames round a design and small ornaments beside it. All of them are our own drawings, made by arithmetic, so that they fit any size.
 */
import { bboxOf, pointInRing } from "../embroidery/geometry/poly.js";
import { offsetRings } from "../embroidery/geometry/clip.js";
import { settingsFor } from "../embroidery/stitch/types/index.js";
import { motifOf } from "../embroidery/stitch/types/art/motifs.js";
import { roundRect } from "./shapes.js";

const T = 2 * Math.PI;
const num = (key, label, value, min, max, step = 1, digits = 0, unit = "%") => ({ key, label, kind: "number", value, min, max, step, digits, unit });
const curve = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
const bow = (cx, cy, rx, ry, from, to, n = 14) => curve(n, (t) => { const a = from + (to - from) * t; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
const oval = (a, b, n = 120) => Array.from({ length: n }, (_, i) => [a * Math.sin((i / n) * T), -b * Math.cos((i / n) * T)]);
/** `n` bumps (or points) all of one width round an oval, as high as `f(0 to 1)` times their width. */
function bumps(a, b, n, f) {
  const fine = oval(a, b, 720), cum = [0], m = Math.max(4, Math.round(220 / n)), out = [];
  fine.forEach((p, i) => { const q = fine[(i + 1) % fine.length]; cum.push(cum[i] + Math.hypot(q[0] - p[0], q[1] - p[1])); });
  const all = cum[fine.length], w = all / n;
  for (let i = 0, k = 0; i < n * m; i++) {
    const s = (i / (n * m)) * all;
    while (cum[k + 1] < s) k++;
    const p = fine[k], q = fine[(k + 1) % fine.length], l = cum[k + 1] - cum[k] || 1, u = (s - cum[k]) / l, h = w * f((i % m) / m);
    out.push([p[0] + (q[0] - p[0]) * u + ((q[1] - p[1]) / l) * h, p[1] + (q[1] - p[1]) * u - ((q[0] - p[0]) / l) * h]);
  }
  return out;
}
const mirror = (half) => [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])]; // (half: from the top middle down the right side to the bottom middle)

/**
 * `make(a, b, s)` draws the outline for half a width `a` and half a height `b` (mm) about (0, 0), or, where `open`, lines. `even`: as wide as it is high. `seat`: its widest place is not
 * its middle, so what is framed may sit higher or lower in it. `bumps`: the edge goes in and out all round; a line further out is the same form made bigger, with as many bumps, because a line
 * at one distance from it would have ever flatter ones.
 */
export const FRAMES = [
  { id: "round", label: "Rounded", params: [num("corner", "Corner size", 35, 0, 100)], make: (a, b, s) => roundRect(-a, -b, a, b, (Math.min(a, b) * s.corner) / 100) },
  { id: "oval", label: "Oval", params: [], make: (a, b) => oval(a, b) },
  { id: "circle", label: "Circle", even: true, params: [], make: (a) => oval(a, a) },
  { id: "ticket", label: "Ticket", params: [num("corner", "Corner size", 30, 5, 80)], make: (a, b, s) => { const r = (Math.min(a, b) * s.corner) / 100; return [...bow(a, -b, r, r, Math.PI, Math.PI / 2), ...bow(a, b, r, r, -Math.PI / 2, -Math.PI), ...bow(-a, b, r, r, 0, -Math.PI / 2), ...bow(-a, -b, r, r, Math.PI / 2, 0)]; } },
  { id: "bevel", label: "Cut corners", params: [num("corner", "Corner size", 30, 5, 95)], make: (a, b, s) => { const r = (Math.min(a, b) * s.corner) / 100; return [[-a + r, -b], [a - r, -b], [a, -b + r], [a, b - r], [a - r, b], [-a + r, b], [-a, b - r], [-a, -b + r]]; } },
  { id: "scallop", label: "Scalloped", bumps: true, params: [num("count", "Bumps", 22, 8, 80, 1, 0, ""), num("deep", "How deep", 60, 10, 100)], make: (a, b, s) => bumps(a, b, s.count, (t) => (s.deep / 200) * Math.sin(Math.PI * t)) },
  { id: "seal", label: "Seal", even: true, bumps: true, params: [num("count", "Points", 24, 8, 90, 1, 0, ""), num("deep", "How deep", 60, 5, 100)], make: (a, b, s) => bumps(a, a, s.count, (t) => (s.deep / 100) * (1 - Math.abs(2 * t - 1))) },
  { id: "shield", label: "Shield", seat: true, params: [], make: (a, b) => mirror([[0, -b], ...curve(8, (t) => [a * t, -b + 0.12 * b * Math.sin(Math.PI * t)]), ...curve(6, (t) => [a, -b + 0.95 * b * t]).slice(1), ...curve(16, (t) => [a * (1 - t ** 1.9), -0.05 * b + 1.05 * b * Math.sin((t * Math.PI) / 2)]).slice(1)]) },
  { id: "diamond", label: "Diamond", params: [], make: (a, b) => [[0, -b], [a, 0], [0, b], [-a, 0]] },
  { id: "hexagon", label: "Hexagon", params: [], make: (a, b) => [[-a * 0.62, -b], [a * 0.62, -b], [a, 0], [a * 0.62, b], [-a * 0.62, b], [-a, 0]] },
  { id: "plaque", label: "Plaque", params: [num("corner", "Curl", 45, 15, 90)], make: (a, b, s) => { const r = (Math.min(a, b) * s.corner) / 100; return mirror([[0, -b], [a - 1.6 * r, -b], ...bow(a - 1.6 * r, -b + 0.8 * r, 0.8 * r, 0.8 * r, -Math.PI / 2, 0).slice(1), ...bow(a, -b + 0.8 * r, 0.8 * r, 0.8 * r, Math.PI, Math.PI / 2).slice(1), [a, b - 1.6 * r], ...bow(a, b - 0.8 * r, 0.8 * r, 0.8 * r, -Math.PI / 2, -Math.PI).slice(1), ...bow(a - 1.6 * r, b - 0.8 * r, 0.8 * r, 0.8 * r, 0, Math.PI / 2).slice(1), [0, b]]); } },
  { id: "ribbon", label: "Ribbon", params: [num("tail", "Tails", 14, 4, 40)], make: (a, b, s) => { const c = (a * s.tail) / 100; return [[-a, -b], [a, -b], [a - c, 0], [a, b], [-a, b], [-a + c, 0]]; } },
  { id: "heart", label: "Heart", even: true, seat: true, params: [], make: (a) => Array.from({ length: 120 }, (_, i) => { const t = (i / 120) * T; return [a * Math.sin(t) ** 3, (-a * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))) / 15.5 - 0.06 * a]; }) },
  { id: "wreath", label: "Wreath", even: true, leaves: true, params: [num("count", "Leaves on each side", 10, 4, 30, 1, 0, ""), num("size", "Leaf size", 100, 40, 200), num("free", "Free at the top", 50, 0, 200, 5, 0, "°")], make: (a) => oval(a, a) },
  { id: "corners", label: "Corners", open: true, params: [num("arm", "Length", 40, 10, 95), num("corner", "Rounded", 0, 0, 100)], make: (a, b, s) => { const l = (Math.min(a, b) * s.arm) / 100, r = (l * s.corner) / 100, q = (sx, sy) => [[sx * a, sy * (b - l)], ...(r > 0.05 ? curve(10, (t) => [sx * (a - r + r * Math.cos((t * Math.PI) / 2)), sy * (b - r + r * Math.sin((t * Math.PI) / 2))]) : [[sx * a, sy * b]]), [sx * (a - l), sy * b]]; return [q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)]; } },
  { id: "bars", label: "Two lines", open: true, params: [num("arm", "Length", 100, 20, 150)], make: (a, b, s) => { const l = (a * s.arm) / 100; return [[[-l, -b], [l, -b]], [[-l, b], [l, b]]]; } },
];
export const frameOf = (id) => FRAMES.find((f) => f.id === id) || FRAMES[0];

/** A leaf from its foot at (0, 0) to its tip at (l, 0). */
const leaf = (l) => [...curve(10, (t) => [l * t, -0.27 * l * Math.sin(Math.PI * t ** 0.85)]), ...curve(10, (t) => [l * (1 - t), 0.21 * l * Math.sin(Math.PI * (1 - t) ** 0.85)]).slice(1, -1)];

/** The two branches of a wreath on a circle: { leaves: rings, stems: lines }. They start at the bottom and meet, or nearly, at the top. */
function wreath(r, s) {
  const end = Math.PI - (s.free * Math.PI) / 360, l = ((1.35 * r * end) / s.count) * (s.size / 100), leaves = [], stems = [];
  for (const side of [1, -1]) {
    const on = (t, k = 1) => [side * r * k * Math.sin(t), r * k * Math.cos(t)]; // (t from the bottom up)
    stems.push(curve(40, (t) => on(0.06 + (end - 0.06) * t)));
    for (let i = 0; i < s.count; i++) {
      const t = 0.14 + ((end - 0.14) * (i + 0.2)) / s.count, out = i % 2 ? 1 : -1, p = on(t), last = i === s.count - 1, a = Math.atan2(-Math.sin(t), side * Math.cos(t)) - side * (last ? 0 : out * 0.62), c = Math.cos(a), n = Math.sin(a), k = 1 - 0.25 * (i / s.count);
      leaves.push(leaf(l * k).map(([x, y]) => [p[0] + c * x - n * y, p[1] + n * x + c * y]));
    }
  }
  return { leaves, stems };
}

/** The corners of the smallest band round points that has no dent (their hull). */
function hull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = (list) => { const h = []; for (const q of list) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } return h.slice(0, -1); };
  return p.length < 3 ? p : [...half(p), ...half(p.reverse())];
}

/**
 * The lines of a frame round shapes.
 * @param {number[][][]} rings  the shapes as they are sewn (hoop mm); empty: a frame on its own, `hoop` big
 * @param {object} o  form (an id of FRAMES), own (its settings), margin (mm free inside), count and gap (more lines, each `gap` mm further out)
 * @returns {{ name: string, rings: number[][][], open?: boolean, solid?: boolean }[]}  from the inside out
 */
export function frameShapes(rings, o, hoop = { w: 100, h: 100 }) {
  const form = frameOf(o.form), s = settingsFor(form, o.own), pts = rings.flat(), box = pts.length ? bboxOf(rings) : [-hoop.w * 0.3, -hoop.h * 0.3, hoop.w * 0.3, hoop.h * 0.3];
  const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2, half = [Math.max(1, (box[2] - box[0]) / 2), Math.max(1, (box[3] - box[1]) / 2)], at = (r) => r.map(([x, y]) => [x + cx, y + cy]);
  if (form.open) {
    const w = half[0] + o.margin, h = half[1] + o.margin;
    return Array.from({ length: o.count }, (_, i) => ({ name: o.count > 1 ? `${form.label} ${i + 1}` : form.label, open: true, rings: form.make(Math.max(1, w + i * o.gap), Math.max(1, h + i * o.gap), s).map(at) }));
  }
  // The smallest one that everything fits into. (A box is held by its corners; a round thing needs less room in a round frame.)
  const shape = hull(pts.length ? pts.map(([x, y]) => [x - cx, y - cy]) : [[-half[0], -half[1]], [half[0], -half[1]], [half[0], half[1]], [-half[0], half[1]]]);
  // (between the bumps it comes nearest: there the free space has to be, so it is the shapes with that space round them that have to fit)
  const wide = form.bumps && o.margin > 0 ? offsetRings([shape], o.margin, { join: "round" })[0] : null, held = wide ? hull(wide) : shape, left = wide ? 0 : o.margin, side = half.map((v) => v + o.margin - left);
  const [a, b] = form.even ? [Math.max(...side), Math.max(...side)] : side, one = form.make(a, b, s);
  /** The smallest scale of the form that holds everything when its middle is `up` half heights above the middle of what is framed. */
  const smallest = (up, least) => {
    // (all of it inside, and no dent of the form reaching into it)
    const fits = (k) => held.every((p) => pointInRing((p[0] * 0.9995) / k, (p[1] * 0.9995) / k + up * b, one)) && (held.length < 3 || !one.some(([x, y]) => pointInRing(x * k * 1.0005, (y - up * b) * k * 1.0005, held)));
    let lo = 0.2, hi = 1;
    while (hi < 40 && !fits(hi)) { lo = hi; hi *= 1.5; }
    for (let i = 0; i < 22 && lo < least; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
    return hi;
  };
  let k = smallest(0, Infinity), up = 0;
  if (form.seat) for (let t = -0.4; t <= 0.4; t += 0.04) { const v = smallest(t, k); if (v < k) { k = v; up = t; } }
  const base = one.map(([x, y]) => [x * k, (y - up * b) * k]), out = [];
  if (form.leaves) {
    // (as big as it must be for the tips of the leaves inside to stay clear of what is framed; it grows evenly, so it is measured on one of size 1)
    const near = Math.min(...wreath(1, s).leaves.flat().map((p) => Math.hypot(...p))), { leaves, stems } = wreath(Math.max(2, a * k + o.margin) / near, s);
    return [{ name: "Stem", open: true, rings: stems.map(at) }, { name: "Leaves", solid: true, rings: leaves.map(at) }];
  }
  for (let i = 0; i < o.count; i++) {
    const by = left + i * o.gap, r = Math.abs(by) < 0.005 ? [base] : form.bumps ? (a * k + by > 1 && b * k + by > 1 ? [form.make(a * k + by, b * k + by, s)] : []) : offsetRings([base], by, { join: "miter", miterLimit: 4 });
    if (r.length) out.push({ name: o.count > 1 ? `${form.label} ${i + 1}` : form.label, rings: r.map(at) });
  }
  return out;
}

/* ── ornaments ────────────────────────────────────────────────────────── */

/** The nine places: how far right and down of the middle (-1, 0, 1), and which way the ornament's foot turns there. */
export const PLACES = [["tl", -1, -1, "Top left"], ["t", 0, -1, "Above"], ["tr", 1, -1, "Top right"], ["l", -1, 0, "Left"], ["m", 0, 0, "Middle"], ["r", 1, 0, "Right"], ["bl", -1, 1, "Bottom left"], ["b", 0, 1, "Below"], ["br", 1, 1, "Bottom right"]];
/** Can this motif be filled? Only when it is the outline of one shape: a single closed line that never crosses itself. */
const fillable = new Map();
export function canFill(art) {
  const m = motifOf(art);
  if (!fillable.has(m)) {
    const p = m.pts, n = p.length, cross = (a, b, c, d) => { const s = (u, v, w) => Math.sign((v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])); return s(a, b, c) * s(a, b, d) <= 0 && s(c, d, a) * s(c, d, b) <= 0; };
    let ok = m.lines.length === 1 && n > 3 && Math.hypot(p[0][0] - p[n - 1][0], p[0][1] - p[n - 1][1]) < 0.02;
    for (let i = 1; ok && i < n; i++) for (let j = i + 2; ok && j < n; j++) if (!(i === 1 && j === n - 1) && cross(p[i - 1], p[i], p[j - 1], p[j])) ok = false;
    fillable.set(m, ok);
  }
  return fillable.get(m);
}

/**
 * Ornaments beside shapes. `o`: art (a motif), size (mm), places ("t b" ...), distance (mm from the box round the shapes), face ("same", "out": their heads away from the middle, "mirror": the
 * right side a mirror image of the left)
 */
export function ornamentShapes(rings, o) {
  const pts = motifOf(o.art).pts, box = rings.length ? bboxOf(rings) : [0, 0, 0, 0], far = rings.length ? o.distance + o.size / 2 : 0, out = [];
  for (const [id, dx, dy, name] of PLACES) {
    if (!o.places.split(" ").includes(id)) continue;
    const cx = (box[0] + box[2]) / 2 + dx * ((box[2] - box[0]) / 2 + far), cy = (box[1] + box[3]) / 2 + dy * ((box[3] - box[1]) / 2 + far);
    const a = o.face === "out" && (dx || dy) ? Math.atan2(dx, -dy) : 0, c = Math.cos(a), s = Math.sin(a), m = o.face === "mirror" && dx > 0 ? -1 : 1;
    out.push({ name: `${motifOf(o.art).label}, ${name.toLowerCase()}`, rings: [pts.map(([x, y]) => { const px = m * x * o.size, py = y * o.size; return [cx + c * px - s * py, cy + s * px + c * py]; })] });
  }
  return out;
}
