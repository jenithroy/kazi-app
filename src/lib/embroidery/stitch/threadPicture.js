/**
 * A pattern drawn as thread on nothing (the background stays clear): every stitch is a lit thread, brightest along its middle, darker at its sides and where the
 * needle goes in, and a little lighter or darker with its direction, which is what makes satin shine and shows a pattern pressed into a fill.
 */
import { CMD, UNITS_PER_MM } from "../pattern.js";
import { patchPainter } from "./paint.js";

/**
 * @param {object} pattern  { threads, stitches }
 * @param {object} o  pxPerMm (default 8), marginMm (default 0.6), threadMm (default 0.4), box ([x0, y0, x1, y1] in mm: drawn instead of the pattern's own size), patches (cloth laid or cut during the sewing, see paint.js)
 * @returns {{ width: number, height: number, data: Uint8ClampedArray, originX: number, originY: number, pxPerMm: number }}
 */
export function threadPicture(pattern, { pxPerMm = 8, marginMm = 0.6, threadMm = 0.4, box = null, patches = null } = {}) {
  const st = pattern.stitches;
  let [x0, y0, x1, y1] = box || [Infinity, Infinity, -Infinity, -Infinity];
  if (!box) {
    for (const [x, y, c] of st) if (c === CMD.STITCH) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (x0 === Infinity) x0 = y0 = x1 = y1 = 0;
    x0 /= UNITS_PER_MM; y0 /= UNITS_PER_MM; x1 /= UNITS_PER_MM; y1 /= UNITS_PER_MM;
  }
  const originX = x0 - marginMm, originY = y0 - marginMm;
  const width = Math.max(1, Math.ceil((x1 - x0 + 2 * marginMm) * pxPerMm)), height = Math.max(1, Math.ceil((y1 - y0 + 2 * marginMm) * pxPerMm));
  const data = new Uint8ClampedArray(width * height * 4);
  const half = Math.max(0.55, (threadMm / 2) * pxPerMm);
  const patch = patchPainter({ width, height, data }, patches, ([x, y]) => [(x - originX) * pxPerMm, (y - originY) * pxPerMm]);
  let k = 0, last = null;
  for (let i = 0; i < st.length; i++) {
    const [x, y, c] = st[i];
    patch(i);
    if (c === CMD.COLOR_CHANGE) { k = Math.min(k + 1, pattern.threads.length - 1); last = null; continue; }
    if (c !== CMD.STITCH) { if (c === CMD.JUMP) last = null; continue; }
    const p = [(x / UNITS_PER_MM - originX) * pxPerMm, (y / UNITS_PER_MM - originY) * pxPerMm];
    if (last) stitch(last, p, pattern.threads[k] || { r: 30, g: 30, b: 30 });
    last = p;
  }
  return { width, height, data, originX, originY, pxPerMm };

  function stitch(a, b, t) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, l = Math.sqrt(l2);
    const shine = 0.86 + 0.3 * Math.abs(Math.cos(Math.atan2(dy, dx) - 0.6)), dip = 0.5 * pxPerMm;
    const px0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - half - 1)), px1 = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0]) + half + 1));
    const py0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - half - 1)), py1 = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1]) + half + 1));
    for (let y = py0; y <= py1; y++) for (let x = px0; x <= px1; x++) {
      const cx = x + 0.5 - a[0], cy = y + 0.5 - a[1];
      const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, (cx * dx + cy * dy) / l2));
      const d = Math.hypot(cx - u * dx, cy - u * dy), cover = Math.max(0, Math.min(1, half - d + 0.5));
      if (cover <= 0) continue;
      const side = d / half, lit = shine * (0.66 + 0.34 * Math.min(1, (Math.min(u, 1 - u) * l) / dip)) * (1.08 - 0.42 * side * side);
      const i = (y * width + x) * 4, was = data[i + 3] / 255, now = cover + was * (1 - cover);
      const mix = (old, v) => (Math.min(255, v * lit * 1.12) * cover + old * was * (1 - cover)) / now;
      data[i] = mix(data[i], t.r); data[i + 1] = mix(data[i + 1], t.g); data[i + 2] = mix(data[i + 2], t.b); data[i + 3] = 255 * now;
    }
  }
}
