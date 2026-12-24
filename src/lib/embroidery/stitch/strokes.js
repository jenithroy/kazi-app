/**
 * Which shapes of a design are strokes, to be sewn as satin.
 *
 * A logo is mostly strokes: letters, rings, petals, lines that get thicker and thinner. Digitized by hand they are satin columns, and they look better for it: smooth edges, a sheen that
 * follows the line. Here the columns are laid and looked at (word.js). A shape is satin when they cover it well and stay inside it. The letters of a word found in a picture are judged
 * together, and so are shapes that look alike and stand side by side, so that a word never has shiny letters next to matte ones. Patches of a photograph are not strokes and are left out: only shapes from a flat picture (`flat`, a logo), letters,
 * and shapes a person drew are asked.
 */
import { widenThin } from "../geometry/thin.js";
import { offsetRings } from "../geometry/clip.js";
import { bboxOf, islandsOf, ringArea, ringPerimeter } from "../geometry/poly.js";
import { satinWord } from "./word.js";

export const STROKE = {
  stroke: 4.3, // mm: a shape that is wider than this on average is filled
  least: 3, // it must be this many times longer than wide: a blob is never a fan of satin
  covered: 0.9, // (stricter than for a word: there is no word here that has to look alike)
  dense: 0.28,
  byArea: true,
  slit: 0.5,
};

// Shapes of a flat picture that look alike and stand side by side (the letters of a big word, the petals of a flower) are judged together, like a word: of one colour, ...
const ALIKE = { size: 1.7, stroke: 1.4, gap: 0.5, least: 3 }; // ... no more than this many times as big and as heavy as each other, no further apart than this share of their size, and at least three of them

// mm: parts thinner than this are widened to it. The columns leave out what is thinner than 0.4, and a part made just that wide comes and goes by rounding, so it is a little more.
// Where that is refused, the other width is tried: at a place where strokes meet, a hair more or less can cost a whole branch of the columns.
const THIN = [0.45, 0.4];

const ALONE = { most: 0.95, tight: 0.3 }; // one shape by itself: (nearly) all of it, and a slit or two in it may close ...
const READ = { ...ALONE, byArea: false, slit: 0 }; // ... but not when it was read as lettering: a word in script is one piece, and its holes are those of an a or an e

// A shape thinner than `lineMaxWidth` on average is one line of thread, a wire. But a brush stroke that swells and thins out again may be no wider than that on average: it is asked too when it is ...
const SWELL = { wire: 0.3, least: 0.5, thick: 0.9, share: 0.3 }; // ... no thinner than `least` (mm), and `thick` (mm) in this share of it. Or when its neighbours that look like it are strokes: the thinnest petal of a flower

/** The thin line along the edge of a flat shape that the page puts there by itself (digitizer/edges.js): to close the ends of a fill's rows. Satin has none. */
export const isEdgeLine = (obj) => {
  const { fill, stroke } = obj;
  return !!(fill && stroke && stroke.type === "run" && stroke.inset > 0 && fill.inset > 0 && String(stroke.color).toLowerCase() === String(fill.color).toLowerCase());
};

/** How big the letters of its line are, and how wide their strokes, now (a letter found in a picture may have been made bigger or smaller since). Null when it is no letter. */
function letterOf(obj) {
  const { letters: l, transform: t } = obj;
  if (!l || !(l.stroke > 0)) return null;
  const k = t ? Math.sqrt(Math.abs((t.sx ?? 1) * (t.sy ?? 1))) || 1 : 1;
  return { size: (l.size > 0 ? l.size : l.cap) * k, stroke: l.stroke * k, sure: !!l.refined };
}

const areaOf = (rings) => islandsOf(rings).reduce((sum, is) => sum + ringArea(is.outer) - is.holes.reduce((s, h) => s + ringArea(h), 0), 0);
const widthOf = (rings) => (2 * areaOf(rings)) / Math.max(1e-6, rings.reduce((s, r) => s + ringPerimeter(r), 0));
const swells = (rings) => widthOf(rings) >= SWELL.least && areaOf(offsetRings(offsetRings(rings, -SWELL.thick / 2), SWELL.thick / 2)) >= SWELL.share * areaOf(rings);

/** The shapes of a flat picture that belong together (see ALIKE): lists of three or more items. */
function lookAlikes(items) {
  const list = items.map((it) => ({ it, size: Math.max(it.box[2] - it.box[0], it.box[3] - it.box[1]), stroke: widthOf(it.rings) })), of = list.map((_, i) => i);
  const root = (i) => { while (of[i] !== i) i = of[i]; return i; };
  const far = (p, q) => Math.hypot(Math.max(0, p[0] - q[2], q[0] - p[2]), Math.max(0, p[1] - q[3], q[1] - p[3]));
  for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
    const a = list[i], b = list[j], small = Math.min(a.size, b.size);
    if (a.it.colorKey === b.it.colorKey && Math.max(a.size, b.size) <= ALIKE.size * small && Math.max(a.stroke, b.stroke) <= ALIKE.stroke * Math.min(a.stroke, b.stroke) && far(a.it.box, b.it.box) <= ALIKE.gap * small) of[root(i)] = root(j);
  }
  const sets = new Map();
  list.forEach((s, i) => { const r = root(i); if (sets.has(r)) sets.get(r).push(s.it); else sets.set(r, [s.it]); });
  return [...sets.values()].filter((s) => s.length >= ALIKE.least);
}

/**
 * Marks the fills among `items` with `strokes`: true (satin), false (no satin: one of a word that is filled), or leaves them alone (decided as the piece is sewn). And with `plain`: a shape
 * that was taken for a letter and is none.
 * In steps, one for each shape or word. The items of edge lines that are not needed any more are taken out.
 * @param {object[]} items  what is sewn (engine.js)
 * @param {{ S: object, columns: (obj: object) => { layOut: function, o: object }, memory: object|null, setup: string }} o  `columns`: how the columns of an object are laid, and by which numbers they are judged
 */
export function* judgeStrokes(items, { S, columns, memory, setup }) {
  const asked = items.filter((it) => it.part === "fill" && !it.layer && ((it.obj.fill && it.obj.fill.type) || "auto") === "auto" && it.obj.kind !== "text" && !it.detail);
  // One piece by itself is no word, nor are two that nobody is sure of: a petal may look like four letters that touch. Nor are pieces of which many are much thinner than the letters should be.
  const wide = new Map(asked.map((it) => [it, widthOf(it.rings)])), words = new Map();
  for (const it of asked) {
    const l = letterOf(it.obj);
    if (!l) continue;
    if (!words.has(it.obj.letters.block)) words.set(it.obj.letters.block, { n: 0, fit: 0 });
    if (Math.max(it.box[2] - it.box[0], it.box[3] - it.box[1]) < 0.5 * l.size) continue; // (the dot of an i belongs to its word, and does not count)
    const w = words.get(it.obj.letters.block);
    w.n++;
    if (wide.get(it) >= 0.7 * l.stroke) w.fit++;
  }
  const inWord = (it) => { const l = letterOf(it.obj), w = l && words.get(it.obj.letters.block); return w && w.fit >= (l.sure ? 2 : 3) && w.fit >= 0.67 * w.n ? l : null; };
  const groups = new Map(), thin = new Set(), small = new Set(); // `small`: one piece, but it was read as lettering too small for satin. Unless it looks like the shapes beside it, that is what it is
  for (const it of asked) {
    const { obj } = it, letter = inWord(it), read = letterOf(obj);
    if (letter ? !(letter.size >= S.textSatinCap && letter.stroke >= S.textSatinStroke) : obj.source === "image" && !obj.flat) continue;
    if (!letter && wide.get(it) < S.lineMaxWidth) { if (obj.flat && wide.get(it) >= SWELL.wire) thin.add(it); else continue; }
    if (!letter && read && read.sure && read.size < S.textSatinCap) small.add(it);
    const key = letter ? `block ${obj.letters.block}` : `shape ${it.objIndex}`;
    if (!groups.has(key)) groups.set(key, { letter, list: [] });
    groups.get(key).list.push(it);
  }
  // A block of lettering may have lines of different sizes: those of about one size are judged together.
  for (const [key, g] of [...groups]) {
    if (!g.letter) continue;
    const size = new Map(g.list.map((it) => [it, letterOf(it.obj)])), parts = [];
    for (const it of g.list.slice().sort((a, b) => size.get(a).size - size.get(b).size)) { if (!parts.length || size.get(it).size > 1.2 * size.get(parts[parts.length - 1][0]).size) parts.push([]); parts[parts.length - 1].push(it); }
    groups.delete(key);
    parts.forEach((part, k) => groups.set(`${key} ${k}`, { letter: size.get(part[0]), list: g.list.filter((it) => part.includes(it)) }));
  }
  const alone = [...groups].filter(([, g]) => !g.letter && g.list[0].obj.source === "image");
  if (alone.length >= ALIKE.least && alone.length <= 600) for (const list of lookAlikes(alone.map(([, g]) => g.list[0]))) {
    for (const [key, g] of alone) if (list.includes(g.list[0])) groups.delete(key);
    if (list.every((it) => small.has(it))) continue;
    for (const it of list) if (it.obj.letters) it.plain = true; // (it looks like shapes that are no letters: it is none either)
    if (list.some((it) => !thin.has(it) || swells(it.rings)) && list.every((it) => wide.get(it) >= SWELL.least)) groups.set(`alike ${list[0].objIndex}`, { letter: null, list }); // (wires side by side stay wires)
  }
  for (const [key, g] of groups) if (g.list.length === 1 && !g.letter && (small.has(g.list[0]) || (thin.has(g.list[0]) && !swells(g.list[0].rings)))) groups.delete(key);
  let k = 0;
  const drop = new Set();
  for (const { letter, list } of groups.values()) {
    yield k++ / groups.size;
    const names = memory && list.every((it) => it.names) ? `strokes:${list.map((it) => it.names.all).join("+")}|${setup}` : null;
    let made = names ? memory.get(names) : undefined;
    if (!made) {
      const { layOut, o } = columns(list[0].obj);
      let points = 0;
      for (const least of THIN) {
        const wide = list.map((it) => widenThin(it.rings, least).rings), pieces = wide.flatMap((rings) => islandsOf(rings)).filter((is) => ringArea(is.outer) >= S.minIsland).map((is) => ({ is, shape: [is.outer, ...is.holes] }));
        points = pieces.reduce((n, p) => n + p.shape.reduce((m, r) => m + r.length, 0), 0);
        made = { good: false, wide };
        // (a shape of thousands of points, a field cut by hundreds of holes, is no stroke: looking for one in it only costs minutes)
        if (!pieces.length || points > 4000 * list.length) break;
        const stroke = letter ? letter.stroke : Math.max(...wide.map(widthOf));
        try { made.good = !!satinWord(pieces, layOut, { ...o, stroke, start: pieces[0].is.outer[0] }, letter ? {} : list.length > 1 ? STROKE : { ...STROKE, ...(letterOf(list[0].obj)?.sure ? READ : ALONE) }); } catch (e) { made.good = false; } // (one odd shape must never stop the whole design)
        if (made.good || stroke > STROKE.stroke || wide.every((rings, i) => rings === list[i].rings)) break;
      }
      if (names) memory.put(names, made, points + 1);
    }
    if (!made.good) { if (letter || list.length > 1) for (const it of list) it.strokes = false; continue; }
    list.forEach((it, i) => { it.strokes = true; it.rings = made.wide[i]; it.box = bboxOf(it.rings); if (isEdgeLine(it.obj)) drop.add(it.obj); });
  }
  for (let i = items.length - 1; i >= 0; i--) if (items[i].part === "stroke" && drop.has(items[i].obj)) items.splice(i, 1);
}
