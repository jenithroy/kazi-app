/**
 * Editing an outline by its points.
 *
 * An outline found in a picture has hundreds of tiny points: far too many to drag one by one. So a few of them are picked out as the points a person sees and drags: the
 * corners, and on the curves between them the spots that stand out furthest. What lies between two of those follows when one of them moves, so no detail is lost. How many are
 * shown depends on how close the person looks (`shownNodes`): zoom in and there are more.
 *
 * Everything here works on one line of [x, y] points in the object's own frame: a ring (`closed`), or an open line. `unit` is how much of that frame makes one millimetre on
 * the cloth. Nothing is changed in place: an edit returns a new line. The points of a line are remembered together with it, so a step back in the history brings them back as
 * well, and nothing about them has to be kept in the design file.
 *
 * A point ("node") is { i, smooth, weight, hand? }: its place in the line, whether the line runs smoothly through it or turns there, how far it stands out, and whether a
 * person put or moved it (those are always shown).
 */

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const unitOf = (dx, dy) => { const l = Math.hypot(dx, dy); return l > 1e-12 ? [dx / l, dy / l] : null; };

/** How sharp a turn is a corner (degrees), and how far to either side it is looked at from (mm): the little steps of a traced line are no corners. */
const CORNER = 40, REACH = 0.7;
/** A curve gets a point where it stands out from the straight line between its neighbours by at least this (mm); it is shown once that is this many pixels on the screen. */
const LEAST = 0.1, SHOW_PX = 10;

/* ── measuring along a line ───────────────────────────────────────────── */

const lengths = new WeakMap();
/** The way to each point from the first one; a ring has one number more, the way back to where it began. */
function lengthsOf(line, closed) {
  let cum = lengths.get(line);
  if (cum && cum.length === line.length + (closed ? 1 : 0)) return cum;
  cum = new Float64Array(line.length + (closed ? 1 : 0));
  for (let i = 1; i < cum.length; i++) cum[i] = cum[i - 1] + dist(line[i - 1], line[i % line.length]);
  lengths.set(line, cum);
  return cum;
}

/** The point `s` along the line (a ring goes on round, an open line stops at its ends). */
function pointAt(line, closed, cum, s) {
  const whole = cum[cum.length - 1];
  if (closed && whole > 0) s = ((s % whole) + whole) % whole;
  if (s <= 0) return line[0];
  if (s >= whole) return closed ? line[0] : line[line.length - 1];
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const p = line[lo], q = line[hi % line.length], d = cum[hi] - cum[lo], t = d > 0 ? (s - cum[lo]) / d : 0;
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
}

/** The angle, in degrees, between going a to p and going p to b. */
function bend(a, p, b) {
  const ax = p[0] - a[0], ay = p[1] - a[1], bx = b[0] - p[0], by = b[1] - p[1];
  if (Math.hypot(ax, ay) < 1e-12 || Math.hypot(bx, by) < 1e-12) return 0;
  return Math.abs((Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI);
}

/** How far p is from the straight line between a and b. */
function away(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** The nearest place on a line: { d, k, t, p }, on the piece from point k to the one after it, `t` (0 to 1) of the way along. */
export function nearestOn(line, closed, x, y) {
  let best = null;
  for (let k = 0; k < line.length - (closed ? 0 : 1); k++) {
    const a = line[k], b = line[(k + 1) % line.length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0;
    const p = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(x - p[0], y - p[1]);
    if (!best || d < best.d) best = { d, k, t, p };
  }
  return best;
}

/* ── finding the points of a line ─────────────────────────────────────── */

/** The places where a line turns sharply, seen from `far` mm to either side: [{ i, turn }]. The ends of an open line are among them. */
function cornersOf(line, closed, unit, far) {
  const n = line.length, cum = lengthsOf(line, closed), whole = cum[cum.length - 1], reach = Math.min(far * unit, whole * 0.04);
  const inner = (i) => closed || (i > 0 && i < n - 1), prev = (i) => (i - 1 + n) % n, next = (i) => (i + 1) % n;

  // How much the line turns at each point: seen from a little way off, and at the point itself.
  const turn = new Float64Array(n), own = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (!inner(i)) continue;
    turn[i] = bend(pointAt(line, closed, cum, cum[i] - reach), line[i], pointAt(line, closed, cum, cum[i] + reach));
    own[i] = bend(line[prev(i)], line[i], line[next(i)]);
  }
  const gapAfter = (i) => (i === n - 1 ? (closed ? cum[n] - cum[n - 1] : 0) : cum[i + 1] - cum[i]);
  const out = [];
  for (let i = 0; i < n; i++) {
    if (!inner(i)) { out.push({ i, turn: 180 }); continue; }
    if (turn[i] >= CORNER) {
      // Of the points round one corner only the sharpest is it.
      let best = true;
      for (const way of [prev, next]) {
        let s = 0;
        for (let j = i; ;) {
          s += way === prev ? gapAfter(prev(j)) : gapAfter(j);
          j = way(j);
          if (j === i || s > reach) break;
          if (turn[j] > turn[i] + 1e-6 || (turn[j] > turn[i] - 1e-6 && j < i)) { best = false; break; }
          if (!inner(j)) break;
        }
        if (!best) break;
      }
      if (best) out.push({ i, turn: turn[i] });
    } else if (own[i] >= 12 && gapAfter(i) > 1.2 * unit && gapAfter(prev(i)) > 1.2 * unit) {
      // A blunt corner between two straight sides. (On a curve drawn with long pieces the neighbours turn as much; here they do not.)
      const alone = (j) => own[j] < own[i] / 2 || own[j] >= CORNER || !inner(j);
      if (alone(prev(i)) && alone(next(i))) out.push({ i, turn: own[i] });
    }
  }
  return out;
}

function findNodes(line, closed, unit) {
  const n = line.length;
  if (n < 2) return n ? [{ i: 0, smooth: false, weight: Infinity }] : [];
  const cum = lengthsOf(line, closed), whole = cum[cum.length - 1];
  const nodes = [], taken = new Uint8Array(n);
  const put = (i, smooth, weight) => { if (!taken[i]) { taken[i] = 1; nodes.push({ i, smooth, weight }); } };
  for (const { i, turn } of cornersOf(line, closed, unit, REACH)) put(i, false, 1000 + turn);
  // A ring without corners begins at its four outermost points; with one corner, at that and the point furthest from it.
  if (closed && nodes.length === 0) {
    const most = (f) => { let b = 0; for (let i = 1; i < n; i++) if (f(line[i]) > f(line[b]) + 1e-9) b = i; return b; };
    const four = [most((p) => -p[0]), most((p) => p[0]), most((p) => -p[1]), most((p) => p[1])];
    for (const i of four) if (!nodes.some((m) => { const d = Math.abs(cum[m.i] - cum[i]); return Math.min(d, whole - d) < whole * 0.06; })) put(i, true, Infinity);
  } else if (closed && nodes.length === 1) {
    const from = line[nodes[0].i];
    let b = nodes[0].i;
    for (let i = 0; i < n; i++) if (dist(line[i], from) > dist(line[b], from)) b = i;
    put(b, true, Infinity);
  }
  nodes.sort((a, b) => a.i - b.i);
  // On each stretch between them: the point that stands out furthest, then the same on either side of it.
  const stack = [];
  for (let k = 0; k < nodes.length - (closed ? 0 : 1); k++) {
    const a = nodes[k].i, b = k + 1 < nodes.length ? nodes[k + 1].i : nodes[0].i + n;
    stack.push([a, b, Infinity]);
  }
  while (stack.length) {
    const [a, b, limit] = stack.pop();
    let far = 0, at = -1;
    for (let j = a + 1; j < b; j++) { const d = away(line[j % n], line[a % n], line[b % n]); if (d > far) { far = d; at = j; } }
    if (at < 0 || far < LEAST * unit) continue;
    const weight = Math.min(far, limit);
    put(at % n, true, weight);
    stack.push([a, at, weight], [at, b, weight]);
  }
  return nodes.sort((a, b) => a.i - b.i);
}

const known = new WeakMap();
/** All the points of a line, in order. */
export function nodesOf(line, closed, unit = 1) {
  let nodes = known.get(line);
  if (!nodes) { nodes = findNodes(line, closed, unit); known.set(line, nodes); }
  return nodes;
}
/** Say which points a line has (after an edit, or when a person drew it point by point). Returns the line. */
export function setNodes(line, nodes) { known.set(line, nodes); return line; }

const seen = new WeakMap();
/** The points to show when one step of the line's own frame is `px` pixels on the screen: the ones that stand out enough to be worth a handle, never two on top of each other. */
export function shownNodes(line, closed, nodes, px) {
  const old = seen.get(nodes);
  if (old && old.line === line && Math.abs(old.px / px - 1) < 1e-6) return old.list;
  const cum = lengthsOf(line, closed), whole = cum[cum.length - 1];
  const rank = (m) => (m.hand ? 2 : m.smooth ? 0 : 1);
  const order = nodes.slice().sort((a, b) => rank(b) - rank(a) || b.weight - a.weight || a.i - b.i);
  const took = []; // the way along the line of those shown, sorted
  const list = [];
  for (const m of order) {
    const end = !closed && (m.i === 0 || m.i === line.length - 1);
    if (!m.hand && !end && list.length && m.smooth && m.weight * px < SHOW_PX) continue;
    const s = cum[m.i], gap = (m.smooth ? 18 : 8) / px;
    let lo = 0, hi = took.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (took[mid] < s) lo = mid + 1; else hi = mid; }
    const before = took.length ? (lo > 0 ? s - took[lo - 1] : closed ? s + whole - took[took.length - 1] : Infinity) : Infinity;
    const after = took.length ? (lo < took.length ? took[lo] - s : closed ? took[0] + whole - s : Infinity) : Infinity;
    if (!m.hand && !end && Math.min(before, after) < gap) continue;
    took.splice(lo, 0, s);
    list.push(m);
  }
  list.sort((a, b) => a.i - b.i);
  seen.set(nodes, { line, px, list });
  return list;
}

/* ── curves ───────────────────────────────────────────────────────────── */

/** How long the handle of a curve is, as a share of the distance it spans, for the angles it leaves and arrives at (Hobby, "Smooth, easy to compute interpolating splines", 1986). */
const pull = (t, f) => Math.min(1.2, (2 + Math.SQRT2 * (Math.sin(t) - Math.sin(f) / 16) * (Math.sin(f) - Math.sin(t) / 16) * (Math.cos(t) - Math.cos(f)))
  / (3 * (1 + 0.5 * (Math.sqrt(5) - 1) * Math.cos(t) + 0.5 * (3 - Math.sqrt(5)) * Math.cos(f))));

/** The points between p and q of a smooth curve that leaves p the way `u` goes and arrives at q the way `v` goes (either may be null: free). With both free it is a straight line. */
function curve(p, u, q, v, step) {
  const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy);
  if ((!u && !v) || l < 1e-9) return [];
  const along = Math.atan2(dy, dx), most = 2.6;
  const from = (w) => { let a = Math.atan2(w[1], w[0]) - along; while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return Math.max(-most, Math.min(most, a)); };
  const f0 = v ? -from(v) : null, t = u ? from(u) : f0 / 2, f = f0 === null ? t / 2 : f0;
  const a = l * pull(t, f), b = l * pull(f, t);
  const c1 = [p[0] + a * Math.cos(along + t), p[1] + a * Math.sin(along + t)], c2 = [q[0] - b * Math.cos(along - f), q[1] - b * Math.sin(along - f)];
  const n = Math.max(6, Math.min(400, Math.ceil((dist(p, c1) + dist(c1, c2) + dist(c2, q)) / step)));
  const out = [];
  for (let i = 1; i < n; i++) {
    const s = i / n, r = 1 - s, k0 = r * r * r, k1 = 3 * r * r * s, k2 = 3 * r * s * s, k3 = s * s * s;
    out.push([k0 * p[0] + k1 * c1[0] + k2 * c2[0] + k3 * q[0], k0 * p[1] + k1 * c1[1] + k2 * c2[1] + k3 * q[1]]);
  }
  return out;
}

/* ── changing a line ──────────────────────────────────────────────────── */

/**
 * The line made again, stretch by stretch: `node(m)` gives the place of a shown point, `stretch(a, b, inner)` what lies between two that follow each other, as [point, j]
 * pairs (`inner` the places of the points between them now, `j` the place a point had, or -1 for a new one). The points that are still there keep their nodes.
 */
function rebuild(line, closed, nodes, shown, node, stretch) {
  const n = line.length, out = [], at = new Map();
  const put = (p, j) => { if (j >= 0) at.set(j, out.length); out.push(p); };
  for (let k = 0; k < shown.length; k++) {
    const a = shown[k];
    put(node(a), a.i);
    if (!closed && k === shown.length - 1) break;
    const b = shown[(k + 1) % shown.length], inner = [];
    for (let j = a.i + 1; closed ? j % n !== b.i : j < b.i; j++) inner.push(j % n);
    for (const [p, j] of stretch(a, b, inner)) put(p, j);
  }
  return { line: out, nodes: nodes.filter((m) => at.has(m.i)).map((m) => ({ ...m, i: at.get(m.i) })).sort((a, b) => a.i - b.i), at };
}

const STILL = [0, 0];
/** How much of a move is felt `t` (0 to 1) of the way from a to b. Next to a smooth point it begins and ends gently, so the line stays smooth there; between two corners a straight side stays straight. */
const share = (t, a, b) => (a && b ? (1 - Math.cos(Math.PI * t)) / 2 : a ? 1 - Math.cos((Math.PI / 2) * t) : b ? Math.sin((Math.PI / 2) * t) : t);

/**
 * Move points: `moves` says how far, a Map from a point's place to [dx, dy] in the line's own frame. The stretches beside a moved point follow it.
 * Returns { line, at }: the new line (its nodes set) and where each old place is now.
 */
export function moveNodes(line, closed, nodes, shown, moves, unit = 1) {
  const by = (m) => moves.get(m.i) || STILL;
  const made = rebuild(line, closed, nodes, shown, (m) => { const d = by(m); return d === STILL ? line[m.i] : [line[m.i][0] + d[0], line[m.i][1] + d[1]]; }, (a, b, inner) => {
    const da = by(a), db = by(b);
    if (da === STILL && db === STILL) return inner.map((j) => [line[j], j]);
    const pts = [line[a.i], ...inner.map((j) => line[j]), line[b.i]], cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + dist(pts[k - 1], pts[k]));
    const whole = cum[cum.length - 1] || 1, step = a.smooth || b.smooth ? Math.max(whole / 400, Math.min(0.8 * unit, whole / 8)) : Infinity;
    const out = [], place = (p, s, j) => { const w = share(s / whole, a.smooth, b.smooth); out.push([[p[0] + da[0] * (1 - w) + db[0] * w, p[1] + da[1] * (1 - w) + db[1] * w], j]); };
    for (let k = 1; k < pts.length; k++) {
      const gap = cum[k] - cum[k - 1], more = Math.ceil(gap / step - 1e-9) - 1;
      for (let e = 1; e <= more; e++) { const t = e / (more + 1); place([pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t], cum[k - 1] + gap * t, -1); }
      if (k < pts.length - 1) place(pts[k], cum[k], inner[k - 1]);
    }
    return out;
  });
  const moved = new Set([...moves.keys()].map((i) => made.at.get(i)));
  return { line: setNodes(made.line, made.nodes.map((m) => (moved.has(m.i) ? { ...m, hand: true } : m))), at: made.at };
}

/** Put a point on the line, `t` of the way along the piece after point k (see `nearestOn`). Returns { line, i }. */
export function addNode(line, closed, nodes, k, t, smooth, unit = 1) {
  const n = line.length, a = line[k], b = line[(k + 1) % n], l = dist(a, b);
  // Close enough to a point the line has already: that one.
  const old = t * l < 0.05 * unit ? k : (1 - t) * l < 0.05 * unit ? (k + 1) % n : -1;
  if (old >= 0) return { line: setNodes(line.slice(), [...nodes.filter((m) => m.i !== old), { ...(nodes.find((m) => m.i === old) || { smooth }), i: old, weight: Infinity, hand: true }].sort((p, q) => p.i - q.i)), i: old };
  const out = [...line.slice(0, k + 1), [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ...line.slice(k + 1)];
  return { line: setNodes(out, [...nodes.map((m) => (m.i > k ? { ...m, i: m.i + 1 } : m)), { i: k + 1, smooth, weight: Infinity, hand: true }].sort((p, q) => p.i - q.i)), i: k + 1 };
}

/** Which way the line runs through a point: over it (side 0), just before it (-1) or just after it (1). */
function heading(line, closed, i, side, unit) {
  const cum = lengthsOf(line, closed), whole = cum[cum.length - 1], r = Math.min(0.5 * unit, whole * 0.03);
  const a = side > 0 ? line[i] : pointAt(line, closed, cum, cum[i] - r), b = side < 0 ? line[i] : pointAt(line, closed, cum, cum[i] + r);
  return unitOf(b[0] - a[0], b[1] - a[1]);
}

const isStraight = (line, a, b, inner, unit) => inner.every((j) => away(line[j], line[a.i], line[b.i]) < 0.08 * unit);

/** The way a stretch leaves a, and the way it arrives at b, as they are now; null where a straight side ends in a corner (it may point anywhere). */
function ends(line, closed, a, b, first, last, unit) {
  return [
    a.smooth ? heading(line, closed, a.i, 0, unit) : first ? null : heading(line, closed, a.i, 1, unit),
    b.smooth ? heading(line, closed, b.i, 0, unit) : last ? null : heading(line, closed, b.i, -1, unit),
  ];
}

const fresh = (pts) => pts.map((p) => [p, -1]);
const STEP = 0.4;

/**
 * Take points away: the line then goes straight on from the one before to the one after, or in a curve where one of those is smooth.
 * Returns the new line, or null when too little is left to be a line.
 */
export function removeNodes(line, closed, nodes, shown, places, unit = 1) {
  const gone = new Set(places), left = shown.filter((m) => !gone.has(m.i));
  if (left.length < 2) return null;
  const n = line.length;
  const made = rebuild(line, closed, nodes, left, (m) => line[m.i], (a, b, inner) => {
    const on = (i) => { const from = (i - a.i + n) % n, to = (b.i - a.i + n) % n || n; return from > 0 && from < to; };
    if (![...gone].some(on)) return inner.map((j) => [line[j], j]);
    return fresh(curve(line[a.i], a.smooth ? heading(line, closed, a.i, 0, unit) : null, line[b.i], b.smooth ? heading(line, closed, b.i, 0, unit) : null, STEP * unit));
  });
  if (closed && (made.line.length < 3 || areaOf(made.line) < 0.05 * unit * unit)) return null;
  return setNodes(made.line, made.nodes);
}

const areaOf = (ring) => { let a = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; return Math.abs(a / 2); };

/** Is this stretch one plain curve (or a straight side), with nothing on it that would be lost if it were drawn again from its ends? */
function isPlain(line, closed, a, b, inner, unit) {
  if (inner.length < 2) return true;
  const straight = isStraight(line, a, b, inner, unit);
  if (straight) return true;
  const [u, v] = ends(line, closed, a, b, false, false, unit), drawn = [line[a.i], ...curve(line[a.i], u, line[b.i], v, STEP * unit), line[b.i]];
  let long = 0;
  for (let k = 1; k < drawn.length; k++) long += dist(drawn[k - 1], drawn[k]);
  const most = Math.max(0.2 * unit, long * 0.04);
  return inner.every((j) => nearestOn(drawn, false, line[j][0], line[j][1]).d < most);
}

/** Make points smooth (the line runs through them) or corners (it turns there), and bend the line beside them to match. Returns { line, at }. */
export function setSmooth(line, closed, nodes, shown, places, smooth, unit = 1) {
  const change = new Set(places.filter((i) => { const m = shown.find((q) => q.i === i); return m && m.smooth !== smooth && (closed || (i > 0 && i < line.length - 1)); }));
  const kinds = nodes.map((m) => (change.has(m.i) ? { ...m, smooth, hand: true } : m)), now = shown.map((m) => (change.has(m.i) ? { ...m, smooth, hand: true } : m));
  const cum = lengthsOf(line, closed), whole = cum[cum.length - 1];
  const span = (i, j) => { const d = cum[j] - cum[i]; return d > 0 ? d : closed ? d + whole : 0; };
  /** The way through a point that has become smooth: square to the line that halves its corner. */
  const through = new Map();
  now.forEach((m, k) => {
    if (!change.has(m.i) || !smooth) return;
    const p = now[(k - 1 + now.length) % now.length], q = now[(k + 1) % now.length], r = 0.35 * Math.min(span(p.i, m.i) || whole, span(m.i, q.i) || whole);
    const a = pointAt(line, closed, cum, cum[m.i] - r), b = pointAt(line, closed, cum, cum[m.i] + r);
    through.set(m.i, unitOf(b[0] - a[0], b[1] - a[1]));
  });
  const made = rebuild(line, closed, kinds, now, (m) => line[m.i], (a, b, inner) => {
    if (!change.has(a.i) && !change.has(b.i)) return inner.map((j) => [line[j], j]);
    const was = (m) => shown.find((q) => q.i === m.i), straight = isStraight(line, a, b, inner, unit);
    const [u, v] = ends(line, closed, a, b, straight, straight, unit);
    const out = (m, w) => (change.has(m.i) ? through.get(m.i) || null : w);
    if (isPlain(line, closed, was(a), was(b), inner, unit)) return fresh(curve(line[a.i], out(a, u), line[b.i], out(b, v), STEP * unit));
    // A stretch with detail on it keeps it: only the third next to the point is drawn again.
    const long = span(a.i, b.i), way = (j) => span(a.i, j);
    let pts = inner.map((j) => [line[j], j]);
    if (change.has(a.i)) {
      const k = inner.findIndex((j) => way(j) > long * 0.33);
      if (k > 0) pts = [...fresh(curve(line[a.i], through.get(a.i) || null, line[inner[k]], heading(line, closed, inner[k], 0, unit), STEP * unit)), ...pts.slice(k)];
    }
    if (change.has(b.i)) {
      let k = pts.length - 1;
      while (k >= 0 && pts[k][1] >= 0 && way(pts[k][1]) > long * 0.67) k--;
      if (k >= 0 && pts[k][1] >= 0 && k < pts.length - 1) pts = [...pts.slice(0, k + 1), ...fresh(curve(pts[k][0], heading(line, closed, pts[k][1], 0, unit), line[b.i], through.get(b.i) || null, STEP * unit))];
    }
    return pts;
  });
  return { line: setNodes(made.line, made.nodes), at: made.at };
}

/**
 * Make the line straight between chosen points: between two of them the short way round (what lies between them goes), with more chosen every stretch that has a chosen point at both ends.
 * Returns { line, at }, or null when nothing would be left of the shape.
 */
export function straighten(line, closed, nodes, shown, places, unit = 1) {
  const on = new Set(places), n = shown.length, idx = shown.map((m, k) => (on.has(m.i) ? k : -1)).filter((k) => k >= 0);
  if (idx.length < 2) return null;
  const flat = new Set(), gone = new Set(); // stretches (by the point they begin at) and points
  if (idx.length === 2) {
    const [p, q] = idx, inside = q - p - 1, outside = closed ? n - (q - p) - 1 : Infinity;
    const round = outside < inside || (outside === inside && closed && (lengthsOf(line, true)[line.length] - (lengthsOf(line, true)[shown[q].i] - lengthsOf(line, true)[shown[p].i])) < lengthsOf(line, true)[shown[q].i] - lengthsOf(line, true)[shown[p].i]);
    const from = round ? q : p, count = round ? outside : inside;
    flat.add(shown[from].i);
    for (let k = 1; k <= count; k++) gone.add(shown[(from + k) % n].i);
  } else for (let k = 0; k < n - (closed ? 0 : 1); k++) if (on.has(shown[k].i) && on.has(shown[(k + 1) % n].i)) flat.add(shown[k].i);
  if (!flat.size) return null;
  const left = shown.filter((m) => !gone.has(m.i));
  const made = rebuild(line, closed, nodes, left, (m) => line[m.i], (a, b, inner) => (flat.has(a.i) ? [] : inner.map((j) => [line[j], j])));
  if (made.line.length < (closed ? 3 : 2) || (closed && areaOf(made.line) < 0.05 * unit * unit)) return null;
  // Where a straight side begins or ends, the line turns.
  const turns = new Set();
  left.forEach((m, k) => { if (flat.has(m.i)) { turns.add(made.at.get(m.i)); turns.add(made.at.get(left[(k + 1) % left.length].i)); } });
  return { line: setNodes(made.line, made.nodes.map((m) => (turns.has(m.i) ? { ...m, smooth: false, hand: true } : m))), at: made.at };
}

/** Take the small bumps out of a line: about everything shorter than `size` mm. Its real corners (seen from that far) stay where they are, and a round shape keeps its size. */
export function smoothLine(line, closed, nodes, size, unit = 1) {
  if (line.length < 3) return null;
  const set = new Set(cornersOf(line, closed, unit, Math.max(REACH, size)).map((c) => c.i));
  for (const m of nodes) if (m.hand && !m.smooth) set.add(m.i); // (and those a person made)
  const fixed = [...set].sort((a, b) => a - b).map((i) => ({ i })), sigma = (size * unit) / 2, step = Math.max(0.15, Math.min(0.4, size / 4)) * unit;
  const ring = closed && !fixed.length, stops = fixed;
  const cum = lengthsOf(line, closed), whole = cum[cum.length - 1];
  const half = Math.ceil((3 * sigma) / step), kernel = Array.from({ length: half + 1 }, (_, i) => Math.exp(-((i * step) ** 2) / (2 * sigma * sigma)));
  const sum = kernel[0] + 2 * kernel.slice(1).reduce((a, b) => a + b, 0);
  const soften = (pts, loop) => {
    const m = pts.length;
    // Past an end the line goes on as if turned about that end, so the end itself stays and a straight line stays straight.
    const get = (i) => (loop ? pts[((i % m) + m) % m] : i < 0 ? [2 * pts[0][0] - pts[Math.min(m - 1, -i)][0], 2 * pts[0][1] - pts[Math.min(m - 1, -i)][1]] : i >= m ? [2 * pts[m - 1][0] - pts[Math.max(0, 2 * m - 2 - i)][0], 2 * pts[m - 1][1] - pts[Math.max(0, 2 * m - 2 - i)][1]] : pts[i]);
    return pts.map((_, i) => { let x = 0, y = 0; for (let k = -half; k <= half; k++) { const w = kernel[Math.abs(k)], p = get(i + k); x += p[0] * w; y += p[1] * w; } return [x / sum, y / sum]; });
  };
  const run = (from, to, loop) => {
    const long = to - from, m = Math.max(loop ? 8 : 2, Math.round(long / step)), pts = [];
    for (let i = 0; i < m + (loop ? 0 : 1); i++) pts.push(pointAt(line, closed, cum, from + (long * i) / m));
    // Softened once, and what that took away softened and put back: bumps go, the size of a round shape stays.
    const once = soften(pts, loop), twice = soften(once, loop);
    return once.map((p, i) => [2 * p[0] - twice[i][0], 2 * p[1] - twice[i][1]]);
  };
  const out = [], corners = [];
  if (ring) out.push(...run(0, whole, true));
  else for (let k = 0; k < stops.length - (closed ? 0 : 1); k++) {
    const a = cum[stops[k].i], b = k + 1 < stops.length ? cum[stops[k + 1].i] : cum[stops[0].i] + whole;
    corners.push(out.length);
    const pts = run(a, b, false);
    out.push(line[stops[k].i], ...pts.slice(1, -1));
    if (!closed && k === stops.length - 2) { corners.push(out.length); out.push(line[stops[k + 1].i]); }
  }
  if (out.length < (closed ? 3 : 2)) return null;
  const found = findNodes(out, closed, unit), keep = new Set(corners);
  return setNodes(out, [...found.filter((m) => !keep.has(m.i)), ...corners.map((i) => ({ i, smooth: false, weight: Infinity, hand: true }))].sort((a, b) => a.i - b.i));
}

/* ── putting changed lines back into an object ────────────────────────── */

/** Which way round a point lies: is it inside this ring? */
const within = (p, ring) => { let on = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) on = !on; } return on; };

/**
 * The object with some of its lines changed: `swap` is a Map from a line (one of its rings, or one of its direction lines) to the new one, or to null when it goes. An outer
 * edge that goes takes its holes with it, and a hole that goes takes what lay in it. Lettering whose letters are changed is a shape from then on.
 * Returns null when nothing is left of the object.
 */
export function swapLines(obj, swap) {
  const next = { ...obj };
  if (obj.text && obj.text.line && swap.get(obj.text.line)) next.text = { ...obj.text, line: swap.get(obj.text.line) }; // the line some words stand on
  if (obj.rings.some((r) => swap.has(r))) {
    const gone = new Set(obj.rings.filter((r) => swap.get(r) === null));
    if (gone.size && !obj.open) {
      const depth = new Map(obj.rings.map((r) => [r, obj.rings.filter((q) => q !== r && areaOf(q) > areaOf(r) && within(r[0], q)).length]));
      for (const r of [...gone]) for (const q of obj.rings) if (q !== r && depth.get(q) > depth.get(r) && within(q[0], r) && (depth.get(r) % 2 || depth.get(q) === depth.get(r) + 1)) gone.add(q);
    }
    next.rings = obj.rings.filter((r) => !gone.has(r)).map((r) => swap.get(r) || r);
    if (!next.rings.length) return null;
    if (obj.kind !== "shape") next.kind = "shape";
    if (obj.text) next.text = undefined;
  }
  const guides = obj.fill && obj.fill.guides;
  if (guides && guides.some((g) => swap.has(g))) next.fill = { ...obj.fill, guides: guides.filter((g) => swap.get(g) !== null).map((g) => swap.get(g) || g) };
  return next;
}
