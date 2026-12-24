/**
 * Drawing our own patterns and motifs in few words: curves written as a path, and helpers that mirror and turn them. Everything here gives strokes: lists of points, [x, y], y down.
 */
const TAU = 2 * Math.PI;

export const plot = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
export const arc = (cx, cy, r, a0, a1, n = 12) => plot(n, (t) => { const a = a0 + (a1 - a0) * t; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
export const ring = (cx, cy, r, n = 20) => arc(cx, cy, r, 0, TAU, n);
/** A closed line round (0, 0) whose distance from it is fn(angle). */
export const polar = (n, fn, turn = -Math.PI / 2) => plot(n, (t) => { const r = fn(t * TAU); return [r * Math.cos(t * TAU + turn), r * Math.sin(t * TAU + turn)]; });

/**
 * Strokes from a path: M and L go to a point (more points may follow), H and V across and down, C and Q are curves with two and one steering points, S and T go on smoothly from the
 * curve before, Z goes back to the beginning, O is an ellipse (middle, half width, half height). Small letters count from where the pen is. `k` is the size of one unit.
 */
export function path(d, k = 0.01) {
  const words = d.match(/[a-zA-Z]|-?\d*\.?\d+/g) || [], out = [];
  let i = 0, cmd = "M", at = [0, 0], from = at, bend = null, line = null;
  const n = () => Number(words[i++]), more = () => i < words.length && !/[a-zA-Z]/.test(words[i]);
  const point = (rel) => { const x = n(), y = n(); return rel ? [at[0] + x, at[1] + y] : [x, y]; };
  const to = (p) => { if (!line) { line = [at]; out.push(line); } line.push(p); at = p; };
  const curve = (a, b, c) => { const s = at, m = Math.max(5, Math.min(16, Math.round(Math.hypot(c[0] - s[0], c[1] - s[1]) / 6) + 4)); for (let j = 1; j <= m; j++) { const t = j / m, u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; to([0, 1].map((q) => w[0] * s[q] + w[1] * a[q] + w[2] * b[q] + w[3] * c[q])); } };
  while (i < words.length) {
    if (/[a-zA-Z]/.test(words[i])) cmd = words[i++];
    const rel = cmd === cmd.toLowerCase(), c = cmd.toUpperCase();
    if (c === "Z") { to(from); bend = null; continue; }
    if (!more()) continue;
    if (c === "M") { at = point(rel); from = at; line = null; cmd = rel ? "l" : "L"; bend = null; }
    else if (c === "L") { to(point(rel)); bend = null; }
    else if (c === "H") { const x = n(); to([rel ? at[0] + x : x, at[1]]); bend = null; }
    else if (c === "V") { const y = n(); to([at[0], rel ? at[1] + y : y]); bend = null; }
    else if (c === "C") { const a = point(rel), b = point(rel), e = point(rel); curve(a, b, e); bend = b; }
    else if (c === "S") { const a = bend ? [2 * at[0] - bend[0], 2 * at[1] - bend[1]] : at, b = point(rel), e = point(rel); curve(a, b, e); bend = b; }
    else if (c === "Q" || c === "T") {
      const s = at, q = c === "Q" ? point(rel) : bend ? [2 * at[0] - bend[0], 2 * at[1] - bend[1]] : at, e = point(rel);
      curve([s[0] + ((q[0] - s[0]) * 2) / 3, s[1] + ((q[1] - s[1]) * 2) / 3], [e[0] + ((q[0] - e[0]) * 2) / 3, e[1] + ((q[1] - e[1]) * 2) / 3], e);
      bend = q;
    } else if (c === "O") { const x = n(), y = n(), rx = n(), ry = n(); out.push(plot(Math.max(10, Math.min(28, Math.round((rx + ry) / 1.6))), (t) => [x + rx * Math.cos(t * TAU), y + ry * Math.sin(t * TAU)])); line = null; }
    else i++; // (a letter that means nothing here)
  }
  return out.map((l) => l.map(([x, y]) => [x * k, y * k]));
}

const strokes = (s) => (typeof s === "string" ? path(s) : s);
export const moved = (s, dx, dy, size = 1, deg = 0) => { const a = (deg * Math.PI) / 180, c = Math.cos(a) * size, n = Math.sin(a) * size; return strokes(s).map((l) => l.map(([x, y]) => [dx + x * c - y * n, dy + x * n + y * c])); };
/** The strokes and their mirror image, left and right of the middle. */
export const both = (s) => { const l = strokes(s); return [...l, ...l.map((q) => q.map(([x, y]) => [-x, y]))]; };
/** The strokes n times round the middle. */
export const round = (n, s, first = 0) => plot(n - 1, (t) => moved(s, 0, 0, 1, first + (t * (n - 1) * 360) / n)).flat();
/** A leaf from (x, y), `l` long at the angle `deg`: two sides, and a vein unless told otherwise. */
export const leaf = (x, y, l, deg, fat = 0.3, vein = true) => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  const side = (k) => plot(10, (t) => { const u = t * l, v = k * fat * l * Math.sin(Math.PI * t) ** 0.9; return [x + u * c - v * s, y + u * s + v * c]; });
  return [side(1), side(-1), ...(vein ? [[[x, y], [x + l * 0.8 * c, y + l * 0.8 * s]]] : [])];
};
