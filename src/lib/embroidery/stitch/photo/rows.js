/** The rows a photograph is sewn in: parallel lines cut to a shape, divided into cells of half a millimetre. */
import { transformRings } from "../../geometry/poly.js";

/** Small steady "chance" for a pair of numbers, the same every time: 0 to 1. */
export const chance = (a, b = 0) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return (h >>> 0) / 4294967296; };

export class Rows {
  /** @param {number[][][]} rings the shape (mm) @param {number} angle of the rows (degrees) @param {number} gap between them @param {number} cell their length (mm) */
  constructor(rings, angle, gap, cell) {
    const a = (angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), turned = transformRings(rings, [c, -s, s, c, 0, 0]);
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    for (const r of turned) for (const p of r) { u0 = Math.min(u0, p[0]); u1 = Math.max(u1, p[0]); v0 = Math.min(v0, p[1]); v1 = Math.max(v1, p[1]); }
    const count = Math.max(1, Math.round((v1 - v0) / gap));
    Object.assign(this, { c, s, gap: (v1 - v0) / count, cell, u0, v0, count, cells: Math.max(1, Math.ceil((u1 - u0) / cell)) });
    // where each row is inside the shape: [from, to, from, to ...] along it
    this.spans = Array.from({ length: count }, () => []);
    for (const r of turned) for (let i = 0; i < r.length; i++) {
      const p = r[i], q = r[(i + 1) % r.length], lo = Math.min(p[1], q[1]), hi = Math.max(p[1], q[1]);
      if (hi - lo < 1e-9) continue;
      for (let k = Math.max(0, Math.ceil((lo - v0) / this.gap - 0.5)); k < count; k++) {
        const v = this.v(k);
        if (v >= hi) break;
        if (v >= lo) this.spans[k].push(p[0] + ((v - p[1]) * (q[0] - p[0])) / (q[1] - p[1]));
      }
    }
    for (const x of this.spans) x.sort((p, q) => p - q);
  }

  v(row) { return this.v0 + (row + 0.5) * this.gap; }

  /** A place in a row, on the cloth. */
  at(row, u) { const v = this.v(row); return [this.c * u - this.s * v, this.s * u + this.c * v]; }

  /** The other way: { row, u } (row not rounded). */
  find(p) { return { u: this.c * p[0] + this.s * p[1], row: (this.c * p[1] - this.s * p[0] - this.v0) / this.gap - 0.5 }; }
}
