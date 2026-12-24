/** Flat colour in the pictures made without a browser: a piece of cloth under the stitches (an appliqué), or a hole in it (cutwork). */

/**
 * Fill rings (pixels, even-odd) with a colour, with soft edges, in an RGBA picture { width, height, data }.
 * @param {number[]} rgb  the colour (0 to 255)
 */
export function paintRings({ width, height, data }, rings, rgb, alpha = 1) {
  const edges = [];
  let top = Infinity, bottom = -Infinity;
  for (const r of rings) for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i], q = r[(i + 1) % n];
    if (p[1] === q[1]) continue;
    edges.push(p[1] < q[1] ? [p, q] : [q, p]);
    top = Math.min(top, p[1], q[1]); bottom = Math.max(bottom, p[1], q[1]);
  }
  if (!edges.length) return;
  const cover = new Float32Array(width + 1), ROWS = 4;
  for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, Math.ceil(bottom)); y++) {
    cover.fill(0);
    let any = false;
    for (let s = 0; s < ROWS; s++) {
      const v = y + (s + 0.5) / ROWS, xs = [];
      for (const [p, q] of edges) if (p[1] <= v && q[1] > v) xs.push(p[0] + ((v - p[1]) * (q[0] - p[0])) / (q[1] - p[1]));
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const a = Math.max(0, xs[i]), b = Math.min(width, xs[i + 1]);
        if (b <= a) continue;
        any = true;
        for (let x = Math.floor(a); x < b; x++) cover[x] += (Math.min(b, x + 1) - Math.max(a, x)) / ROWS;
      }
    }
    if (!any) continue;
    for (let x = 0; x < width; x++) {
      const c = Math.min(1, cover[x]) * alpha;
      if (c <= 0) continue;
      const i = (y * width + x) * 4, was = data[i + 3] / 255, now = c + was * (1 - c);
      for (let k = 0; k < 3; k++) data[i + k] = (rgb[k] * c + data[i + k] * was * (1 - c)) / now;
      data[i + 3] = 255 * now;
    }
  }
}

/** Patches ({ at: the record of the pattern it is laid before, rings in mm, rgb }) as a function that paints the ones due before record i. */
export function patchPainter(img, patches, toPixel) {
  const list = (patches || []).slice().sort((a, b) => a.at - b.at);
  let k = 0;
  return (i) => { while (k < list.length && list[k].at <= i) { paintRings(img, list[k].rings.map((r) => r.map(toPixel)), list[k].rgb); k++; } };
}
