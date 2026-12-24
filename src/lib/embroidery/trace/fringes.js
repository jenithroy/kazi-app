/**
 * False slivers along the border of two colours.
 *
 * In a small or compressed picture the border between two colours is a soft band several pixels wide (JPEG keeps colour in blocks of 16 pixels), and the colours in it are mixes. When a mix
 * comes near a third colour of the picture, the band becomes a thin piece of that colour: a red sliver between the yellow and the navy of a letter, a brown one between orange and black. A
 * whole colour that is only such a border is dropped early (quantize.js, `transitionalEntries`); this finds single pieces.
 */
import { connectedComponents } from "./labels.js";

export const FRINGE = {
  widePx: 7, // a band is no wider than this, in pixels of the picture as it came
  border: 0.85, // two colours make up this much of its outline ...
  each: 0.12, // ... and each of them at least this much
  nearer: 0.6, // its own pixels are nearer to a mix of the two than this share of their distance to the colour they were given
  small: 30, // pixels of the picture as it came: a piece no bigger than this ...
  nearerSmall: 0.8, // ... is given away more easily
  least: 10, // how far (of 255, all three channels together) its pixels must be from the colour they were given
};

/**
 * Flags the pixels of false slivers.
 * @param {Uint8Array} labels  colour of each pixel
 * @param {ArrayLike<number>} rgb  the picture, three numbers a pixel
 * @param {ArrayLike<number>} pal  the colours, three numbers each
 * @param {number} K  how many colours
 * @param {number} scale  how many pixels of the picture as it came one pixel of this map is wide
 * @param {Uint8Array} flag  gets 1 for the pixels found
 * @returns {number} how many pieces were found
 */
export function flagFringes(labels, w, h, rgb, pal, K, scale, flag, o = FRINGE) {
  const { comp, count, area, label } = connectedComponents(labels, w, h);
  const edge = new Float64Array(count), side = new Float64Array(count * K), sum = new Float64Array(count * 3);
  const meet = (i, j) => { const a = comp[i], b = comp[j]; if (a === b) return; edge[a]++; edge[b]++; if (labels[j] < K) side[a * K + labels[j]]++; if (labels[i] < K) side[b * K + labels[i]]++; };
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const c = comp[i];
    for (let j = 0; j < 3; j++) sum[c * 3 + j] += rgb[i * 3 + j];
    if (x + 1 < w) meet(i, i + 1); else edge[c]++;
    if (y + 1 < h) meet(i, i + w); else edge[c]++;
    if (x === 0) edge[c]++;
    if (y === 0) edge[c]++;
  }
  const bad = new Uint8Array(count);
  let found = 0;
  for (let c = 0; c < count; c++) {
    const own = label[c];
    if (own >= K || (2.2 * area[c] * scale) / edge[c] > o.widePx) continue; // (the outline counted along pixels is about a tenth longer than it is)
    let a = -1, b = -1;
    for (let k = 0; k < K; k++) { if (k === own || !side[c * K + k]) continue; if (a < 0 || side[c * K + k] > side[c * K + a]) { b = a; a = k; } else if (b < 0 || side[c * K + k] > side[c * K + b]) b = k; }
    if (b < 0) continue;
    const sa = side[c * K + a] / edge[c], sb = side[c * K + b] / edge[c];
    if (sa + sb < o.border || sb < o.each) continue;
    const m = [0, 1, 2].map((j) => sum[c * 3 + j] / area[c]), A = [0, 1, 2].map((j) => pal[a * 3 + j]), B = [0, 1, 2].map((j) => pal[b * 3 + j]), C = [0, 1, 2].map((j) => pal[own * 3 + j]);
    const v = B.map((q, j) => q - A[j]), vv = v.reduce((s, q) => s + q * q, 0), t = vv ? Math.max(0, Math.min(1, m.reduce((s, q, j) => s + (q - A[j]) * v[j], 0) / vv)) : 0;
    const mix = Math.hypot(...m.map((q, j) => q - A[j] - t * v[j])), far = Math.hypot(...m.map((q, j) => q - C[j]));
    if (far > o.least && mix < (area[c] * scale * scale <= o.small ? o.nearerSmall : o.nearer) * far) { bad[c] = 1; found++; }
  }
  if (found) for (let i = 0; i < comp.length; i++) if (bad[comp[i]]) flag[i] = 1;
  return found;
}
