/**
 * The areas of a picture as the reader found them, for the tools that make a shape from the place a person clicks: which area is under a point, which others go
 * with it, the outline of them together, and the line along the middle of a thin one.
 *
 * `areasOf` and `middleLines` run in the worker (it holds the tracer's answer); `Areas` is the page's side. Outlines are in the pixels of the picture as it was read.
 */
import { bboxOf, pointInRings } from "../embroidery/geometry/poly.js";
import { offsetRings, unionShapes } from "../embroidery/geometry/clip.js";
import { strokeCenterlines } from "../embroidery/geometry/skeleton.js";
import { toLab } from "../embroidery/thread/chart.js";

/** Every area with its colour, and which of them touch: { list: [{ color, lab, area, rings }], near: Int32Array of pairs }. */
export function areasOf(traced) {
  const labs = traced.palette.map((p) => toLab(p.r, p.g, p.b));
  const list = traced.shapes.map((s) => ({ color: s.color, lab: labs[s.color], area: s.area, rings: s.contours }));
  // Areas that touch have the very same points along the line between them.
  const at = new Map(), shared = new Map();
  list.forEach((a, i) => {
    for (const ring of a.rings) for (const p of ring) {
      const key = `${p[0]},${p[1]}`, there = at.get(key);
      if (!there) { at.set(key, [i]); continue; }
      if (there.includes(i)) continue;
      for (const j of there) { const pair = j * list.length + i; shared.set(pair, (shared.get(pair) || 0) + 1); }
      there.push(i);
    }
  });
  const near = [];
  for (const [pair, points] of shared) if (points >= 2) near.push(Math.floor(pair / list.length), pair % list.length);
  return { list, near: Int32Array.from(near) };
}

/**
 * The line along the middle of a shape (mm): { lines: [[x, y], ...][], width } with the usual width of the strokes, or no lines for a shape that has no strokes to follow.
 */
export function middleLines(rings) {
  const sk = strokeCenterlines(rings, { smooth: 0.5, stairs: true });
  const long = (pts) => pts.reduce((n, p, i) => n + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
  const lines = [];
  for (const c of sk.chains) {
    if (c.pts.length < 2 || long(c.pts) < Math.max(1, sk.meanHalf)) continue;
    let pts = c.pts.map((p) => [p[0], p[1]]);
    if (c.closed) pts.push(pts[0].slice());
    else {
      // the middle line stops short of the ends of a stroke: run it on, so a thread along it is as long as the drawing
      const grow = (a, b, d) => { const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [a[0] + ((a[0] - b[0]) / l) * d, a[1] + ((a[1] - b[1]) / l) * d]; };
      const more = Math.min(sk.meanHalf * 0.8, 1.5), n = pts.length, free = (id) => sk.chains.reduce((k, o) => k + (o.a === id) + (o.b === id), 0) === 1;
      pts = [...(free(c.a) ? [grow(pts[0], pts[Math.min(n - 1, 3)], more)] : []), ...pts, ...(free(c.b) ? [grow(pts[n - 1], pts[Math.max(0, n - 4)], more)] : [])];
    }
    lines.push(pts);
  }
  return { lines, width: sk.meanHalf * 2 };
}

/** The areas on the page: what is under the pointer, and what is made of it. */
export class Areas {
  constructor(list, near) {
    this.list = list;
    this.boxes = list.map((a) => bboxOf(a.rings));
    this.next = list.map(() => []);
    for (let i = 0; i < near.length; i += 2) { this.next[near[i]].push(near[i + 1]); this.next[near[i + 1]].push(near[i]); }
  }

  /** The area under a point (the smallest, should two lie there), or -1. */
  at(x, y) {
    let best = -1;
    for (let i = 0; i < this.list.length; i++) {
      const b = this.boxes[i];
      if (!b || x < b[0] || x > b[2] || y < b[1] || y > b[3] || (best >= 0 && this.list[i].area >= this.list[best].area)) continue;
      if (pointInRings(x, y, this.list[i].rings)) best = i;
    }
    return best;
  }

  /** The area and those joined to it whose colour is no further from its own than `reach` (0: itself only). */
  group(i, reach = 0) {
    if (i < 0) return [];
    const seen = new Set([i]), todo = [i], from = this.list[i].lab;
    while (reach > 0 && todo.length) {
      for (const j of this.next[todo.pop()]) {
        const c = this.list[j].lab;
        if (!seen.has(j) && Math.hypot(c[0] - from[0], c[1] - from[1], c[2] - from[2]) <= reach) { seen.add(j); todo.push(j); }
      }
    }
    return [...seen];
  }

  /** Every area of the same colour. */
  alike(i) { return i < 0 ? [] : this.list.map((_, j) => j).filter((j) => this.list[j].color === this.list[i].color); }

  /** The outline of some areas together (px): the lines between them are gone. */
  rings(ids) {
    if (ids.length === 1) return this.list[ids[0]].rings;
    const one = unionShapes(ids.map((i) => this.list[i].rings));
    return offsetRings(offsetRings(one, 0.15), -0.15); // (closes the hair-thin slits rounding leaves where two areas met)
  }

  /** The colour (index) most of these areas are. */
  colour(ids) {
    const sum = new Map();
    for (const i of ids) sum.set(this.list[i].color, (sum.get(this.list[i].color) || 0) + this.list[i].area);
    return [...sum].sort((a, b) => b[1] - a[1])[0][0];
  }

  /** One area's outline to draw with (made once). */
  path(i) {
    const a = this.list[i];
    if (!a.path) {
      a.path = new Path2D();
      for (const r of a.rings) { r.forEach((p, k) => (k ? a.path.lineTo(p[0], p[1]) : a.path.moveTo(p[0], p[1]))); a.path.closePath(); }
    }
    return a.path;
  }
}

/**
 * Where a new shape goes among the others: under those that lie inside its outline (a filled badge goes under its letters), and always under the fine lines of the picture.
 */
export function placeFor(objects, made, boxOf) {
  const b = boxOf(made), size = (x) => (x[2] - x[0]) * (x[3] - x[1]);
  const at = objects.findIndex((o) => {
    if (o.layer === "detail") return true;
    const c = boxOf(o);
    return c && size(c) < size(b) * 0.9 && c[0] >= b[0] - 0.2 && c[1] >= b[1] - 0.2 && c[2] <= b[2] + 0.2 && c[3] <= b[3] + 0.2;
  });
  return at < 0 ? objects.length : at;
}
