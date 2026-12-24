/**
 * Every stitch beyond the engine's own (auto, tatami, satin, running, bean): what it is called, what can be set, and the function that makes it. The settings
 * panel is drawn from these lists, and the engine sews from them, so a new stitch is one entry here and one function.
 *
 * A setting is { key, label, kind, value (its default), ... }: kind "number" (min, max, step, digits, unit), "choice" (options), "toggle", "colour", or "art"
 * (set: "patterns" | "motifs"). An object keeps its own values in fill.params[id] or stroke.params[id]. `when(settings, { open })` says whether a setting would do anything (if not, the
 * panel leaves it out), and `brings(settings)` which others a switch sets along with itself.
 *
 * A stitch with `steps` is sewn in several goes with machine stops between them, for a person to lay or cut cloth (see cloth.js); its function is then given which step to make.
 *
 * `uses` names the general settings of a fill that count for this stitch as well: angle, spacing, stitchLen, pullComp. `solid` stitches hide the cloth, so they
 * get an underlay unless the person says otherwise; the open ones get none. `names` gives a general setting another name (and a hint) where it means something else.
 *
 * A setting with `rows` says how close the rows lie, and follows the density of the whole design: with 2 it is counted as the trade does, two rows to it (density.js), with 1 it is the
 * distance from one line to the next. The functions, `pitch` and `per` are given the distance from one row to the very next in either case.
 */
import { islandsOf, ringArea } from "../../geometry/poly.js";
import { offsetRings } from "../../geometry/clip.js";
import { beanAlong } from "../path.js";
import { stepOf } from "../density.js";
import { Region } from "./region.js";
import { MOTIF_GROUPS, MOTIFS } from "./art/motifs.js";
import { PATTERN_GROUPS, PATTERNS } from "./art/patterns.js";
import { isOwn, wholeArt } from "./art/own.js";
import { blend, fading, feathered, handSewn, patterned, raised, wideSatin, zigzag } from "./rows.js";
import { centreOf, contour, follow, ripple } from "./rings.js";
import { curved, radial, steering, turning } from "./flow.js";
import { betweenSides } from "./pairs.js";
import { crossStitch, linePattern, net } from "./lattice.js";
import { stipple } from "./meander.js";
import { knotFill, motifFill } from "./motif.js";
import { applique, appliqueSteps, buttonholeLine, cordLine, cordSteps, cutwork, cutworkSteps } from "./cloth.js";
import { backLine, blanketLine, chainLine, inOneLine, knotLine, motifLine, parallelLine, penLine, raisedLine, squareLine, stemLine, zigzagLine } from "./lines.js";
import { linkedLines, singleStitches } from "./linked.js";
import { linkedSatin } from "./columns.js";

const mm = (key, label, min, max, value, step = 0.1, hint) => ({ key, label, kind: "number", min, max, value, step, digits: step < 0.1 ? 2 : step < 1 ? 1 : 0, unit: "mm", hint });
const num = (key, label, min, max, value, unit = "", step = 1, hint) => ({ key, label, kind: "number", min, max, value, step, digits: step < 1 ? 1 : 0, unit, hint });
const pick = (key, label, value, options, hint) => ({ key, label, kind: "choice", value, options: options.map(([v, l]) => ({ value: v, label: l })), hint });
const flag = (key, label, value, hint) => ({ key, label, kind: "toggle", value, hint });
const art = (label, set, value, key = "art") => ({ key, label, kind: "art", set, value });
/** A setting that is only asked for when it does something: `test` is given the other settings, and { open: false } when it is about closed lines only. */
const when = (test, p) => ({ ...p, when: test });
const hasEnds = (s, at) => !at || at.open !== false;
/** One of the finer settings: the panel keeps them folded away. */
const more = (p) => ({ ...p, more: true });

const rows = (n, setting) => ({ ...setting, rows: n });
const density = (v) => rows(2, mm("density", "Density", 0.2, 3, v, 0.02, "The distance between two stitches that go the same way. 0.40 is usual and covers the cloth."));
const longest = (v) => mm("longest", "Longest stitch", 2, 12, v, 0.5);
const length = (v, label = "Stitch length") => mm("len", label, 0.8, 7, v, 0.1);
const turn = (v = 0) => num("turn", "Turn", -180, 180, v, "°");
const bulge = num("bulge", "Bulge", -100, 100, 0, "%");
const thread = pick("thread", "Lines sewn", "twice", [["once", "Once"], ["twice", "Twice"], ["bold", "Three times"]]);
const centre = [num("cx", "Centre, across", -70, 70, 0, "%"), num("cy", "Centre, down", -70, 70, 0, "%")];
const curve = more(pick("curve", "Fades", "smooth", [["smooth", "Gently"], ["even", "Evenly"], ["early", "Early"], ["late", "Late"], ["steps", "In steps"], ["waves", "In waves"]]));
/** How a pattern is set out, beside its size and turn. */
const spread = [
  more(num("wide", "Width to height", 40, 250, 100, "%", 5, "Under 100 the pattern is narrower than it is drawn, over 100 it is wider")), more(mm("gapX", "Gap across", 0, 40, 0, 0.5)), more(mm("gapY", "Gap down", 0, 40, 0, 0.5)),
  more(pick("aside", "Every other row", "own", [["own", "As drawn"], ["none", "In line"], ["half", "Half aside"], ["third", "A third aside"]])),
];
/** A pattern in the needle holes of a satin. */
const inSatin = [flag("press", "A pattern in it", false, "The needle goes down along the lines of a pattern, so it shows in the shine"), when((s) => s.press, art("Pattern", "patterns", "scales")), when((s) => s.press, num("size", "Pattern size", 40, 400, 150, "%", 5)), when((s) => s.press, turn())];
/** (Switched on, the second motif is never the same as the first: nothing would seem to happen.) */
const two = [{ ...flag("two", "Two in turn", false), brings: (s) => (s.art2 === s.art ? { art2: s.art === "heart" ? "daisy" : "heart" } : null) }, when((s) => s.two, art("Second motif", "motifs", "heart", "art2"))];
const denseAt = pick("dense", "Closest at", "end", [["end", "Start"], ["start", "End"], ["middle", "Middle"], ["edges", "Both edges"]]);

export const FILL_STITCHES = [
  { id: "wide", group: "Solid", label: "Wide satin", hint: "Shiny rows straight across a shape of any width.", solid: true, uses: ["angle", "pullComp"], make: wideSatin,
    params: [density(0.36), longest(7), ...inSatin], pitch: (s) => s.density, len: (s) => s.longest * 0.6 },
  { id: "raised", group: "Solid", label: "Raised satin", hint: "Satin over its own padding, so it stands up.", solid: false, uses: ["angle", "pullComp"], make: raised,
    params: [density(0.36), num("layers", "Padding layers", 1, 5, 2), mm("step", "Step between layers", 0.2, 2, 0.6), longest(7), ...inSatin], pitch: (s) => s.density / (1 + s.layers * 0.5), len: (s) => s.longest * 0.6 },
  { id: "patterned", group: "Solid", label: "Patterned fill", hint: "A flat fill with a pattern pressed into it by the needle holes.", solid: true, uses: ["angle", "spacing", "stitchLen", "pullComp"], names: { stitchLen: ["Longest stitch", "The pattern sets the needle holes. Where it has none, no stitch is longer than this"] }, make: patterned,
    params: [art("Pattern", "patterns", "waves"), num("size", "Size", 40, 400, 100, "%", 5), turn(), ...spread, more(bulge)], pitch: (s, c) => c.spacing, len: (s, c) => c.stitchLen * 0.7 },
  { id: "turning", group: "Solid", label: "Turning satin", hint: "Satin rows that swing from one angle to another. Draw direction lines to steer them.", solid: true, uses: ["angle", "pullComp"], guides: "lines", make: turning,
    params: [num("turn", "Turn", -170, 170, 60, "°"), density(0.36), longest(7), ...inSatin.slice(0, 3), when((s) => s.press, { ...turn(), key: "artTurn", label: "Turn of the pattern" })], pitch: (s) => s.density * 0.8, len: (s) => s.longest * 0.6 },
  { id: "radial", group: "Solid", label: "Sunburst", hint: "Rays from a point to the edge.", solid: true, uses: ["pullComp"], make: radial,
    params: [density(0.36), longest(7), mm("hole", "Open middle", 0, 60, 0, 0.5), ...centre], pitch: (s) => s.density * 0.8, len: (s) => s.longest * 0.6 },
  { id: "contour", group: "Solid", label: "Contour", hint: "Lines that follow the outline inwards.", solid: true, uses: ["pullComp"], make: contour,
    params: [rows(1, mm("gap", "Distance between lines", 0.2, 8, 0.25, 0.05)), length(2.5), pick("style", "Lines", "spiral", [["spiral", "One spiral"], ["rings", "Separate rings"]]), pick("corners", "Corners", "round", [["round", "Round"], ["sharp", "Sharp"]]), pick("from", "Begin", "outside", [["outside", "At the edge"], ["inside", "In the middle"]])],
    pitch: (s) => s.gap, len: (s) => s.len * 0.8 },
  { id: "pairs", group: "Solid", label: "Satin by pairs", hint: "Satin from side to side, across from pair to pair of points. The Satin by pairs tool draws it; direction lines are the pairs.", solid: true, uses: ["pullComp"], guides: "lines", make: betweenSides, params: [density(0.36), longest(7), ...inSatin.slice(0, 3), when((s) => s.press, { ...turn(), key: "artTurn", label: "Turn of the pattern" })], pitch: (s) => s.density, len: (s) => s.longest * 0.6 },
  { id: "curved", group: "Solid", label: "Curved rows", hint: "Rows that bend or wave. Draw a line for them to follow.", solid: true, uses: ["angle", "spacing", "stitchLen", "pullComp"], guides: "curve", make: curved,
    params: [num("bend", "Bend", -100, 100, 50, "%"), num("waves", "Waves", 0.5, 8, 0.5, "", 0.5)], pitch: (s, c) => c.spacing, len: (s, c) => c.stitchLen * 0.7 },
  { id: "feathered", group: "Solid", label: "Feathered edge", hint: "Rows that end unevenly: fur, grass, torn paper.", solid: false, uses: ["angle", "spacing", "stitchLen", "pullComp"], make: feathered,
    params: [mm("depth", "Depth", 0.5, 25, 4, 0.5), pick("side", "Side", "both", [["both", "Both"], ["start", "Start"], ["end", "End"]])], pitch: (s, c) => c.spacing, len: (s, c) => c.stitchLen },
  { id: "hand", group: "Solid", label: "Hand look", hint: "Long and short stitches that do not quite line up.", solid: true, uses: ["angle", "spacing", "stitchLen", "pullComp"], make: handSewn,
    params: [num("loose", "How loose", 0, 100, 50, "%", 5)], pitch: (s, c) => c.spacing * 0.85, len: (s, c) => c.stitchLen },
  { id: "blend", group: "Solid", label: "Two-colour blend", hint: "One colour fades into another.", solid: true, uses: ["angle", "spacing", "stitchLen", "pullComp"], make: blend,
    params: [{ key: "colour2", label: "Second colour", kind: "colour", value: "#f2c14e" }, { ...denseAt, label: "First colour at" }, curve], layers: (s) => [null, s.colour2], pitch: (s, c) => c.spacing, len: (s, c) => c.stitchLen },

  { id: "fading", group: "Open", label: "Fading rows", hint: "Rows that lie close at one side and open up towards the other.", solid: false, uses: ["angle", "stitchLen", "pullComp"], make: fading,
    params: [denseAt, rows(2, mm("near", "Density, closest", 0.2, 6, 0.4, 0.05)), rows(2, mm("far", "Density, widest", 0.5, 16, 4)), curve], pitch: (s) => (s.near + s.far) / 2.6, len: (s, c) => c.stitchLen },
  { id: "zigzag", group: "Open", label: "Open zigzag", hint: "A quick, light cover from edge to edge.", solid: false, uses: ["angle", "pullComp"], make: zigzag,
    params: [mm("gap", "Distance between points", 0.6, 10, 2), longest(8)], pitch: (s) => s.gap / 2, len: (s) => s.longest * 0.6 },
  { id: "ripple", group: "Open", label: "Ripples", hint: "Rings or a spiral round a point.", solid: false, uses: [], make: ripple,
    params: [mm("gap", "Distance between lines", 0.4, 12, 1.6), length(2.5), pick("style", "Lines", "spiral", [["spiral", "Spiral"], ["rings", "Rings"]]), ...centre], pitch: (s) => s.gap, len: (s) => s.len * 0.8 },
  { id: "net", group: "Open", label: "Net", hint: "Straight lines crossing: squares, diamonds or triangles.", solid: false, uses: [], make: net,
    params: [pick("style", "Mesh", "square", [["square", "Squares"], ["diamond", "Diamonds"], ["triangle", "Triangles"], ["lines", "Lines one way"]]), mm("gap", "Mesh size", 1, 30, 4, 0.5), turn(45), thread, length(2.5), bulge], pitch: (s) => s.gap / 5, len: (s) => s.len },
  { id: "linework", group: "Open", label: "Line pattern", hint: "One of the patterns, sewn as fine lines.", solid: false, uses: [], make: linePattern,
    params: [art("Pattern", "patterns", "honeycomb"), num("size", "Size", 40, 600, 150, "%", 5), turn(), thread, length(2), ...spread, more(bulge)], pitch: (s) => (0.6 * s.size) / 100, len: (s) => s.len },
  { id: "cross", group: "Open", label: "Cross stitch", hint: "Crosses on a grid, the same leg always on top.", solid: false, uses: [], make: crossStitch,
    params: [mm("cell", "Cross size", 1, 8, 2), num("strands", "Strands", 1, 4, 2), pick("style", "Stitch", "cross", [["cross", "Full cross"], ["half", "Half cross"], ["back", "Half, other way"], ["upright", "Upright cross"], ["star", "Double cross"]]), more(num("tall", "Height to width", 50, 200, 100, "%", 5))], pitch: (s) => (s.cell * Math.min(1, s.tall / 100)) / ((s.style === "star" ? 5 : 2.6) * s.strands), len: (s) => s.cell * (s.style === "upright" ? 1 : 1.4) * Math.min(1, s.tall / 100) },
  { id: "stipple", group: "Open", label: "Stipple", hint: "One line that wanders over the shape and never crosses itself.", solid: false, uses: [], make: stipple,
    params: [mm("gap", "Loop size", 1.2, 20, 2.2), pick("line", "Line", "run", [["run", "Running"], ["bean", "Heavy"], ["back", "Back stitch"], ["stem", "Rope"], ["chain", "Chain"]]), when((s) => s.line !== "stem", length(1.8)), num("variant", "Another path", 1, 50, 1)], pitch: (s) => s.gap * 0.8, len: (s) => s.len * (s.line === "run" ? 0.8 : 0.3) },
  { id: "motif", group: "Open", label: "Motifs", hint: "Small drawings set out in rows.", solid: false, uses: [], make: motifFill,
    params: [art("Motif", "motifs", "daisy"), ...two, mm("size", "Size", 3, 60, 8, 0.5), mm("gapX", "Gap across", -10, 40, 1.5, 0.5), mm("gapY", "Gap down", -10, 40, 1.5, 0.5), turn(), flag("shift", "Every other row aside", true), flag("mirror", "Mirror every other one", false), pick("edge", "At the edge", "whole", [["whole", "Whole ones only"], ["cut", "Cut to the shape"]]), pick("join", "Between motifs", "auto", [["auto", "As it suits"], ["run", "Sew across"], ["cut", "Cut the thread"]]), flag("bold", "Heavy line", false), length(2)],
    pitch: (s) => Math.max(1, s.size / 3), len: (s) => s.len * (s.bold ? 0.3 : 0.8) },
  { id: "knots", group: "Open", label: "Knots", hint: "Raised dots set out in rows.", solid: false, uses: [], make: knotFill,
    params: [mm("size", "Dot size", 0.8, 5, 1.6), mm("gap", "Distance between dots", 1.5, 25, 4), turn()], pitch: (s) => (s.gap * s.gap) / (6 * s.size), len: () => 1.5 },

  { id: "applique", group: "Cloth", label: "Appliqué", hint: "A piece of cloth, sewn down and edged. The machine stops for you to lay and trim it.", solid: false, uses: [], make: applique, steps: appliqueSteps,
    params: [{ key: "cloth", label: "Cloth", kind: "colour", value: "#d8c3a5" }, pick("piece", "The piece is", "trim", [["trim", "Trimmed on the machine"], ["cut", "Cut out before"]]),
      flag("place", "First a line that shows where it goes", true), when((s) => s.place, mm("room", "That line outside the edge", 0, 5, 0.5)), when((s) => s.piece === "trim" || s.hold !== "zigzag", mm("inset", "Sewn down inside the edge", 0.2, 4, 0.6)),
      pick("hold", "Then held by", "zigzag", [["zigzag", "Zigzag"], ["run", "A line"], ["none", "Nothing more"]]), when((s) => s.hold === "zigzag", mm("width", "Zigzag width", 0.8, 5, 1.6)), when((s) => s.hold === "zigzag", mm("gap", "Zigzag points apart", 0.8, 8, 2))],
    pitch: () => 4, len: () => 2.5 },
  { id: "cutwork", group: "Cloth", label: "Cutwork", hint: "A hole with a sewn edge. The machine stops for you to cut the cloth out.", solid: false, uses: [], make: cutwork, steps: cutworkSteps,
    params: [num("lines", "Lines round the hole", 1, 4, 2), pick("bars", "Across the hole", "none", [["none", "Nothing"], ["bars", "Bars"], ["net", "Bars both ways"]]), ...[mm("gap", "Bars apart", 3, 40, 8, 0.5), mm("bar", "Bar width", 0.8, 4, 1.4), turn(45)].map((p) => when((s) => s.bars !== "none", p))],
    pitch: (s) => (s.bars === "none" ? 4 : Math.min(4, (s.gap * 0.15) / (s.bars === "net" ? 1.4 : 0.8))), len: () => 2.5 },
];

/** Does a fill hide what lies under it? (An open one shows the cloth, and so does a solid one with its rows set far apart.) */
export function hidesCloth(type, own, ctx) {
  return (type.solid || type.id === "raised") && type.pitch(sewnAs(type, own, ctx.percent), ctx) < 0.36;
}

const side = pick("side", "Side", "centre", [["left", "Outside"], ["centre", "Both"], ["right", "Inside"]]);
const outIn = pick("side", "Side", "left", [["left", "Outside"], ["right", "Inside"]]);
const width = (v, max = 11) => mm("width", "Width", 0.4, max, v);

export const LINE_STITCHES = [
  { id: "back", label: "Back stitch", hint: "Heavy separate strokes, end to end.", make: backLine, params: [length(3.2, "Stroke length"), pick("strokes", "Strokes", 3, [[1, "1"], [3, "3"], [5, "5"]]), when((s) => s.strokes > 1, width(0.5, 2)), num("overlap", "Overlap", 0, 50, 0, "%", 5)], extent: (s) => s.width, per: (s) => (3 * s.strokes) / s.len },
  { id: "stem", label: "Rope", hint: "Slanting strokes that overlap, like stem stitch.", make: stemLine, params: [width(1.4, 6), mm("gap", "Distance between strokes", 0.4, 6, 1), num("angle", "Slant", 15, 70, 35, "°"), pick("strands", "Strands", 1, [[1, "1"], [3, "2"], [5, "3"]])], extent: (s) => s.width, per: (s) => (s.strands + 1) / s.gap },
  { id: "chain", label: "Chain", hint: "Links one in the next.", make: chainLine, params: [length(3, "Link length"), width(1.6, 5)], extent: (s) => s.width, per: (s) => 12 / s.len },
  { id: "zigzag", label: "Zigzag", hint: "An open zigzag.", make: zigzagLine, params: [width(3), mm("gap", "Distance between points", 0.6, 12, 2), side], extent: (s) => (s.side === "centre" ? s.width : s.width * 2), per: (s) => 2 / s.gap },
  { id: "square", label: "Battlement", hint: "Square teeth, up and down.", make: squareLine, params: [width(3), mm("gap", "Tooth width", 0.8, 12, 2), side], extent: (s) => (s.side === "centre" ? s.width : s.width * 2), per: (s) => 2 / s.gap },
  { id: "blanket", label: "Blanket", hint: "A line with a tooth at every step, as round an applique.", make: blanketLine, params: [width(3), mm("gap", "Distance between teeth", 1, 15, 3), outIn, pick("shape", "Teeth", "straight", [["straight", "Straight"], ["vee", "V"]])], extent: (s) => s.width * 2, per: (s) => 3 / s.gap },
  { id: "parallel", label: "Side by side", hint: "Two to four lines next to each other.", make: parallelLine, params: [num("count", "Lines", 2, 4, 2), mm("gap", "Distance", 0.5, 8, 1.2), length(2.5)], extent: (s) => s.gap * (s.count - 1), per: (s) => s.count / s.len },
  { id: "linked", label: "Linked lines", hint: "Sewn there and back. Lines that touch are sewn in one go, without a cut.", make: (line, closed, s) => linkedLines([closed ? [...line, line[0]] : line], s), whole: linkedLines, params: [length(2.5), pick("thread", "Each line", "twice", [["twice", "There and back"], ["bold", "Three times"], ["once", "Once"]], "Once: back only where there is no other way")], extent: () => 0.4, per: (s) => (s.thread === "bold" ? 3 : s.thread === "once" ? 1.2 : 2) / s.len },
  { id: "column", label: "Linked satin", hint: "Satin lines joined under their own stitches: a drawing or a letter is sewn in one go.", make: (line, closed, s) => linkedSatin([closed ? [...line, line[0]] : line], s), whole: linkedSatin, params: [width(1.4, 7), density(0.36), when(hasEnds, flag("square", "Full ends", true))], extent: (s) => s.width, per: (s) => 2 / s.density + 0.5 },
  { id: "single", label: "Single stitches", hint: "Every point of the line is a needle hole.", hidden: true, make: (line, closed) => singleStitches([closed ? [...line, line[0]] : line]), whole: singleStitches, params: [], extent: () => 0.4, per: () => 0.5 },
  { id: "motif", label: "Motifs", hint: "A small drawing again and again along the line.", make: motifLine, params: [art("Motif", "motifs", "leaf"), ...two, mm("size", "Size", 3, 60, 7, 0.5), when((s) => !inOneLine(s), mm("gap", "Gap", 0, 30, 1, 0.5)), when(inOneLine, mm("apart", "Gap", 0, 30, 0, 0.5)), flag("mirror", "Mirror every other one", false), flag("flip", "Turn over", false), flag("bold", "Heavy line", false), length(1.8)], extent: (s) => s.size, per: (s) => (s.bold ? 9 : 3) / s.len },
  { id: "knots", label: "Knots", hint: "Raised dots along the line.", make: knotLine, params: [mm("size", "Dot size", 0.8, 5, 1.6), mm("gap", "Distance between dots", 1, 25, 2.4)], extent: (s) => s.size, per: (s) => (6 * s.size) / Math.max(s.gap, s.size) },
  { id: "pen", label: "Pen line", hint: "Satin that is thick and thin, as if drawn with a broad pen.", make: penLine, params: [width(3), mm("thin", "Thinnest", 0.4, 6, 0.8), pick("mode", "Changes with", "pen", [["pen", "Direction"], ["swell", "Length"]]), when((s) => s.mode === "pen", num("pen", "Pen angle", -90, 90, 40, "°")), when((s) => s.mode === "swell", mm("wave", "Swell length", 4, 100, 20, 1)), density(0.38)], extent: (s) => s.width, per: (s) => 1 / s.density },
  { id: "raised", label: "Raised satin", hint: "A satin line on its own padding.", make: raisedLine, params: [width(3), num("layers", "Padding layers", 1, 3, 2), density(0.38)], extent: (s) => s.width, per: (s) => 1 / s.density + 1.7 * s.layers },
  { id: "cord", label: "Cord", hint: "A cord, ribbon or wire laid on the line and held by a zigzag. The machine stops for you to lay it.", make: cordLine, steps: cordSteps,
    params: [mm("width", "Cord width", 0.6, 10, 3), mm("gap", "Zigzag points apart", 1, 12, 3), flag("place", "First a line that shows where it goes", true), { key: "colour", label: "Cord", kind: "colour", value: "#c9a227" }],
    extent: (s) => s.width + 1, per: (s) => 2 / s.gap + 0.4 },
  { id: "buttonhole", label: "Buttonhole", hint: "The line is the slit, or a row of buttonholes lies along it.", make: buttonholeLine,
    params: [when(hasEnds, pick("layout", "The line is", "one", [["one", "One buttonhole"], ["row", "A row of them"]])), pick("style", "Far end", "straight", [["straight", "Bar"], ["round", "Round"], ["keyhole", "Eyelet"]]), mm("leg", "Side width", 0.8, 4, 1.8),
      mm("open", "Room for the cut", 0.4, 3, 1), mm("bar", "Bar length", 0.6, 5, 1.6), when((s) => s.style === "keyhole", mm("eye", "Eyelet size", 1, 8, 3)), density(0.4),
      ...[num("count", "How many in a row", 1, 24, 4), mm("size", "Slit length in a row", 4, 60, 16, 0.5), num("turn", "Turn in a row", -180, 180, 90, "°")].map((p) => when((s, at) => s.layout === "row" || !hasEnds(s, at), p))],
    extent: (s) => (s.layout === "row" ? s.size + 2 * s.bar : 2 * s.leg + s.open), per: (s) => (s.layout === "row" ? 2 : 2.4 / s.density) },
];

const FILLS = new Map(FILL_STITCHES.map((t) => [t.id, t])), LINES = new Map(LINE_STITCHES.map((t) => [t.id, t]));
export const fillStitch = (id) => FILLS.get(id) || null;
export const lineStitch = (id) => LINES.get(id) || null;
export const ART = { patterns: PATTERNS, motifs: MOTIFS };
export const ART_GROUPS = { patterns: PATTERN_GROUPS, motifs: MOTIF_GROUPS };
const ART_IDS = { patterns: new Set(PATTERNS.map((a) => a.id)), motifs: new Set(MOTIFS.map((a) => a.id)) };
/** A pattern or a motif: one of ours by its name, or a person's own, by its name on the page and as the drawing itself in the engine (art/own.js). */
const artOr = (set, v, usual) => (v && typeof v === "object" ? wholeArt(v) || usual : ART_IDS[set].has(v) || isOwn(v) ? v : usual);

/** A stitch's settings for one object: its own values where they make sense, else the defaults. No value, however wrong, gets past here. */
export function settingsFor(type, own) {
  const out = {};
  for (const p of type.params) {
    const v = own ? own[p.key] : undefined;
    if (p.kind === "number") { const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v; out[p.key] = typeof n === "number" && Number.isFinite(n) ? Math.min(p.max, Math.max(p.min, n)) : p.value; if (p.step >= 1 && p.unit === "") out[p.key] = Math.round(out[p.key]); }
    else if (p.kind === "toggle") out[p.key] = typeof v === "boolean" ? v : p.value;
    else if (p.kind === "choice") out[p.key] = p.options.some((o) => o.value === v) ? v : p.value;
    else if (p.kind === "art") out[p.key] = artOr(p.set, v, p.value);
    else if (p.kind === "colour") out[p.key] = /^#[0-9a-f]{6}$/i.test(v || "") ? v : p.value;
  }
  return out;
}

/** The same as the functions sew by it: how close the rows lie is the distance from one to the very next, with `percent` % of the usual number of stitches. */
export function sewnAs(type, own, percent = 100) {
  const s = settingsFor(type, own);
  for (const p of type.params) if (p.rows) s[p.key] = p.rows === 2 ? stepOf(s[p.key], percent) : Math.max(0.1, (s[p.key] * 100) / percent);
  return s;
}

const finite = (pts) => pts.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));

/**
 * Sew one island (its outer ring and holes) with one of the fills.
 * @param {object} ctx  start, angle, spacing (from one row to the very next), stitchLen, pullComp, percent (the density of the whole design), layer (or step), guides, centre, edge ({ out, into }: how far the object's outline reaches on both sides of the edge, mm)
 * @returns {{ pts: number[][], under?: boolean }[]}
 */
export function sewFill(type, shape, own, ctx) {
  const made = type.make(new Region(shape), sewnAs(type, own, ctx.percent), { seed: 1, sewLine: plainOr, ...ctx });
  return made.map((r) => (Array.isArray(r) ? { pts: r } : r)).filter((r) => r.pts.length > 1 && finite(r.pts));
}

/**
 * What steers a fill in this shape now, for showing it on the canvas: { lines, centre }. `lines` are the direction lines its settings come to (none are drawn yet), `centre` the
 * point a round fill is built about; each only for the fills that have one.
 */
export function steersFill(type, shape, own, { angle = 45, centre = null } = {}) {
  const region = new Region(shape), s = settingsFor(type, own);
  return {
    lines: type.guides ? steering(type.id, region, s, { angle }) : [],
    centre: type.params.some((p) => p.key === "cx") ? centreOf(region, s, { centre }) : null,
  };
}

/** A line sewn as one of the line stitches with their usual settings (the wandering line of a stipple). */
function plainOr(id, line, len) {
  if (id === "bean") return beanAlong(line, { len, dev: 0.12 });
  const t = lineStitch(id);
  if (!t) return follow(line, { len, dev: 0.12 });
  return t.make(line, false, sewnAs(t, t.params.some((p) => p.key === "len") ? { len: Math.max(1.6, len) } : {}))[0];
}

/** Sew an open line with one of the line stitches (`step`: which one, of a stitch sewn in steps). */
export function sewLine(type, line, own, step = 0, percent = 100) {
  return type.make(line, false, sewnAs(type, own, percent), step).filter((p) => p.length > 1 && finite(p));
}

/** Sew lines that belong together at once, with a stitch that can (`whole`): in the order it finds best, or, for single stitches, just as they are. */
export function sewWhole(type, lines, own, { start = null, percent = 100 } = {}) {
  return type.whole(lines, sewnAs(type, own, percent), { start }).filter((p) => p.length > 1 && finite(p));
}

/** Sew the outline of a shape with one of the line stitches; `position` puts it on the edge, inside or outside it. */
export function sewOutline(type, rings, own, { position = "center", start = null, step = 0, percent = 100 } = {}) {
  const s = sewnAs(type, own, percent), runs = [];
  let at = start;
  const off = position === "inside" ? -type.extent(s) / 2 : position === "outside" ? type.extent(s) / 2 : 0;
  for (const { outer, holes } of islandsOf(rings)) {
    let shape = [outer, ...holes];
    if (off) { const moved = offsetRings(shape, off, { join: "miter" }); if (moved.length) shape = moved; }
    for (const ring of shape) {
      if (ring.length < 3 || ringArea(ring) < 0.2) continue;
      let k = 0;
      if (at) ring.forEach((p, i) => { if ((p[0] - at[0]) ** 2 + (p[1] - at[1]) ** 2 < (ring[k][0] - at[0]) ** 2 + (ring[k][1] - at[1]) ** 2) k = i; });
      // every ring runs the same way round, so "outside" is the same side for all of them (a hole's outside is its middle)
      let line = [...ring.slice(k), ...ring.slice(0, k)];
      let a = 0;
      for (let i = 0, n = line.length; i < n; i++) { const p = line[i], q = line[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; }
      if (a > 0 === (ring === shape[0] || !holes.length || !holes.includes(ring))) { /* the left of the line is the outside */ } else line = [line[0], ...line.slice(1).reverse()];
      for (const pts of type.make(line, true, s, step)) if (pts.length > 1 && finite(pts)) { runs.push(pts); at = pts[pts.length - 1]; }
    }
  }
  return runs;
}

/** About how many stitches a fill comes to (for turning down a design no machine could sew). */
export const guessFill = (type, own, area, ctx) => { const s = sewnAs(type, own, ctx.percent); return (area / Math.max(0.02, type.pitch(s, ctx) * type.len(s, ctx))) * 1.4; };
export const guessLine = (type, own, length, percent = 100) => type.per(sewnAs(type, own, percent)) * length * 1.2;
