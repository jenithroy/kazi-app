/**
 * Our own repeat patterns, drawn as lines in a tile that is laid side by side. A patterned fill puts its needle holes where its rows cross these lines;
 * a line pattern sews the lines themselves. Sizes are millimetres at 100 %. `shift` moves every other row of tiles sideways by that part of a tile.
 */
import { arc, leaf, moved, path, plot, ring } from "./draw.js";
import { motifOf } from "./motifs.js";

const T = 2 * Math.PI, H = Math.sqrt(3);
const heart = (cx, cy, k) => plot(28, (t) => { const a = t * T; return [cx + k * 16 * Math.sin(a) ** 3, cy - k * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))]; });
const star = (cx, cy, R, r, n = 5) => plot(2 * n, (t) => { const i = Math.round(t * 2 * n), a = (i * Math.PI) / n - Math.PI / 2, q = i % 2 ? r : R; return [cx + q * Math.cos(a), cy + q * Math.sin(a)]; });
const petals = (cx, cy, r, n = 5) => plot(n * 10, (t) => { const a = t * T, q = r * (0.45 + 0.55 * Math.abs(Math.cos((n * a) / 2))); return [cx + q * Math.cos(a - Math.PI / 2), cy + q * Math.sin(a - Math.PI / 2)]; });

/** A tile drawn as a path, in millimetres (see draw.js). */
const tile = (id, label, w, h, d, shift) => ({ id, label, w, h, ...(shift ? { shift } : {}), lines: typeof d === "string" ? path(d, 1) : d });
/** One of our motifs spread out: `size` mm big, the tile w by h. `turn`: degrees; two of them in a tile stand at different angles. */
const spread = (id, label, motif, size, w, h, turn = 0) => tile(id, label, w, h, moved(motifOf(motif).lines, w / 2, h / 2, size, turn), 0.5);
const mixed = (id, label, w, h, ...parts) => tile(id, label, w, h, parts.flatMap(([motif, x, y, size, turn = 0]) => moved(motifOf(motif).lines, x, y, size, turn)));
const row = (w, y, a, n = 24, k = 1, p = 0) => plot(n, (t) => [w * t, y + a * Math.sin(T * (k * t + p))]);

const WAVES = [
  { id: "waves", label: "Waves", w: 8, h: 2.8, lines: [plot(16, (t) => [8 * t, 1.4 + 1.1 * Math.sin(T * t)])] },
  { id: "chevron", label: "Chevrons", w: 6, h: 2.8, lines: [[[0, 0.2], [3, 2.6], [6, 0.2]]] },
  { id: "ogee", label: "Ogee", w: 6, h: 9, lines: [plot(16, (t) => [1.5 - 1.5 * Math.cos(T * t), 9 * t]), plot(16, (t) => [4.5 + 1.5 * Math.cos(T * t), 9 * t])] },
  { id: "grain", label: "Wood grain", w: 16, h: 8, lines: [plot(24, (t) => [16 * t, 1 + 0.5 * Math.sin(T * t)]), plot(24, (t) => [16 * t, 3 + 1.2 * Math.sin(T * t + 0.4)]), plot(24, (t) => [16 * t, 5.6 + 1.5 * Math.sin(T * t + 0.8)]), plot(14, (t) => [8 + 2.2 * Math.cos(T * t), 7.2 + 0.6 * Math.sin(T * t)])] },
  tile("wavelets", "Small waves", 4, 1.9, [row(4, 0.95, 0.6, 14)]),
  tile("swell", "Wide waves", 15, 4.4, [row(15, 2.2, 1.7), row(15, 3.6, 1.7)]),
  tile("wavepairs", "Wave pairs", 9, 5, [row(9, 2.5, 1.9), row(9, 2.5, -1.9)]),
  tile("water", "Water", 9, 4, "M0.4 2.4 Q2.4 0.2 4.4 2.4 M4.8 1.4 Q6.6 -0.4 8.4 1.4", 0.5),
  tile("flames", "Flame stitch", 9, 3, [plot(24, (t) => [9 * t, 5.5 - 5 * Math.abs(Math.sin(Math.PI * t)) ** 0.8])]),
  tile("zigzags", "Double zigzag", 6, 4.4, "M0 0.4 L3 3 L6 0.4 M0 1.6 L3 4.2 L6 1.6"),
  tile("slants", "Slanting lines", 2.4, 2.4, "M0 2.4 L2.4 0"),
  tile("dashes", "Dashes", 5, 2.2, "M0.8 1.1 H3.6", 0.5),
  tile("stripes", "Stripes in pairs", 10, 5, "M0 1 H10 M0 2.2 H10"),
  tile("rain", "Rain", 3.4, 5.4, "M2.6 0.8 L1.2 4.4", 0.5),
  tile("bark", "Bark", 7, 12, "M1 0 C-0.6 4 2.6 8 1 12 M3.4 0.5 C2.2 3.4 5 5 4.2 8 C3.8 9.6 3 10.4 3.4 11.4 M5.6 3 C6.6 5 5.4 7 6 10", 0.5),
  tile("sand", "Sand", 14, 5.6, [row(14, 1, 0.5, 24), row(14, 2.6, 0.7, 24, 1, 0.12), row(14, 4.4, 0.5, 24, 1, 0.3)]),
  tile("loopline", "Loops", 6, 5, [plot(28, (t) => [6 * t - 1.7 * Math.sin(T * t), 2.4 + 1.6 * Math.cos(T * t)])]),
  tile("contours", "Map lines", 14, 11, [[0.4, 0.68, 1].map((k) => plot(30, (t) => { const a = t * T, r = 5 * k * (1 + 0.14 * Math.sin(2 * a + 1) + 0.09 * Math.sin(3 * a)); return [7 + r * 1.15 * Math.cos(a), 5.5 + r * 0.86 * Math.sin(a)]; }))].flat(), 0.5),
  tile("rails", "Twisted lines", 4, 6, "M0 0.6 H4 M0 4 H4 M0.4 4 C1.6 4 2 0.6 3.4 0.6"),
  tile("seaweeds", "Upright waves", 3.6, 9, [plot(20, (t) => [1.8 + 1.1 * Math.sin(T * t), 9 * t])]),
  tile("current", "Current", 16, 6, "M0 3 C4 -1 6 7 10 3 C12 1 14 1 16 3 M2 5.4 C5 3.4 7 8 10 5.6"),
];

const WEAVES = [
  { id: "bricks", label: "Bricks", w: 8, h: 4, shift: 0.5, lines: [[[0, 0], [8, 0]], [[0, 0], [0, 4]]] },
  { id: "basket", label: "Basket", w: 9, h: 9, lines: [[[0, 0], [4.5, 0]], [[0, 1.5], [4.5, 1.5]], [[0, 3], [4.5, 3]], [[4.5, 0], [4.5, 4.5]], [[6, 0], [6, 4.5]], [[7.5, 0], [7.5, 4.5]], [[4.5, 4.5], [9, 4.5]], [[4.5, 6], [9, 6]], [[4.5, 7.5], [9, 7.5]], [[0, 4.5], [0, 9]], [[1.5, 4.5], [1.5, 9]], [[3, 4.5], [3, 9]]] },
  { id: "herringbone", label: "Herringbone", w: 7, h: 2.4, lines: [[[0, 0], [3.5, 2.4]], [[3.5, 2.4], [7, 0]], [[0, 0], [0, 2.4]], [[3.5, 0], [3.5, 2.4]]] },
  { id: "plaid", label: "Plaid", w: 10, h: 10, lines: [[[0, 0], [10, 0]], [[0, 1.2], [10, 1.2]], [[0, 5.6], [10, 5.6]], [[0, 0], [0, 10]], [[1.2, 0], [1.2, 10]], [[5.6, 0], [5.6, 10]]] },
  { id: "steps", label: "Steps", w: 6, h: 6, lines: [[[0, 6], [0, 4], [2, 4], [2, 2], [4, 2], [4, 0], [6, 0]], [[0, 3], [0, 1], [2, 1], [2, -1], [4, -1], [4, -3], [6, -3]]] },
  tile("grid", "Grid", 4, 4, "M0 0 H4 M0 0 V4"),
  tile("windowpane", "Double grid", 7, 7, "M0 0 H7 M0 1 H7 M0 0 V7 M1 0 V7"),
  tile("crosshatch", "Cross hatch", 3.4, 3.4, "M0 0 L3.4 3.4 M3.4 0 L0 3.4"),
  tile("checks", "Checks", 7, 7, "M0 0 H3.5 V3.5 H0 Z M3.5 3.5 H7 V7 H3.5 Z M0 1.2 H3.5 M0 2.4 H3.5 M3.5 4.7 H7 M3.5 5.9 H7"),
  tile("wicker", "Wicker", 8, 5, "M0 0 V5 M1.4 0 V5 M1.4 0.8 H8 M1.4 2.5 H8 M1.4 4.2 H8", 0.5),
  tile("knit", "Knit", 3.4, 2.9, "M0 0 Q0.2 2.2 1.7 3.6 Q3.2 2.2 3.4 0"),
  tile("cable", "Cable", 8, 8, [plot(20, (t) => [3 + 1.7 * Math.sin(T * t), 8 * t]), plot(20, (t) => [3 - 1.7 * Math.sin(T * t), 8 * t]), [[6.2, 0], [6.2, 8]], [[7.8, 0], [7.8, 8]]]),
  tile("quilt", "Quilt", 9, 9, "M0 0 L9 9 M9 0 L0 9 M4.5 -1.3 V1.3 M3.2 0 H5.8"),
  tile("lattice", "Lattice", 8, 8, "M0 1 L7 8 M1 0 L8 7 M0 7 L7 0 M1 8 L8 1"),
  tile("diamondtwill", "Diamond weave", 8, 8, "M4 0 L8 4 L4 8 L0 4 Z M4 1.8 L6.2 4 L4 6.2 L1.8 4 Z"),
  tile("cane", "Cane", 6, 6, "M0 1.8 H6 M0 4.2 H6 M1.8 0 V6 M4.2 0 V6 M0 0 L6 6 M6 0 L0 6"),
  tile("tweed", "Tweed", 8, 4, "M0 0 L2 4 L4 0 L6 4 L8 0 M1 0 L2 2 L3 0 M5 4 L6 2 L7 4"),
  tile("planks", "Planks", 14, 6.6, "M0 0 H14 M0 2.2 H14 M0 4.4 H14 M3 0 V2.2 M10 2.2 V4.4 M6 4.4 V6.6"),
];

const TILES = [
  { id: "diamonds", label: "Diamonds", w: 5, h: 7, lines: [[[0, 3.5], [2.5, 0], [5, 3.5], [2.5, 7], [0, 3.5]]] },
  { id: "honeycomb", label: "Honeycomb", w: 3 * 2, h: H * 2, lines: [[[0, H], [1, H * 2]], [[0, H], [1, 0]], [[1, 0], [3, 0]], [[3, 0], [4, H]], [[4, H], [3, H * 2]], [[4, H], [6, H]]] },
  { id: "scales", label: "Scales", w: 6, h: 3, shift: 0.5, lines: [arc(3, 0, 3, Math.PI, 0, 14)] },
  { id: "fans", label: "Fans", w: 8, h: 4, shift: 0.5, lines: [arc(4, 4, 4, Math.PI, T, 14), arc(4, 4, 2.6, Math.PI, T, 10), arc(4, 4, 1.3, Math.PI, T, 8)] },
  { id: "bubbles", label: "Bubbles", w: 6, h: 5.2, shift: 0.5, lines: [ring(3, 2.6, 2.2)] },
  { id: "keys", label: "Square coils", w: 7, h: 7, lines: [[[0, 0], [7, 0]], [[0, 0], [0, 7]], [[5.6, 7], [5.6, 1.4], [1.4, 1.4], [1.4, 5.6], [4.2, 5.6], [4.2, 2.8], [2.8, 2.8], [2.8, 4.2]]] },
  tile("triangles", "Triangles", 6, 5.2, "M0 5.2 L3 0 L6 5.2 Z", 0.5),
  tile("cubes", "Cubes", 3 * H, 4.5, [[[0, 1.5], [1.5 * H, 0], [3 * H, 1.5], [1.5 * H, 3], [0, 1.5], [0, 4.5]], [[1.5 * H, 3], [1.5 * H, 6]]], 0.5),
  tile("octagons", "Octagons", 8, 8, "M2.4 0 H5.6 L8 2.4 V5.6 L5.6 8 H2.4 L0 5.6 V2.4 Z"),
  tile("plusses", "Pluses", 8, 4, "M2.7 0 H5.3 V1.4 H8 V4 H5.3 V5.4 H2.7 V4 H0 V1.4 H2.7 Z", 0.5),
  tile("rosewindow", "Circles in circles", 6, 6, [ring(3, 3, 3 * Math.SQRT2, 36)]),
  tile("coins", "Touching circles", 6, 6, [ring(3, 3, 3, 28), ring(3, 3, 1.4, 16)]),
  tile("rainbows", "Rainbows", 8, 5, [arc(4, 4.6, 3.8, Math.PI, T, 16), arc(4, 4.6, 2.5, Math.PI, T, 12), arc(4, 4.6, 1.2, Math.PI, T, 8), [[0.2, 4.6], [2.8, 4.6]], [[5.2, 4.6], [7.8, 4.6]]], 0.5),
  tile("nest", "Squares in squares", 8, 8, "M0 0 H8 M0 0 V8 M1.6 1.6 H6.4 V6.4 H1.6 Z M3.2 3.2 H4.8 V4.8 H3.2 Z"),
  tile("bowties", "Bow ties", 7, 5, "M0.4 0.5 L6.6 4.5 V0.5 L0.4 4.5 Z", 0.5),
  tile("kites", "Kites", 6, 8, "M3 0 L6 2.6 L3 8 L0 2.6 Z M3 0 V8 M0 2.6 H6", 0.5),
  tile("arrows", "Arrow heads", 6, 4, "M0 4 L3 0.4 L6 4 M1.6 4 L3 2.3 L4.4 4"),
  tile("raysfan", "Fans with rays", 9, 4.5, [arc(4.5, 4.5, 4.5, Math.PI, T, 18), arc(4.5, 4.5, 1.3, Math.PI, T, 8), ...[-60, -30, 0, 30, 60].map((d) => { const a = ((d - 90) * Math.PI) / 180; return [[4.5 + 1.3 * Math.cos(a), 4.5 + 1.3 * Math.sin(a)], [4.5 + 4.5 * Math.cos(a), 4.5 + 4.5 * Math.sin(a)]]; })], 0.5),
  tile("lanterns", "Lantern tiles", 9, 4.5, moved(motifOf("lantern").lines, 4.5, 4.5, 9), 0.5),
  tile("startiles", "Stars and crosses", 10, 10, [star(5, 5, 5, 3.6, 8), star(5, 5, 2.2, 1.5, 8)]),
  tile("pebbles", "Pebbles", 13, 10, "M1 2.6 C0.4 0.6 4 -0.4 5 1.4 C6 3.4 1.8 5 1 2.6 M6.4 1.8 C7 -0.6 11.8 0 11.6 2.4 C11.4 4.8 5.8 4.6 6.4 1.8 M3.4 6.6 C4.2 4.6 8 4.8 8 7 C8 9.4 2.4 9.6 3.4 6.6 M9.4 6.8 C10 5 13.4 5.2 13.2 7.2 C13 9.4 8.8 9.2 9.4 6.8 M0.4 6.2 C1.6 5.4 2.6 6.4 2 7.8 C1.4 9 -0.8 7.6 0.4 6.2"),
  tile("cracks", "Cracked glaze", 14, 14, "M0 4 L4 6 L8 3 L14 4 M4 6 L3 11 L7 14 M3 11 L0 12 M8 3 L7 0 M8 3 L10 8 L14 12 M10 8 L7 10.4 L3 11 M10 8 L14 7.4 M7 10.4 L8.6 14 M0 7.4 L4 6"),
  tile("spots", "Spots", 13, 10, "M2 1.6 C3.4 0.4 5.6 1.2 5.6 3 M5 4 C4 5.2 1.6 4.8 1.4 3 M8 3.6 C8.8 2 11.4 2.2 11.8 4 M11.4 5.4 C10.4 6.6 8.2 6.2 8 4.8 M4 7.4 C5 6.4 7 7 7 8.4 M6.4 9.4 C5.4 10 3.8 9.4 3.8 8.4 M11 8.4 H12", 0.5),
  tile("maze", "Labyrinth", 10, 10, "M0 0 H7.5 V5 H5 V2.5 H2.5 V7.5 H7.5 M10 2.5 V10 H5 M0 5 V10 M10 0 V2.5 M2.5 10 H5"),
  tile("shields", "Shields", 6, 6, "M0 0.6 Q1.5 1.4 3 0 Q4.5 1.4 6 0.6 C6 4 4.6 5.6 3 7 C1.4 5.6 0 4 0 0.6", 0.5),
  tile("gemtiles", "Cut stones", 8, 7, "M2 1 H6 L7.8 3 L4 6.6 L0.2 3 Z M0.2 3 H7.8 M2 1 L2.8 3 L4 6.6 L5.2 3 L6 1", 0.5),
  tile("pinwheels", "Pinwheels", 8, 8, "M4 4 L0 0 H4 Z M4 4 L8 0 V4 Z M4 4 L8 8 H4 Z M4 4 L0 8 V4 Z"),
  tile("hourglasses", "Hourglasses", 5, 7, "M0.4 0.4 H4.6 L0.4 6.6 H4.6 Z", 0.5),
];

const PLANTS = [
  { id: "leaves", label: "Leaves", w: 8, h: 6, shift: 0.5, lines: leaf(1, 5, 7, -38) },
  { id: "blossom", label: "Blossoms", w: 8, h: 7, shift: 0.5, lines: [petals(4, 3.5, 3), ring(4, 3.5, 0.8, 8)] },
  spread("daisies", "Daisies", "daisy", 7, 9, 8),
  spread("tulips", "Tulips", "tulip", 9, 8.5, 9.5),
  spread("rosettes", "Rosettes", "rosette", 10, 11, 10),
  spread("lotuses", "Lotus", "lotus", 10, 11.5, 7),
  spread("clovers", "Clover", "clover", 8, 9, 9),
  spread("bluebells", "Bellflowers", "bellflower", 9, 9, 10),
  spread("wheat", "Wheat", "wheat", 10, 7, 10.5, 14),
  spread("oaks", "Oak leaves", "oak", 10, 9, 10, 32),
  spread("maples", "Maple leaves", "maple", 10, 11, 10.5, 20),
  spread("firs", "Fir trees", "fir", 9, 8, 9.5),
  spread("heartflowers", "Heart petals", "heartflower", 9, 10, 9),
  tile("trail", "Leaf trail", 14, 8, [row(14, 4, 1.4), ...leaf(3.5, 5.4, 4, -58, 0.28), ...leaf(10.5, 2.6, 4, 58, 0.28), ...leaf(7, 4, 3.4, -78, 0.26, false), ...leaf(0, 4, 3.4, 78, 0.26, false)]),
  tile("ferns", "Ferns", 7, 3, "M3.5 0 V3 M3.5 3 L0.6 0.8 M3.5 3 L6.4 0.8"),
  tile("petalgrid", "Petal net", 6, 6, "M0 0 Q3.9 2.1 6 6 Q2.1 3.9 0 0 M6 0 Q3.9 3.9 0 6 Q2.1 2.1 6 0"),
  tile("feathers", "Feathers", 6, 9, "M3 0 V8.6 M3 1.4 C0.6 2 0.4 6 3 7.6 C5.6 6 5.4 2 3 1.4 M3 3.4 L1.4 2.8 M3 5 L1.1 4.2 M3 6.4 L1.6 5.8 M3 3.4 L4.6 2.8 M3 5 L4.9 4.2 M3 6.4 L4.4 5.8", 0.5),
  tile("seeds", "Seeds", 6, 5, [...leaf(1, 3.8, 3.2, -45, 0.26, false), ...leaf(5.4, 3.6, 2.6, -115, 0.26, false)], 0.5),
  mixed("meadow", "Meadow", 16, 14, ["daisy", 4, 4, 6.4], ["leaf", 12, 3.4, 5.4, -35], ["clover", 12, 10.6, 6.6, 10], ["sprout", 4, 11, 6, -8]),
  mixed("autumn", "Autumn leaves", 20, 16, ["maple", 5, 5, 8.6, -18], ["oak", 15, 4.6, 8.4, 30], ["acorn", 4.6, 12.6, 6, 12], ["ivy", 14.6, 12, 7.6, -14]),
];

const PICTURES = [
  { id: "hearts", label: "Hearts", w: 8, h: 7, shift: 0.5, lines: [heart(4, 3.4, 0.17)] },
  { id: "stars", label: "Stars", w: 8, h: 7, shift: 0.5, lines: [star(4, 3.6, 3, 1.25)] },
  { id: "drops", label: "Drops", w: 5, h: 6, shift: 0.5, lines: [[[2.5, 0.4], ...arc(2.5, 3.8, 1.6, -0.5, Math.PI + 0.5, 14), [2.5, 0.4]]] },
  spread("moons", "Moons", "moon", 7, 7.5, 8, 20),
  spread("snowfall", "Snowflakes", "snow", 9, 10, 9.4),
  spread("paws", "Paws", "paw", 8.6, 9.6, 9, 16),
  spread("butterflies", "Butterflies", "butterfly", 10, 11.6, 9.6, -12),
  spread("birds", "Birds", "bird", 10, 12, 9.4),
  spread("fishes", "Fish", "fish", 9, 10.4, 6.6),
  spread("shells", "Shells", "shell", 9, 10, 9.4),
  spread("bows", "Bows", "bow", 8, 9.4, 8),
  spread("coils", "Spirals", "coil", 7, 7.8, 7.4),
  spread("crowns", "Crowns", "crown", 9, 10.4, 8.4),
  spread("clouds", "Clouds", "cloud", 10, 11.6, 7.4),
  spread("music", "Music notes", "note", 8.4, 10, 9.4, -8),
  spread("anchors", "Anchors", "anchor", 9, 10.4, 10),
  spread("bells", "Bells", "bell", 8.6, 9.4, 9.6, 12),
  spread("cats", "Cats", "cat", 9, 9.6, 9.4),
  spread("cherries", "Cherries", "cherry", 9, 10.4, 10),
  spread("mushrooms", "Mushrooms", "mushroom", 9, 9.8, 10),
  spread("sparks", "Sparks", "star4", 6, 6.6, 6.4),
  mixed("night", "Night sky", 17, 15, ["moon", 4.4, 4.4, 7, 18], ["star", 12.4, 3.4, 4.4, 10], ["star4", 12.6, 11, 6], ["star", 4.4, 11.6, 3.6, -14]),
  mixed("seaside", "Seaside", 21, 19, ["anchor", 5, 5.2, 8.6, -12], ["shell", 15.6, 5, 8], ["fish", 5.4, 14.4, 8.6, -14], ["starfish", 15.6, 14.4, 7.4, 16]),
  mixed("party", "Party", 21, 19, ["balloon", 5, 5.4, 9, -10], ["cupcake", 15.6, 5, 8], ["gift", 5.2, 14.6, 7.6, 8], ["star", 15.6, 14.4, 6.6, 14]),
];

export const PATTERN_GROUPS = [["Waves and lines", WAVES], ["Weaves", WEAVES], ["Tiles", TILES], ["Flowers and leaves", PLANTS], ["Pictures", PICTURES]].map(([title, items]) => ({ title, items }));
export const PATTERNS = PATTERN_GROUPS.flatMap((g) => g.items);

/**
 * The row angle that shows a pressed pattern best. Rows only leave a line of holes where they cross it: a line that runs along the rows is lost, so this is the
 * angle at which the least of the pattern runs near it (upright and slanting angles first, when they are as good).
 */
export function bestRows(art) {
  let best = 45, most = -1;
  for (const angle of [45, 0, 90, 135, 20, 70, 110, 160, 30, 60, 120, 150]) {
    const a = (angle * Math.PI) / 180;
    let got = 0, all = 0;
    for (const l of art.lines) for (let i = 1; i < l.length; i++) { const dx = l[i][0] - l[i - 1][0], dy = l[i][1] - l[i - 1][1], d = Math.hypot(dx, dy); if (d) { all += d; got += d * Math.min(1, Math.abs(dy * Math.cos(a) - dx * Math.sin(a)) / d / 0.45); } }
    if (got / all > most + 0.02) { most = got / all; best = angle; }
  }
  return best;
}

const byId = new Map(PATTERNS.map((p) => [p.id, p]));
/** A pattern by its id, or a drawing of the person's own (which comes as the drawing itself, see own.js). */
export const patternOf = (id) => (id && typeof id === "object" ? id : byId.get(id)) || PATTERNS[0];

/** A lens over the point c: the pattern looks bigger (k > 0) or smaller (k < 0) in the middle and is as drawn from R outwards. */
export function lens(c, R, k) {
  if (!k || !(R > 0)) return (p) => p;
  const b = Math.max(-0.45, Math.min(0.45, k));
  return (p) => { const dx = p[0] - c[0], dy = p[1] - c[1], q = (dx * dx + dy * dy) / (R * R); if (q >= 1) return p; const f = 1 + b * (1 - q); return [c[0] + dx * f, c[1] + dy * f]; };
}

/**
 * The pattern's lines all over a box, in the design's millimetres.
 * @param {object} art  one of PATTERNS
 * @param {object} o  box [x0, y0, x1, y1], size (1 = 100 %), angle (degrees), bulge (-1..1, see lens), wide (the width of the drawing against its height, 1 as it is),
 *   gapX, gapY (mm between one tile and the next), aside (how far every other row lies aside, as a part of a tile; null: as it is drawn)
 */
export function patternLines(art, { box, size = 1, angle = 0, bulge = 0, wide = 1, gapX = 0, gapY = 0, aside = null }) {
  const c = Math.cos((angle * Math.PI) / 180), s = Math.sin((angle * Math.PI) / 180);
  const ox = (box[0] + box[2]) / 2, oy = (box[1] + box[3]) / 2;
  const R = Math.hypot(box[2] - box[0], box[3] - box[1]) / 2;
  const sx = size * wide, w = art.w * sx + gapX, h = art.h * size + gapY, shift = aside == null ? art.shift || 0 : aside;
  const reach = R * (bulge < 0 ? 1.5 : 1) + Math.max(w, h);
  const nx = Math.ceil(reach / w) + 1, ny = Math.ceil(reach / h) + 1;
  const warp = lens([ox, oy], R, bulge * 0.45);
  const out = [];
  const pad = Math.max(w, h);
  for (let j = -ny; j <= ny; j++) {
    const dx = shift ? (((j * shift) % 1) + 1) % 1 * w : 0; // (a third aside: every third row is in line again)
    for (let i = -nx; i <= nx; i++) {
      for (const line of art.lines) {
        const pts = line.map(([x, y]) => { const u = x * sx + i * w + dx, v = y * size + j * h; return warp([ox + u * c - v * s, oy + u * s + v * c]); });
        let hit = false;
        for (const p of pts) if (p[0] >= box[0] - pad && p[0] <= box[2] + pad && p[1] >= box[1] - pad && p[1] <= box[3] + pad) { hit = true; break; }
        if (hit) out.push(pts);
      }
    }
  }
  return out;
}
