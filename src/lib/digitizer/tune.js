/**
 * Light, contrast and colour strength of a picture, set by hand before it is read. A pale scan gets darker lines, a dull photograph gets colours the tracer can tell apart. Black stays black
 * and white stays white when only the light is changed, so a white background is not sewn because of it. Pure sums on pixels.
 */
export const TUNE = Object.freeze({ light: 0, contrast: 0, vivid: 0 }); // each -100 to 100

const part = (v) => (Number.isFinite(v) ? Math.max(-100, Math.min(100, v)) / 100 : 0);
export const isTuned = (s) => !!s && Object.keys(TUNE).some((k) => part(s[k]) !== 0);

/** What each of the 256 values becomes: first the light (a curve through black and white), then the contrast (steeper or flatter round the middle). */
export function tuneCurve({ light = 0, contrast = 0 } = {}) {
  const g = 2 ** (-1.4 * part(light)), c = part(contrast), slope = c >= 0 ? 1 + 2.2 * c : 1 + 0.75 * c, out = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) out[i] = Math.round(255 * ((i / 255) ** g - 0.5) * slope + 127.5);
  return out;
}

/** Change the pixels (r, g, b, a after one another) in place. Returns them. */
export function tunePixels(data, settings) {
  if (!isTuned(settings)) return data;
  const curve = tuneCurve(settings), v = part(settings.vivid), k = v >= 0 ? 1 + 1.6 * v : 1 + v;
  for (let i = 0; i < data.length; i += 4) {
    let r = curve[data[i]], g = curve[data[i + 1]], b = curve[data[i + 2]];
    if (k !== 1) { const y = 0.299 * r + 0.587 * g + 0.114 * b; r = y + (r - y) * k; g = y + (g - y) * k; b = y + (b - y) * k; }
    data[i] = r; data[i + 1] = g; data[i + 2] = b; // (the array holds 0 to 255 and rounds)
  }
  return data;
}
