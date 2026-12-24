/**
 * Things made round shapes: a border, a frame, ornaments, a background, a light base under them, quilting lines out to the hoop, a loose line that holds the cloth.
 *
 * Every piece keeps what it was made from and with which settings (`around`). So the settings are there again whenever a piece is chosen, also after undo and in a design that was saved, and a
 * frame is made again when the words in it change. A piece that was moved stays where it was put. One whose shape was changed by hand is a shape like any other from then on.
 *
 * around: { set (one name for all the pieces made together), kind, from: [ids of the shapes], opts, n (how many pieces), i (which one this is), mark (what tells that its shape is as it was made),
 *           at: [x, y] (its place when it was made), src: { id, x, y } (where the first of the shapes stood then) }
 */
import { hexToRgb, toLab } from "../embroidery/thread/chart.js";
import { canFill, frameOf, frameShapes, ornamentShapes } from "./frames.js";
import { drawingOf } from "./myArt.js";
import { DEFAULT_STROKE, makeObject, moveObject, newId, worldRings } from "./model.js";
import { backgroundShape, borderObject, borderShapes, echoLines, holdingLine, sewnShape, withShape } from "./shapes.js";

/** The settings each kind starts with. */
export const AROUND = {
  border: { as: "line", side: "out", distance: 2, count: 1, gap: 3, corners: "round", together: true, holes: false, bridge: 3, width: 2.5 },
  background: { size: "box", margin: 12, gap: 1.5, shape: "round", radius: 8 },
  base: { margin: 1.5, spacing: 2, angle: 45 },
  echo: { distance: 3, step: 6, size: "hoop", inset: 5, out: 25 },
  hold: { form: "box", margin: 6 },
  frame: { form: "round", owns: {}, as: "line", margin: 4, count: 1, gap: 3, width: 2.5 },
  ornament: { art: "heart", size: 9, places: "l r", distance: 3, face: "mirror", solid: true },
};
const LIMITS = { count: [1, 12], width: [0.2, 12], size: [1, 400], spacing: [0.3, 10], bridge: [0, 50], radius: [0, 200], step: [1, 60], out: [1, 300], inset: [0, 100] };
const HEX = /^#[0-9a-f]{6}$/i;

/** Settings that are whole, whatever a file says: every one there, of its sort, and in a sane range. */
export function wholeOpts(kind, own) {
  const out = {};
  for (const [key, value] of Object.entries(AROUND[kind])) {
    const v = own ? own[key] : undefined, [min, max] = LIMITS[key] || [-400, 400];
    out[key] = typeof v !== typeof value || v === null || Array.isArray(v) || (typeof v === "number" && !Number.isFinite(v)) ? value : typeof v === "number" ? Math.min(max, Math.max(min, v)) : v;
  }
  if (out.count) out.count = Math.round(out.count);
  for (const key of ["color", "color2"]) if (own && HEX.test(own[key])) out[key] = own[key];
  return out;
}

/* ── colours ──────────────────────────────────────────────────────────── */

const lab = (hex) => { const c = hexToRgb(hex); return toLab(c.r, c.g, c.b); };
const far = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
const light = (hex) => ((lab(hex)[0] + 16) / 116) ** 3;
/** How well one colour can be read on the other: 1 (not at all) to 21. */
const contrast = (a, b) => { const p = light(a), q = light(b); return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05); };

/** The colours for something new: `color` of its lines, `color2` of what lies filled under the shapes: that has to be another colour than theirs, or they would be lost on it. */
function coloursFor(kind, objs, cloth, last) {
  const used = objs.map((o) => (o.fill.type === "none" ? o.stroke.color : o.fill.color)).filter((c) => HEX.test(c));
  if (kind === "base") return { color: cloth, color2: cloth };
  if (kind === "background" || kind === "hold") return { color: used[0] || last, color2: used[0] || last };
  const lines = [used.find((c) => c !== used[0]), last, used[0]].filter(Boolean), color = lines.find((c) => far(c, cloth) > 12) || lines[0], least = (c) => Math.min(...used.map((u) => contrast(c, u)));
  const grounds = [color, "#ffffff", "#f4c820", "#16255c", "#14161a", "#c9ccd0"];
  return { color, color2: !used.length ? color : grounds.find((c) => least(c) >= 3 && far(c, cloth) > 12) || grounds.slice().sort((a, b) => least(b) - least(a))[0] };
}
const lineColour = (o) => (o.fill.type === "none" ? o.stroke.color : o.fill.color);
/** The colours a set has now: the person may have changed them since. */
function coloursOf(kind, opts, pieces) {
  const as = madeOf(kind, opts), p = pieces[0];
  return as === "patch" ? { color: p.stroke.color, color2: p.fill.color } : as === "fill" ? { color2: p.fill.color } : { color: lineColour(p) };
}

/* ── the shapes ───────────────────────────────────────────────────────── */

/** What it is made of: "line", "fill" or "patch" (filled, with a line round it). A frame that is open, or of leaves, is always lines. */
function madeOf(kind, opts) {
  const form = kind === "frame" && frameOf(opts.form);
  return !opts.as || (form && (form.open || form.leaves)) ? "line" : opts.as;
}
/** Is it sewn on top of the shapes it was made for (a line round them), or under them? */
const onTop = (kind, opts) => (kind === "border" || kind === "frame" ? madeOf(kind, opts) === "line" : kind === "ornament" || kind === "echo");
/** Pieces of another sort have nothing to take from each other: a filled piece and a line. */
const sortOf = (kind, opts) => (kind === "frame" ? `${madeOf(kind, opts)} ${!!frameOf(opts.form).open} ${!!frameOf(opts.form).leaves}` : kind === "ornament" ? String(opts.solid && canFill(drawingOf(opts.art))) : madeOf(kind, opts));
const sewnRings = (objs) => objs.flatMap((o) => { const r = sewnShape(o); return r.length ? r : worldRings(o); });

/** The pieces round the shapes `from`, without a look of their own yet: [{ name, rings, open, look, fresh() }], in the order they are sewn. */
function shapesOf(kind, from, opts, design) {
  const as = madeOf(kind, opts);
  if (kind === "border") {
    const o = { ...opts, distance: opts.side === "in" ? -Math.max(0.01, opts.distance) : opts.distance, ...(as === "fill" ? { count: 1 } : {}) };
    return borderShapes(from, o).map((rings, i, all) => ({ name: all.length > 1 ? `Border ${i + 1}` : "Border", rings, fresh: () => borderObject(rings, { stitch: as === "fill" ? "fill" : "satin", width: opts.width, color: as === "fill" ? opts.color2 : opts.color }) }));
  }
  if (kind === "background") {
    const rings = backgroundShape(from, { ...opts, size: opts.size === "hoop" ? design.hoop : "box" });
    return rings.length ? [{ name: "Background", rings, fresh: () => { const o = borderObject(rings, { stitch: "fill", color: opts.color }); return { ...o, fill: { ...o.fill, type: "stipple" } }; } }] : [];
  }
  if (kind === "frame") {
    const all = frameShapes(sewnRings(from), { ...opts, own: opts.owns[opts.form], count: as === "fill" ? 1 : opts.count }, design.hoop);
    if (as === "patch") all.reverse(); // (the filled piece is the biggest, and is sewn first: the lines lie on it)
    return all.map((s, i) => ({
      name: s.name, rings: s.rings, open: s.open, fresh: () => {
        const filled = s.solid || (as !== "line" && i === 0), o = borderObject(s.rings, { stitch: filled ? "fill" : s.open && all[1]?.solid ? "bean" : "satin", width: opts.width, color: filled && !s.solid ? opts.color2 : opts.color });
        return s.solid ? { ...o, fill: { ...o.fill, type: "auto" } } : filled && as === "patch" ? { ...o, stroke: { ...DEFAULT_STROKE, type: "satin", width: opts.width, color: opts.color, corner: "mitre" } } : o;
      },
    }));
  }
  if (kind === "ornament") {
    const art = drawingOf(opts.art, design.art), solid = opts.solid && canFill(art);
    return ornamentShapes(sewnRings(from), { ...opts, art }).map((s) => ({ ...s, open: !solid, fresh: () => (solid ? makeObject({ rings: s.rings, fill: { type: "auto", color: opts.color } }) : makeObject({ rings: s.rings, fill: { type: "none", color: opts.color }, stroke: { ...DEFAULT_STROKE, type: "bean", len: 2, color: opts.color } })) }));
  }
  if (kind === "echo" || kind === "hold") {
    const rings = kind === "echo" ? echoLines(from, { distance: opts.distance, gap: opts.step, size: opts.size, margin: opts.inset, out: opts.out }, design.hoop) : holdingLine(from, opts, design.hoop);
    return rings.length ? [{ name: kind === "echo" ? "Quilting lines" : "Holding line", rings, open: true, fresh: () => { const o = borderObject(rings, { stitch: "run", color: opts.color }); return { ...o, stroke: { ...o.stroke, len: kind === "echo" ? 3 : 7 } }; } }] : [];
  }
  const rings = borderShapes(from, { distance: opts.margin, corners: "round", together: true, bridge: 2 })[0];
  if (!rings) return [];
  return [0, 90].map((more, i) => ({ name: `Base ${i + 1}`, rings, look: { type: "tatami", spacing: opts.spacing, angle: opts.angle + more, underlay: "none" }, fresh: () => borderObject(rings, { stitch: "fill", color: opts.color }) }));
}

/* ── the pieces of a set ──────────────────────────────────────────────── */

/** Numbers that change when the shape of an object does: when it is scaled or turned, and when any point of it moves by a tenth of a millimetre. (A file rounds the points to a thousandth.) */
function markOf(o) {
  const t = o.transform;
  let n = 0, a = 0, b = 0;
  for (const r of o.rings) for (const [x, y] of r) { const c = Math.cos(n * 1.7), s = Math.sin(n * 1.7); a += x * c + y * s; b += x * s - y * c; n++; }
  return [t.sx, t.sy, t.rot, o.rings.length, n, a, b];
}
const LOOSE = [1e-3, 1e-3, 0.05, 0, 0, 0.06, 0.06];
const alike = (a, b) => a.length === LOOSE.length && a.every((v, i) => Math.abs(v - b[i]) <= LOOSE[i]);

/** How far a piece was moved by hand from the place it would have beside its shapes. */
function movedBy(kind, piece, design) {
  const { at, src, from } = piece.around, t = piece.transform, dx = t.x - at[0], dy = t.y - at[1], own = Math.hypot(dx, dy) > 0.01;
  if (["background", "base", "echo", "hold"].includes(kind)) return [0, 0];
  // (letters that were set a little higher in their frame stay so; a border, or something round several shapes, goes where they are)
  if (!own && (kind === "border" || from.length > 1)) return [0, 0];
  const lead = src && design.objects.find((o) => o.id === src.id);
  return lead ? [dx - (lead.transform.x - src.x), dy - (lead.transform.y - src.y)] : [dx, dy];
}

/** Make the pieces of a set. `old`: the pieces there are now; `keep`: they give their look and their names (ids) to the new ones. */
function piecesOf(design, { set, kind, from, opts }, old = [], keep = true) {
  const shapes = design.objects.filter((o) => from.includes(o.id)), lead = shapes[0], src = lead ? { id: lead.id, x: lead.transform.x, y: lead.transform.y } : null, looks = keep ? old : [], patch = madeOf(kind, opts) === "patch";
  return shapesOf(kind, shapes, opts, design).map((s, i, all) => {
    const like = looks[i] || (kind === "base" || kind === "background" || (patch && looks.length < 2) ? null : looks[looks.length - 1]), was = old[i] || old[old.length - 1];
    let o = like ? { ...withShape(like, s.rings), id: looks[i] ? like.id : newId() } : s.fresh();
    o = { ...o, name: s.name, open: s.open || undefined, ...(s.look ? { fill: { ...o.fill, ...s.look } } : {}) };
    o.around = { set, kind, from, opts, n: all.length, i, mark: markOf(o), at: [o.transform.x, o.transform.y], src };
    const by = was ? movedBy(kind, was, design) : [0, 0];
    return Math.hypot(...by) > 0.01 ? moveObject(o, by[0], by[1]) : o;
  });
}

/** Where the pieces go in the order of sewing: a line round the shapes on top of them, everything else under them. */
function placed(objects, kind, opts, from, made) {
  const at = objects.map((o, i) => (from.includes(o.id) ? i : -1)).filter((i) => i >= 0);
  const i = !at.length ? objects.length : onTop(kind, opts) ? Math.max(...at) + 1 : kind === "border" || kind === "frame" ? Math.min(...at) : 0;
  return [...objects.slice(0, i), ...made, ...objects.slice(i)];
}

/** Something new round the shapes with the ids `from` (none: on its own). `last`: the colour used last. Returns { objects, made, opts }, or null when there is no room for it. */
export function makeAround(design, kind, from, own, last) {
  const objs = design.objects.filter((o) => from.includes(o.id)), opts = { ...wholeOpts(kind, own), ...coloursFor(kind, objs, design.fabricColor, last) }, made = piecesOf(design, { set: newId(), kind, from, opts });
  return made.length ? { objects: placed(design.objects, kind, opts, from, made), made: made.map((o) => o.id), opts } : null;
}

/** What the chosen objects are pieces of: { set, kind, from, opts, made: [ids of all its pieces] }, or null: other shapes are chosen too, a piece is gone, or its shape was changed by hand. */
export function setOf(design, ids) {
  const first = ids.length ? design.objects.find((o) => o.id === ids[0]) : null, a = first && first.around;
  if (!a || !AROUND[a.kind]) return null;
  const pieces = design.objects.filter((o) => o.around && o.around.set === a.set).sort((p, q) => p.around.i - q.around.i);
  if (pieces.length !== a.n || !ids.every((id) => pieces.some((p) => p.id === id)) || !pieces.every((p, i) => p.around.i === i && alike(markOf(p), p.around.mark))) return null;
  if (a.from.length && !design.objects.some((o) => a.from.includes(o.id))) return null;
  return { set: a.set, kind: a.kind, from: a.from, opts: wholeOpts(a.kind, a.opts), made: pieces.map((p) => p.id) };
}

/** Make a set again, with some settings changed. Returns { objects, made, opts }, or null when there is no room for it. */
export function remakeAround(design, one, patch = {}) {
  const old = one.made.map((id) => design.objects.find((o) => o.id === id)), opts = { ...wholeOpts(one.kind, { ...one.opts, ...patch }), color: one.opts.color, color2: one.opts.color2, ...coloursOf(one.kind, one.opts, old) };
  const made = piecesOf(design, { ...one, opts }, old, sortOf(one.kind, opts) === sortOf(one.kind, one.opts));
  if (!made.length) return null;
  const same = made.length === old.length && onTop(one.kind, opts) === onTop(one.kind, one.opts); // (they stay where they are in the order of sewing)
  const objects = same ? design.objects.map((o) => { const i = one.made.indexOf(o.id); return i < 0 ? o : made[i]; }) : placed(design.objects.filter((o) => !one.made.includes(o.id)), one.kind, opts, one.from, made);
  return { objects, made: made.map((o) => o.id), opts };
}

/** The design after the shapes with these ids were given other outlines (other words): what stands round them is made again. */
export function follow(design, ids) {
  const sets = new Map();
  for (const o of design.objects) if (o.around && Array.isArray(o.around.from) && o.around.from.some((id) => ids.includes(id)) && !sets.has(o.around.set)) sets.set(o.around.set, o.id);
  let d = design;
  for (const id of sets.values()) {
    const one = setOf(d, [id]), next = one && remakeAround(d, one);
    if (!next) continue;
    const now = new Map(d.objects.map((o) => [o.id, o]));
    if (next.made.length === one.made.length && next.objects.every((o) => { const was = now.get(o.id); return o === was || (was && was.around && alike(o.around.mark, was.around.mark) && Math.hypot(o.transform.x - was.transform.x, o.transform.y - was.transform.y) < 0.005); })) continue; // (nothing to change)
    d = { ...d, objects: next.objects };
  }
  return d;
}
