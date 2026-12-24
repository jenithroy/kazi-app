/**
 * A small picture that lies in the design, for the stitches made from a photograph: its colour at any place of the cloth (mm), in the light the eye adds up.
 *
 * An object of this kind keeps `photo: { w, h, rgb, bare }`: three bytes a pixel as base64 text, and (when its background was taken away) one bit a pixel that says
 * where nothing is sewn. The picture fills the object's box, so it is moved, turned, mirrored and resized with the object.
 */
import { bboxOf, composeMatrix, invertMatrix } from "../../geometry/poly.js";

/** How much more a wrong hue shows than a wrong shade, as a length. */
export const HUE = 1.7;

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
export const toLight = (hex) => { const n = parseInt(String(hex).slice(1), 16) || 0; return [LINEAR[(n >> 16) & 255], LINEAR[(n >> 8) & 255], LINEAR[n & 255]]; };
const toByte = (v) => { const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.round(c * 255))); };
export const toHex = (r, g, b) => `#${[r, g, b].map((v) => toByte(v).toString(16).padStart(2, "0")).join("")}`;

/** Light (linear r, g, b) as the eye sees it, written to `out` at `o`: lightness 0 to 1 and two colour axes (the OKLab space), where equal steps look equal. */
export function toSight(r, g, b, out, o) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[o] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

export function packBytes(bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8190) text += btoa(String.fromCharCode(...bytes.subarray(i, i + 8190))); // (a multiple of three: the pieces join up)
  return text;
}
export function unpackBytes(text) {
  const raw = atob(text), out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** A picture's pixels ({ width, height, data: RGBA }) as an object keeps them. */
export function packPicture({ width: w, height: h, data }) {
  const rgb = new Uint8Array(w * h * 3), bare = new Uint8Array(Math.ceil((w * h) / 8));
  let any = false;
  for (let i = 0; i < w * h; i++) {
    rgb[i * 3] = data[i * 4]; rgb[i * 3 + 1] = data[i * 4 + 1]; rgb[i * 3 + 2] = data[i * 4 + 2];
    if (data[i * 4 + 3] < 128) { bare[i >> 3] |= 1 << (i & 7); any = true; if (!rgb[i * 3] && !rgb[i * 3 + 1] && !rgb[i * 3 + 2]) rgb.fill(255, i * 3, i * 3 + 3); } // (nothing at all was there: white, should it be sewn)
  }
  return { w, h, rgb: packBytes(rgb), ...(any ? { bare: packBytes(bare) } : {}) };
}

export class Picture {
  /**
   * @param {{ w, h, rgb, bare }} photo
   * @param {number[][][]} rings the object's outline in its own frame (the picture fills its box)
   * @param {object} transform the object's place
   * @param {{ light?, contrast?, colour?, sharp?, invert?, whole? }} look light and contrast -100 to 100, colour 0 (grey) to 200 %, sharp 0 to 100, whole: the background is sewn too
   */
  constructor(photo, rings, transform, look = {}) {
    const { w, h } = photo, box = bboxOf(rings), n = w * h;
    const m = transform ? composeMatrix(transform) : [1, 0, 0, 1, 0, 0];
    Object.assign(this, { w, h, matrix: m, back: invertMatrix(m), kx: w / (box[2] - box[0]), ky: h / (box[3] - box[1]), x0: box[0], y0: box[1] });
    this.mmPerPx = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]) / (this.kx * this.ky));
    const rgb = unpackBytes(photo.rgb), bits = photo.bare && !look.whole ? unpackBytes(photo.bare) : null;
    this.bare = bits ? Uint8Array.from({ length: n }, (_, i) => (bits[i >> 3] >> (i & 7)) & 1) : null;
    // the look: brightness and contrast on the values as they are seen, then colour strength
    const { light = 0, contrast = 0, colour = 100, sharp = 0, invert = false } = look, slope = contrast >= 0 ? 1 + contrast / 50 : 1 + contrast / 125, lift = light * 0.9;
    const v = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) { const x = (rgb[i] - 128) * slope + 128 + lift; v[i] = invert ? 255 - x : x; }
    if (colour !== 100) for (let i = 0; i < n; i++) { const g = 0.299 * v[i * 3] + 0.587 * v[i * 3 + 1] + 0.114 * v[i * 3 + 2]; for (let c = 0; c < 3; c++) v[i * 3 + c] = g + ((v[i * 3 + c] - g) * colour) / 100; }
    if (sharp > 0) sharpen(v, w, h, sharp / 70, Math.max(1, Math.round(0.8 / this.mmPerPx)));
    const lin = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) lin[i] = LINEAR[v[i] < 0 ? 0 : v[i] > 255 ? 255 : v[i] | 0];
    this.light = lin;
    // sums from the top left corner, so the mean of any box is four look-ups
    const W = w + 1, sum = (this.sum = new Float64Array(W * (h + 1) * 4));
    for (let y = 0; y < h; y++) {
      let a = 0, b = 0, c = 0, d = 0;
      for (let x = 0; x < w; x++) {
        const i = y * w + x, on = this.bare && this.bare[i] ? 0 : 1, to = ((y + 1) * W + x + 1) * 4, up = (y * W + x + 1) * 4;
        a += lin[i * 3] * on; b += lin[i * 3 + 1] * on; c += lin[i * 3 + 2] * on; d += on;
        sum[to] = sum[up] + a; sum[to + 1] = sum[up + 1] + b; sum[to + 2] = sum[up + 2] + c; sum[to + 3] = sum[up + 3] + d;
      }
    }
  }

  /** The mean light of a square of `mm` round a place, written to out[o..o+2]; false where there is nothing to sew. */
  mean(x, y, mm, out, o) {
    const b = this.back, px = (b[0] * x + b[2] * y + b[4] - this.x0) * this.kx, py = (b[1] * x + b[3] * y + b[5] - this.y0) * this.ky, r = Math.max(0.5, mm / this.mmPerPx / 2);
    if (px < -0.5 || py < -0.5 || px > this.w + 0.5 || py > this.h + 0.5) return false;
    const x0 = Math.max(0, Math.min(this.w - 1, Math.round(px - r))), y0 = Math.max(0, Math.min(this.h - 1, Math.round(py - r)));
    const x1 = Math.max(x0 + 1, Math.min(this.w, Math.round(px + r))), y1 = Math.max(y0 + 1, Math.min(this.h, Math.round(py + r)));
    const W = this.w + 1, s = this.sum, A = (y0 * W + x0) * 4, B = (y0 * W + x1) * 4, C = (y1 * W + x0) * 4, D = (y1 * W + x1) * 4;
    const n = s[D + 3] - s[B + 3] - s[C + 3] + s[A + 3];
    if (n < 0.5 * (x1 - x0) * (y1 - y0)) return false;
    for (let c = 0; c < 3; c++) out[o + c] = (s[D + c] - s[B + c] - s[C + c] + s[A + c]) / n;
    return true;
  }

  /** How dark a place looks: 0 (white) to 1 (black), or -1 where there is nothing to sew. */
  dark(x, y, mm) {
    const t = this.tmp || (this.tmp = new Float32Array(3));
    if (!this.mean(x, y, mm, t, 0)) return -1;
    return 1 - Math.min(1, Math.max(0, 0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2])) ** (1 / 2.2);
  }
}

/** Edges made crisper: each value moved away from the mean of what is round it. */
function sharpen(v, w, h, amount, r) {
  const soft = v.slice(), line = new Float32Array(Math.max(w, h));
  const pass = (n, m, step, next) => {
    for (let c = 0; c < 3; c++) for (let j = 0; j < m; j++) {
      const o = j * next + c;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += soft[o + Math.max(0, Math.min(n - 1, i)) * step];
      for (let i = 0; i < n; i++) { line[i] = sum / (2 * r + 1); sum += soft[o + Math.min(n - 1, i + r + 1) * step] - soft[o + Math.max(0, i - r) * step]; }
      for (let i = 0; i < n; i++) soft[o + i * step] = line[i];
    }
  };
  for (let k = 0; k < 2; k++) { pass(w, h, 3, w * 3); pass(h, w, w * 3, 3); }
  for (let i = 0; i < v.length; i++) v[i] += (v[i] - soft[i]) * amount;
}

/**
 * The thread colours that make a picture best, darkest first: `n` of them at the most, as "#rrggbb".
 *
 * Colours that are alike are counted together, and a colour that covers little counts for more than its share (the green of an eye is a hundredth of a portrait and
 * is what people look at). Then groups: each colour belongs to the nearest thread, each thread moves to the middle of its colours, pulled towards the far ones
 * (a mix can only make what lies between its threads). Two threads nobody could tell apart become one, and the free place goes to the colour that is worst off.
 * With `from` (the threads a person has) the ones that take away most of what is wrong are chosen out of those, one after the other.
 */
export function pictureColours(pic, n, from = null) {
  const step = Math.max(1, Math.floor((pic.w * pic.h) / 60000)), bins = new Map(), s = new Float32Array(3), L = pic.light;
  for (let i = Math.floor(step / 2); i < pic.w * pic.h; i += step) {
    if (pic.bare && pic.bare[i]) continue;
    toSight(L[i * 3], L[i * 3 + 1], L[i * 3 + 2], s, 0);
    const key = Math.round(s[0] * 28) * 65536 + Math.round(s[1] * 60 + 60) * 256 + Math.round(s[2] * 60 + 60);
    let b = bins.get(key);
    if (!b) bins.set(key, (b = [0, 0, 0, 0]));
    b[0] += L[i * 3]; b[1] += L[i * 3 + 1]; b[2] += L[i * 3 + 2]; b[3]++;
  }
  const list = [...bins.values()].map(([r, g, b, c]) => { toSight(r / c, g / c, b / c, s, 0); return { l: [r / c, g / c, b / c], p: [s[0], s[1] * HUE, s[2] * HUE], w: c ** 0.6 }; });
  if (!list.length) return ["#222222"];
  const gap = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  if (from && from.length) {
    const far = list.map(() => 1), left = from.map((hex) => { const l = toLight(hex); toSight(...l, s, 0); return { hex, p: [s[0], s[1] * HUE, s[2] * HUE] }; }), out = [];
    while (out.length < n && left.length) {
      const gain = left.map((t) => list.reduce((g, b, i) => g + Math.max(0, far[i] - gap(b.p, t.p)) * b.w, 0)), k = gain.indexOf(Math.max(...gain));
      if (gain[k] <= 1e-9) break;
      const [t] = left.splice(k, 1);
      list.forEach((b, i) => { far[i] = Math.min(far[i], gap(b.p, t.p)); });
      out.push(t);
    }
    return out.sort((a, b) => a.p[0] - b.p[0]).map((t) => t.hex.toLowerCase());
  }
  const near = (p, threads) => { let k = 0, d = Infinity; for (let i = 0; i < threads.length; i++) { const e = gap(p, threads[i].p); if (e < d) { d = e; k = i; } } return [k, d]; };
  const ALIKE = 0.0036; // (two colours nearer than this nobody could tell apart)
  /** The colour whose thread would take away the most of what is wrong now, or null when every colour has a thread that is as good as its own. */
  const worst = (threads) => {
    const far = list.map((b) => (threads.length ? near(b.p, threads)[1] : 1));
    let best = null, gain = -1;
    for (const b of list.map((_, i) => i).filter((i) => far[i] > ALIKE).sort((x, y) => list[y].w * far[y] - list[x].w * far[x]).slice(0, 40).map((i) => list[i])) {
      let g = 0;
      for (let i = 0; i < list.length; i++) { const d = gap(list[i].p, b.p); if (d < far[i]) g += (far[i] - d) * list[i].w; }
      if (g > gain) { gain = g; best = b; }
    }
    return best && { p: best.p, l: best.l };
  };
  let threads = [], most = [];
  for (let round = 0; round < 5; round++) {
    while (threads.length < Math.min(n, list.length)) { const t = worst(threads); if (!t) break; threads.push(t); }
    for (let turn = 0; turn < 12; turn++) {
      const sum = threads.map(() => new Float64Array(7));
      for (const b of list) {
        const [k, d] = near(b.p, threads), w = b.w * (1 + 40 * d), o = sum[k];
        for (let c = 0; c < 3; c++) { o[c] += b.p[c] * w; o[c + 3] += b.l[c] * w; }
        o[6] += w;
      }
      let moved = 0;
      threads = threads.map((t, k) => { const o = sum[k]; if (!o[6]) return t; const p = [o[0] / o[6], o[1] / o[6], o[2] / o[6]]; moved = Math.max(moved, gap(p, t.p)); return { p, l: [o[3] / o[6], o[4] / o[6], o[5] / o[6]] }; });
      if (moved < 1e-6) break;
    }
    const kept = [], whole = threads.length;
    for (const t of threads) if (!kept.some((k) => gap(k.p, t.p) < ALIKE)) kept.push(t);
    if (kept.length > most.length) most = kept.slice();
    threads = kept;
    if (kept.length === whole) break;
  }
  return [...new Set(most.sort((a, b) => a.p[0] - b.p[0]).map((t) => toHex(...t.l)))];
}
