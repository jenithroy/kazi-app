/**
 * Two colours of a picture made one by a person. It happens as soon as every pixel has its colour, before any region is made, so the two areas are one shape with no line between them.
 */
const FAR = 14; // a colour is found again when a new reading has one this near to it (CIELAB): the sliders move the colours a little

const nearest = (lab, palLab, K) => {
  let best = -1, bd = FAR;
  for (let k = 0; k < K; k++) { const d = Math.hypot(palLab[k * 3] - lab[0], palLab[k * 3 + 1] - lab[1], palLab[k * 3 + 2] - lab[2]); if (d < bd) { bd = d; best = k; } }
  return best;
};

/**
 * @param {number[][][]} joins  [[lab of the colour that goes, lab of the colour it becomes], ...] in the order they were asked for
 * @param {number} K  how many real colours the palette has
 * @returns {Int32Array | null}  what each colour becomes, or null when none of the joins fits this picture. `labels`, `lab2` (the second colour of an edge pixel, 255: none) and `soft` are changed in
 *   place; a colour that is gone gets the look of the one it became in `palRgb`, and is out of reach in `palLab`, so that nothing found later is given to it.
 */
export function joinColours(joins, K, { labels, lab2, soft, palRgb, palLab }) {
  const was = palLab.slice(), to = Int32Array.from({ length: 256 }, (_, i) => i);
  let any = false;
  for (const [a, b] of joins) {
    const from = nearest(a, was, K), into = nearest(b, was, K);
    if (from < 0 || into < 0 || to[from] === to[into]) continue;
    const gone = to[from], stays = to[into];
    for (let k = 0; k < K; k++) if (to[k] === gone) to[k] = stays;
    any = true;
  }
  if (!any) return null;
  for (let i = 0; i < labels.length; i++) {
    labels[i] = to[labels[i]];
    if (lab2[i] !== 255 && (lab2[i] = to[lab2[i]]) === labels[i]) { lab2[i] = 255; soft[i] = 255; }
  }
  for (let k = 0; k < K; k++) if (to[k] !== k) for (let j = 0; j < 3; j++) { palRgb[k * 3 + j] = palRgb[to[k] * 3 + j]; palLab[k * 3 + j] = 1e4; }
  return to;
}
