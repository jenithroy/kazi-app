/**
 * The sums behind the pattern maker: strokes drawn in a tile, their mirror images, rubbing out, moving, and a drawing made from shapes that are there already. A stroke is { pts: [[x, y], …], g }:
 * strokes of one `g` were drawn together and are chosen together. Millimetres, from the tile's top left corner.
 */
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const TAU = 2 * Math.PI;
export const lengthOf = (pts) => pts.reduce((s, p, i) => (i ? s + dist(p, pts[i - 1]) : 0), 0);

/** Fewer points, none of them further than `eps` from where the line went. */
export function simpler(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length), todo = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop(), p = pts[a], q = pts[b], dx = q[0] - p[0], dy = q[1] - p[1], l = dx * dx + dy * dy;
    let far = eps, at = -1;
    for (let i = a + 1; i < b; i++) { const t = l ? Math.max(0, Math.min(1, ((pts[i][0] - p[0]) * dx + (pts[i][1] - p[1]) * dy) / l)) : 0, d = Math.hypot(pts[i][0] - p[0] - t * dx, pts[i][1] - p[1] - t * dy); if (d > far) { far = d; at = i; } }
    if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** A line drawn with a shaky hand, a little smoother; its two ends stay where they are. */
export function steadier(pts, eps) {
  let out = pts.filter((p, i) => !i || dist(p, pts[i - 1]) > eps / 4);
  for (let k = 0; k < 2; k++) out = out.map((p, i) => (i && i < out.length - 1 ? [(out[i - 1][0] + 2 * p[0] + out[i + 1][0]) / 4, (out[i - 1][1] + 2 * p[1] + out[i + 1][1]) / 4] : p));
  return simpler(out, eps);
}

/** What a stroke is repeated as while it is drawn. */
export const MIRRORS = [["none", "Off"], ["h", "Left, right"], ["v", "Up, down"], ["hv", "Both"], ["r3", "Star 3", "Three times round the middle"], ["r4", "Star 4", "Four times round the middle"], ["r6", "Star 6", "Six times round the middle"]];
export function copiesOf(pts, how, w, h) {
  const cx = w / 2, cy = h / 2, fx = ([x, y]) => [2 * cx - x, y], fy = ([x, y]) => [x, 2 * cy - y];
  const all = how === "h" ? [pts, pts.map(fx)] : how === "v" ? [pts, pts.map(fy)] : how === "hv" ? [pts, pts.map(fx), pts.map(fy), pts.map((p) => fx(fy(p)))]
    : /^r\d$/.test(how) ? Array.from({ length: Number(how[1]) }, (_, i) => { const a = (i / Number(how[1])) * TAU, c = Math.cos(a), s = Math.sin(a); return pts.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]); }) : [pts];
  // (a stroke that lies on the mirror is its own image: it is not sewn twice)
  const near = Math.max(w, h) * 0.012, alike = (a, b) => { const on = (p, l) => l.some((q, i) => i && toPiece(p, l[i - 1], q) < near); return a.every((p) => on(p, b)) && b.every((p) => on(p, a)); };
  return all.filter((a, i) => !all.slice(0, i).some((b) => alike(a, b)));
}

function toPiece(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); }
export const nearStroke = (p, pts) => { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, toPiece(p, pts[i - 1], pts[i])); return d; };

/** Rub out: what lies within `r` of the way from p to q goes, the rest of each stroke stays. The same list when nothing was hit. */
export function rubOut(strokes, p, q, r) {
  let hit = false;
  const out = strokes.flatMap((s) => {
    if (!s.pts.some((a, i) => i && (toPiece(a, p, q) < r || toPiece(s.pts[i - 1], p, q) < r || crosses(s.pts[i - 1], a, p, q) || toPiece(p, s.pts[i - 1], a) < r || toPiece(q, s.pts[i - 1], a) < r))) return [s];
    hit = true;
    const fine = [s.pts[0]];
    for (let i = 1; i < s.pts.length; i++) { const a = s.pts[i - 1], b = s.pts[i], n = Math.max(1, Math.ceil(dist(a, b) / (r / 3))); for (let k = 1; k <= n; k++) fine.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
    const parts = [[]];
    for (const a of fine) { if (toPiece(a, p, q) < r) { if (parts[parts.length - 1].length) parts.push([]); } else parts[parts.length - 1].push(a); }
    return parts.filter((l) => l.length > 1 && lengthOf(l) > r * 0.6).map((l) => ({ ...s, pts: simpler(l, r / 50) }));
  });
  return hit ? out : strokes;
}
function crosses(a, b, c, d) { const s = (u, v, w) => Math.sign((v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])); return s(a, b, c) !== s(a, b, d) && s(c, d, a) !== s(c, d, b); }

export function boxOf(strokes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const [x, y] of s.pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return strokes.length ? [x0, y0, x1, y1] : null;
}

/** Strokes scaled (kx, ky) about a point, turned by `deg` about it, and moved. */
export function changed(strokes, { about = [0, 0], kx = 1, ky = 1, deg = 0, dx = 0, dy = 0 }) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return strokes.map((q) => ({ ...q, pts: q.pts.map(([x, y]) => { const u = (x - about[0]) * kx, v = (y - about[1]) * ky; return [about[0] + u * c - v * s + dx, about[1] + u * s + v * c + dy]; }) }));
}

export const curveOf = (a, m, b, n = 16) => { // (the curve goes THROUGH m)
  const c = [2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2];
  return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]; });
};
export const circleOf = (c, r, n = 28) => Array.from({ length: n + 1 }, (_, i) => [c[0] + r * Math.cos((i / n) * TAU), c[1] + r * Math.sin((i / n) * TAU)]);

/** Lines from anywhere (a shape's outline, a picture) as a tile: `side` mm for the longer way, with a little room round them. */
export function tileFrom(lines, side = 12, room = 0.14) {
  const s = lines.filter((l) => l.length > 1).map((pts, g) => ({ pts, g })), b = boxOf(s);
  if (!b) return null;
  const bw = Math.max(1e-6, b[2] - b[0]), bh = Math.max(1e-6, b[3] - b[1]), k = (side * (1 - room)) / Math.max(bw, bh), round = (v) => Math.max(2, Math.round(v * 2) / 2);
  const w = round(bw * k + side * room), h = round(bh * k + side * room);
  return { w, h, shift: 0, strokes: s.map((q) => ({ ...q, pts: simpler(q.pts.map(([x, y]) => [w / 2 + (x - (b[0] + b[2]) / 2) * k, h / 2 + (y - (b[1] + b[3]) / 2) * k]), side * 0.004) })).filter((q) => lengthOf(q.pts) > side * 0.02) };
}

/** Millimetres of line in each square millimetre of cloth: over about 1 the lines lie so close that nothing of the drawing is left to see. */
export const fullness = (strokes, w, h) => strokes.reduce((s, q) => s + lengthOf(q.pts), 0) / Math.max(1, w * h);
