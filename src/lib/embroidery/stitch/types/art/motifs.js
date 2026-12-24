/**
 * Our own small motifs. Drawn about 1 unit wide round (0, 0), y down, from strokes that meet, so that each can be sewn as one unbroken line without a cut (`pts`, worked out the first time it is
 * asked for). A motif with `in` begins at its left side and ends at its right, so a row of them is one line.
 */
import { both, leaf, moved, path, plot, polar, ring, round } from "./draw.js";
import { oneLine } from "../graph.js";
import { asMotif } from "./own.js";

const T = 2 * Math.PI;
const spokes = (n, r, r2 = r) => { const out = [[0, 0]]; for (let i = 0; i < n; i++) { const a = (i / n) * T - Math.PI / 2, q = i % 2 ? r2 : r; out.push([q * Math.cos(a), q * Math.sin(a)], [0, 0]); } return out; };

/** A motif drawn as one line already. */
const one = (id, label, pts, more) => ({ id, label, ...more, pts, lines: [pts] });
/** A motif drawn in strokes: a path (see draw.js, 100 units wide) or lists of points. */
const drawn = (id, label, s, through) => {
  const lines = typeof s === "string" ? path(s) : s;
  let pts = null;
  return { id, label, ...(through ? { in: 1 } : {}), lines, get pts() { return pts || (pts = oneLine(lines, !!through)); } };
};
const HEART = "M0 -24 C-10 -48 -50 -44 -46 -12 C-42 14 -14 28 0 46 C14 28 42 14 46 -12 C50 -44 10 -48 0 -24";
const PETAL = "M0 -10 C-28 -22 -20 -50 0 -50 C20 -50 28 -22 0 -10";
const starOf = (n, r, q) => polar(2 * n, (a) => (Math.round((a / T) * 2 * n) % 2 ? q : r));

const FLOWERS = [
  one("daisy", "Daisy", polar(60, (a) => 0.14 + 0.36 * Math.abs(Math.sin(2.5 * a)))),
  one("tulip", "Tulip", [[0, 0.5], [0, 0.1], ...plot(6, (t) => [-0.32 * Math.sin((t * Math.PI) / 2), 0.1 - 0.5 * t ** 1.3]), [-0.14, -0.18], [0, -0.46], [0.14, -0.18], ...plot(6, (t) => [0.32 * Math.cos((t * Math.PI) / 2), -0.4 + 0.5 * t ** 0.75])]),
  drawn("blossom", "Blossom", [...round(5, PETAL), ring(0, 0, 0.1, 12)]),
  drawn("sunflower", "Sunflower", [...round(12, "M-5 -21 L0 -50 L5 -21"), ring(0, 0, 0.215, 24), ...path("M-15 -15 L15 15 M15 -15 L-15 15 M-21 0 H21 M0 -21 V21")]),
  one("rose", "Rose", plot(90, (t) => { const a = t * 3.4 * T, r = (0.04 + 0.42 * t) * (1 + 0.1 * t * Math.sin(5 * a)); return [r * Math.cos(a), r * Math.sin(a)]; })),
  drawn("bellflower", "Bellflower", "M8 -50 Q0 -44 0 -32 C-24 -30 -18 8 -34 22 Q-22 18 -13 29 Q0 16 13 29 Q22 18 34 22 C18 8 24 -30 0 -32 M0 21 V42"),
  drawn("lotus", "Lotus", [...path("M0 -40 C-18 -20 -14 10 0 24 C14 10 18 -20 0 -40"), ...both("M0 24 C-26 16 -34 -10 -29 -28 C-20 -24 -13 -16 -11 -8 M0 24 C-30 30 -47 12 -50 -8 C-42 -10 -36 -8 -31 -4")]),
  drawn("poppy", "Poppy", "M0 8 C-30 14 -46 -10 -40 -34 C-28 -44 -12 -40 0 -30 C12 -40 28 -44 40 -34 C46 -10 30 14 0 8 M-40 -34 C-34 -14 -14 -12 0 -30 C14 -12 34 -14 40 -34 M0 8 C-5 24 5 36 0 50 M0 32 C10 30 18 22 20 12 C10 14 2 22 0 32"),
  drawn("bud", "Bud", "M0 50 V10 C-18 4 -18 -22 0 -44 C18 -22 18 4 0 10 M0 10 C-7 -8 -4 -26 0 -44 M0 34 C-12 32 -24 22 -26 8 C-12 10 -3 18 0 34"),
  drawn("cornflower", "Cornflower", round(8, "M0 0 L-9 -40 L0 -30 L9 -40 L0 0")),
  drawn("lily", "Star flower", round(6, "M0 0 C-14 -16 -9 -38 0 -50 C9 -38 14 -16 0 0")),
  drawn("heartflower", "Heart petals", round(4, "M0 0 C-34 -18 -22 -52 0 -36 C22 -52 34 -18 0 0")),
  drawn("rosette", "Rosette", [...round(8, "M0 -17 C-15 -28 -12 -50 0 -50 C12 -50 15 -28 0 -17"), ring(0, 0, 0.17, 16)]),
  drawn("snowdrop", "Snowdrop", "M-14 50 C-16 10 -10 -34 8 -42 C18 -46 22 -36 20 -26 C6 -16 8 4 14 14 Q21 4 20 -26 C34 -16 32 4 27 14 Q21 6 20 -26 M-14 50 C-28 30 -30 4 -24 -12 C-16 6 -14 28 -14 50"),
  drawn("dandelion", "Dandelion", [...round(12, "M0 0 V-38 M-5 -48 L0 -38 L5 -48").map((l) => l.map(([x, y]) => [x * 0.8, y * 0.8 - 0.12])), ...path("M0 -12 Q5 20 0 50")]),
  drawn("posy", "Posy", [...moved(round(5, "O 0 -8 6 6"), 0, -0.34, 1.1), ...moved(round(5, "O 0 -8 6 6"), -0.28, -0.12, 1.1), ...moved(round(5, "O 0 -8 6 6"), 0.28, -0.12, 1.1), ...path("M0 -19 V48 M-24 1 Q-10 14 0 24 Q10 14 24 1 M-14 46 L0 24 L14 46")]),
  drawn("campion", "Three flowers", [...round(3, "M0 0 V-24"), ...round(3, "O 0 -37 13 13"), ...round(3, "O 0 -37 4 4 M0 -33 V-24")]),
  drawn("pansy", "Pansy", "M0 4 C-24 -4 -30 -46 -4 -42 Q0 -40 0 -34 Q0 -40 4 -42 C30 -46 24 -4 0 4 M0 4 C-20 -10 -52 -4 -44 18 C-36 32 -10 20 0 4 C20 -10 52 -4 44 18 C36 32 10 20 0 4 M0 4 C-22 16 -22 46 0 46 C22 46 22 16 0 4"),
];

const stem = (n, l) => plot(n - 1, (t) => l(t)).flat();
const LEAVES = [
  one("leaf", "Leaf", [[-0.5, 0], ...plot(8, (t) => [-0.5 + t, -0.26 * Math.sin(Math.PI * t)]), ...plot(8, (t) => [0.5 - t, 0.26 * Math.sin(Math.PI * t)]), [0.5, 0]], { in: 1 }),
  one("clover", "Clover", [[0, 0.5], [0, 0], ...polar(48, (a) => 0.42 * Math.abs(Math.sin(1.5 * a)) ** 0.7, Math.PI / 2), [0, 0.5]]),
  one("vine", "Vine", [...plot(6, (t) => [-0.5 + 0.5 * t, -0.12 * Math.sin(Math.PI * t)]), ...plot(8, (t) => [0.2 * Math.sin(Math.PI * t) + 0.14 * Math.sin((Math.PI * t) / 1), -0.42 * Math.sin((Math.PI * t) / 1) * (1 - 0.4 * t)]), ...plot(6, (t) => [0.5 * t, 0.12 * Math.sin(Math.PI * t)])], { in: 1 }),
  one("fern", "Fern", [[-0.5, 0], [-0.3, 0], [-0.12, -0.3], [-0.3, 0], [-0.12, 0.3], [-0.3, 0], [0, 0], [0.18, -0.3], [0, 0], [0.18, 0.3], [0, 0], [0.5, 0]], { in: 1 }),
  drawn("twig", "Twig", [[[-0.5, 0], [0.5, 0]], ...stem(3, (t) => [...leaf(-0.36 + 0.3 * t * 2, 0, 0.3, -55, 0.26, false), ...leaf(-0.22 + 0.3 * t * 2, 0, 0.3, 55, 0.26, false)])], true),
  drawn("oak", "Oak leaf", both("M0 50 V-46 M0 34 C-10 38 -20 31 -14 21 C-30 24 -34 8 -20 3 C-38 2 -36 -17 -20 -17 C-30 -28 -18 -40 -8 -33 C-8 -42 -4 -46 0 -46")),
  drawn("maple", "Maple leaf", both("M0 50 V28 L-24 33 L-20 22 L-47 4 L-38 0 L-43 -19 L-28 -14 L-24 -23 L-11 -7 L-16 -35 L-8 -30 L0 -50")),
  drawn("ivy", "Ivy leaf", [...both("M0 24 C-14 34 -36 28 -44 14 C-33 7 -30 -2 -34 -16 C-22 -12 -12 -20 0 -48 M0 24 L-24 8"), ...path("M0 50 V-30")]),
  drawn("frond", "Palm leaf", both("M0 50 V-48 M0 32 L-22 18 M0 20 L-32 0 M0 7 L-34 -15 M0 -6 L-30 -27 M0 -18 L-23 -36 M0 -30 L-13 -44")),
  drawn("wheat", "Wheat", [...path("M0 50 V-20"), ...leaf(0, -0.2, 0.3, -90, 0.24, false), ...stem(4, (t) => { const y = 0.22 - 0.42 * t; return [...leaf(0, y, 0.25, -140, 0.24, false), ...leaf(0, y, 0.25, -40, 0.24, false)]; })]),
  drawn("laurel", "Laurel", [plot(12, (t) => [-0.5 + t, 0.14 - 0.28 * Math.sin(Math.PI * t)]), ...stem(4, (t) => { const u = 0.14 + 0.62 * t, x = -0.5 + u, y = 0.14 - 0.28 * Math.sin(Math.PI * u), a = (Math.atan(-0.28 * Math.PI * Math.cos(Math.PI * u)) * 180) / Math.PI; return [...leaf(x, y, 0.24, a - 42, 0.22, false), ...leaf(x, y, 0.24, a + 42, 0.22, false)]; })], true),
  drawn("fir", "Fir tree", both("M0 50 V34 M0 34 H-34 L-14 12 H-26 L-9 -10 H-18 L0 -48")),
  drawn("tree", "Tree", "M0 50 V-4 M0 24 L-16 6 M0 14 L14 -2 M-6 12 C-30 24 -50 6 -38 -10 C-48 -30 -26 -44 -14 -36 C-4 -54 22 -52 24 -34 C46 -34 50 -8 34 -2 C34 14 14 18 6 9"),
  drawn("cactus", "Cactus", "M-22 48 H22 M-10 48 V16 H-20 C-34 16 -36 8 -36 -6 C-36 -16 -24 -16 -24 -6 C-24 2 -22 4 -10 4 V-32 C-10 -50 10 -50 10 -32 V-6 C22 -6 24 -8 24 -18 C24 -28 36 -28 36 -18 C36 -2 34 6 20 6 H10 V48"),
  drawn("mushroom", "Mushroom", "M-44 4 C-44 -56 44 -56 44 4 Z M-12 4 C-9 20 -16 34 -14 46 H14 C16 34 9 20 12 4 M-20 4 C-20 -14 -34 -14 -34 -10 M8 4 C10 -18 28 -16 26 4 M-8 -41 C-12 -22 10 -22 8 -41"),
  drawn("acorn", "Acorn", "M0 -34 Q2 -44 10 -48 M-30 -8 C-30 -34 30 -34 30 -8 Z M-24 -8 C-24 24 -8 34 0 48 C8 34 24 24 24 -8 M-18 -8 L-4 -27 M-2 -8 L12 -25 M18 -8 L-12 -25 M2 -8 L-24 -21"),
  drawn("sprout", "Sprout", "M0 50 V4 C-2 -24 -28 -36 -47 -30 C-43 -8 -22 4 0 4 C2 -24 28 -36 47 -30 C43 -8 22 4 0 4"),
  drawn("palmtree", "Palm tree", "M-6 50 C-2 26 0 6 2 -14 M10 50 C10 28 8 6 2 -14 M-6 50 H10 M2 -14 C-14 -34 -36 -30 -44 -12 C-28 -20 -14 -20 2 -14 C-10 -46 -28 -46 -34 -44 C-20 -38 -8 -28 2 -14 C2 -42 20 -50 34 -46 C18 -40 8 -30 2 -14 C20 -32 42 -26 46 -6 C32 -18 18 -18 2 -14"),
  drawn("berries", "Berry branch", [plot(14, (t) => [-0.5 + t, 0.08 * Math.sin(T * t)]), ...stem(3, (t) => { const u = 0.18 + 0.64 * t, x = -0.5 + u, y = 0.08 * Math.sin(T * u), s = t === 0.5 ? 1 : -1; return [[[x, y], [x + 0.06, y + s * 0.16]], ring(x + 0.06, y + s * 0.25, 0.09, 12)]; })], true),
  drawn("sprig", "Sprig", [...path("M0 50 V-22"), ...leaf(0, -0.2, 0.3, -90, 0.3, false), ...stem(2, (t) => { const y = 0.3 - 0.32 * t; return [...leaf(0, y, 0.36, -150, 0.28), ...leaf(0, y, 0.36, -30, 0.28)]; })]),
];

const HEARTS = [
  one("heart", "Heart", plot(30, (t) => { const a = t * T; return [(0.5 * 16 * Math.sin(a) ** 3) / 16, (-0.5 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))) / 15]; })),
  one("star", "Star", polar(10, (a) => (Math.round((a / T) * 10) % 2 ? 0.2 : 0.5))),
  drawn("hearts", "Two hearts", [...moved(HEART, -0.17, -0.08, 0.66, -14), ...moved(HEART, 0.17, 0.1, 0.62, 14)]),
  drawn("heartarrow", "Heart and arrow", [...path(HEART).map((l) => l.map(([x, y]) => [x * 0.8, y * 0.8])), ...path("M-50 24 L50 -24 M36 -28 L50 -24 L44 -10 M-50 24 L-48 34 M-50 24 L-58 18 M-42 20 L-40 30 M-42 20 L-50 14")]),
  drawn("heartnest", "Heart in a heart", [...path(HEART), ...moved(HEART, 0, 0.0, 0.5), ...path("M0 23 V46")]),
  drawn("heartcurl", "Curly heart", "M0 46 C-14 28 -46 12 -46 -14 C-46 -44 -8 -44 -6 -18 C-6 -4 -24 -4 -22 -16 M0 46 C14 28 46 12 46 -14 C46 -44 8 -44 6 -18 C6 -4 24 -4 22 -16"),
  drawn("star4", "Four-point star", "M0 -50 Q7 -7 50 0 Q7 7 0 50 Q-7 7 -50 0 Q-7 -7 0 -50"),
  drawn("star6", "Six-point star", "M0 -50 L43 25 H-43 Z M0 50 L-43 -25 H43 Z"),
  one("star8", "Eight-point star", starOf(8, 0.5, 0.28)),
  one("starline", "Star in one line", plot(5, (t) => { const a = t * 2 * T - Math.PI / 2; return [0.5 * Math.cos(a), 0.5 * Math.sin(a)]; })),
  drawn("starring", "Star in a ring", [ring(0, 0, 0.5, 32), starOf(5, 0.5, 0.2)]),
  drawn("shooting", "Shooting star", [...moved([starOf(5, 0.5, 0.2)], 0.2, -0.18, 0.58, 12), ...path("M10 6 Q-12 12 -48 44 M2 -14 Q-22 -6 -46 18 M24 10 Q8 24 -16 48")]),
  drawn("starburst", "Star with a middle", [starOf(5, 0.5, 0.21), ...round(5, "M0 0 V-50 M0 0 V21")]),
  drawn("crown", "Crown", "M-44 32 V-18 L-22 6 L0 -34 L22 6 L44 -18 V32 Z M-44 18 H44 O -44 -23.5 5 6 O 0 -39.5 5 6 O 44 -23.5 5 6"),
  drawn("spark", "Spark", [...round(4, "M0 0 L-5 -14 L0 -50 L5 -14 L0 0"), ...round(4, "M0 0 V-28", 45)]),
];

const SHAPES = [
  one("cross", "Cross", [[-0.4, -0.4], [0.4, 0.4], [0, 0], [0.4, -0.4], [-0.4, 0.4]]),
  one("asterisk", "Asterisk", spokes(8, 0.5, 0.36)),
  one("square", "Square", [[0, -0.42], [0.42, -0.42], [0.42, 0.42], [-0.42, 0.42], [-0.42, -0.42], [0, -0.42]]),
  one("gem", "Diamond", [[-0.5, 0], [0, -0.42], [0.5, 0], [0, 0.42], [-0.5, 0], [0.5, 0]], { in: 1 }),
  one("ring", "Ring", [...plot(10, (t) => [-0.42 * Math.cos(Math.PI * t), -0.42 * Math.sin(Math.PI * t)]), ...plot(10, (t) => [0.42 * Math.cos(Math.PI * t), 0.42 * Math.sin(Math.PI * t)]), ...plot(10, (t) => [-0.42 * Math.cos(Math.PI * t), -0.42 * Math.sin(Math.PI * t)])], { in: 1 }),
  one("coil", "Coil", plot(44, (t) => { const a = t * 2.6 * T, r = 0.06 + 0.42 * t; return [r * Math.cos(a), r * Math.sin(a)]; })),
  one("drop", "Drop", [[0, -0.5], ...plot(18, (t) => { const a = -0.45 + t * (Math.PI + 0.9); return [0.28 * Math.cos(a), 0.2 + 0.28 * Math.sin(a)]; }), [0, -0.5]]),
  drawn("triangle", "Triangle", "M0 -44 L48 40 H-48 Z"),
  drawn("triangles", "Triangle in a triangle", "M0 -44 L48 40 H-48 Z M-24 -2 H24 L0 40 Z"),
  drawn("hexagon", "Hexagon", "M-25 -43 H25 L50 0 L25 43 H-25 L-50 0 Z"),
  drawn("cube", "Cube", "M0 -50 L43 -25 V25 L0 50 L-43 25 V-25 Z M-43 -25 L0 0 L43 -25 M0 0 V50"),
  drawn("nested", "Squares in squares", "M-46 -46 H46 V46 H-46 Z M0 -46 L46 0 L0 46 L-46 0 Z M-23 -23 H23 V23 H-23 Z"),
  drawn("facets", "Cut stone", "M-28 -30 H28 L50 -8 L0 46 L-50 -8 Z M-50 -8 H50 M-28 -30 L-16 -8 L0 46 L16 -8 L28 -30 M-16 -8 L0 -30 L16 -8"),
  drawn("plus", "Plus", "M-16 -48 H16 V-16 H48 V16 H16 V48 H-16 V16 H-48 V-16 H-16 Z"),
  drawn("moon", "Moon", "M16 -48 C-60 -44 -60 44 16 48 C-22 30 -22 -30 16 -48"),
  drawn("lens", "Lens", "M-50 0 Q0 -48 50 0 Q0 48 -50 0", true),
  drawn("links", "Four rings", "O -20 -20 26 26 O 20 -20 26 26 O 20 20 26 26 O -20 20 26 26"),
  one("infinity", "Endless loop", plot(48, (t) => { const a = t * T, d = 1 + Math.sin(a) ** 2; return [(0.5 * Math.cos(a)) / d, (0.66 * Math.sin(a) * Math.cos(a)) / d]; })),
  one("trefoil", "Three loops", plot(72, (t) => { const a = t * T; return [0.165 * (Math.sin(a) + 2 * Math.sin(2 * a)), -0.165 * (Math.cos(a) - 2 * Math.cos(2 * a))]; })),
  one("knotwork", "Five loops", plot(110, (t) => { const a = t * 2 * T, r = 0.32 + 0.18 * Math.cos(2.5 * a); return [r * Math.sin(a), -r * Math.cos(a)]; })),
  drawn("pinwheel", "Pinwheel", round(4, "M0 0 L0 -48 L34 -34 Z")),
  drawn("hourglass", "Hourglass", "M-34 -46 H34 L-34 46 H34 Z"),
  drawn("target", "Rings in rings", [ring(0, 0, 0.5, 32), ring(0, 0, 0.32, 24), ring(0, 0, 0.14, 14), ...path("M0 -50 V-14")]),
  drawn("lantern", "Lantern tile", "M0 -50 Q-4 -30 -24 -24 Q-30 -4 -50 0 Q-30 4 -24 24 Q-4 30 0 50 Q4 30 24 24 Q30 4 50 0 Q30 -4 24 -24 Q4 -30 0 -50"),
  one("squarecoil", "Square coil", [[-0.45, 0.45], [-0.45, -0.45], [0.45, -0.45], [0.45, 0.45], [-0.22, 0.45], [-0.22, -0.22], [0.22, -0.22], [0.22, 0.22], [0, 0.22], [0, 0]]),
];

const SKY = [
  one("snow", "Snowflake", (() => { const out = [[0, 0]]; for (let i = 0; i < 6; i++) { const a = (i / 6) * T - Math.PI / 2, at = (r, d) => [r * Math.cos(a + d), r * Math.sin(a + d)]; out.push(at(0.3, 0), at(0.42, 0.38), at(0.3, 0), at(0.5, 0), at(0.3, 0), at(0.42, -0.38), at(0.3, 0), [0, 0]); } return out; })()),
  drawn("snowlace", "Lace snowflake", [...round(6, "M0 0 V-50 M-9 -46 L0 -38 L9 -46"), ...path("M0 -22 L19 -11 V11 L0 22 L-19 11 V-11 Z"), ...round(6, "M0 -22 L9 -33 L19 -11")]),
  drawn("frost", "Ice crystal", [...round(6, "M0 0 V-50 M-12 -30 L0 -18 L12 -30 M-7 -46 L0 -39 L7 -46")]),
  drawn("sun", "Sun", [ring(0, 0, 0.24, 24), ...round(8, "M0 -24 V-50"), ...round(8, "M0 -24 V-40", 22.5)]),
  drawn("sunrise", "Sunrise", "M-50 26 H50 M-26 26 C-26 -10 26 -10 26 26 M0 -1 V-32 M-18 7 L-38 -16 M18 7 L38 -16 M-26 18 L-48 10 M26 18 L48 10"),
  drawn("cloud", "Cloud", "M-30 24 C-52 24 -54 -4 -34 -6 C-34 -32 -4 -36 4 -18 C18 -30 38 -18 34 0 C54 2 52 24 34 24 Z"),
  drawn("raincloud", "Rain cloud", "M-30 8 C-50 8 -52 -18 -34 -20 C-34 -46 -4 -50 4 -32 C18 -44 38 -32 34 -14 C54 -12 52 8 34 8 Z M-22 8 L-32 36 M2 8 L-8 36 M26 8 L16 36"),
  drawn("moonstar", "Moon and star", [...path("M0 -48 C-60 -40 -58 42 6 46 C-28 26 -28 -26 0 -48"), ...moved([starOf(5, 0.5, 0.2)], 0.22, -0.02, 0.46)]),
  drawn("umbrella", "Umbrella", "M0 -48 V34 C0 48 18 48 18 34 M-46 4 C-46 -52 46 -52 46 4 Q34 -8 23 4 Q12 -8 0 4 Q-12 -8 -23 4 Q-34 -8 -46 4 M0 -38 C-14 -30 -22 -14 -23 4 M0 -38 C14 -30 22 -14 23 4"),
  drawn("flame", "Flame", "M0 48 C-40 48 -36 8 -14 -10 C-14 -2 -8 2 -4 2 C-10 -20 -4 -38 10 -50 C8 -26 34 -12 34 16 C34 38 18 48 0 48 C-14 40 -10 22 2 14 C12 24 14 40 0 48"),
  drawn("lightning", "Lightning", "M12 -50 L-24 8 H-2 L-12 50 L26 -12 H4 Z"),
  drawn("snowman", "Snowman", "O 0 22 24 24 O 0 -16 15 15 M-14 -28 H14 M-9 -28 V-46 H9 V-28 M-22 14 L-44 2 M22 14 L44 2"),
  drawn("mitten", "Mitten", "M-20 46 H20 V28 H-20 Z M-20 28 C-28 -10 -22 -46 0 -46 C16 -46 20 -30 20 -10 C26 -18 40 -14 38 -2 C36 10 22 14 20 28"),
];

const SEA = [
  drawn("fish", "Fish", "M-30 0 C-14 -28 24 -26 44 0 C24 26 -14 28 -30 0 L-50 -20 V20 Z M16 -17 Q8 0 16 17 O 28 -5 2.5 2.5 M16 -17 L28 -7.5"),
  drawn("shell", "Shell", "M-10 42 H10 M-10 42 C-52 26 -54 -20 -34 -34 Q-28 -30 -24 -40 Q-16 -36 -12 -46 Q-4 -40 0 -48 Q4 -40 12 -46 Q16 -36 24 -40 Q28 -30 34 -34 C54 -20 52 26 10 42 M-5 42 L-24 -40 M-2 42 L-12 -46 M0 42 V-48 M2 42 L12 -46 M5 42 L24 -40"),
  drawn("spiralshell", "Spiral shell", [plot(60, (t) => { const a = t * 2.4 * T + 0.4, r = 0.05 + 0.4 * t ** 1.3; return [r * Math.cos(a) - 0.04, r * Math.sin(a)]; }), ...path("M-26 34 L48 40 Q46 14 36 -10")]),
  drawn("anchor", "Anchor", "O 0 -40 8 8 M0 -32 V46 M-18 -20 H18 M-42 10 C-40 36 -20 46 0 46 C20 46 40 36 42 10 M-50 20 L-42 10 L-32 20 M50 20 L42 10 L32 20"),
  drawn("starfish", "Starfish", [polar(60, (a) => 0.3 + 0.2 * Math.cos(5 * a)), ...round(5, "M0 0 V-49.6")]),
  drawn("boat", "Sailing boat", "M-46 22 H46 L32 44 H-32 Z M0 22 V-48 L36 14 H0 M0 -34 L-30 14 H0"),
  drawn("crest", "Wave crest", "M-50 30 C-34 30 -28 -30 8 -32 C36 -32 42 2 18 6 C2 8 0 -12 14 -12 M-6 30 C-10 14 2 -2 8 6 M-50 30 H50 C36 30 28 20 30 2", true),
  drawn("whale", "Whale", "M-46 6 C-46 -26 6 -32 20 -2 C26 10 34 4 36 -10 C28 -12 24 -20 26 -30 C34 -28 38 -24 40 -18 C42 -26 48 -28 52 -28 C52 -18 48 -10 42 -8 C44 24 14 34 -12 32 C-34 32 -46 22 -46 6 M-46 10 C-30 20 -12 18 -4 12 M-16 -23 V-38 M-16 -38 Q-22 -48 -28 -40 M-16 -38 Q-10 -48 -4 -40"),
  drawn("crab", "Crab", "M-26 4 C-26 -20 26 -20 26 4 C26 26 -26 26 -26 4 M-23 -5 C-40 -10 -46 -24 -36 -38 L-32 -26 L-22 -34 C-22 -20 -28 -16 -34 -15 M23 -5 C40 -10 46 -24 36 -38 L32 -26 L22 -34 C22 -20 28 -16 34 -15 M-26 8 L-46 12 M-23 14 L-42 26 M-17 19 L-32 38 M26 8 L46 12 M23 14 L42 26 M17 19 L32 38 M-8 -13 V-22 M8 -13 V-22"),
  drawn("seaweed", "Sea plant", "M0 50 C-14 30 14 14 0 -6 C-12 -24 8 -34 0 -50 M-4 34 C-22 30 -30 14 -24 -4 M5 16 C24 10 30 -8 24 -24 M-4 -14 C-16 -20 -18 -30 -14 -40"),
  drawn("seahorse", "Seahorse", "M-28 -28 L-10 -36 C-4 -52 24 -50 22 -28 C22 -14 10 -12 12 0 C16 18 14 30 4 40 C-6 50 -20 42 -16 32 C-12 24 -2 30 -6 36 M-28 -28 L-26 -22 L-6 -24 C-14 -10 -20 0 -14 14 C-8 24 0 24 2 30 M12 2 Q26 2 28 14 Q20 16 14 14"),
];

const ANIMALS = [
  drawn("butterfly", "Butterfly", both("M0 -22 V30 M0 -22 Q-4 -38 -14 -46 M0 -12 C-12 -44 -52 -46 -48 -14 C-46 2 -20 4 0 -2 M0 2 C-22 4 -40 16 -32 34 C-22 48 -4 28 0 14")),
  drawn("bird", "Bird", "M-50 -8 L-36 -14 C-32 -34 -4 -32 -4 -10 C10 -4 26 -8 50 -24 C44 8 18 30 -8 26 C-28 24 -38 8 -36 -8 Z M-4 -10 C-6 12 14 18 28 2 M-6 26 L-10 42 M6 25 L4 42"),
  drawn("swallow", "Swallow", "M-46 -4 C-34 -14 -22 -12 -14 -4 C-10 -26 8 -42 34 -46 C22 -30 18 -14 18 -2 L50 10 L26 12 L38 34 C20 28 8 18 2 10 C-6 22 -20 36 -40 40 C-28 28 -20 14 -18 4 C-28 4 -36 2 -46 -4"),
  drawn("cat", "Cat", "M-38 -42 L-12 -24 H12 L38 -42 V4 C38 28 20 40 0 40 C-20 40 -38 28 -38 4 Z M-4 8 H4 L0 14 Z M0 14 V20 Q-8 28 -14 20 M0 20 Q8 28 14 20 M-38 6 L-22 9 M38 6 L22 9 M-38 16 L-22 14 M38 16 L22 14"),
  drawn("dog", "Dog", "M-20 -34 H20 C34 -44 48 -30 44 -4 C42 8 34 8 30 -4 C32 26 20 42 0 42 C-20 42 -32 26 -30 -4 C-34 8 -42 8 -44 -4 C-48 -30 -34 -44 -20 -34 M-20 -34 C-28 -24 -30 -14 -30 -4 M20 -34 C28 -24 30 -14 30 -4 M-8 8 H8 L0 18 Z M0 18 V26 Q-10 32 -16 24 M0 26 Q10 32 16 24"),
  drawn("bear", "Bear", "M-24 -28 C-40 -24 -44 10 -34 24 C-24 40 24 40 34 24 C44 10 40 -24 24 -28 C14 -34 -14 -34 -24 -28 C-26 -46 -48 -44 -44 -24 C-42 -16 -38 -14 -36 -12 M24 -28 C26 -46 48 -44 44 -24 C42 -16 38 -14 36 -12 M-16 34 C-20 10 20 10 16 34 M0 16 V26 M-6 17 Q0 24 6 17"),
  drawn("rabbit", "Rabbit", "M-12 -10 C-30 -44 -18 -54 -10 -48 C-4 -42 -2 -24 -4 -13 M12 -10 C30 -44 18 -54 10 -48 C4 -42 2 -24 4 -13 M-4 -13 H4 C22 -10 30 6 28 20 C26 38 12 44 0 44 C-12 44 -26 38 -28 20 C-30 6 -22 -10 -4 -13 M-4 18 H4 L0 23 Z M0 23 V29 Q-6 35 -12 29 M0 29 Q6 35 12 29"),
  drawn("owl", "Owl", "M-30 -42 Q0 -28 30 -42 C36 -20 34 40 0 46 C-34 40 -36 -20 -30 -42 M-30 -14 C-30 -30 0 -30 0 -14 C0 0 -30 0 -30 -14 M30 -14 C30 -30 0 -30 0 -14 C0 0 30 0 30 -14 M-5 -8 L0 2 L5 -8 M-29 14 C-14 10 -10 26 -14 41 M29 14 C14 10 10 26 14 41"),
  drawn("duck", "Duck", "M-50 -14 L-34 -18 C-34 -42 -4 -42 -6 -18 C-6 -4 4 0 16 -2 C28 -4 38 -10 46 -18 C50 14 32 36 4 36 H-10 C-34 34 -38 12 -28 -4 C-32 -8 -34 -10 -34 -10 Z M-4 12 C8 26 24 20 28 6 C14 4 4 6 -4 12"),
  drawn("snail", "Snail", [plot(56, (t) => { const a = t * 2.3 * T + 0.2, r = 0.03 + 0.27 * t; return [0.1 + r * Math.cos(a), -0.02 + r * Math.sin(a)]; }), ...path("M44 32 H-30 C-46 32 -48 12 -40 -10 M44 32 C46 24 40 18 34 14 M-40 -10 L-50 -34 M-40 -10 L-32 -32 M-40 -10 C-30 -8 -26 4 -20 6")]),
  drawn("bee", "Bee", "M-26 8 C-26 -12 26 -12 34 10 C26 32 -26 30 -26 8 M-10 -5 Q-4 9 -10 23 M6 -7 Q12 9 6 25 M34 10 L44 10 M-4 -7 C-28 -26 -22 -48 -8 -44 C2 -40 2 -22 -4 -7 C4 -28 20 -42 28 -34 C34 -24 18 -12 6 -7 M-26 6 Q-38 2 -42 -8"),
  drawn("ladybird", "Ladybird", "M0 -26 C-40 -26 -40 44 0 44 C40 44 40 -26 0 -26 V44 M-20 -20 C-20 -42 20 -42 20 -20 M-9 -36 Q-12 -46 -20 -48 M9 -36 Q12 -46 20 -48 M-28 0 C-14 -8 -10 10 -28 14 M28 0 C14 -8 10 10 28 14 M0 20 C-14 18 -14 36 0 36 M0 20 C14 18 14 36 0 36"),
  drawn("dragonfly", "Dragonfly", both("M0 -30 V50 M0 -30 C-10 -32 -10 -46 0 -46 M0 -16 C-14 -32 -46 -34 -50 -22 C-50 -10 -18 -10 0 -14 M0 -12 C-18 -8 -42 2 -40 12 C-32 20 -10 2 0 -8")),
  drawn("paw", "Paw", "M0 -4 C-16 -4 -30 14 -28 28 C-24 42 -10 34 0 34 C10 34 24 42 28 28 C30 14 16 -4 0 -4 M-13 1 C-26 -10 -26 -36 -14 -36 C-2 -36 -2 -14 -7 -3 M13 1 C26 -10 26 -36 14 -36 C2 -36 2 -14 7 -3 M-24 12 C-42 10 -50 -10 -40 -14 C-28 -18 -22 -6 -18 5 M24 12 C42 10 50 -10 40 -14 C28 -18 22 -6 18 5"),
  drawn("elephant", "Elephant", "M-48 26 C-40 30 -36 22 -36 8 C-38 -16 -28 -28 -12 -26 C-4 -36 36 -36 44 -8 C46 6 44 22 44 36 H28 V18 H8 V36 H-8 V14 C-14 14 -22 12 -24 8 C-26 26 -34 40 -48 38 Z M-12 -26 C10 -24 10 8 -8 14 C-18 10 -20 -6 -18 -12 M44 -8 Q50 2 48 12"),
  drawn("hen", "Hen", "M-44 -20 L-32 -26 C-30 -44 -8 -42 -8 -24 C-6 -8 8 -6 20 -12 C28 -18 34 -28 46 -30 C50 6 32 30 6 30 C-24 30 -36 6 -32 -18 Z M-28 -36 Q-32 -46 -24 -46 Q-20 -52 -16 -46 Q-8 -48 -11 -38 M0 30 V46 M-8 46 H8 M-6 4 C6 16 20 10 24 -2"),
  drawn("swan", "Swan", "M-46 -34 L-36 -38 C-30 -52 -12 -44 -18 -26 C-22 -12 -30 0 -26 10 C-14 -4 10 -12 26 -10 C36 -10 44 -16 48 -22 C50 8 34 32 2 32 C-32 34 -40 14 -34 -4 C-30 -16 -26 -26 -30 -32 Z M-10 10 C6 20 24 14 34 2"),
  drawn("turtle", "Turtle", "M-32 14 C-32 -28 28 -28 28 14 Z M28 8 C38 -10 54 -2 48 8 C44 14 36 14 28 14 M-32 14 L-44 18 M-22 14 C-26 26 -20 32 -10 28 L-8 14 M8 14 C6 26 14 32 22 28 L20 14 M-14 14 L-8 -6 L-20 -11 M-8 -6 H6 L12 14 M6 -6 L18 -9"),
];

const THINGS = [
  one("bow", "Bow", [[0, 0], ...plot(10, (t) => [-0.5 * Math.sin(Math.PI * t), -0.24 * Math.sin(T * t)]), ...plot(10, (t) => [0.5 * Math.sin(Math.PI * t), -0.24 * Math.sin(T * t)]), [-0.26, 0.44], [0, 0], [0.26, 0.44]]),
  one("arrow", "Arrow", [[-0.5, 0], [0.5, 0], [0.2, -0.26], [0.5, 0], [0.2, 0.26], [0.5, 0]], { in: 1 }),
  drawn("bell", "Bell", "M-40 28 H40 C28 20 30 4 28 -10 C26 -32 14 -38 0 -38 C-14 -38 -26 -32 -28 -10 C-30 4 -28 20 -40 28 M-10 28 C-8 44 8 44 10 28 M0 -38 V-48"),
  drawn("candle", "Candle", "M-14 46 V-10 H14 V46 M-30 46 H30 M0 -10 V-18 C-12 -26 -6 -38 0 -50 C6 -38 12 -26 0 -18 M-14 8 Q-6 -2 -6 -10"),
  drawn("doorkey", "Door key", "M50 0 H-14 M-14 0 C-14 -26 -50 -26 -50 0 C-50 26 -14 26 -14 0 M-24 0 C-24 -12 -40 -12 -40 0 C-40 12 -24 12 -24 0 M50 0 V18 H40 V0 M30 0 V14 H22 V0"),
  drawn("cup", "Cup", "M-40 -14 H24 V10 C24 32 10 38 -8 38 C-26 38 -40 32 -40 10 Z M24 -8 C48 -14 48 22 20 22 M-24 -14 Q-32 -26 -24 -34 Q-16 -42 -24 -50 M-8 -14 Q-16 -26 -8 -34 Q0 -42 -8 -50 M8 -14 Q0 -26 8 -34 Q16 -42 8 -50"),
  drawn("teapot", "Teapot", "M-28 -12 H22 C36 0 34 30 22 38 H-28 C-40 30 -42 0 -28 -12 M-14 -12 C-14 -26 8 -26 8 -12 M-3 -23 V-32 M30 10 C40 8 40 -14 50 -16 M33 24 C48 20 44 -6 50 -16 M-37 0 C-54 -4 -54 28 -36 26"),
  drawn("cherry", "Cherries", "M-20 12 C-44 4 -44 46 -20 44 C2 44 2 4 -20 12 C-18 -14 -4 -34 12 -46 C10 -26 16 -10 24 4 C2 -4 2 36 24 34 C46 36 46 -4 24 4 M12 -46 C24 -50 40 -44 46 -32 C32 -28 18 -34 12 -46"),
  drawn("apple", "Apple", "M0 -20 C-14 -32 -44 -24 -40 8 C-36 36 -18 50 0 42 C18 50 36 36 40 8 C44 -24 14 -32 0 -20 C0 -32 2 -40 8 -48 M0 -20 C6 -36 22 -42 32 -38 C28 -26 14 -20 0 -20"),
  drawn("pear", "Pear", "M0 -36 C-16 -36 -14 -12 -26 2 C-42 24 -28 46 0 46 C28 46 42 24 26 2 C14 -12 16 -36 0 -36 Q0 -44 6 -50 M2 -42 C10 -48 22 -46 26 -38 C18 -32 8 -34 0 -36"),
  drawn("strawberry", "Strawberry", "M0 -24 C-30 -32 -46 -12 -36 10 C-28 30 -10 42 0 48 C10 42 28 30 36 10 C46 -12 30 -32 0 -24 M0 -24 V-40 M0 -24 L-22 -36 L-20 -20 L-8 -10 L0 -24 L8 -10 L20 -20 L22 -36 L0 -24 M-28 25 L-14 4 M0 48 V14 M28 25 L14 4"),
  drawn("grapes", "Grapes", [...path("M0 -26 V-48 M0 -36 C12 -50 28 -46 34 -34 C22 -24 8 -26 0 -36"), ...[[-0.24, -0.16], [0, -0.16], [0.24, -0.16], [-0.12, 0.05], [0.12, 0.05], [0, 0.26]].map(([x, y]) => ring(x, y, 0.122, 14)), ...path("M0 -28 V-26")]),
  drawn("pineapple", "Pineapple", "M0 -12 C-30 -12 -32 46 0 48 C32 46 30 -12 0 -12 M0 -12 L-20 -34 L-8 -28 L0 -50 L8 -28 L20 -34 Z M-20 -1 L16 38 M-23 18 L4 47 M-6 -11 L23 22 M20 -1 L-16 38 M23 18 L-4 47 M6 -11 L-23 22"),
  drawn("carrot", "Carrot", "M-16 -16 C-20 10 -4 40 0 50 C4 40 20 10 16 -16 Z M0 -16 V-46 M0 -16 C-10 -26 -20 -34 -22 -44 M0 -16 C10 -26 20 -34 22 -44 M-16 0 H-4 M15 10 H4 M-10 24 H0"),
  drawn("icecream", "Ice cream", "M-24 0 L0 50 L24 0 Z M-28 0 H28 C36 -14 24 -20 22 -20 C24 -46 -24 -46 -22 -20 C-24 -20 -36 -14 -28 0 M-15 19 L9 0 M-7 34 L17 14 M15 19 L-9 0 M7 34 L-17 14"),
  drawn("cupcake", "Cupcake", "M-28 6 H28 L20 46 H-20 Z M-28 6 C-44 0 -38 -18 -24 -16 C-24 -30 -8 -32 -2 -30 C2 -36 0 -42 0 -48 M-2 -30 C8 -36 26 -30 24 -16 C38 -18 44 0 28 6 M-24 -16 H24 M-14 6 L-10 46 M0 6 V46 M14 6 L10 46"),
  drawn("balloon", "Balloon", "M0 20 C-46 4 -36 -50 0 -50 C36 -50 46 4 0 20 L-6 26 H6 Z M0 26 C-10 34 10 42 0 50"),
  drawn("kite", "Kite", "M0 -50 L28 -14 L0 28 L-28 -14 Z M0 -50 V28 M-28 -14 H28 M0 28 C-14 34 14 42 -4 50 M0 34 L-10 36 M1 42 L11 40"),
  drawn("house", "House", "M-34 46 V-6 H34 V46 Z M-44 -6 L0 -46 L44 -6 Z M-8 46 V18 H8 V46 M14 -6 H28 V12 H14 V-6 M20 -28 V-42 H30 V-19"),
  drawn("car", "Car", "M-16 24 H16 M-32 24 H-48 V2 L-30 -2 L-20 -22 H16 L30 -2 L48 4 V24 H32 M-32 24 C-32 14 -16 14 -16 24 C-16 36 -32 36 -32 24 M16 24 C16 14 32 14 32 24 C32 36 16 36 16 24 M-30 -2 H30 M-2 -22 V-2"),
  drawn("button", "Button", [ring(0, 0, 0.48, 32), ring(0, 0, 0.36, 28), ...path("M0 -48 V-36 M-12 -12 L12 12 M12 -12 L-12 12 M-12 -12 L-25.4 -25.4")]),
  drawn("spool", "Thread spool", "M-28 -46 H28 V-34 H-28 Z M-28 46 H28 V34 H-28 Z M-20 -34 V34 M20 -34 V34 M-20 -22 L20 -14 M-20 -8 L20 0 M-20 6 L20 14 M-20 20 L20 28 M20 28 C40 34 44 14 38 2"),
  drawn("needle", "Needle and thread", "M-40 44 L26 -34 C32 -46 46 -40 38 -28 L-40 44 M33 -34 C10 -52 -10 -30 -4 -14 C2 2 26 0 26 16 C26 32 4 34 -2 24"),
  drawn("scissors", "Scissors", "M-30 -46 L16 18 C32 18 38 44 18 46 C2 46 4 24 16 18 M30 -46 L-16 18 C-32 18 -38 44 -18 46 C-2 46 -4 24 -16 18"),
  drawn("note", "Music notes", "M-28 30 C-46 22 -52 42 -36 46 C-26 46 -24 38 -24 30 V-34 L34 -44 V20 C16 12 10 32 26 36 C34 36 36 28 34 20 M-24 -20 L34 -30"),
  drawn("ball", "Ball", [ring(0, 0, 0.48, 40), ...path("M0 -17 L16 -5 L10 14 H-10 L-16 -5 Z M0 -17 V-32 M16 -5 L31 -10 M10 14 L20 27 M-10 14 L-20 27 M-16 -5 L-31 -10 M0 -32 L-18 -44.5 M0 -32 L18 -44.5 M31 -10 L35 -33 M31 -10 L47 4 M20 27 L38 29 M20 27 L6 47.6 M-20 27 L-38 29 M-20 27 L-6 47.6 M-31 -10 L-35 -33 M-31 -10 L-47 4")]),
  drawn("book", "Open book", "M0 -24 C-12 -36 -32 -34 -48 -28 V30 C-32 24 -12 22 0 34 C12 22 32 24 48 30 V-28 C32 -34 12 -36 0 -24 V34 M-38 -14 Q-22 -20 -10 -12 M-38 2 Q-22 -4 -10 4 M38 -14 Q22 -20 10 -12 M38 2 Q22 -4 10 4"),
  drawn("glasses", "Glasses", "M-8 0 C-8 -20 -44 -20 -44 0 C-44 20 -8 20 -8 0 C-6 -10 6 -10 8 0 C8 20 44 20 44 0 C44 -20 8 -20 8 0 M-44 0 L-50 -12 M44 0 L50 -12"),
  drawn("hat", "Sun hat", "M-50 16 C-30 34 30 34 50 16 C38 8 30 8 26 10 C26 -36 -26 -36 -26 10 C-30 8 -38 8 -50 16 M-26 10 C-10 20 10 20 26 10 M-26 0 C-10 10 10 10 26 0"),
  drawn("gift", "Gift", "M-40 -10 H40 V6 H-40 Z M-34 6 V46 H34 V6 M0 -10 V46 M0 -10 C-10 -44 -44 -34 -28 -16 C-20 -8 -8 -10 0 -10 C10 -44 44 -34 28 -16 C20 -8 8 -10 0 -10"),
  drawn("flag", "Flag", "M-34 50 V-48 C-14 -58 8 -34 36 -46 V0 C8 12 -14 -12 -34 -2"),
  drawn("shield", "Shield", "M0 -48 C-12 -38 -28 -36 -42 -36 C-44 8 -30 34 0 48 C30 34 44 8 42 -36 C28 -36 12 -38 0 -48 V48 M-42.5 -6 H42.5"),
  drawn("cap", "Cap", "M-36 14 C-38 -40 34 -40 34 8 M-36 14 C-14 4 14 2 34 8 C48 10 52 20 48 26 C24 16 -14 18 -36 26 Z M0 -29 V6 M0 -29 C-14 -22 -18 -4 -17 9 M0 -29 C12 -22 16 -8 17 6"),
  drawn("shirt", "Shirt", "M-14 -42 C-8 -30 8 -30 14 -42 L30 -36 L48 -8 L32 2 L26 -8 V44 H-26 V-8 L-32 2 L-48 -8 L-30 -36 Z"),
];

const chain = (n, s) => plot(n - 1, (t) => s(-0.5 + (t * (n - 1) + 0.5) / n, 1 / n, Math.round(t * (n - 1)))).flat();
const BORDERS = [
  one("wave", "Wave", plot(16, (t) => [-0.5 + t, -0.24 * Math.sin(T * t)]), { in: 1 }),
  one("loop", "Loop", plot(24, (t) => [-0.5 + t - 0.26 * Math.sin(T * t), 0.18 - 0.4 * (0.5 - 0.5 * Math.cos(T * t))]), { in: 1 }),
  one("scallop", "Scallop", plot(12, (t) => [-0.5 + t, 0.18 - 0.42 * Math.sin(Math.PI * t)]), { in: 1 }),
  one("bolt", "Zigzag bolt", [[-0.5, 0], [-0.25, -0.35], [0, 0.35], [0.25, -0.35], [0.5, 0]], { in: 1 }),
  one("key", "Square hook", [[-0.5, 0.35], [-0.5, -0.35], [0.3, -0.35], [0.3, 0.12], [-0.12, 0.12], [-0.12, -0.08], [-0.12, 0.12], [0.3, 0.12], [0.3, 0.35], [0.5, 0.35]], { in: 1 }),
  drawn("doublewave", "Crossing waves", [plot(24, (t) => [-0.5 + t, -0.22 * Math.sin(T * t)]), plot(24, (t) => [-0.5 + t, 0.22 * Math.sin(T * t)])], true),
  drawn("rope", "Rope", [...path("M-50 -16 H50 M-50 16 H50"), ...chain(4, (x, w) => [plot(8, (t) => [x - w / 2 + w * t, 0.16 * Math.cos(Math.PI * t)])]), ...path("M-50 -16 V16")], true),
  drawn("heartline", "Heart on a line", "M-50 24 C-30 24 -14 30 0 20 C-10 4 -34 -2 -32 -20 C-30 -36 -6 -36 0 -18 C6 -36 30 -36 32 -20 C34 -2 10 4 0 20 C14 30 30 24 50 24", true),
  drawn("steps", "Steps", "M-50 25 H-30 V0 H-10 V-25 H10 V0 H30 V25 H50", true),
  drawn("teeth", "Triangles", "M-50 24 L-25 -24 L0 24 L25 -24 L50 24 Z", true),
  drawn("arches", "Arches", "M-50 28 C-50 -46 50 -46 50 28 M-28 28 C-28 -16 28 -16 28 28 M-50 28 H50", true),
  drawn("curls", "Curls", "M-50 20 C-20 20 10 26 22 2 C30 -18 6 -34 -8 -20 C-20 -6 -2 8 8 -4 M-50 20 H50", true),
  one("scroll", "Running scroll", [...plot(8, (t) => [-0.5 + 0.34 * t, 0.2 - 0.02 * t]), ...plot(30, (t) => { const a = Math.PI * 0.9 + t * 1.55 * T, r = 0.33 - 0.25 * t; return [0.12 + r * Math.cos(a), -0.02 + r * Math.sin(a)]; }), ...plot(30, (t) => { const a = Math.PI * 0.9 + (1 - t) * 1.55 * T, r = 0.33 - 0.25 * (1 - t); return [0.12 + r * Math.cos(a), -0.02 + r * Math.sin(a)]; }), ...plot(8, (t) => [-0.16 + 0.66 * t, 0.18 + 0.12 * Math.sin(Math.PI * t) + 0.02 * t])], { in: 1 }),
  one("loops", "Loops up and down", plot(48, (t) => [-0.5 + t - 0.12 * Math.sin(2 * T * t), (t < 0.5 ? -1 : 1) * 0.2 * (1 - Math.cos(2 * T * t))]), { in: 1 }),
  drawn("beads", "Beads", [[[-0.5, 0], [0.5, 0]], ...chain(3, (x, w) => [ring(x, 0, w * 0.42, 14)])], true),
  drawn("gems", "Diamond row", chain(2, (x, w) => [[[x - w / 2, 0], [x, -0.24], [x + w / 2, 0], [x, 0.24], [x - w / 2, 0]], [[x - w / 4, 0], [x, -0.12], [x + w / 4, 0], [x, 0.12], [x - w / 4, 0]], [[x - w / 2, 0], [x - w / 4, 0]], [[x + w / 4, 0], [x + w / 2, 0]]]), true),
  drawn("fence", "Fence", "M-50 10 H50 M-50 -10 H50 M-36 30 V-22 L-25 -34 L-14 -22 V30 Z M14 30 V-22 L25 -34 L36 -22 V30 Z", true),
  drawn("picot", "Picot edge", "M-50 14 C-44 -8 -26 -8 -20 4 C-32 -26 32 -26 20 4 C26 -8 44 -8 50 14 M-6 -18 C-14 -34 14 -34 6 -18", true),
  drawn("tulips", "Tulip border", "M-50 30 C-36 30 -12 30 0 14 V-6 C-22 -6 -22 -22 -18 -38 L-8 -24 L0 -42 L8 -24 L18 -38 C22 -22 22 -6 0 -6 M0 14 C-14 14 -26 6 -28 -6 C-14 -6 -4 2 0 14 C12 30 36 30 50 30 M0 14 C14 14 26 6 28 -6 C14 -6 4 2 0 14", true),
  drawn("castle", "Battlements", "M-50 20 H-30 V-20 H-10 V20 H10 V-20 H30 V20 H50", true),
  drawn("eyelets", "Eyelets", [...path("M-50 -26 H50 M-50 26 H50 M-50 -26 V26"), ring(-0.25, 0, 0.17, 16), ring(0.25, 0, 0.17, 16), ...path("M-25 -26 V-17 M25 -26 V-17")], true),
  drawn("crossline", "Crosses on a line", "M-50 0 H50 M-40 -20 L-10 20 M-10 -20 L-40 20 M10 -20 L40 20 M40 -20 L10 20", true),
  drawn("arrowline", "Arrow row", chain(3, (x, w) => [[[x - w / 2, 0], [x + w / 2, 0]], [[x - w * 0.2, -0.2], [x + w * 0.35, 0], [x - w * 0.2, 0.2]]]), true),
  drawn("fishbone", "Fishbone", "M-50 0 H50 M-46 -24 L-30 0 L-46 24 M-22 -24 L-6 0 L-22 24 M2 -24 L18 0 L2 24 M26 -24 L42 0 L26 24", true),
  drawn("branch", "Leaf border", [plot(16, (t) => [-0.5 + t, 0.1 * Math.sin(T * t)]), ...leaf(-0.25, 0.1, 0.36, -50, 0.26), ...leaf(0.25, -0.1, 0.36, 50, 0.26)], true),
  drawn("ribbon", "Folded ribbon", "M-50 18 H50 M-50 18 L-25 -18 H0 L-25 18 M0 18 L25 -18 H50 L25 18 M0 -18 L12 0 M-25 -18 L-37 0", true),
  drawn("petalrow", "Petal border", "M-50 22 H50 M-50 22 C-46 -22 -18 -32 -16.6 22 C-14 -40 14 -40 16.6 22 C18 -32 46 -22 50 22", true),
];

export const MOTIF_GROUPS = [
  ["Flowers", FLOWERS], ["Leaves and trees", LEAVES], ["Hearts and stars", HEARTS], ["Shapes", SHAPES], ["Sky and winter", SKY], ["Sea", SEA], ["Animals", ANIMALS], ["Things", THINGS], ["Borders", BORDERS],
].map(([title, items]) => ({ title, items }));
export const MOTIFS = MOTIF_GROUPS.flatMap((g) => g.items);

const byId = new Map(MOTIFS.map((m) => [m.id, m]));
/** A motif by its id, or a drawing of the person's own (which comes as the drawing itself, see own.js). */
export const motifOf = (id) => (id && typeof id === "object" ? asMotif(id) : byId.get(id)) || MOTIFS[0];
