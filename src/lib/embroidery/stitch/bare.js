/**
 * The spots of a satin shape that its columns leave bare.
 *
 * A column follows the middle line of a stroke. Where strokes run into each other (the stem of an "r" above its arm, the foot of an "a", the corner of a serif) a piece of the shape
 * belongs to no middle line, and the cloth shows there. This looks at the finished columns, finds such pieces, and lays a few stitches of the same satin into each. They are sewn while
 * the needle goes past on its underlay, so they lie under the columns, need no thread cut, and leave every stitch that was there as it was.
 */
import { intersectRings, offsetRings, unionShapes } from "../geometry/clip.js";
import { bboxOf, pointInRings, signedArea } from "../geometry/poly.js";
import { runAlong } from "./path.js";
import { joinParts } from "./satin.js";
import { unsewnPatches } from "./rescue.js";

const BARE = {
  spacing: 0.34, // mm between the stitches, at the least: they fill a small hole beside columns that are dense already, so wider than those (the needle holes crowd otherwise)
  pullComp: 0.25, // mm the stitches are longer than the piece, both ends together
  half: 0.22, // how far a thread is taken to reach on either side of its stitch: a thread is about 0.4 mm wide (the open teeth at a column's edge are no bare spots)
  rim: 0.12, // the outermost rim of the shape is not looked at
  least: 0.06, // mm²: a smaller spot is left alone, nobody sees it
  under: 0.7, // mm the stitches run on under the columns
  most: 24, // pieces looked at in one shape
  rounds: 2,
};

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
/** How far two directions (radians) are apart when a line has no front and no back: 0 to a quarter turn. */
const between = (a, b) => { const d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d); };

/** Parallel stitches over a piece in the direction `a`: [[from, to], ...] in order. */
function rowsOf(region, a, o) {
  const c = Math.cos(a), s = Math.sin(a), turned = region.map((r) => r.map(([x, y]) => [x * c + y * s, y * c - x * s])), box = bboxOf(turned), tall = box[3] - box[1], n = Math.max(1, Math.round(tall / o.spacing)), rows = [];
  for (let k = 0; k < n; k++) {
    const y = box[1] + (tall * (k + 0.5)) / n, hits = [];
    for (const r of turned) for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; if ((p[1] <= y) !== (q[1] <= y)) hits.push(p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1])); }
    hits.sort((u, v) => u - v);
    let best = null;
    for (let i = 0; i + 1 < hits.length; i += 2) if (!best || hits[i + 1] - hits[i] > best[1] - best[0]) best = [hits[i], hits[i + 1]];
    if (!best || best[1] - best[0] < 0.3) continue;
    const e = o.pullComp / 2;
    rows.push([best[0] - e, best[1] + e].map((x) => [x * c - y * s, x * s + y * c]));
  }
  return rows;
}

/** One satin of those stitches, from the first to the last: straight across once, then from side to side. */
function zigzag(rows) {
  const out = [rows[0][0], rows[0][1]];
  for (let k = 1; k < rows.length; k++) out.push(rows[k][k % 2 ? 0 : 1]);
  return out;
}

/**
 * The ends of the strokes of a shape: the short straight edges with an outward corner at both ends, as [{ p, q, a }].
 * Such an end is closed by stitches along it, as if the stroke's own column ran on to it.
 */
function strokeEnds(shape, longest = 8) {
  const out = [];
  shape.forEach((ring, ri) => {
    const n = ring.length, turnSign = (signedArea(ring) > 0 ? 1 : -1) * (ri ? -1 : 1), at = (i) => ring[((i % n) + n) % n];
    /** The way the outline runs a little further on from point i (dir 1) or before it (dir -1). */
    const beyond = (i, dir) => { let l = 0, k = i; while (l < 0.5 && Math.abs(k - i) < n) { l += dist(at(k), at(k + dir)); k += dir; } const p = at(i), q = at(k); return dir > 0 ? Math.atan2(q[1] - p[1], q[0] - p[0]) : Math.atan2(p[1] - q[1], p[0] - q[0]); };
    const turn = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d * turnSign; };
    for (let i = 0; i < n; i++) {
      let j = i + 1;
      const a = Math.atan2(at(j)[1] - at(i)[1], at(j)[0] - at(i)[0]);
      if (Math.abs(turn(Math.atan2(at(i)[1] - at(i - 1)[1], at(i)[0] - at(i - 1)[0]), a)) < 0.2 && dist(at(i - 1), at(i)) > 0.3) continue; // (not the start of the edge)
      while (j - i < n && Math.abs(turn(a, Math.atan2(at(j + 1)[1] - at(j)[1], at(j + 1)[0] - at(j)[0]))) < 0.2) j++;
      const p = at(i), q = at(j), l = dist(p, q);
      if (l < 0.8 || l > longest) continue;
      const t1 = turn(beyond(i, -1), a), t2 = turn(a, beyond(j, 1));
      if (t1 > 0.8 && t1 < 2.4 && t2 > 0.8 && t2 < 2.4) out.push({ p, q, a });
    }
  });
  return out;
}

/** The ways the stitches could lie in a piece, the best first. */
function directions(piece, patch, tops, shape, ends) {
  // The columns next to it: their stitches, the nearest counting most.
  let cc = 0, ss = 0;
  const reach = patch.r + 1.6;
  for (const t of tops) for (let i = 1; i < t.length; i++) {
    const p = t[i - 1], q = t[i], l = dist(p, q);
    if (l < 0.6) continue;
    const u = Math.max(0, Math.min(1, ((patch.x - p[0]) * (q[0] - p[0]) + (patch.y - p[1]) * (q[1] - p[1])) / (l * l))), d = Math.hypot(p[0] + (q[0] - p[0]) * u - patch.x, p[1] + (q[1] - p[1]) * u - patch.y);
    if (d > reach) continue;
    const a = Math.atan2(q[1] - p[1], q[0] - p[0]), w = 1 / (0.3 + d);
    cc += w * Math.cos(2 * a); ss += w * Math.sin(2 * a);
  }
  const beside = cc || ss ? Math.atan2(ss, cc) / 2 : null;
  // The straight edges of the shape along it: a stroke's end is closed by stitches along that end.
  const near = offsetRings(piece, 0.35, { join: "round" }), edges = [];
  for (const r of shape) {
    let run = null;
    for (let i = 0; i <= r.length; i++) {
      const p = r[i % r.length], q = r[(i + 1) % r.length], l = dist(p, q);
      if (l < 1e-6) continue;
      const a = Math.atan2(q[1] - p[1], q[0] - p[0]), steps = Math.max(1, Math.ceil(l / 0.2));
      let on = 0;
      for (let k = 0; k < steps; k++) { const t = (k + 0.5) / steps; if (pointInRings(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, near)) on++; }
      const len = (l * on) / steps;
      if (run && between(run.a, a) < 0.14 && len > 0) { run.len += len; continue; }
      run = len > 0 ? { a, len } : null;
      if (run) edges.push(run);
    }
  }
  edges.sort((x, y) => y.len - x.len);
  // Its own long way.
  let n = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
  for (const r of patch.rects) { const b = bboxOf([r]), w = (b[2] - b[0]) * (b[3] - b[1]), x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2; n += w; mx += w * x; my += w * y; xx += w * (x * x + (b[2] - b[0]) ** 2 / 12); yy += w * (y * y + (b[3] - b[1]) ** 2 / 12); xy += w * x * y; }
  const long = Math.atan2(2 * (xy / n - (mx / n) * (my / n)), xx / n - (mx / n) ** 2 - (yy / n - (my / n) ** 2)) / 2;
  const end = ends.find((e) => { let on = 0; for (let k = 0; k < 8; k++) { const t = (k + 0.5) / 8; if (pointInRings(e.p[0] + (e.q[0] - e.p[0]) * t, e.p[1] + (e.q[1] - e.p[1]) * t, near)) on++; } return on >= 4; });
  const along = edges.find((e) => e.len > 0.8 && (beside === null || between(e.a, beside) < 0.7));
  return [end ? end.a : null, along ? along.a : null, beside, edges[0] && edges[0].len > 0.8 ? edges[0].a : null, long].filter((a) => a !== null);
}

/** Satin stitches longer than `max` mm get a needle hole on the way, now nearer to one side and now to the other, so that nothing hangs loose and no line shows. */
export function splitLong(path, max = 6.8) {
  const out = [path[0]];
  let k = 0;
  for (let i = 1; i < path.length; i++) {
    const p = path[i - 1], q = path[i], l = dist(p, q);
    if (l > max) { const n = Math.ceil(l / max), off = [0, 0.14, -0.14, 0.07, -0.07][k++ % 5]; for (let j = 1; j < n; j++) { const t = (j + off) / n; out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }
    out.push(q);
  }
  return out;
}

/**
 * @param {object} satin  what `satinIsland` gives
 * @param {number[][][]} shape  the shape it was laid in: outer ring and holes
 * @returns {object}  the same with the bare spots sewn, or `satin` itself when there are none
 */
export function coverBare(satin, shape, own = {}) {
  // (columns that were asked for further apart are open at their edges by design, and more so round the outside of a bend: what counts as bare grows with them)
  const step = own.spacing || 0, o = { ...BARE, ...own, spacing: Math.max(BARE.spacing, step), half: Math.max(own.half || BARE.half, 2.2 * step - 0.25) }, box = bboxOf(shape), cell = Math.max(0.1, Math.sqrt(((box[2] - box[0] + 1) * (box[3] - box[1] + 1)) / 600000));
  const parts = satin.parts.map((w) => w.map((p) => ({ ...p, pts: p.pts.slice() }))), tops = satin.tops.slice(), left = new Set();
  const strokes = strokeEnds(shape);
  let added = 0;
  const inside = (p, q) => { const n = Math.ceil(dist(p, q) / 0.25); for (let k = 1; k < n; k++) if (!pointInRings(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n, shape)) return false; return true; };
  for (let round = 0; round < o.rounds; round++) {
    const spots = unsewnPatches(shape, tops, { half: o.half, erode: o.rim, minArea: o.least, cell }).filter((s) => !left.has(`${s.x.toFixed(1)} ${s.y.toFixed(1)}`)).sort((a, b) => b.area - a.area).slice(0, o.most);
    let done = 0;
    for (const spot of spots) {
      const piece = unionShapes(spot.rects.map((r) => [r])), region = piece.length ? intersectRings(shape, offsetRings(piece, o.under, { join: "round" })) : [];
      if (!region.length) continue;
      let best = null;
      for (const a of directions(piece, spot, satin.tops, shape, strokes)) {
        const rows = rowsOf(region, a, o);
        if (!rows.length) continue;
        const mean = rows.reduce((s, r) => s + dist(r[0], r[1]), 0) / rows.length, bare = unsewnPatches(piece, [zigzag(rows)], { half: o.half, erode: 0, minArea: 0, cell }).total ?? spot.area;
        const cost = bare / spot.area + (mean < 1.2 ? 0.3 : 0) + (mean > 7 ? 0.3 : 0);
        if (!best || cost < best.cost - 0.12) best = { rows, cost, bare };
      }
      if (!best || best.bare > 0.6 * spot.area) { left.add(`${spot.x.toFixed(1)} ${spot.y.toFixed(1)}`); continue; }
      // Where the needle comes nearest on its underlay: from there out to the far side, and back stitch by stitch.
      const mids = best.rows.map((r) => [(r[0][0] + r[1][0]) / 2, (r[0][1] + r[1][1]) / 2]);
      let at = null;
      for (const way of parts) for (const run of way) if (!run.top) run.pts.forEach((p, j) => { for (const e of [0, 1]) { const q = mids[e ? mids.length - 1 : 0], d = dist(p, q); if ((!at || d < at.d) && d < 12 && inside(p, q)) at = { d, run, j, e }; } });
      const rows = at && at.e === 0 ? best.rows.slice().reverse() : best.rows, sewn = zigzag(rows);
      tops.push(sewn);
      for (let k = 1; k < sewn.length; k++) added += dist(sewn[k - 1], sewn[k]);
      done++;
      if (!at) { parts.unshift([{ top: true, pts: sewn }]); continue; }
      const from = at.run.pts[at.j], line = at.e ? mids.slice().reverse() : mids, go = (pts, len) => runAlong(pts.filter((p, k, l) => !k || dist(p, l[k - 1]) > 0.05), { len }).slice(1);
      at.run.pts.splice(at.j + 1, 0, ...[...go([from, ...line], 2.2), ...sewn, ...go([sewn[sewn.length - 1], line[0], from], 3)].filter((p, k, l) => dist(p, k ? l[k - 1] : from) > 0.05));
    }
    if (!done) break;
  }
  return added ? { ...satin, parts, paths: parts.map(joinParts), tops, topLength: satin.topLength + added } : satin;
}
