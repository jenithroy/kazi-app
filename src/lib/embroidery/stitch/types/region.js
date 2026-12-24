/**
 * A shape made ready for laying stitches in it: is a point inside, which parts of a line lie inside, and how to get from one place to
 * another without leaving it. The edges are put in a grid once, so each question looks only at the edges near it (a field cut by
 * hundreds of holes is asked thousands of times).
 */
import { offsetRings } from "../../geometry/clip.js";
import { bboxOf, cumulativeLength, interiorPoint, ringArea, ringPerimeter, signedArea, walkRing } from "../../geometry/poly.js";
import { ringWalker } from "../fill.js";
import { runAlong } from "../path.js";

export class Region {
  /** @param {number[][][]} rings  one shape, outer rings and holes, even-odd */
  constructor(rings) {
    this.rings = rings.filter((r) => r.length >= 3);
    this.box = bboxOf(this.rings) || [0, 0, 0, 0];
    this.points = this.rings.reduce((n, r) => n + r.length, 0);
    const n = this.points;
    const e = (this.e = new Float64Array(n * 4));
    let k = 0;
    for (const r of this.rings) {
      for (let i = 0, m = r.length; i < m; i++) { const p = r[i], q = r[(i + 1) % m]; e[k++] = p[0]; e[k++] = p[1]; e[k++] = q[0]; e[k++] = q[1]; }
    }
    const w = this.box[2] - this.box[0], h = this.box[3] - this.box[1];
    this.cell = Math.max(0.6, Math.max(w, h) / 110, Math.sqrt((w * h) / Math.max(1, n)) * 0.7);
    const nx = (this.nx = Math.floor(w / this.cell) + 1), ny = (this.ny = Math.floor(h / this.cell) + 1);
    const count = new Int32Array(nx * ny + 1);
    const each = (i, fn) => {
      const a = this.cx(Math.min(e[i * 4], e[i * 4 + 2])), b = this.cx(Math.max(e[i * 4], e[i * 4 + 2]));
      const c = this.cy(Math.min(e[i * 4 + 1], e[i * 4 + 3])), d = this.cy(Math.max(e[i * 4 + 1], e[i * 4 + 3]));
      for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) fn(y * nx + x);
    };
    for (let i = 0; i < n; i++) each(i, (at) => count[at + 1]++);
    for (let i = 1; i < count.length; i++) count[i] += count[i - 1];
    this.from = count;
    const next = count.slice();
    this.list = new Int32Array(count[nx * ny]);
    for (let i = 0; i < n; i++) each(i, (at) => { this.list[next[at]++] = i; });
    this.seen = new Int32Array(n).fill(-1);
    this.ask = 0;
    this.inner = null;
  }

  cx(x) { return Math.max(0, Math.min(this.nx - 1, Math.floor((x - this.box[0]) / this.cell))); }
  cy(y) { return Math.max(0, Math.min(this.ny - 1, Math.floor((y - this.box[1]) / this.cell))); }

  get area() {
    if (this.areaMemo == null) {
      let a = 0;
      for (const r of this.rings) a += signedArea(r);
      const plain = this.rings.length ? ringArea(this.rings[0]) - this.rings.slice(1).reduce((s, r) => s + ringArea(r), 0) : 0;
      this.areaMemo = Math.max(Math.abs(a) <= plain * 1.001 ? plain : Math.abs(a), plain, 0);
    }
    return this.areaMemo;
  }

  get perimeter() { return this.rings.reduce((s, r) => s + ringPerimeter(r), 0); }

  inside(x, y) {
    const { box, e, from, list, seen, nx } = this;
    if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) return false;
    const row = this.cy(y), col = this.cx(x), q = ++this.ask;
    let odd = false;
    const left = col <= nx - 1 - col; // the shorter way out of the box
    for (let c = left ? 0 : col, end = left ? col : nx - 1; c <= end; c++) {
      const at = row * nx + c;
      for (let k = from[at]; k < from[at + 1]; k++) {
        const i = list[k];
        if (seen[i] === q) continue;
        seen[i] = q;
        const y0 = e[i * 4 + 1], y1 = e[i * 4 + 3];
        if ((y0 <= y) === (y1 <= y)) continue;
        const cross = e[i * 4] + ((e[i * 4 + 2] - e[i * 4]) * (y - y0)) / (y1 - y0);
        if (left ? cross < x : cross > x) odd = !odd;
      }
    }
    return odd;
  }

  /** Whether a stretch that crosses no edge lies inside. Two places are asked, and a third when they differ: a line may touch a corner of the shape in one spot. */
  mostly(at) {
    const p = at(0.37), q = at(0.71), a = this.inside(p[0], p[1]);
    if (a === this.inside(q[0], q[1])) return a;
    const m = at(0.13);
    return this.inside(m[0], m[1]);
  }

  /** Calls fn(edge index) once for every edge in the cells the segment a-b passes through. */
  along(ax, ay, bx, by, fn) {
    const { box, cell, nx, ny, from, list, seen } = this;
    const q = ++this.ask;
    const dx = bx - ax, dy = by - ay;
    const flat = Math.abs(dx) >= Math.abs(dy);
    // step through the cells along the longer direction, and in each through the few the segment touches across it
    const m0 = flat ? Math.min(ax, bx) : Math.min(ay, by), m1 = flat ? Math.max(ax, bx) : Math.max(ay, by);
    const lo = flat ? box[0] : box[1], other = flat ? box[1] : box[0];
    const N = flat ? nx : ny, M = flat ? ny : nx;
    const c0 = Math.max(0, Math.floor((m0 - lo) / cell)), c1 = Math.min(N - 1, Math.floor((m1 - lo) / cell));
    const slope = flat ? (dx === 0 ? 0 : dy / dx) : dx / dy;
    for (let c = c0; c <= c1; c++) {
      const u0 = Math.max(m0, lo + c * cell), u1 = Math.min(m1, lo + (c + 1) * cell);
      const va = flat ? ay + (u0 - ax) * slope : ax + (u0 - ay) * slope, vb = flat ? ay + (u1 - ax) * slope : ax + (u1 - ay) * slope;
      const d0 = Math.max(0, Math.floor((Math.min(va, vb) - other) / cell - 1e-6)), d1 = Math.min(M - 1, Math.floor((Math.max(va, vb) - other) / cell + 1e-6));
      for (let d = d0; d <= d1; d++) {
        const at = flat ? d * nx + c : c * nx + d;
        for (let k = from[at]; k < from[at + 1]; k++) { const i = list[k]; if (seen[i] !== q) { seen[i] = q; fn(i); } }
      }
    }
  }

  /** Where the segment a-b crosses the edge of the shape: sorted fractions of its length. */
  crossings(ax, ay, bx, by) {
    const e = this.e, out = [];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    if (l2 < 1e-18) return out;
    this.along(ax, ay, bx, by, (i) => {
      const px = e[i * 4] - ax, py = e[i * 4 + 1] - ay, qx = e[i * 4 + 2] - ax, qy = e[i * 4 + 3] - ay;
      const sp = dx * py - dy * px, sq = dx * qy - dy * qx;
      if ((sp <= 0) === (sq <= 0)) return;
      const v = sp / (sp - sq);
      const t = ((px + (qx - px) * v) * dx + (py + (qy - py) * v) * dy) / l2;
      if (t >= -1e-9 && t <= 1 + 1e-9) out.push(Math.max(0, Math.min(1, t)));
    });
    return out.sort((a, b) => a - b);
  }

  /** The stretches of a polyline that lie inside: [[s0, s1], ...], distances along it. */
  clip(line) {
    const cuts = [0];
    let s = 0;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1e-9) continue;
      for (const t of this.crossings(a[0], a[1], b[0], b[1])) cuts.push(s + t * l);
      s += l;
    }
    cuts.push(s);
    // each stretch between two cuts is wholly in or wholly out: points along it say which (no rule about which end of an edge counts can go wrong here)
    const cum = line.length > 2 ? cumulativeLength(line) : null;
    const out = [];
    for (let i = 1; i < cuts.length; i++) {
      const a = cuts[i - 1], b = cuts[i];
      if (b - a < 1e-6) continue;
      if (!this.mostly((t) => pointOn(line, cum, a + (b - a) * t))) continue;
      const last = out[out.length - 1];
      if (last && a - last[1] < 1e-5) last[1] = b;
      else out.push([a, b]);
    }
    return out;
  }

  /** Is an edge of the shape within `d` of the point? */
  near(x, y, d) {
    const { e, from, list, nx } = this;
    const x0 = this.cx(x - d), x1 = this.cx(x + d), y0 = this.cy(y - d), y1 = this.cy(y + d), d2 = d * d;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const at = cy * nx + cx;
        for (let k = from[at]; k < from[at + 1]; k++) {
          const i = list[k] * 4;
          const dx = e[i + 2] - e[i], dy = e[i + 3] - e[i + 1], l2 = dx * dx + dy * dy;
          const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - e[i]) * dx + (y - e[i + 1]) * dy) / l2));
          if ((x - e[i] - t * dx) ** 2 + (y - e[i + 1] - t * dy) ** 2 <= d2) return true;
        }
      }
    }
    return false;
  }

  /** How far the point is from the edge, looking no further than `max`. */
  depth(x, y, max) {
    if (!this.near(x, y, max)) return max;
    let lo = 0, hi = max;
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (this.near(x, y, m)) hi = m; else lo = m; }
    return hi;
  }

  /** Can the needle go straight from a to b? Yes when no part of the way is outside by more than `slack` (the ends of rows lie on the edge). */
  straight(a, b, slack = 0.3) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) return true;
    const cuts = [0, ...this.crossings(a[0], a[1], b[0], b[1]), 1];
    for (let i = 1; i < cuts.length; i++) {
      const t0 = cuts[i - 1], t1 = cuts[i];
      if ((t1 - t0) * l < 1e-4) continue;
      if (this.mostly((t) => { const m = t0 + (t1 - t0) * t; return [a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m]; })) continue;
      const steps = Math.max(1, Math.ceil(((t1 - t0) * l) / 0.5));
      for (let k = 0; k < steps; k++) {
        const t = t0 + ((t1 - t0) * (k + 0.5)) / steps;
        if (!this.near(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, slack)) return false;
      }
    }
    return true;
  }

  /**
   * A way from a to b along the inside of the outline, no longer than `max` mm: the needle holes between the two (not a and b themselves), or null.
   * The run lies a quarter of a millimetre in, where the edge of the fill or a border hides it.
   */
  edgeWay(a, b, max, step = 2.2) {
    if (!this.inner) {
      const lite = this.points > 5000; // (taking such a shape in takes seconds: its own edge will do)
      const rings = lite ? this.rings : offsetRings(this.rings, -0.25, { join: "miter" });
      this.inner = rings.map((r) => ({ ring: r, box: bboxOf([r]), walk: null }));
    }
    let best = null;
    const R = 1.4;
    for (const w of this.inner) {
      const bx = w.box;
      if (!bx || a[0] < bx[0] - R || a[0] > bx[2] + R || a[1] < bx[1] - R || a[1] > bx[3] + R || b[0] < bx[0] - R || b[0] > bx[2] + R || b[1] < bx[1] - R || b[1] > bx[3] + R) continue;
      let way;
      if (w.ring.length >= 200) { if (!w.walk) w.walk = ringWalker(w.ring, R); way = w.walk(a, b); } else way = walkRing(w.ring, a, b);
      if (!way || way.da > R || way.db > R) continue;
      const cost = way.length + way.da + way.db;
      if (!best || cost < best.cost) best = { cost, way };
    }
    if (!best || best.way.length > max) return null;
    return runAlong([a, ...best.way.points, b], { len: step, closed: false, cornerDeg: 35 }).slice(1, -1);
  }

  /** A point well inside to build things round: the middle of the shape's area when that is inside it, else a point that is. */
  middle() {
    const r = this.rings[0];
    if (!r) return [0, 0];
    let a = 0, x = 0, y = 0;
    for (const ring of this.rings) {
      for (let i = 0, n = ring.length; i < n; i++) {
        const p = ring[i], q = ring[(i + 1) % n], c = p[0] * q[1] - q[0] * p[1];
        a += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c;
      }
    }
    if (Math.abs(a) > 1e-9) { x /= 3 * a; y /= 3 * a; if (this.inside(x, y)) return [x, y]; }
    const box = bboxOf([r]);
    const mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    return this.inside(mid[0], mid[1]) ? mid : interiorPoint(r);
  }
}

/** The point `s` mm along a polyline; before its start or past its end the line goes straight on. */
export function pointOn(line, cum, s) {
  const n = line.length;
  let i = 0;
  if (cum) {
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
    i = lo;
  }
  const a = line[i], b = line[i + 1] || a;
  const l = cum ? cum[i + 1] - cum[i] || 1 : Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const t = (s - (cum ? cum[i] : 0)) / l;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** A number from 0 to 1 that looks random and is always the same for the same input. */
export function noise(k, seed = 0) {
  const x = Math.sin(k * 127.1 + seed * 74.7 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** A stream of such numbers. */
export function randomFrom(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
