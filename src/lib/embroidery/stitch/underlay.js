/**
 * Underlay for a fill: stitches sewn first, under the visible ones. They hold the fabric flat and give the top stitches
 * something to sit on, which is the difference between a crisp shape and one that sinks into a knit or ripples. Two kinds:
 * a run just inside the edge (it also gives the edge a firm line), and a loose tatami laid across the top stitches' direction.
 */
import { islandsOf, ringArea } from "../geometry/poly.js";
import { offsetRings } from "../geometry/clip.js";
import { tatamiFill } from "./fill.js";
import { runAlong } from "./path.js";
import { fabricValues } from "./presets.js";
import { Region } from "./types/region.js";
import { zigzag } from "./types/rows.js";

/** The layers a person can put together themselves (underlay "own"), and what a new one of each begins with (mm). A satin column has a run along its middle in any case: it is the way out. */
export const OWN_LAYERS = {
  fill: { edge: { len: 2.5, margin: 0.45 }, rows: { len: 3.8, spacing: 1.7, margin: 0.65 }, zigzag: { spacing: 1.6, margin: 0.65 }, net: { len: 3.8, spacing: 3, margin: 0.65 } },
  satin: { center: { len: 2.5 }, edge: { len: 2.5, margin: 0.35 }, zigzag: { spacing: 1.2, margin: 0.35 } },
};
const LIMITS = { len: [1, 7], spacing: [0.6, 12], margin: [0, 5] };

/** The first two layers of a list that can be sewn, with every number in its range. */
export function ownLayers(list, of = "fill") {
  const out = [];
  for (const l of Array.isArray(list) ? list : []) {
    const usual = l && typeof l === "object" ? OWN_LAYERS[of][l.kind] : null;
    if (!usual || out.length === 2) continue;
    const one = { kind: l.kind };
    for (const [k, v] of Object.entries(usual)) { const [lo, hi] = LIMITS[k]; one[k] = typeof l[k] === "number" && Number.isFinite(l[k]) ? Math.min(hi, Math.max(lo, l[k])) : v; }
    out.push(one);
  }
  return out;
}

/** The layers of a fill as they suit a satin column (an "Auto" shape that turns out to be a stroke). */
export const asSatinLayers = (list) => ownLayers(ownLayers(list).map((l) => (l.kind === "rows" ? { kind: "center", len: l.len } : l.kind === "net" ? { ...l, kind: "zigzag" } : l)), "satin");

/** Which underlay a fill of this size wants when it is left on "auto". */
export function autoFillUnderlay(areaMm2, fabric = "woven") {
  if (areaMm2 < 6) return "none";
  const heavy = fabricValues(fabric).fill.underlay === "edge+tatami";
  if (areaMm2 < 40 && !heavy) return "edge";
  return "edge+tatami";
}

/** A loop of running stitch, starting at the point of the ring nearest `from` and coming back to it. */
function loop(ring, from, len) {
  let best = 0, bd = Infinity;
  if (from) ring.forEach((p, i) => { const d = (p[0] - from[0]) ** 2 + (p[1] - from[1]) ** 2; if (d < bd) { bd = d; best = i; } });
  const r = [...ring.slice(best), ...ring.slice(0, best)];
  return runAlong(r, { len, closed: true }).concat([r[0]]);
}

/**
 * The underlay runs for one island.
 * @param {number[][][]} island  [outer, ...holes]
 * @param {object} o  type ("none" | "edge" | "tatami" | "edge+tatami"), angle (the top fill's angle), start ([x, y] needle), len (running stitch length), inset, plan (see fill.js)
 * @returns {number[][][]} runs of points, in sewing order
 */
export function fillUnderlayRuns(island, o = {}) {
  const type = o.type || "edge+tatami";
  if (type === "none") return [];
  if (type === "own") return ownRuns(island, o);
  const inset = o.inset ?? 0.45;
  const len = o.len ?? 2.5;
  const runs = [];
  let at = o.start || null;
  // `lite` (a field cut by hundreds of holes): no edge run and no offsets, only the loose tatami laid across, on the shape itself
  const inner = o.lite ? island : offsetRings(island, -inset, { join: "miter" });
  if (!inner.length) return [];
  if (type.includes("edge") && !o.lite) {
    for (const { outer, holes } of islandsOf(inner)) {
      for (const ring of [outer, ...holes]) {
        if (ringArea(ring) < 0.5) continue;
        const l = loop(ring, at, len);
        runs.push(l);
        at = l[l.length - 1];
      }
    }
  }
  if (type.includes("tatami")) {
    const res = tatamiFill(o.lite ? island : offsetRings(island, -(inset + 0.2), { join: "miter" }), {
      angle: (o.angle ?? 45) + 90, spacing: 1.7, stitchLen: 3.8, pullComp: 0, stagger: 3, minPiece: 1.4, travelMax: 4, travelRun: 8, start: at, lite: !!o.lite, plan: !!o.plan,
    });
    for (const p of res.paths) runs.push(p);
  }
  return runs;
}

/** Underlay put together by hand: `layers` (ownLayers) one after the other. */
function ownRuns(island, { layers, angle = 45, start = null, lite = false, plan = false }) {
  const runs = [];
  let at = start;
  for (const l of ownLayers(layers)) {
    const inner = lite ? island : offsetRings(island, -l.margin, { join: "miter" });
    if (!inner.length) continue;
    const made = [];
    if (l.kind === "edge") {
      if (lite) continue;
      for (const { outer, holes } of islandsOf(inner)) for (const ring of [outer, ...holes]) if (ringArea(ring) >= 0.5) { const one = loop(ring, at, l.len); made.push(one); at = one[one.length - 1]; }
    } else if (l.kind === "zigzag") made.push(...zigzag(new Region(inner), { gap: l.spacing, longest: 7 }, { angle, pullComp: 0, start: at }));
    else for (const turn of l.kind === "net" ? [45, -45] : [90]) {
      const { paths } = tatamiFill(inner, { angle: angle + turn, spacing: l.spacing, stitchLen: l.len, pullComp: 0, stagger: 3, minPiece: 1.4, travelMax: Math.max(4, l.spacing * 2), travelRun: 8, start: at, lite, plan });
      made.push(...paths);
      if (paths.length) at = paths[paths.length - 1].slice(-1)[0];
    }
    runs.push(...made.filter((p) => p.length > 1));
    if (runs.length) at = runs[runs.length - 1].slice(-1)[0];
  }
  return runs;
}
