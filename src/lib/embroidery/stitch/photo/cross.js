/** A photograph in cross stitch: one square, one colour, sewn colour by colour with the needle going from cross to cross. */
import { crossCells } from "../types/lattice.js";
import { chance } from "./rows.js";
import { HUE, toLight, toSight } from "./picture.js";

export function crossPicture(pic, rings, colours, s, inside, box) {
  const g = s.size, nx = Math.max(1, Math.round((box[2] - box[0]) / g)), ny = Math.max(1, Math.round((box[3] - box[1]) / g));
  const x0 = (box[0] + box[2] - nx * g) / 2, y0 = (box[1] + box[3] - ny * g) / 2, own = new Int8Array(nx * ny).fill(-1), K = colours.length;
  const light = colours.map(toLight), sight = new Float32Array(K * 3), t = new Float32Array(3), o = new Float32Array(3), blend = s.blend / 100, owed = new Float32Array((nx + 2) * (ny + 1) * 3);
  light.forEach((l, k) => toSight(l[0], l[1], l[2], sight, k * 3));
  for (let j = 0; j < ny; j++) for (let q = 0; q < nx; q++) {
    const i = j & 1 ? nx - 1 - q : q, x = x0 + (i + 0.5) * g, y = y0 + (j + 0.5) * g;
    if (!inside(x, y) || !pic.mean(x, y, g, t, 0) || pic.dark(x, y, g) * 100 <= s.leave) continue;
    const at = (j * (nx + 2) + i + 1) * 3;
    for (let c = 0; c < 3; c++) t[c] += Math.max(-0.4, Math.min(0.4, owed[at + c]));
    toSight(Math.max(0, t[0]), Math.max(0, t[1]), Math.max(0, t[2]), o, 0);
    let best = 0, bd = Infinity;
    for (let k = 0; k < K; k++) { const d = (o[0] - sight[k * 3]) ** 2 + HUE * HUE * ((o[1] - sight[k * 3 + 1]) ** 2 + (o[2] - sight[k * 3 + 2]) ** 2); if (d < bd) { bd = d; best = k; } }
    own[j * nx + i] = best;
    const dir = j & 1 ? -1 : 1;
    for (let c = 0; c < 3; c++) {
      const e = (t[c] - light[best][c]) * blend * (0.9 + 0.2 * chance(i, j)), row = (nx + 2) * 3;
      owed[at + dir * 3 + c] += (e * 7) / 16; owed[at + row - dir * 3 + c] += (e * 3) / 16; owed[at + row + c] += (e * 5) / 16; owed[at + row + dir * 3 + c] += e / 16;
    }
  }
  if (s.group > 1) joinSmall(own, nx, ny, s.group, sight);
  // the most scattered colours first, as with the threads
  const count = new Int32Array(K), alone = new Float64Array(K), runs = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = own[j * nx + i];
    if (k < 0) continue;
    count[k]++;
    if (!((i && own[j * nx + i - 1] === k) || (i < nx - 1 && own[j * nx + i + 1] === k) || (j && own[(j - 1) * nx + i] === k) || (j < ny - 1 && own[(j + 1) * nx + i] === k))) alone[k]++;
  }
  const order = colours.map((_, i) => i).filter((i) => count[i]).sort((a, b) => alone[b] / count[b] - alone[a] / count[a]), rank = new Array(K).fill(-1);
  order.forEach((k, i) => { rank[k] = i; });
  let start = null;
  for (const k of order) {
    const full = new Uint8Array(nx * ny);
    for (let i = 0; i < nx * ny; i++) if (own[i] === k) full[i] = 1;
    const later = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && own[j * nx + i] >= 0 && rank[own[j * nx + i]] > rank[k], node = (p) => [Math.round((p[0] - x0) / g), Math.round((p[1] - y0) / g)];
    let run = null;
    for (const pts of crossCells({ full, nx, ny, x0, y0, g }, { strands: s.strands, style: s.style }, start)) {
      if (pts.length < 2) continue;
      const way = run ? hiddenWay(node(start), node(pts[0]), later, nx, ny) : null;
      if (way) { for (const [i, j] of way) run.push([x0 + i * g, y0 + j * g]); for (let i = 1; i < pts.length; i++) run.push(pts[i]); } else { run = pts.slice(); runs.push({ color: colours[k], pts: run }); }
      start = pts[pts.length - 1];
    }
  }
  return runs;
}

/**
 * A way from one corner of the grid to another that later crosses will hide: diagonally through squares still to be sewn, where a leg of the later cross lies right
 * on top of it, or at a pinch along a side between two such squares. The corners it passes, or null when there is none that is short enough.
 */
function hiddenWay(a, b, later, nx, ny) {
  const far = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])), most = 14;
  if (far > most) return null;
  const W = nx + 1, id = (i, j) => j * W + i, goal = id(...b), cost = new Map([[id(...a), 0]]), via = new Map(), rings = [[id(...a)]];
  for (let c = 0; c <= most; c++) for (const n of rings[c] || []) {
    if (cost.get(n) !== c) continue;
    if (n === goal) { const way = []; for (let m = n; via.has(m); m = via.get(m)) way.push([m % W, Math.floor(m / W)]); return way.reverse(); }
    const i = n % W, j = Math.floor(n / W);
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const u = i + dx, v = j + dy, side = !dx || !dy;
      if (u < 0 || v < 0 || u > nx || v > ny) continue;
      if (side ? !(dx ? later(Math.min(i, u), j) && later(Math.min(i, u), j - 1) : later(i, Math.min(j, v)) && later(i - 1, Math.min(j, v))) : !later(Math.min(i, u), Math.min(j, v))) continue;
      const m = id(u, v), t = c + (side ? 3 : 1);
      if (t > most || (cost.has(m) && cost.get(m) <= t)) continue;
      cost.set(m, t); via.set(m, n);
      (rings[t] || (rings[t] = [])).push(m);
    }
  }
  return null;
}

/** Groups of fewer than `least` squares of one colour (touching at a side or a corner) take the most alike colour next to them, the smallest first; not one that stands out from all of them. */
function joinSmall(own, nx, ny, least, sight) {
  for (let size = 1; size < least; size++) {
    const seen = new Uint8Array(nx * ny);
    for (let c = 0; c < nx * ny; c++) {
      if (seen[c] || own[c] < 0) continue;
      const k = own[c], list = [c], round = new Map();
      seen[c] = 1;
      for (let q = 0; q < list.length; q++) {
        const i = list[q] % nx, j = Math.floor(list[q] / nx);
        for (let v = Math.max(0, j - 1); v <= Math.min(ny - 1, j + 1); v++) for (let u = Math.max(0, i - 1); u <= Math.min(nx - 1, i + 1); u++) {
          const e = v * nx + u;
          if (own[e] === k) { if (!seen[e]) { seen[e] = 1; list.push(e); } } else if (own[e] >= 0) round.set(own[e], (round.get(own[e]) || 0) + 1);
        }
      }
      if (list.length > size || !round.size) continue;
      const far = (m) => Math.hypot(sight[m * 3] - sight[k * 3], sight[m * 3 + 1] - sight[k * 3 + 1], sight[m * 3 + 2] - sight[k * 3 + 2]) - 0.004 * round.get(m);
      const to = [...round.keys()].sort((a, b) => far(a) - far(b))[0];
      if (far(to) > (0.07 * least) / list.length) continue;
      for (const e of list) own[e] = to;
    }
  }
}
