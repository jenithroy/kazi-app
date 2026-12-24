/**
 * One way through all the columns of a letter, without cutting the thread.
 *
 * The needle runs out along the middle of a column. Wherever another column branches off it turns aside and sews that one first. Then it sews the column itself on the way back, so every
 * run lies under satin that is sewn later. From where the needle comes in to where it leaves for the next letter it goes one way: out on a run, back on a run, and forward in satin.
 */
import { cumulativeLength, pointInRings } from "../geometry/poly.js";
import { dedupe, runAlong, satinAlong } from "./path.js";
import { ownLayers } from "./underlay.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const LEAST = 0.4; // mm: a piece of a column shorter than this needs no satin of its own

/** The edge rails of a line: points on its left and right, `inset` inside the edge, every `step` mm. */
export function railsOf(pts, step, widthAt, inset) {
  const cum = cumulativeLength(pts), total = cum[cum.length - 1], n = Math.max(2, Math.round(total / step)), left = [], right = [];
  let seg = 0;
  for (let k = 0; k <= n; k++) {
    const s = (total * k) / n;
    while (seg < pts.length - 2 && cum[seg + 1] < s) seg++;
    const a = pts[seg], b = pts[seg + 1], l = cum[seg + 1] - cum[seg] || 1, t = (s - cum[seg]) / l, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, dl = dist(a, b) || 1, nx = (b[1] - a[1]) / dl, ny = -(b[0] - a[0]) / dl;
    const [wl, wr] = widthAt(s, { x, y }, nx, ny, false), lw = Math.max(0, wl - inset), rw = Math.max(0, wr - inset);
    left.push([x + nx * lw, y + ny * lw]);
    right.push([x - nx * rw, y - ny * rw]);
  }
  return { left, right };
}

/** A column as a line one can walk on: `s` is the distance along it (on a closed one it may go past the end, or below zero). */
function track(col) {
  const pts = dedupe(col.closed ? [...col.line, col.line[0]] : col.line), cum = cumulativeLength(pts), total = cum[cum.length - 1], norm = (s) => (col.closed ? ((s % total) + total) % total : Math.max(0, Math.min(total, s)));
  const at = (v) => {
    const s = norm(v);
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
    return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t];
  };
  /** The middle line from a to b, in that direction. */
  const part = (a, b) => {
    const lo = Math.min(a, b), hi = Math.max(a, b), out = [at(lo)];
    for (let m = col.closed ? Math.floor(lo / total) : 0; m <= (col.closed ? Math.floor(hi / total) : 0); m++) for (let i = 0; i < pts.length - (col.closed ? 1 : 0); i++) { const s = cum[i] + m * total; if (s > lo + 1e-6 && s < hi - 1e-6) out.push(pts[i]); }
    // (the very end of a closed line that is walked all the way round is its beginning)
    out.push(col.closed || hi < total ? at(hi) : pts[pts.length - 1]);
    return a <= b ? out : out.reverse();
  };
  const samples = [], n = Math.max(1, Math.round(total / 0.5));
  for (let k = 0; k <= n - (col.closed ? 1 : 0); k++) { const s = (total * k) / n; samples.push({ s, p: at(s), end: !col.closed && (k === 0 || k === n), half: col.halfAt(s) }); }
  return { ...col, total, norm, at, part, samples, kids: [], done: false };
}

/**
 * @param {object[]} columns  { line, closed, halfAt, widthAt, mean } as satinIsland makes them
 * @param {number[][][]} shape  the shape they lie in: no run leaves it
 * @param {object} o  spacing, closer, pullComp, underlay (`layers` when it is "own"), underlayLen, inset, start: [x, y] where the needle is, goal: [x, y] where it goes next (or nothing)
 * @returns {{ top: boolean, pts: number[][] }[][]}  the ways, in order: most often one; each a list of runs and satins that follow each other
 */
export function branchColumns(columns, shape, o) {
  const tracks = columns.map(track), ways = [], own = o.underlay === "own" ? ownLayers(o.layers, "satin") : null, outLen = own?.find((l) => l.kind === "center")?.len || o.underlayLen;
  const inside = (p, q) => { const n = Math.ceil(dist(p, q) / 0.2); for (let k = 1; k < n; k++) if (!pointInRings(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n, shape)) return false; return true; };

  // Where the columns touch each other: for every two of them the closest pair of places (an end before a middle).
  const touch = tracks.map(() => []);
  for (let i = 0; i < tracks.length; i++) for (let j = i + 1; j < tracks.length; j++) {
    let best = null;
    for (const a of tracks[i].samples) for (const b of tracks[j].samples) { const d = dist(a.p, b.p); if (d > a.half + b.half + 0.6) continue; const cost = d + (a.end ? 0 : 0.4) + (b.end ? 0 : 0.4); if (!best || cost < best.cost) best = { cost, a, b }; }
    if (best && inside(best.a.p, best.b.p)) { touch[i].push({ to: j, s: best.a.s, t: best.b.s, cost: best.cost }); touch[j].push({ to: i, s: best.b.s, t: best.a.s, cost: best.cost }); }
  }

  const left = new Set(tracks.keys());
  let needle = o.start || null;
  /** The place on the columns that is nearest to a point outside: rather an end than a middle. */
  const nearest = (p, among) => { let best = null; for (const i of among) for (const q of tracks[i].samples) { const cost = (p ? Math.max(0, dist(p, q.p) - q.half) : q.p[0] + q.p[1]) + (q.end ? 0 : 1.2); if (!best || cost < best.cost) best = { cost, i, s: q.s }; } return best; };

  while (left.size) {
    const from = nearest(needle, left), tree = new Map([[from.i, null]]);
    // The tree of everything that can be reached from there, the closest first.
    for (;;) {
      let best = null;
      for (const i of tree.keys()) for (const e of touch[i]) if (left.has(e.to) && !tree.has(e.to) && (!best || e.cost < best.e.cost)) best = { i, e };
      if (!best) break;
      tree.set(best.e.to, { up: best.i, s: best.e.s, t: best.e.t });
      tracks[best.i].kids.push({ i: best.e.to, s: best.e.s, t: best.e.t });
    }
    const way = [], push = (top, pts) => { const clean = dedupe(pts); if (clean.length) way.push({ top, pts: clean }); };
    const run = (pts, len = outLen) => { const line = dedupe(pts); push(false, line.length > 1 ? runAlong(line, { len }) : line); };
    const width = (t, a, b) => (s, ...at) => t.widthAt(t.norm(a + (b >= a ? s : -s)), ...at);
    // (the width is measured to the edge whichever way a stitch lies, so nothing is added at a bend)
    const satin = (t, a, b, toward) => {
      const line = t.part(a, b), sew = (start) => satinAlong(line, { spacing: o.spacing, closer: o.closer, closed: false, widthAt: width(t, a, b), pullComp: o.pullComp, maxMiter: 1, start }), one = sew("left");
      if (!toward) { push(true, one); return; }
      const two = sew("right");
      push(true, dist(one[one.length - 1], toward) <= dist(two[two.length - 1], toward) ? one : two);
    };
    /** The layers a person chose, each sewn from b to a and back, so the needle ends where it began. */
    const layers = (t, a, b) => {
      for (const l of own) {
        if (l.kind === "center") continue; // (the way out is a run along the middle)
        const r = railsOf(t.part(b, a), l.kind === "zigzag" ? l.spacing : l.len, width(t, b, a), l.margin);
        if (l.kind === "edge") { run(r.left, l.len); run(r.right.slice().reverse(), l.len); } else { push(false, r.left.map((p, k) => (k % 2 ? r.right[k] : p))); push(false, r.left.map((p, k) => (k % 2 ? p : r.right[k])).reverse()); }
      }
    };
    const wide = (t) => (o.underlay === "auto" ? t.mean >= 3.2 : o.underlay === "edge" || o.underlay === "center+edge");
    /** Out along the middle from a to b, sewing every column that branches off on the way. */
    const walk = (t, a, b, not) => {
      const dir = b >= a ? 1 : -1, far = Math.abs(b - a), way1 = (s) => { let d = (s - a) * dir; if (t.closed) d = ((d % t.total) + t.total) % t.total; return d; };
      const kids = t.kids.filter((k) => !tracks[k.i].done && k.i !== not).map((k) => ({ ...k, d: way1(k.s) })).map((k) => (t.closed && k.d > t.total - 0.05 ? { ...k, d: 0 } : k)).filter((k) => k.d >= -0.05 && k.d <= far + 0.05).sort((p, q) => p.d - q.d);
      let pos = a;
      for (const k of kids) {
        const s = a + dir * Math.max(0, Math.min(far, k.d)), kid = tracks[k.i];
        if (Math.abs(s - pos) > 0.05) run(t.part(pos, s));
        pos = s;
        run([t.at(s), kid.at(k.t)]);
        visit(kid, k.t);
        run([kid.at(k.t), t.at(s)]);
      }
      if (Math.abs(b - pos) > 0.05) run(t.part(pos, b));
    };
    /** One piece from a out to b and back in satin. */
    const outAndBack = (t, a, b, not) => {
      walk(t, a, b, not);
      if (own) layers(t, a, b);
      else if (wide(t)) { const r = railsOf(t.part(b, a), o.underlayLen, width(t, b, a), o.inset); run(r.left); run(r.right.slice().reverse()); }
      satin(t, b, a);
    };
    /** A whole column, coming in at s0 and leaving there. */
    const visit = (t, s0) => {
      t.done = true;
      if (t.closed) { outAndBack(t, s0, s0 + t.total); return; }
      if (s0 < LEAST) { outAndBack(t, s0, t.total); return; }
      if (t.total - s0 < LEAST) { outAndBack(t, s0, 0); return; }
      outAndBack(t, s0, 0);
      outAndBack(t, s0, t.total);
    };
    /** A whole column, coming in at s0 and leaving at s1, on the side of `toward`. */
    const through = (t, s0, s1, toward, not) => {
      t.done = true;
      const forward = (a, b) => {
        walk(t, a, b, not);
        return () => {
          if (own) layers(t, a, b);
          if (wide(t)) { const r = railsOf(t.part(b, a), 2, width(t, b, a), o.inset); run(r.left.map((p, k) => (k % 2 ? r.right[k] : p))); }
          else run(railsOf(t.part(b, a), o.underlayLen, () => [0.2, 0.2], 0).left);
          satin(t, a, b, toward);
        };
      };
      if (t.closed) {
        const gap = (((s1 - s0) % t.total) + t.total) % t.total;
        if (gap < 1 || t.total - gap < 1) { outAndBack(t, s0, s0 + t.total, not); return; }
        outAndBackTo(t, s0, s0 - (t.total - gap), not);
        forward(s0, s0 + gap)();
        return;
      }
      if (Math.abs(s1 - s0) < LEAST) { const end = s0 < t.total / 2 ? t.total : 0; if (Math.min(s0, t.total - s0) >= LEAST) outAndBack(t, s0, end ? 0 : t.total, not); outAndBack(t, s0, end, not); return; }
      const ahead = s1 > s0 ? t.total : 0, behind = t.total - ahead;
      if (Math.abs(behind - s0) >= LEAST) outAndBack(t, s0, behind, not);
      const rest = forward(Math.abs(behind - s0) >= LEAST ? s0 : behind, s1);
      if (Math.abs(ahead - s1) >= LEAST) outAndBack(t, s1, ahead, not);
      rest();
    };
    const outAndBackTo = outAndBack;

    // The way from where the needle comes in to where it leaves.
    const to = o.goal ? nearest(o.goal, tree.keys()) : null, line = [];
    if (to) for (let i = to.i; i !== null; i = tree.get(i) ? tree.get(i).up : null) line.unshift(i);
    if (!to || !line.length) visit(tracks[from.i], from.s);
    else {
      let s = from.s;
      line.forEach((i, k) => {
        const next = line[k + 1], link = next === undefined ? null : tree.get(next);
        through(tracks[i], s, link ? link.s : to.s, link ? tracks[next].at(link.t) : o.goal, next);
        if (link) s = link.t;
      });
    }
    for (const i of tree.keys()) left.delete(i);
    if (way.length) { ways.push(way); const last = way[way.length - 1].pts; needle = last[last.length - 1]; }
  }
  return ways;
}
