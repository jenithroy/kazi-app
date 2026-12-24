/**
 * Satin for the letters of a typed text, all of them alike.
 *
 * Judged one by one, some letters of a word came out as shiny satin and the ones next to them as a matte fill, because a bend was a little too tight or a corner stayed bare. Here the
 * bare spots are sewn first (bare.js), then the letters are judged together: the whole word is satin when its strokes are narrow enough, its gaps and holes stay open and nearly all of it
 * can be, or all of it is filled.
 */
import { ringArea, ringPerimeter } from "../geometry/poly.js";
import { tightShare } from "../geometry/gaps.js";
import { coverageOf } from "./quality.js";
import { coverBare } from "./bare.js";

export const WORD = {
  stroke: 4.3, // mm: strokes that are wider than this on average are filled
  widest: 7, // mm: no stitch of a letter's columns may be longer
  least: 1.6, // times as long as it is wide: a piece that is not is a dot
  covered: 0.86, // a letter must be covered this much ...
  spill: 0.15, // ... with no more thread than this past its edge (a share of its area) ...
  excess: 2.2, // ... no more than this many times the thread it needs (and a little more where it is thin) ...
  dense: 0.32, // ... and no more than this share of it under four threads
  most: 0.88, // this share of the letters' area must pass, or the word is filled
  clean: 0.965, // the columns alone, before the bare spots are sewn, must cover this much of them all: where big spots have to be patched (wide slab letters: 0.91 to 0.95) rows look tidier
  open: 0.3, // the holes of the letters (a, e, o, 8) must keep this share of themselves free of thread, on average ...
  shut: 0.34, // ... and no more than this share of them may close (less than `nearly` of a hole left): in a heavy narrow face or a script the columns grow over the holes, and nobody can read it
  nearly: 0.12,
  byArea: false, // every hole counts the same (the eye of an e as much as that of an o), or each by its area (a shape that is no letter)
  slit: 0, // mm: a hole narrower than this on average hardly stays open, however it is sewn: it is not asked for (in a letter every hole is) ...
  slits: 0.1, // ... unless such holes are more than this share of the shape: a band full of little holes
  thread: 0.4, // mm: how wide a thread lies
  gap: 0.6, // mm: a gap between two strokes that is narrower than this closes ...
  tight: 0.14, // ... and no more than this share of the outlines may lie along such a gap (geometry/gaps.js: a heavy narrow face has 0.3 to 0.6, a small script 0.15 to 0.4, other faces up to 0.1)
};

/** The point of one outline that is nearest to another outline. */
export function closest(a, b) {
  let best = null, d = Infinity;
  for (const p of a) for (const q of b) { const v = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (v < d) { d = v; best = q; } }
  return best;
}

/**
 * @param {{ is: object, shape: number[][][] }[]} islands  the letters (and dots) in the order they are sewn
 * @param {(shape: number[][][], start: number[], goal: number[]|null) => object|null} layOut  lays the columns of one of them (satinIsland with the text's settings)
 * @param {{ stroke: number, spacing: number, closer: function|null, deep: number, pullComp: number, start: number[] }} o  `stroke`: how wide the strokes are, typically; `deep`: how many
 *   threads count as piled up (quality.js)
 * @returns {Map<object, object>|null}  the columns for each island that gets them, or null when the word is filled
 */
export function satinWord(islands, layOut, o, own = {}) {
  const w = { ...WORD, ...own };
  if (!(o.stroke <= w.stroke)) return null;
  if (w.tight < 1 && tightShare(islands.flatMap(({ shape }) => shape), w.gap) > w.tight) return null;
  const out = new Map();
  const holes = [];
  let at = o.start, all = 0, good = 0, tried = 0, alone = 0;
  for (let k = 0; k < islands.length; k++) {
    const { is, shape } = islands[k], next = islands[k + 1];
    const area = ringArea(is.outer) - is.holes.reduce((s, h) => s + ringArea(h), 0);
    let satin = null;
    try { satin = layOut(shape, at, next ? closest(is.outer, next.is.outer) : null); } catch (e) { satin = null; } // (one odd letter must never stop the whole design)
    // A dot has no stroke to follow: it is filled, and does not count.
    if (!satin || satin.length < w.least * satin.meanWidth) continue;
    all += area;
    if (satin.maxWidth > w.widest) continue;
    if (w.clean > 0) { tried += area; alone += area * coverageOf(satin.tops, shape, { threadMm: 0.45, res: 8 }).covered; }
    try { satin = coverBare(satin, shape, { spacing: o.spacing, pullComp: o.pullComp }); } catch (e) { /* (the columns alone are judged) */ }
    const step = o.spacing * (o.closer ? o.closer(satin.meanWidth) : 1), cov = coverageOf(satin.tops, shape, { threadMm: Math.max(0.45, step * 1.25), res: 8, deep: o.deep }), excess = satin.topLength / Math.max(1e-6, area / step);
    if (cov.covered < w.covered || cov.spill > w.spill || cov.dense > w.dense || excess > w.excess + 1 / Math.max(0.8, satin.meanWidth)) continue;
    good += area;
    const slit = (h) => (2 * ringArea(h)) / Math.max(1e-6, ringPerimeter(h)) < w.slit, few = is.holes.reduce((s, h) => s + (slit(h) ? ringArea(h) : 0), 0) <= w.slits * area;
    for (const h of is.holes) if (!(few && slit(h))) holes.push({ open: 1 - coverageOf(satin.tops, [h], { threadMm: w.thread, res: 12 }).covered, n: w.byArea ? ringArea(h) : 1 });
    out.set(is, satin);
    at = satin.paths[satin.paths.length - 1].slice(-1)[0];
  }
  const sum = (f) => holes.reduce((s, h) => s + h.n * f(h), 0), every = sum(() => 1);
  if (every > 0 && (sum((h) => h.open) < w.open * every || sum((h) => (h.open < w.nearly ? 1 : 0)) > w.shut * every)) return null;
  return all > 0 && good >= w.most * all && alone >= w.clean * tried ? out : null;
}
