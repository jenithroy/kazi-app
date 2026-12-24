/**
 * The part of an object's stitches that lies in a window of the hoop: `clip` on an object, { x0, y0, x1, y1 } in millimetres, null for a side that is open (lib/digitizer/hoopings.js cuts a
 * design that is bigger than the hoop this way).
 *
 * The stitches are made for the whole object and then cut, so that two parts meet row for row and a pattern runs on across the seam. The seam is not a straight line: it swings about a
 * millimetre to either side, the same way for both parts, so that no line of needle holes shows. A stitch that runs along the seam is not cut: it goes to the side its middle lies on.
 */
export const SWING = 1.1; // mm: the seam lies no further than this from the window's side
export const REACH = 3.8; // mm: and no stitch goes further past it than this
const ALONG = 0.6; // a stitch that goes sideways less than this share of the way it goes along the seam runs along it
const swing = (t) => 0.7 * Math.sin(1.9 * t) + 0.4 * Math.sin(4.7 * t + 1);

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const at = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/**
 * @param {{ pts: number[][] }[]} runs  what the engine sews an object with
 * @param {{ x0: number|null, y0: number|null, x1: number|null, y1: number|null }} win
 * @param {{ near?: number, least?: number }} o  `near`: a way along the seam no longer than this (mm) is one stitch, a longer one ends the thread; `least`: a shorter piece is left out
 */
export function clipRuns(runs, win, { near = 1.6, least = 0.5 } = {}) {
  const x0 = win.x0 ?? -Infinity, y0 = win.y0 ?? -Infinity, x1 = win.x1 ?? Infinity, y1 = win.y1 ?? Infinity;
  /** What tells the places on the stitch from a to b that are inside. */
  const sides = (a, b) => {
    const w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, wholeX = w < ALONG * h && w < 2 * REACH, wholeY = h < ALONG * w && h < 2 * REACH;
    const inX = mx >= x0 && mx <= x1, inY = my >= y0 && my <= y1;
    return (p) => {
      if (wholeX ? !inX : p[0] < x0 + swing(p[1]) || p[0] > x1 + swing(p[1])) return false;
      return wholeY ? inY : p[1] >= y0 + swing(p[0]) && p[1] <= y1 + swing(p[0]);
    };
  };
  const deep = (p) => p[0] > x0 + SWING && p[0] < x1 - SWING && p[1] > y0 + SWING && p[1] < y1 - SWING;
  const beyond = (a, b) => Math.max(a[0], b[0]) < x0 - SWING || Math.min(a[0], b[0]) > x1 + SWING || Math.max(a[1], b[1]) < y0 - SWING || Math.min(a[1], b[1]) > y1 + SWING;
  /** Where between two places of a stitch (as shares of its length) the seam is crossed; `was`: whether the first of them is inside. */
  const seam = (inside, a, b, t0, t1, was) => { for (let i = 0; i < 12; i++) { const t = (t0 + t1) / 2; if (inside(at(a, b, t)) === was) t0 = t; else t1 = t; } return at(a, b, was ? t0 : t1); };
  const out = [];
  for (const r of runs) {
    const { pts } = r;
    let piece = null, any = false;
    const close = () => {
      let l = 0;
      if (piece) for (let i = 1; i < piece.length; i++) l += dist(piece[i - 1], piece[i]);
      if (l >= least) { out.push(any ? { ...r, pts: piece, join: true, connectMax: near } : { ...r, pts: piece }); any = true; }
      piece = null;
    };
    const enter = (p) => {
      const e = piece && piece[piece.length - 1], d = e ? dist(e, p) : 0;
      if (!e) piece = [p];
      else if (d <= 0.6 && piece.length > 1) piece[piece.length - 1] = at(e, p, 0.5); // (two rows of a fill turn round in one needle hole here too)
      else if (d <= near) piece.push(p);
      else { close(); piece = [p]; }
    };
    let was = false;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (was && deep(a) && deep(b)) { piece.push(b); continue; }
      if (beyond(a, b)) { was = false; continue; }
      const inside = sides(a, b), start = inside(a), n = Math.max(1, Math.ceil(dist(a, b) / 0.4));
      if (start && !was) enter(a);
      was = start;
      for (let k = 1, t0 = 0; k <= n; t0 = k / n, k++) {
        const now = inside(k === n ? b : at(a, b, k / n));
        if (now === was) continue;
        const c = seam(inside, a, b, t0, k / n, was);
        if (now) enter(c); else piece.push(c);
        was = now;
      }
      if (was) piece.push(b);
    }
    close();
  }
  return out;
}
