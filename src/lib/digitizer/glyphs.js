/**
 * The outlines of drawn letters. A letter on a canvas has soft edges: how dark an edge pixel is says how much of it the letter covers, so the outline can be placed to a tenth of a
 * pixel. This follows the line where the darkness passes the half (marching squares). It is far quicker than the picture tracer, which has to find colours first.
 */
import { ringArea, simplifyRing } from "../embroidery/geometry/poly.js";

/**
 * @param {{ data: Uint8ClampedArray, width: number, height: number }} img  what is drawn is where the alpha is high; the border is empty
 * @param {{ level?: number, simplify?: number, least?: number }} o  simplify: px the outline may be off by, least: px² the smallest ring kept
 * @returns {number[][][]} rings in pixels, outer edges and holes alike (read them even-odd)
 */
export function drawnOutlines({ data, width: w, height: h }, { level = 127.5, simplify = 0.3, least = 8 } = {}) {
  const next = new Map(), at = new Map(), A = (x, y) => data[(y * w + x) * 4 + 3];
  // An edge between two pixels has a number: 2 (y w + x) to the right of a pixel, one more for the one below it. A crossing is remembered by it.
  const spot = (id) => {
    let p = at.get(id);
    if (!p) {
      const k = id >> 1, x = k % w, y = (k - x) / w, down = id & 1, a = A(x, y), b = down ? A(x, y + 1) : A(x + 1, y), t = (level - a) / (b - a);
      p = down ? [x + 0.5, y + 0.5 + t] : [x + 0.5 + t, y + 0.5];
      at.set(id, p);
    }
    return p;
  };
  const link = (a, b) => { const old = next.get(a); if (old === undefined) next.set(a, b); else if (Array.isArray(old)) old.push(b); else next.set(a, [old, b]); };
  for (let y = 0; y + 1 < h; y++) {
    for (let x = 0; x + 1 < w; x++) {
      const i = (y * w + x) * 4 + 3, a = data[i], b = data[i + 4], c = data[i + 4 * w + 4], d = data[i + 4 * w];
      const m = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
      if (m === 0 || m === 15) continue;
      const k = 2 * (y * w + x), T = k, L = k + 1, R = k + 3, B = k + 2 * w; // top, left, right, bottom edge of this square
      switch (m) { // the letter stays on the right of the way
        case 8: link(L, T); break;
        case 4: link(T, R); break;
        case 2: link(R, B); break;
        case 1: link(B, L); break;
        case 12: link(L, R); break;
        case 6: link(T, B); break;
        case 3: link(R, L); break;
        case 9: link(B, T); break;
        case 7: link(T, L); break;
        case 11: link(R, T); break;
        case 13: link(B, R); break;
        case 14: link(L, B); break;
        default: { // two corners across from each other: joined when the middle is dark
          const dark = (a + b + c + d) / 4 > level;
          if (m === 10) { if (dark) { link(L, B); link(R, T); } else { link(L, T); link(R, B); } }
          else if (dark) { link(T, L); link(B, R); } else { link(T, R); link(B, L); }
        }
      }
    }
  }
  const take = (a) => { const v = next.get(a); if (Array.isArray(v)) { const b = v.pop(); if (v.length === 1) next.set(a, v[0]); return b; } next.delete(a); return v; };
  const rings = [];
  while (next.size) {
    const start = next.keys().next().value, ring = [];
    let now = start;
    do { ring.push(spot(now)); now = take(now); } while (now !== undefined && now !== start);
    if (now === undefined || ring.length < 3 || ringArea(ring) < least) continue;
    const s = simplifyRing(ring, simplify);
    if (s.length >= 3) rings.push(s);
  }
  return rings;
}
