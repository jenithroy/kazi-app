/**
 * A photograph in coloured threads: one layer of close rows, and along each row the thread changes to the colour the picture asks for there. What a thread gets
 * wrong is handed on to the rows after it, so a few neighbouring rows together have the light of the picture and the eye mixes them.
 *
 * Each row is divided the best way there is (not from left to right by the nearest colour), with no piece shorter than a stitch a machine likes. Then every colour is
 * sewn in one go as far as it can be: the thread goes from piece to piece under the colours that are sewn after it, and is cut only where it would show.
 */
import { islandsOf, ringArea, simplifyRing } from "../../geometry/poly.js";
import { fillUnderlayRuns } from "../underlay.js";
import { chance, Rows } from "./rows.js";
import { HUE, toLight, toSight } from "./picture.js";

const CELL = 0.5; // mm along a row
const OFF = HUE * HUE;
const SAME = 0.0036; // two colours no further apart than this (squared) look the same on cloth

/**
 * Which colour each cell of the rows gets: { own: Int8Array (row by row, -1 for none), rows }.
 * @param {import("./picture.js").Picture} pic
 */
export function divideRows(pic, rings, colours, s) {
  const rows = new Rows(rings, s.angle, s.spacing, CELL), C = rows.cells, K = colours.length, own = new Int8Array(rows.count * C).fill(-1);
  const light = colours.map(toLight), sight = new Float32Array(K * 3);
  light.forEach((l, k) => toSight(l[0], l[1], l[2], sight, k * 3));
  const least = Math.max(2, Math.round(s.shortest / CELL)), cloth = s.bare ? K - 1 : -1, change = 0.02, blend = s.blend / 100, keep = 0.5;
  // what is still owed to the next two rows, in light
  let owed = [new Float32Array(C * 3), new Float32Array(C * 3)];
  const want = new Float32Array(C * 3), seen = new Float32Array(3), cost = new Float64Array((C + 1) * K), run = new Float64Array((C + 1) * K), from = new Int32Array((C + 1) * K), best = new Float64Array(C + 1), bestK = new Int32Array(C + 1);
  for (let r = 0; r < rows.count; r++) {
    const now = owed[0], next = owed[1], after = new Float32Array(C * 3), span = rows.spans[r];
    for (let q = 0; q + 1 < span.length; q += 2) {
      let i0 = Math.max(0, Math.ceil((span[q] - rows.u0) / CELL - 0.5)), end = Math.min(C, Math.floor((span[q + 1] - rows.u0) / CELL + 0.5));
      while (i0 < end) {
        // the next stretch of cells where there is something to sew
        let i1 = i0;
        const ok = (i) => { const p = rows.at(r, rows.u0 + (i + 0.5) * CELL); return pic.mean(p[0], p[1], CELL * 1.2, want, i * 3); };
        while (i0 < end && !ok(i0)) i0++;
        i1 = i0;
        while (i1 < end && (i1 === i0 || ok(i1))) i1++;
        const n = i1 - i0;
        if (n * CELL >= 1) {
          // what each colour would cost in each cell, summed along the row
          for (let j = 0; j < n; j++) {
            const i = i0 + j, o = i * 3, t = [0, 1, 2].map((c) => want[o + c] + Math.max(-0.5, Math.min(0.5, now[o + c])));
            toSight(t[0], t[1], t[2], seen, 0);
            const a = seen[0], b = seen[1], d = seen[2];
            toSight(want[o], want[o + 1], want[o + 2], seen, 0);
            for (let k = 0; k < K; k++) {
              const x = sight[k * 3], y = sight[k * 3 + 1], z = sight[k * 3 + 2];
              // (where the picture looks like the cloth nothing is better than the cloth, though a thread may be a hair nearer)
              const open = k === cloth && (seen[0] - x) ** 2 + OFF * ((seen[1] - y) ** 2 + (seen[2] - z) ** 2) < SAME;
              const c = open ? 0 : (a - x) ** 2 + OFF * ((b - y) ** 2 + (d - z) ** 2) + keep * ((seen[0] - x) ** 2 + 2 * OFF * ((seen[1] - y) ** 2 + (seen[2] - z) ** 2));
              cost[(j + 1) * K + k] = cost[j * K + k] + c;
            }
          }
          // the cheapest way to divide it: run = ends here in this colour, best = ends here in any
          const m = Math.min(least, n);
          best[0] = 0;
          for (let j = 1; j <= n; j++) {
            best[j] = Infinity;
            for (let k = 0; k < K; k++) {
              const e = j * K + k;
              run[e] = Infinity;
              if (j > m && run[e - K] < Infinity) { run[e] = run[e - K] + cost[e] - cost[e - K]; from[e] = from[e - K]; }
              if (j >= m && best[j - m] < Infinity) { const c = best[j - m] + cost[e] - cost[(j - m) * K + k] + (j > m ? change : 0); if (c < run[e]) { run[e] = c; from[e] = j - m; } }
              if (run[e] < best[j]) { best[j] = run[e]; bestK[j] = k; }
            }
          }
          for (let j = n; j > 0;) { const k = bestK[j], b = from[j * K + k]; for (let i = b; i < j; i++) own[r * C + i0 + i] = k; j = b; }
          // what is left over goes to the rows after this one, spread a little along them
          for (let i = i0; i < i1; i++) {
            const k = own[r * C + i];
            for (let c = 0; c < 3; c++) {
              const e = (want[i * 3 + c] + Math.max(-0.5, Math.min(0.5, now[i * 3 + c])) - light[k][c]) * blend * (0.94 + 0.12 * chance(i, r));
              for (const [d, w] of [[-1, 0.25], [0, 0.5], [1, 0.25]]) { const to = Math.max(i0, Math.min(i1 - 1, i + d)) * 3 + c; next[to] += e * w * 0.7; after[to] += e * w * 0.3; }
            }
          }
        }
        i0 = i1 + (i1 === i0 ? 1 : 0);
      }
    }
    owed = [next, after];
  }
  return { own, rows };
}

/** The pieces of each colour: { row, a, b } (cells, b not included). */
function piecesOf({ own, rows }, K) {
  const out = Array.from({ length: K }, () => []), C = rows.cells;
  for (let r = 0; r < rows.count; r++) for (let i = 0; i < C;) {
    const k = own[r * C + i];
    let j = i + 1;
    while (j < C && own[r * C + j] === k) j++;
    if (k >= 0) out[k].push({ row: r, a: i, b: j });
    i = j;
  }
  return out;
}

/** The colours in the order to sew them: the most scattered first, for its way from piece to piece is hidden by all that come after. */
function orderOf(pieces, { own, rows }) {
  const C = rows.cells;
  const alone = pieces.map((list, k) => {
    let n = 0;
    for (const p of list) {
      let near = 0;
      for (const d of [-2, -1, 1, 2]) { const r = p.row + d; if (r >= 0 && r < rows.count) for (let i = p.a; i < p.b; i++) if (own[r * C + i] === k) { near++; break; } }
      n += near < 2 ? 1 : near < 3 ? 0.4 : 0;
    }
    return n;
  });
  return pieces.map((_, k) => k).filter((k) => pieces[k].length).sort((a, b) => alone[b] - alone[a]);
}

/** The way through all pieces of one colour, and which of the steps between them must be cut. */
function linkPieces(list, k, rank, sight, { own, rows }, start, clean = 50) {
  const C = rows.cells, gap = rows.gap, G = 3, cols = Math.ceil((C * CELL) / G) + 1, box = new Map();
  const end = (p, side) => [(side ? p.b : p.a) * CELL, p.row * gap];
  list.forEach((p, i) => { for (const side of [0, 1]) { const e = end(p, side), key = Math.floor(e[1] / G) * cols + Math.floor(e[0] / G); if (!box.has(key)) box.set(key, []); box.get(key).push(i * 2 + side); } });
  const done = new Uint8Array(list.length), pieceAt = new Int32Array(rows.count * C).fill(-1);
  list.forEach((p, i) => pieceAt.fill(i, p.row * C + p.a, p.row * C + p.b));
  /** How much of a straight step would be seen: its length over what is already sewn, by how different the colour there is. */
  const shown = (x0, y0, x1, y1) => {
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(d / 0.3));
    let sum = 0;
    for (let i = 0; i <= n; i++) {
      const r = Math.round((y0 + ((y1 - y0) * i) / n) / gap), c = Math.floor((x0 + ((x1 - x0) * i) / n) / CELL - 1e-6);
      const q = r < 0 || r >= rows.count || c < 0 || c >= C ? -1 : own[r * C + c];
      if (q >= 0 && rank[q] > rank[k]) continue;
      if (q === k) { if (done[pieceAt[r * C + c]]) sum += SAME; continue; } // (across the rows of its own colour it is still a line)
      sum += q < 0 ? 1.4 : 0.3 + 4 * Math.hypot(sight[q * 3] - sight[k * 3], sight[q * 3 + 1] - sight[k * 3 + 1], sight[q * 3 + 2] - sight[k * 3 + 2]);
    }
    return (sum * d) / (n + 1);
  };
  const CUT = 9 * 2 ** ((50 - clean) / 25), SAME = 0.3; // what a cut is worth, in mm of thread
  let at = start || [0, 0], left = list.length;
  const chains = [];
  let chain = null;
  while (left) {
    let best = -1, low = Infinity, far = false;
    const gx = Math.floor(at[0] / G), gy = Math.floor(at[1] / G);
    for (let ring = 0; ring < 400; ring++) {
      if (best >= 0 && (ring - 1) * G > low) break;
      if (ring > 5 && best >= 0) break;
      for (let y = gy - ring; y <= gy + ring; y++) for (let x = gx - ring; x <= gx + ring; x += y === gy - ring || y === gy + ring ? 1 : 2 * ring || 1) {
        if (x < 0 || x >= cols) continue;
        for (const id of box.get(y * cols + x) || []) {
          const p = list[id >> 1];
          if (done[id >> 1]) continue;
          const e = end(p, id & 1), d = Math.hypot(e[0] - at[0], e[1] - at[1]);
          if (d >= low) continue;
          // rows are sewn one after the other: a piece that would be left behind on the way is worth going to now
          const c = d + (chain ? Math.min(CUT, 7 * shown(at[0], at[1], e[0], e[1]) + (d > 12 ? CUT : 0)) : 0) + 0.15 * (p.b - p.a) * CELL * 0.2;
          if (c < low) { low = c; best = id; far = !chain || c - d >= CUT; }
        }
      }
    }
    const p = list[best >> 1], side = best & 1;
    done[best >> 1] = 1;
    left--;
    if (far) { chain = []; chains.push(chain); }
    chain.push(side ? { row: p.row, a: p.b, b: p.a } : p);
    at = end(p, side ? 0 : 1);
  }
  return chains;
}

/**
 * Give the cells of a chain to the colour round them that is most like it, when that is no further from its own than `small` tenths. Whether anything was given.
 * `cloth`: the place of the cloth among the colours when it takes part (cells given to it stay open), else -1.
 */
function giveAway(chain, k, sight, { own, rows }, small, cloth) {
  if (small < 0.3) return false;
  const C = rows.cells, far = (m) => Math.hypot(sight[m * 3] - sight[k * 3], sight[m * 3 + 1] - sight[k * 3 + 1], sight[m * 3 + 2] - sight[k * 3 + 2]);
  let given = false;
  for (const p of chain) {
    const a = Math.min(p.a, p.b), b = Math.max(p.a, p.b), o = p.row * C, look = (r, i) => { const m = r >= 0 && r < rows.count && i >= 0 && i < C ? own[r * C + i] : -1, c = m < 0 ? cloth : m; return c >= 0 && c !== k ? [c] : []; };
    const near = [...look(p.row, a - 1), ...look(p.row, b), ...look(p.row - 1, (a + b) >> 1), ...look(p.row + 1, (a + b) >> 1)];
    if (!near.length) continue;
    const to = near.sort((x, y) => far(x) - far(y))[0];
    if (far(to) > small * 0.1) continue;
    for (let i = a; i < b; i++) own[o + i] = to === cloth ? -1 : to;
    given = true;
  }
  return given;
}

/** The outline of all that is sewn, as rings on the cloth: the edges between cells with a thread and cells without, joined up. */
function sewnOutline({ own, rows }) {
  const C = rows.cells, R = rows.count, W = C + 1, on = (r, c) => r >= 0 && r < R && c >= 0 && c < C && own[r * C + c] >= 0;
  // each edge goes from corner to corner with the sewn side on its right; two can leave one corner (cells that touch at a point)
  const next = new Map(), add = (a, b) => { if (next.has(a)) next.get(a).push(b); else next.set(a, [b]); };
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (!on(r, c)) continue;
    const at = r * W + c;
    if (!on(r - 1, c)) add(at, at + 1);
    if (!on(r, c + 1)) add(at + 1, at + W + 1);
    if (!on(r + 1, c)) add(at + W + 1, at + W);
    if (!on(r, c - 1)) add(at + W, at);
  }
  const rings = [];
  for (const [from, list] of next) while (list.length) {
    const ring = [];
    for (let at = from; ; ) { ring.push(rows.at((at / W | 0) - 0.5, rows.u0 + (at % W) * CELL)); const to = next.get(at); if (!to || !to.length) break; at = to.pop(); if (at === from) break; }
    const smooth = ring.length > 3 ? simplifyRing(ring, 0.4) : ring;
    if (smooth.length > 2 && ringArea(smooth) > 1.5) rings.push(smooth);
  }
  return rings;
}

/** Do two colours look the same? */
function alike(a, b) {
  const p = [0, 0, 0], q = [0, 0, 0];
  toSight(...toLight(a), p, 0);
  toSight(...toLight(b), q, 0);
  return (p[0] - q[0]) ** 2 + OFF * ((p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2) < SAME;
}

/** The needle holes along a chain of pieces. */
function sewChain(chain, rows, s) {
  const pts = [], put = (p) => { const q = pts[pts.length - 1]; if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.3) pts.push(p); };
  for (const p of chain) {
    const a = rows.u0 + p.a * CELL, b = rows.u0 + p.b * CELL, len = Math.abs(b - a), dir = Math.sign(b - a), A = rows.at(p.row, a), last = pts[pts.length - 1];
    if (last) { const d = Math.hypot(A[0] - last[0], A[1] - last[1]), n = Math.ceil(d / 3); for (let i = 1; i < n; i++) put([last[0] + ((A[0] - last[0]) * i) / n, last[1] + ((A[1] - last[1]) * i) / n]); }
    put(A);
    if (len > s.length) {
      // the holes of neighbouring rows are kept from lying side by side
      let at = s.length * (0.35 + 0.6 * chance(p.row, 3));
      for (; at < len - 1; at += s.length) put(rows.at(p.row, a + dir * at));
      if (len - (at - s.length) > s.length) put(rows.at(p.row, a + (dir * (at - s.length + len)) / 2));
    }
    put(rows.at(p.row, b));
  }
  return pts;
}

/**
 * @returns {{ color: string, pts: number[][], under?: boolean }[]} runs in the order they are sewn
 */
export function colourThreads(pic, rings, all, s, start = null) {
  // (the cloth takes part as one more colour, and its pieces are then left out; a thread that looks like the cloth has nothing to do)
  const threads = s.bare ? all.filter((c) => !alike(c, s.bare)) : all, colours = s.bare ? [...threads, s.bare] : threads, cut = divideRows(pic, rings, colours, s), { rows } = cut, sight = new Float32Array(colours.length * 3);
  if (s.bare) for (let i = 0; i < cut.own.length; i++) if (cut.own[i] === threads.length) cut.own[i] = -1;
  colours.forEach((c, k) => { const l = toLight(c); toSight(l[0], l[1], l[2], sight, k * 3); });
  let order, chainsOf;
  for (let pass = 0; ; pass++) {
    const pieces = piecesOf(cut, colours.length), rank = new Array(colours.length).fill(-1);
    order = orderOf(pieces, cut);
    order.forEach((k, i) => { rank[k] = i; });
    let at = null, crumbs = 0;
    chainsOf = order.map((k) => {
      const chains = linkPieces(pieces[k], k, rank, sight, cut, at, s.clean), last = chains[chains.length - 1];
      if (last) at = [last[last.length - 1].b * CELL, last[last.length - 1].row * rows.gap];
      return chains;
    });
    if (pass === s.tidy) break;
    // A crumb of a colour that would need a cut of its own takes the colour beside it instead, unless it stands out (the dark of an eye is worth its cut).
    order.forEach((k, i) => { for (const chain of chainsOf[i]) if (giveAway(chain, k, sight, cut, s.crumb / (chain.reduce((n, p) => n + Math.abs(p.b - p.a), 0) * CELL), s.bare ? threads.length : -1)) crumbs++; });
    if (!crumbs) break;
  }
  const runs = [];
  if (s.underlay && order.length) {
    // (under a picture without its background there is nothing to hold down where nothing is sewn)
    let at = start;
    for (const { outer, holes } of islandsOf(pic.bare || s.bare ? sewnOutline(cut) : rings)) {
      if (ringArea(outer) < 12) continue;
      for (const pts of fillUnderlayRuns([outer, ...holes], { type: "tatami", angle: s.angle, start: at })) { runs.push({ color: colours[order[0]], pts, under: true }); at = pts[pts.length - 1]; }
    }
  }
  order.forEach((k, i) => {
    for (const chain of chainsOf[i]) {
      const pts = sewChain(chain, rows, s);
      if (pts.length > 1) runs.push({ color: colours[k], pts });
    }
  });
  return runs;
}
