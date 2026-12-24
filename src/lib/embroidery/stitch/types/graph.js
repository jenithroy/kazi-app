/**
 * Sewing a drawing made of lines (a net, a tile pattern) with as few cuts as possible. The lines become a network: points where they meet, and the stretches
 * between. Going along every stretch exactly twice can always be done without lifting the needle; going once needs only a few stretches sewn again.
 */
import { follow } from "./rings.js";

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** The network of a set of polylines: { nodes: [x, y][], edges: { a, b, pts }[] }. Lines are cut where they cross. A stub shorter than `least` is left out. */
export function network(lines, snap = 0.06, least = 0.7) {
  const segs = [];
  for (const l of lines) for (let i = 1; i < l.length; i++) if (dist(l[i - 1], l[i]) > 1e-4) segs.push({ a: l[i - 1], b: l[i], cuts: [0, 1] });
  // crossings, looked for only between lines in the same cell
  const cell = 3, cells = new Map();
  const box = (s) => [Math.floor(Math.min(s.a[0], s.b[0]) / cell), Math.floor(Math.min(s.a[1], s.b[1]) / cell), Math.floor(Math.max(s.a[0], s.b[0]) / cell), Math.floor(Math.max(s.a[1], s.b[1]) / cell)];
  segs.forEach((s, i) => {
    const [x0, y0, x1, y1] = box(s);
    const met = new Set();
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const key = x * 100003 + y;
      let list = cells.get(key);
      if (!list) cells.set(key, (list = []));
      for (const j of list) {
        if (met.has(j)) continue;
        met.add(j);
        const o = segs[j], ax = s.b[0] - s.a[0], ay = s.b[1] - s.a[1], bx = o.b[0] - o.a[0], by = o.b[1] - o.a[1], den = ax * by - ay * bx;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((o.a[0] - s.a[0]) * by - (o.a[1] - s.a[1]) * bx) / den, u = ((o.a[0] - s.a[0]) * ay - (o.a[1] - s.a[1]) * ax) / den;
        if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) continue;
        s.cuts.push(Math.max(0, Math.min(1, t)));
        o.cuts.push(Math.max(0, Math.min(1, u)));
      }
      list.push(i);
    }
  });
  const nodes = [], where = new Map();
  const nodeAt = (p) => {
    const cx = Math.round(p[0] / snap), cy = Math.round(p[1] / snap);
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
      const list = where.get(x * 4000037 + y);
      if (list) for (const n of list) if (dist(nodes[n].p, p) <= snap) return n;
    }
    const id = nodes.length, key = cx * 4000037 + cy;
    nodes.push({ p, links: new Set() });
    if (where.has(key)) where.get(key).push(id); else where.set(key, [id]);
    return id;
  };
  for (const s of segs) {
    s.cuts.sort((u, v) => u - v);
    let last = nodeAt(s.a);
    for (const t of s.cuts) {
      const n = nodeAt([s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t]);
      if (n !== last) { nodes[n].links.add(last); nodes[last].links.add(n); last = n; } // (a line drawn twice is one link)
    }
  }
  // stretches between the points where lines meet or end
  const edges = [], used = new Set();
  const key = (a, b) => (a < b ? a * 1e7 + b : b * 1e7 + a);
  const walk = (a, b) => {
    const pts = [nodes[a].p, nodes[b].p];
    used.add(key(a, b));
    let from = a, at = b;
    while (nodes[at].links.size === 2 && at !== a) { const [u, v] = nodes[at].links, to = u === from ? v : u; if (used.has(key(at, to))) break; used.add(key(at, to)); pts.push(nodes[to].p); from = at; at = to; }
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
    edges.push({ a, b: at, pts, len });
  };
  nodes.forEach((n, i) => { if (n.links.size !== 2) for (const j of n.links) if (!used.has(key(i, j))) walk(i, j); });
  nodes.forEach((n, i) => { if (n.links.size === 2) for (const j of n.links) if (!used.has(key(i, j))) walk(i, j); });
  // a stub shorter than a stitch only makes a knot
  const degree = new Map();
  const count = (n) => degree.get(n) || 0;
  for (const e of edges) { degree.set(e.a, count(e.a) + 1); degree.set(e.b, count(e.b) + 1); }
  return { nodes: nodes.map((n) => n.p), edges: edges.filter((e) => e.len > least || (count(e.a) > 1 && count(e.b) > 1)) };
}

const other = (e, n) => (e.a === n ? e.b : e.a);
/** Which stretches meet at each point. */
function meeting(nodes, edges) {
  const at = Array.from({ length: nodes.length }, () => []);
  edges.forEach((e, i) => { at[e.a].push(i); if (e.b !== e.a) at[e.b].push(i); });
  return at;
}

/**
 * Which stretches have to be sewn once more, so that the needle need not be lifted. A thread can go through a point only as often in as out: dead ends are gone back from, and other points with
 * an odd number of lines are joined in pairs by the shortest way. `ends`: two points to begin and to finish at; without them each part of the drawing is left open where that saves the most.
 */
function pairUp(edges, at, ends = null) {
  const odd = new Set(), flip = (n) => { if (!odd.delete(n)) odd.add(n); };
  at.forEach((list, n) => { let d = 0; for (const i of list) d += edges[i].a === edges[i].b ? 2 : 1; if (d % 2) odd.add(n); });
  if (ends && ends[0] !== ends[1]) ends.forEach(flip);
  const once = at.map((list) => list.length), tips = [...odd].filter((n) => once[n] === 1);
  while (tips.length) {
    const n = tips.pop(), i = at[n].find((j) => edges[j].left === 1 && !edges[j].back);
    if (i === undefined || !odd.has(n)) continue;
    const m = other(edges[i], n);
    edges[i].left++; edges[i].back = true;
    flip(n); flip(m);
    if (--once[m] === 1 && odd.has(m)) tips.push(m);
  }
  for (const from of [...odd]) {
    if (!odd.has(from)) continue;
    odd.delete(from);
    const best = new Map([[from, { d: 0, via: -1 }]]), open = [from], shut = new Set();
    let goal = -1;
    while (open.length && shut.size < 4000) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (best.get(open[i]).d < best.get(open[bi]).d) bi = i;
      const n = open.splice(bi, 1)[0];
      if (shut.has(n)) continue;
      shut.add(n);
      if (odd.has(n)) { goal = n; break; }
      for (const i of at[n]) { const m = other(edges[i], n), d = best.get(n).d + edges[i].len * (edges[i].left > 1 ? 1.6 : 1); if (!best.has(m) || d < best.get(m).d - 1e-9) { best.set(m, { d, via: i }); open.push(m); } }
    }
    if (goal < 0) continue;
    odd.delete(goal);
    for (let n = goal; n !== from; ) { const i = best.get(n).via; edges[i].left++; n = other(edges[i], n); }
  }
  if (!ends) leaveOpen(edges, at);
}

/** A closed walk can begin anywhere; an open one saves the way between its two ends. In each part of the drawing the longest way that is gone over twice is gone once instead. */
function leaveOpen(edges, at) {
  const part = new Int32Array(at.length).fill(-1), best = [];
  at.forEach((list, s) => {
    if (part[s] >= 0 || !list.length) return;
    const id = best.length, todo = [s];
    best.push(null);
    part[s] = id;
    while (todo.length) { const n = todo.pop(); for (const i of at[n]) { const m = other(edges[i], n); if (part[m] < 0) { part[m] = id; todo.push(m); } } }
  });
  /** The point farthest from s along stretches that are sewn twice, and the way to it. */
  const farthest = (s) => {
    const way = new Map([[s, { d: 0, via: -1 }]]), todo = [s];
    let far = s;
    while (todo.length) { const n = todo.pop(); for (const i of at[n]) { if (edges[i].left !== 2) continue; const m = other(edges[i], n); if (way.has(m)) continue; way.set(m, { d: way.get(n).d + edges[i].len, via: i }); if (way.get(m).d > way.get(far).d) far = m; todo.push(m); } }
    return { far, way };
  };
  const seen = new Set();
  at.forEach((list, s) => {
    if (seen.has(s) || !list.some((i) => edges[i].left === 2)) return;
    const first = farthest(s), { far, way } = farthest(first.far), len = way.get(far).d;
    for (const n of way.keys()) seen.add(n);
    if (!best[part[s]] || len > best[part[s]].len) best[part[s]] = { len, far, way };
  });
  for (const b of best) if (b) for (let n = b.far; b.way.get(n).via >= 0; ) { const i = b.way.get(n).via; edges[i].left = 1; n = other(edges[i], n); }
}

/** Go along every stretch as often as it asks for (`left`), without lifting the needle where that can be: one list of { n, e } (a point, and the stretch that led to it) for each part. */
function walks(nodes, edges, at, { here = null, evenly = false, from: first = -1 } = {}) {
  const open = new Set(edges.map((_, i) => i)), out = [];
  const oddAt = (n) => { let d = 0; for (const i of at[n]) d += edges[i].left * (edges[i].a === edges[i].b ? 2 : 1); return d % 2 === 1; };
  const next = new Int32Array(nodes.length);
  while (open.size) {
    // begin where the needle is nearest, at an end of the thread when there is one
    let from = out.length ? -1 : first, bd = Infinity;
    if (from < 0) for (const i of open) for (const n of [edges[i].a, edges[i].b]) { const d = (here ? dist(here, nodes[n]) : nodes[n][0] + 2 * nodes[n][1]) - (!evenly && oddAt(n) ? 1e6 : 0); if (d < bd) { bd = d; from = n; } }
    // Hierholzer: walk until stuck, and put side trips in where they leave the way
    const stack = [{ n: from, e: -1 }], way = [];
    while (stack.length) {
      const top = stack[stack.length - 1].n;
      let go = -1;
      while (next[top] < at[top].length) { const i = at[top][next[top]]; if (edges[i].left > 0) { go = i; break; } next[top]++; }
      if (go < 0) { way.push(stack.pop()); continue; }
      edges[go].left--;
      if (!edges[go].left) open.delete(go);
      stack.push({ n: other(edges[go], top), e: go });
    }
    way.reverse();
    if (way.length > 1) { out.push(way); here = nodes[way[way.length - 1].n]; }
  }
  return out;
}

/** The points of a stretch in the direction it is walked to the point n. */
const along = (e, n, pts) => (e.a === e.b || e.b === n ? pts : pts.slice().reverse());

/**
 * Sew a set of lines.
 * @param {object} o  len (stitch length), thread ("once" | "twice" | "bold": three times), start, least (a stub shorter than this is left out)
 * @returns {number[][][]} paths, one for each part of the drawing that is not joined to the rest
 */
export function sewLines(lines, { len = 2.5, thread = "twice", start = null, dev = 0.08, least = 0.7 } = {}) {
  const { nodes, edges } = network(lines, 0.06, least);
  if (!edges.length) return [];
  const at = meeting(nodes, edges);
  for (const e of edges) { e.holes = follow(e.pts, { len, dev }); e.left = thread === "twice" ? 2 : 1; }
  if (thread !== "twice") pairUp(edges, at);
  return walks(nodes, edges, at, { here: start, evenly: thread === "twice" }).map((way) => {
    const path = [nodes[way[0].n]];
    for (let i = 1; i < way.length; i++) {
      const holes = along(edges[way[i].e], way[i].n, edges[way[i].e].holes);
      for (let k = 1; k < holes.length; k++) { path.push(holes[k]); if (thread === "bold") path.push(holes[k - 1], holes[k]); }
    }
    return path;
  }).filter((p) => p.length > 1);
}

/** A drawing whose strokes meet: an end that stops just short of another stroke (or just past it) is put on it, and that stroke gets a point there. */
function weld(strokes, near) {
  const out = strokes.filter((l) => l.length > 1).map((l) => l.slice());
  out.forEach((l, k) => {
    for (const end of [0, 1]) {
      const p = end ? l[l.length - 1] : l[0];
      let bd = near, hit = null;
      out.forEach((o, j) => {
        for (let i = 1; i < o.length; i++) {
          if (j === k && (end ? i > o.length - 3 : i < 3)) continue; // (not the piece the end belongs to)
          const [ax, ay] = o[i - 1], dx = o[i][0] - ax, dy = o[i][1] - ay, q = dx * dx + dy * dy;
          if (!q) continue;
          const u = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / q)), at = [ax + dx * u, ay + dy * u], d = dist(p, at);
          if (d < bd) { bd = d; hit = { o, i, at }; }
        }
      });
      if (!hit) continue;
      if (hit.o !== l) { if (dist(hit.at, hit.o[hit.i - 1]) > 1e-6 && dist(hit.at, hit.o[hit.i]) > 1e-6) hit.o.splice(hit.i, 0, hit.at); }
      if (end) l[l.length - 1] = hit.at; else l[0] = hit.at;
    }
  });
  return out;
}

/** The strokes, and short straight ones between the parts that do not touch: beginning with the first part, always the part that is nearest to those already joined. */
function bridged(strokes, snap) {
  const { nodes, edges } = network(strokes, snap), group = nodes.map((_, i) => i), top = (n) => { while (group[n] !== n) n = group[n] = group[group[n]]; return n; };
  for (const e of edges) group[top(e.a)] = top(e.b);
  const parts = new Map();
  for (const e of edges) { const g = top(e.a); if (!parts.has(g)) parts.set(g, { pts: [], d: Infinity, way: null }); parts.get(g).pts.push(...e.pts); }
  const [first, ...left] = parts.values(), out = strokes.slice();
  for (let last = first; left.length; ) {
    let near = 0;
    left.forEach((part, k) => {
      for (const q of part.pts) for (const p of last.pts) { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (d < part.d) { part.d = d; part.way = [p, q]; } }
      if (part.d < left[near].d) near = k;
    });
    [last] = left.splice(near, 1);
    out.push(last.way);
  }
  return out;
}

/** Cut the stretch that goes through the point p there, so that a walk can begin or end at it. */
function pointAt(nodes, edges, p) {
  let best = null, bd = Infinity;
  edges.forEach((e, i) => e.pts.forEach((q, k) => { const d = dist(p, q); if (d < bd - 1e-9) { bd = d; best = { i, k }; } }));
  const e = edges[best.i], { k } = best;
  if (!k) return e.a;
  if (k === e.pts.length - 1) return e.b;
  const n = nodes.length, long = (pts) => { let s = 0; for (let j = 1; j < pts.length; j++) s += dist(pts[j - 1], pts[j]); return s; }, one = e.pts.slice(0, k + 1), two = e.pts.slice(k);
  nodes.push(e.pts[k]);
  edges.splice(best.i, 1, { a: e.a, b: n, pts: one, len: long(one) }, { a: n, b: e.b, pts: two, len: long(two) });
  return n;
}

/**
 * A drawing as one unbroken line: along every stroke once, with as little as possible gone over again; parts that do not touch are joined where they are nearest. The drawing is about 1 wide.
 * `through`: it begins where its first stroke begins, at the left, and finishes as far right as the drawing goes at the same height, so that a row of them is one line. (Or the two points
 * themselves, [from, to].)
 */
export function oneLine(strokes, through = false) {
  const k = 40, big = weld(strokes, 0.022).map((l) => l.map(([x, y]) => [x * k, y * k])); // (the network counts in millimetres: as if it were sewn 40 mm wide)
  const { nodes, edges } = network(bridged(big, 0.2), 0.2);
  if (!edges.length) return [];
  let ends = null;
  if (through) {
    const given = Array.isArray(through) ? through.map(([x, y]) => [x * k, y * k]) : null, from = given ? given[0] : big[0][0];
    let to = given ? given[1] : from;
    if (!given) for (const l of big) for (const p of l) if (p[0] - Math.abs(p[1] - from[1]) * 2 > to[0] - Math.abs(to[1] - from[1]) * 2) to = p;
    ends = [pointAt(nodes, edges, from), pointAt(nodes, edges, to)];
    ends[0] = pointAt(nodes, edges, from); // (the second cut may have moved the first)
  }
  const at = meeting(nodes, edges);
  for (const e of edges) e.left = 1;
  pairUp(edges, at, ends);
  const out = [];
  for (const way of walks(nodes, edges, at, { from: ends ? ends[0] : -1 })) {
    out.push(nodes[way[0].n]);
    for (let i = 1; i < way.length; i++) { const e = edges[way[i].e], pts = along(e, way[i].n, e.pts); for (let j = 1; j < pts.length; j++) out.push(pts[j]); }
  }
  return out.map(([x, y]) => [x / k, y / k]);
}
