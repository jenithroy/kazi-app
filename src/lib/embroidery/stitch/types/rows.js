/** Fills made of straight rows: what differs is where the rows lie and where the needle goes down along them. */
import { offsetRings } from "../../geometry/clip.js";
import { Region, noise } from "./region.js";
import { layRows, parallelRows, pressed, splitter, TURN, weave } from "./sweep.js";
import { patternLines, patternOf } from "./art/patterns.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const smooth = (t) => t * t * (3 - 2 * t);

/** Cut every stitch longer than `len` into equal parts. */
export function cutLong(paths, len) {
  return paths.map((p) => {
    const out = [p[0]];
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i], n = Math.ceil(dist(a, b) / len - 1e-6);
      for (let k = 1; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
      out.push(b);
    }
    return out;
  });
}

/** How a pattern is set out, from the settings of a stitch. */
const ASIDE = { own: null, none: 0, half: 0.5, third: 1 / 3 };
export const setOut = (s, box) => ({ box, size: s.size / 100, angle: s.artTurn ?? s.turn, bulge: (s.bulge || 0) / 100, wide: (s.wide ?? 100) / 100, gapX: s.gapX || 0, gapY: s.gapY || 0, aside: ASIDE[s.aside] ?? null });

/** How the rows of a satin are split: at the lines of its pattern and of the drawings pressed into it, else only where a stitch would be too long. */
export function satinSplit(region, s, ctx) {
  const lines = [...(s.press ? patternLines(patternOf(s.art), setOut(s, region.box)) : []), ...(ctx.carve ? ctx.carve.lines : [])];
  return lines.length ? pressed(lines, s.longest) : splitter(s.longest);
}

const satinRows = (region, { angle, spacing, longest, pullComp, start, goal = null, hidden = true, seed = 0, split = splitter(longest, seed) }) =>
  layRows(region, parallelRows(region, { angle, spacing }).rows, { zigzag: true, split, pullComp, start, goal, hidden, travelMax: Math.max(2.5, spacing * 2) });

export const zigzag = (region, s, ctx) => satinRows(region, { angle: ctx.angle, spacing: s.gap / 2, longest: s.longest, pullComp: ctx.pullComp, start: ctx.start, hidden: false });

export const wideSatin = (region, s, ctx) => satinRows(region, { angle: ctx.angle, spacing: s.density, longest: s.longest, pullComp: ctx.pullComp, start: ctx.start, goal: ctx.goal, split: satinSplit(region, s, ctx) });

/** Satin over a padding of its own: each layer under it is smaller and crosses the one above, so the middle stands up. */
export function raised(region, s, ctx) {
  const out = [];
  let at = ctx.start;
  for (let k = s.layers; k >= 1; k--) {
    const inner = offsetRings(region.rings, -(0.7 + (k - 1) * s.step), { join: "round" });
    if (!inner.length) continue;
    const paths = satinRows(new Region(inner), { angle: ctx.angle + (k % 2 ? 90 : 0), spacing: 0.55, longest: Math.min(5, s.longest), pullComp: 0, start: at, seed: k });
    for (const p of paths) { out.push({ pts: p, under: true }); at = p[p.length - 1]; }
  }
  for (const p of satinRows(region, { angle: ctx.angle, spacing: s.density, longest: s.longest, pullComp: ctx.pullComp, start: at, goal: ctx.goal, split: satinSplit(region, s, ctx) })) out.push({ pts: p });
  return out;
}

/** Rows whose holes fall on the lines of a pattern. Between those, only as many holes as the stitch length asks for, scattered so they make no lines of their own. */
export function patterned(region, s, ctx) {
  const grid = parallelRows(region, { angle: ctx.angle, spacing: ctx.spacing });
  const n = grid.rows.length;
  if (!n) return [];
  const th = (ctx.angle * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
  const step = n > 1 ? grid.vs[1] - grid.vs[0] : 1;
  const marks = Array.from({ length: n }, () => []);
  // (drawings pressed in by hand come on top of the pattern, or lie in a plain fill)
  const press = ctx.carve, lines = press && press.plain ? [] : patternLines(patternOf(s.art), setOut(s, region.box));
  for (const line of press ? [...lines, ...press.lines] : lines) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i];
      const u0 = a[0] * c + a[1] * sn, v0 = -a[0] * sn + a[1] * c, u1 = b[0] * c + b[1] * sn, v1 = -b[0] * sn + b[1] * c;
      if (v0 === v1) continue;
      const k0 = Math.max(0, Math.floor((Math.min(v0, v1) - grid.vs[0]) / step)), k1 = Math.min(n - 1, Math.ceil((Math.max(v0, v1) - grid.vs[0]) / step));
      for (let k = k0; k <= k1; k++) { const v = grid.vs[k]; if ((v0 <= v) !== (v1 <= v)) marks[k].push(u0 + ((u1 - u0) * (v - v0)) / (v1 - v0)); }
    }
  }
  for (const m of marks) m.sort((a, b) => a - b);
  const len = ctx.stitchLen, tight = 0.9;
  const needles = (p, k) => {
    const lo = p.u0, hi = p.u1, out = [];
    let last = lo;
    const fill = (a, b) => {
      const parts = Math.ceil((b - a) / (len * 1.15));
      for (let j = 1; j < parts; j++) out.push(a + ((b - a) * (j + (noise(k * 13 + j, 3) - 0.5) * 0.5)) / parts);
    };
    for (const u of marks[k]) {
      if (u <= last + tight) continue;
      if (u >= hi - tight) break;
      fill(last, u);
      out.push(u);
      last = u;
    }
    fill(last, hi);
    return out.map((u) => u - p.row.u0);
  };
  return layRows(region, grid.rows, { needles, turn: TURN, pullComp: ctx.pullComp, start: ctx.start, goal: ctx.goal, hidden: true });
}

/** How a fade goes from one side to the other: 0 to 1 over the shape. */
const CURVE = {
  smooth,
  even: (t) => t,
  late: (t) => t ** 2.6,
  early: (t) => 1 - (1 - t) ** 2.6,
  steps: (t) => Math.min(3, Math.floor(t * 4)) / 3,
  waves: (t) => 0.5 - 0.5 * Math.cos(t * 5 * Math.PI),
};
const curveOf = (s) => CURVE[s.curve] || smooth;

const PROFILE = {
  start: (t) => t,
  end: (t) => 1 - t,
  middle: (t) => Math.abs(2 * t - 1),
  edges: (t) => 1 - Math.abs(2 * t - 1),
};

/** Rows that lie close on one side and open up towards the other. */
export function fading(region, s, ctx) {
  const f = PROFILE[s.dense] || PROFILE.start, ease = curveOf(s);
  const near = Math.min(s.near, s.far), far = Math.max(s.near, s.far);
  const ys = (height) => {
    const out = [];
    const gap = (y) => near + (far - near) * ease(Math.max(0, Math.min(1, f(y / height))));
    let y = gap(0) / 2;
    while (y < height && out.length < 20000) { out.push(y); y += gap(y); }
    return out.length ? out : [height / 2];
  };
  const { rows } = parallelRows(region, { angle: ctx.angle, ys });
  return cutLong(layRows(region, rows, { needles: weave(ctx.stitchLen), turn: TURN, pullComp: ctx.pullComp, start: ctx.start, travelMax: far * 1.6 + 0.6 }), Math.max(ctx.stitchLen * 1.3, 4));
}

/** One set of rows shared by two colours: nearly all the first at one side, nearly all the second at the other. Every row is sewn once, so it is no thicker than a plain fill. */
export function blend(region, s, ctx) {
  const f = PROFILE[s.dense] || PROFILE.start, ease = curveOf(s);
  const all = parallelRows(region, { angle: ctx.angle, spacing: ctx.spacing }).rows;
  let owed = 0;
  // (no lone rows deep in the other colour: the thread would have to run along the edge to reach them)
  const share = (t) => { const v = ease(f(t)); return v < 0.17 ? 0 : v > 0.83 ? 1 : v; };
  const second = all.map((_, k) => { owed += share((k + 0.5) / all.length); if (owed >= 0.5) { owed -= 1; return true; } return false; });
  // rows of the other colour are left out, not left empty: the rows that remain are neighbours
  const rows = [], ids = [];
  all.forEach((r, k) => { if (second[k] === (ctx.layer === 1)) { rows.push(r); ids.push(k); } });
  if (!rows.length) return [];
  const holes = weave(ctx.stitchLen);
  // (runs of the first colour are covered by its own rows and by the second colour; those of the second would lie on the first)
  return cutLong(layRows(region, rows, { needles: (p, k) => holes(p, ids[k]), turn: TURN, pullComp: ctx.pullComp, start: ctx.start, goal: ctx.goal, hidden: ctx.layer !== 1, travelMax: 5 }), Math.max(ctx.stitchLen * 1.3, 4));
}

/** A woven fill whose rows stop short by different amounts, so the edge is torn or furry instead of straight. */
export function feathered(region, s, ctx) {
  const { rows } = parallelRows(region, { angle: ctx.angle, spacing: ctx.spacing });
  const shape = (p, k) => {
    const room = (p.s1 - p.s0) * (s.side === "both" ? 0.42 : 0.8);
    const cut = (seed) => Math.min(room, s.depth) * (0.75 * noise(k, seed) + 0.25 * noise(k >> 3, seed + 5));
    if (s.side !== "end") p.s0 += cut(1);
    if (s.side !== "start") p.s1 -= cut(2);
    return p;
  };
  return cutLong(layRows(region, rows, { needles: weave(ctx.stitchLen, 0), turn: TURN, shape, pullComp: ctx.pullComp, start: ctx.start, goal: ctx.goal, hidden: true, uneven: true, travelMax: s.depth + 1.5 }), Math.max(ctx.stitchLen * 1.2, 3.5));
}

/** Long and short stitches that do not quite line up, in two thin layers a few degrees apart, as a hand would lay them. */
export function handSewn(region, s, ctx) {
  const loose = s.loose / 100;
  const out = [];
  let at = ctx.start;
  for (let layer = 0; layer < 2; layer++) {
    const { rows } = parallelRows(region, { angle: ctx.angle + (layer ? 1 : -1) * (2 + 8 * loose), spacing: ctx.spacing * 1.38 });
    const needles = (p, k) => {
      const res = [];
      let x = p.s0 + ctx.stitchLen * (0.4 + 0.9 * noise(k, 7 + layer)), i = 0;
      while (x < p.s1 - 0.9) { res.push(x); x += ctx.stitchLen * (1 + loose * 1.1 * (noise(k * 31 + ++i, 9 + layer) - 0.45)); }
      p.holes = res;
      return res;
    };
    const across = 2 * ctx.spacing * (0.2 + 0.9 * loose);
    const shape = (p, k) => { const play = Math.min(1.1 * loose, (p.s1 - p.s0) * 0.2); p.s0 += play * noise(k, 11 + layer); p.s1 -= play * noise(k, 12 + layer); return p; };
    // (scattered by which hole of the row it is, not by where it lies: a saved file rounds places to a thousandth of a millimetre, and must be sewn the same)
    const move = (pt, p, x) => { const d = (noise(p.k * 37 + (p.holes ? p.holes.indexOf(x) : -1) + (x === p.s1 ? 23 : 0), 13 + layer) - 0.5) * across, t = ((ctx.angle + 90) * Math.PI) / 180; return [pt[0] + d * Math.cos(t), pt[1] + d * Math.sin(t)]; };
    for (const p of layRows(region, rows, { needles, turn: TURN, shape, move, pullComp: ctx.pullComp, start: at, goal: layer ? ctx.goal : null, hidden: true })) { out.push(p); at = p[p.length - 1]; }
  }
  return cutLong(out, Math.max(ctx.stitchLen * 1.8, 5));
}
