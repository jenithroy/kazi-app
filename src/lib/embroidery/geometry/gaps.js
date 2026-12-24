/**
 * How tight the gaps between the strokes of a shape are.
 *
 * Thread lies wider than the line it follows, and a column of satin is made a little wider than drawn, because the cloth pulls it in. So a gap narrower than about 0.6 mm closes: the slots of
 * a heavy narrow face, the loops of a small script. Here every spot of the outline looks straight out: does it see another edge that near?
 */
import { islandsOf, orient, ringArea, ringPerimeter, signedArea } from "./poly.js";
import { intersectRings, offsetRings, unionRings } from "./clip.js";

/**
 * A shape with its small holes a little bigger, as lettering is digitized by hand: the thread grows over the edge of a hole from all sides, and in the "e" and "a" of a heavy small word nothing
 * would be left of it. Holes up to 0.8 mm wide (on average; a round one of 1.6 mm) get `by` more on every side, wider ones less, and from 1.2 mm on they stay as they are. A stroke next to
 * a hole keeps `keep` millimetres, so a thin one gives nothing.
 * @param {number[][][]} shape  the outer ring, then the holes
 */
export function openHoles(shape, by = 0.15, keep = 0.7) {
  const more = shape.map((h, k) => (k ? by * Math.max(0, Math.min(1, (1.2 - (2 * ringArea(h)) / Math.max(1e-6, ringPerimeter(h))) / 0.4)) : 0));
  if (!more.some((m) => m > 0.01)) return shape;
  return shape.map((h, k) => {
    if (!(more[k] > 0.01)) return h;
    const free = offsetRings(shape.filter((_, i) => i !== k).map((r, i) => orient(r, i === 0)), -keep), hole = orient(h, true);
    const out = free.length ? unionRings([hole], intersectRings(offsetRings([hole], more[k]), free)) : [];
    const wide = out.reduce((best, r) => (!best || ringArea(r) > ringArea(best) ? r : best), null);
    return wide && ringArea(wide) > ringArea(h) ? orient(wide, signedArea(h) > 0) : h;
  });
}

/**
 * The share of the outlines (0 to 1) that faces another edge across a gap narrower than `gap` millimetres. The inner corners of a letter count for a few hundredths, slots for much more.
 * @param {number[][][]} rings  outer rings and holes of one or more shapes, in millimetres
 * @param {number} gap
 * @param {number} step  how far apart the spots are, mm
 */
export function tightShare(rings, gap, step = 0.25) {
  const cell = Math.max(1, gap * 2), grid = new Map(), edges = [], key = (x, y) => x * 100003 + y, at = (v) => Math.floor(v / cell);
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length], k = edges.push([x1, y1, x2, y2]) - 1;
    for (let x = at(Math.min(x1, x2)); x <= at(Math.max(x1, x2)); x++) for (let y = at(Math.min(y1, y2)); y <= at(Math.max(y1, y2)); y++) {
      const list = grid.get(key(x, y));
      if (list) list.push(k); else grid.set(key(x, y), [k]);
    }
  }
  /** Is there an edge on the way from (x, y) to (x + dx, y + dy)? (Not counting the one it starts from.) */
  const meets = (x, y, dx, dy) => {
    for (let cx = at(Math.min(x, x + dx)); cx <= at(Math.max(x, x + dx)); cx++) for (let cy = at(Math.min(y, y + dy)); cy <= at(Math.max(y, y + dy)); cy++) for (const k of grid.get(key(cx, cy)) || []) {
      const [x1, y1, x2, y2] = edges[k], ex = x2 - x1, ey = y2 - y1, d = dx * ey - dy * ex;
      if (Math.abs(d) < 1e-12) continue;
      const u = ((x1 - x) * ey - (y1 - y) * ex) / d, v = ((x1 - x) * dy - (y1 - y) * dx) / d;
      if (u > 1e-4 && u <= 1 && v >= 0 && v <= 1) return true;
    }
    return false;
  };
  let all = 0, near = 0;
  for (const is of islandsOf(rings)) for (const [r, outer] of [[is.outer, true], ...is.holes.map((h) => [h, false])]) {
    const side = signedArea(r) > 0 === outer ? 1 : -1;
    for (let i = 0; i < r.length; i++) {
      const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length], len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 1e-9) continue;
      const dx = (side * gap * (y2 - y1)) / len, dy = (-side * gap * (x2 - x1)) / len, n = Math.max(1, Math.round(len / step));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        all += len / n;
        if (meets(x1 + t * (x2 - x1), y1 + t * (y2 - y1), dx, dy)) near += len / n;
      }
    }
  }
  return all > 0 ? near / all : 0;
}
