/**
 * A photograph drawn with one thread that never stops: dots, close together where the picture is dark and far apart where it is light, joined by the shortest
 * round trip that can be found. From a step away the line reads as shades.
 */
import { chance } from "./rows.js";

/**
 * Dots spread by darkness: thrown down roughly, then each one moved a few times to the middle of what is nearest to it, which spaces them evenly.
 * @returns {{ x: Float64Array, y: Float64Array, n: number }}
 */
function spread(pic, box, inside, s) {
  const g = Math.max(0.3, s.close * 0.42), nx = Math.max(1, Math.ceil((box[2] - box[0]) / g)), ny = Math.max(1, Math.ceil((box[3] - box[1]) / g));
  // how many dots each little square wants: one per `close` x `close` where it is black
  const want = new Float32Array(nx * ny), full = (g * g) / (s.close * s.close), low = s.leave / 100, bend = 2 ** (-s.weight / 50);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = box[0] + (i + 0.5) * g, y = box[1] + (j + 0.5) * g;
    if (!inside(x, y)) continue;
    const d = pic.dark(x, y, g * 1.5);
    if (d > low) want[j * nx + i] = full * Math.max(0.02, d) ** (1.5 * bend);
  }
  const xs = [], ys = [];
  let row = new Float32Array(nx + 2), next = new Float32Array(nx + 2);
  for (let j = 0; j < ny; j++) {
    const back = j & 1, dir = back ? -1 : 1;
    for (let q = 0; q < nx; q++) {
      const i = back ? nx - 1 - q : q, w = want[j * nx + i];
      if (!w) continue; // (what is owed is not carried into the light)
      const v = w + row[i + 1], on = v > 0.5 + 0.3 * (chance(i, j) - 0.5) ? 1 : 0, e = v - on;
      if (on) { xs.push(box[0] + (i + 0.2 + 0.6 * chance(j, i)) * g); ys.push(box[1] + (j + 0.2 + 0.6 * chance(i, j + 7)) * g); }
      if (i + 1 + dir >= 0) row[i + 1 + dir] += (e * 7) / 16;
      next[i + 1 - dir] += (e * 3) / 16; next[i + 1] += (e * 5) / 16; next[i + 1 + dir] += e / 16;
    }
    [row, next] = [next, row.fill(0)];
  }
  const n = xs.length, x = Float64Array.from(xs), y = Float64Array.from(ys);
  if (!n) return { x, y, n };
  // every little square belongs to its nearest dot; the dots move to the middle of their squares
  const G = Math.max(s.close * 1.5, g), cx = Math.ceil((box[2] - box[0]) / G) + 1, cy = Math.ceil((box[3] - box[1]) / G) + 1;
  for (let turn = 0; turn < 6; turn++) {
    const { head, link } = buckets(x, y, n, box, G, cx, cy), sx = new Float64Array(n), sy = new Float64Array(n), sw = new Float64Array(n);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const w = want[j * nx + i];
      if (!w) continue;
      const px = box[0] + (i + 0.5) * g, py = box[1] + (j + 0.5) * g, bx = Math.floor((px - box[0]) / G), by = Math.floor((py - box[1]) / G);
      let best = -1, bd = Infinity;
      for (let ring = 0; ring < 6 && (best < 0 || (ring - 1) * G < Math.sqrt(bd)); ring++) {
        for (let v = Math.max(0, by - ring); v <= Math.min(cy - 1, by + ring); v++) for (let u = Math.max(0, bx - ring); u <= Math.min(cx - 1, bx + ring); u++) {
          if (Math.max(Math.abs(v - by), Math.abs(u - bx)) !== ring) continue;
          for (let q = head[v * cx + u]; q >= 0; q = link[q]) { const d = (x[q] - px) ** 2 + (y[q] - py) ** 2; if (d < bd) { bd = d; best = q; } }
        }
      }
      if (best >= 0) { sx[best] += px * w; sy[best] += py * w; sw[best] += w; }
    }
    for (let q = 0; q < n; q++) if (sw[q]) { x[q] = sx[q] / sw[q]; y[q] = sy[q] / sw[q]; }
  }
  return { x, y, n };
}

/** Dots by the square they lie in: the first of each square and, for each dot, the next one. */
function buckets(x, y, n, box, G, cx, cy) {
  const head = new Int32Array(cx * cy).fill(-1), link = new Int32Array(n);
  for (let q = 0; q < n; q++) { const k = Math.min(cy - 1, Math.max(0, Math.floor((y[q] - box[1]) / G))) * cx + Math.min(cx - 1, Math.max(0, Math.floor((x[q] - box[0]) / G))); link[q] = head[k]; head[k] = q; }
  return { head, link };
}

/** The `K` nearest dots of each dot, nearest first (-1 where there are fewer). */
function nearest(x, y, n, box, K) {
  const G = Math.max(0.5, Math.sqrt(((box[2] - box[0]) * (box[3] - box[1])) / n) * 1.6), cx = Math.ceil((box[2] - box[0]) / G) + 1, cy = Math.ceil((box[3] - box[1]) / G) + 1;
  const { head, link } = buckets(x, y, n, box, G, cx, cy), out = new Int32Array(n * K).fill(-1), dist = new Float64Array(K);
  for (let q = 0; q < n; q++) {
    const bx = Math.floor((x[q] - box[0]) / G), by = Math.floor((y[q] - box[1]) / G);
    let have = 0;
    for (let ring = 0; ring < 12; ring++) {
      if (have === K && dist[K - 1] < ((ring - 1) * G) ** 2) break;
      for (let v = Math.max(0, by - ring); v <= Math.min(cy - 1, by + ring); v++) for (let u = Math.max(0, bx - ring); u <= Math.min(cx - 1, bx + ring); u++) {
        if (Math.max(Math.abs(v - by), Math.abs(u - bx)) !== ring) continue;
        for (let p = head[v * cx + u]; p >= 0; p = link[p]) {
          if (p === q) continue;
          const d = (x[p] - x[q]) ** 2 + (y[p] - y[q]) ** 2;
          if (have === K && d >= dist[K - 1]) continue;
          let i = have < K ? have++ : K - 1;
          for (; i > 0 && dist[i - 1] > d; i--) { dist[i] = dist[i - 1]; out[q * K + i] = out[q * K + i - 1]; }
          dist[i] = d; out[q * K + i] = p;
        }
      }
    }
  }
  return out;
}

/**
 * A short way through all dots: first along a curve that visits every corner of the area, then made shorter by turning stretches round and moving short pieces to
 * a better place, until nothing helps any more (or the time that is worth spending is used up).
 */
export function shortWay(x, y, n, box, work = 60) {
  if (n < 3) return Int32Array.from({ length: n }, (_, i) => i);
  const size = Math.max(box[2] - box[0], box[3] - box[1]) || 1, key = new Float64Array(n);
  for (let q = 0; q < n; q++) {
    // (Hilbert's curve: near on the curve is near on the cloth)
    let u = Math.min(1023, Math.floor(((x[q] - box[0]) / size) * 1023)), v = Math.min(1023, Math.floor(((y[q] - box[1]) / size) * 1023)), d = 0;
    for (let s = 512; s > 0; s >>= 1) { const rx = (u & s) > 0 ? 1 : 0, ry = (v & s) > 0 ? 1 : 0; d += s * s * ((3 * rx) ^ ry); if (!ry) { if (rx) { u = 1023 - u; v = 1023 - v; } [u, v] = [v, u]; } }
    key[q] = d;
  }
  const way = Int32Array.from({ length: n }, (_, i) => i).sort((a, b) => key[a] - key[b]), pos = new Int32Array(n), K = 8, near = nearest(x, y, n, box, K);
  for (let i = 0; i < n; i++) pos[way[i]] = i;
  const D = (a, b) => Math.hypot(x[a] - x[b], y[a] - y[b]), rest = new Uint8Array(n), LONG = Math.max(1000, Math.min(50000, 3e7 / n));
  const flip = (i, j) => { for (; i < j; i++, j--) { const a = way[i], b = way[j]; way[i] = b; pos[b] = i; way[j] = a; pos[a] = j; } };
  let left = work * n;
  for (let again = true, turn = 0; again && turn < 14 && left > 0; turn++) {
    again = false;
    for (let q = 0; q < n && left > 0; q++) {
      const a = q;
      if (rest[a]) continue;
      let better = false;
      for (let side = 0; side < 2 && !better; side++) {
        // take away the step from a to its follower (or the one before it) and join a to something nearer
        const i = pos[a], b = side ? (i > 0 ? way[i - 1] : -1) : i < n - 1 ? way[i + 1] : -1, ab = b < 0 ? 0 : D(a, b);
        for (let k = 0; k < K; k++) {
          const c = near[a * K + k];
          if (c < 0) break;
          const ac = D(a, c);
          left--;
          if (b >= 0 && ac >= ab) break;
          const j = pos[c], d = side ? (j > 0 ? way[j - 1] : -1) : j < n - 1 ? way[j + 1] : -1;
          const now = ab + (d < 0 ? 0 : D(c, d)), then = ac + (b < 0 || d < 0 ? 0 : D(b, d));
          if (then < now - 1e-7) {
            const [lo, hi] = side ? [Math.min(i, j), Math.max(i, j) - 1] : [Math.min(i, j) + 1, Math.max(i, j)];
            if (hi - lo < LONG) { flip(lo, hi); for (const p of [a, b, c, d]) if (p >= 0) rest[p] = 0; better = true; break; }
          }
        }
      }
      // or take a and up to two dots after it out, and put them between two others
      for (let m = 1; m <= 3 && !better; m++) {
        const i = pos[a], e = i + m - 1;
        if (i === 0 || e >= n - 1) break;
        const p = way[i - 1], z = way[e], f = way[e + 1], out = D(p, a) + D(z, f) - D(p, f);
        if (out <= 1e-7) continue;
        for (let k = 0; k < K && !better; k++) {
          const c = near[a * K + k];
          if (c < 0 || D(a, c) >= out) break;
          left--;
          const j = pos[c];
          if (j >= i && j <= e) continue;
          for (const to of [j, j - 1]) {
            // between way[to] and way[to + 1]
            if (to < 0 || to >= n - 1 || (to >= i - 1 && to <= e)) continue;
            const u = way[to], v = way[to + 1], back = u === c, add = (back ? D(u, a) + D(z, v) : D(u, z) + D(a, v)) - D(u, v);
            if (add < out - 1e-7 && Math.abs(to - i) < LONG) {
              const piece = Array.from(way.subarray(i, e + 1)), run = back ? piece : piece.reverse();
              if (to > e) { way.copyWithin(i, e + 1, to + 1); way.set(run, to - m + 1); for (let q2 = i; q2 <= to; q2++) pos[way[q2]] = q2; }
              else { way.copyWithin(to + 1 + m, to + 1, i); way.set(run, to + 1); for (let q2 = to + 1; q2 <= e; q2++) pos[way[q2]] = q2; }
              for (const r of [p, f, u, v, a, z]) rest[r] = 0;
              better = true;
              break;
            }
          }
        }
      }
      if (better) { again = true; q--; } else rest[a] = 1;
    }
  }
  return way;
}

export function oneThread(pic, rings, s, inside, box) {
  const { x, y, n } = spread(pic, box, inside, s);
  if (n < 2) return [];
  const way = shortWay(x, y, n, box), runs = [];
  let pts = [];
  for (let i = 0; i < n; i++) {
    const q = way[i], p = [x[q], y[q]], last = pts[pts.length - 1];
    if (last) {
      const d = Math.hypot(p[0] - last[0], p[1] - last[1]);
      if (d < 0.35) continue;
      if (d > s.far) { if (pts.length > 1) runs.push(pts); pts = [p]; continue; } // (across an empty part: cut)
      const m = Math.ceil(d / 4);
      for (let k = 1; k < m; k++) pts.push([last[0] + ((p[0] - last[0]) * k) / m, last[1] + ((p[1] - last[1]) * k) / m]);
    }
    pts.push(p);
  }
  if (pts.length > 1) runs.push(pts);
  return runs;
}
