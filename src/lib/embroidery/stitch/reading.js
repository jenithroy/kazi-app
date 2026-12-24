/**
 * The order the letters of a text are sewn in when the person asks for one: as they are read, the other way round, or from the middle outwards and the lowest line first, which is how a
 * cap wants it (what is sewn pushes the cloth ahead of it, and from the middle it is pushed to both sides alike). Without a wish they are sewn from one to the nearest next.
 */
import { bboxOf } from "../geometry/poly.js";

export const READING = ["read", "back", "middle"];

const middleOf = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];

/**
 * @param {{ is: { outer: number[][], holes: number[][][] } }[]} pieces  the separate pieces of the text (a letter, a dot of an i)
 * @param {number[][][]} rings  the outlines of the text in the order they are read
 * @param {string} how  one of READING
 * @returns {object[]} the pieces in sewing order
 */
export function readingOrder(pieces, rings, how) {
  if (!READING.includes(how) || pieces.length < 2) return pieces;
  const boxes = rings.map((r) => bboxOf([r]));
  // (the engine may have made the letters a touch bolder or lighter, so a piece is known by the outline that lies about where it does)
  const list = pieces.map((piece) => {
    const b = bboxOf([piece.is.outer]);
    let at = 0, best = Infinity;
    boxes.forEach((c, i) => { const d = Math.abs(b[0] - c[0]) + Math.abs(b[1] - c[1]) + Math.abs(b[2] - c[2]) + Math.abs(b[3] - c[3]); if (d < best) { best = d; at = i; } });
    return { piece, at, m: middleOf(b) };
  }).sort((p, q) => p.at - q.at);
  if (how === "read") return list.map((l) => l.piece);
  if (how === "back") return list.reverse().map((l) => l.piece);

  // Lines: a new one begins where the way from one letter to the next goes far back.
  const step = (i) => [list[i].m[0] - list[i - 1].m[0], list[i].m[1] - list[i - 1].m[1]], long = list.slice(1).map((_, i) => Math.hypot(...step(i + 1)));
  const usual = long.slice().sort((a, b) => a - b)[long.length >> 1] || 1, lines = [[list[0]]];
  for (let i = 1; i < list.length; i++) {
    const line = lines[lines.length - 1], [dx, dy] = step(i), first = line[0].m, last = line[line.length - 1].m, back = line.length > 1 && dx * (last[0] - first[0]) + dy * (last[1] - first[1]) < 0;
    if (back && long[i - 1] > 2.2 * usual) lines.push([]);
    lines[lines.length - 1].push(list[i]);
  }
  const out = [];
  for (const line of lines.reverse()) {
    let half = 0, best = Infinity;
    const a = line[0].m, b = line[line.length - 1].m, c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    line.forEach((l, i) => { const d = Math.hypot(l.m[0] - c[0], l.m[1] - c[1]) + 1e-6 * i; if (d < best) { best = d; half = i; } });
    // (by place in the line, not by distance: on a circle the first and the last letter are neighbours)
    if (line.length > 2) half = Math.min(line.length - 1, Math.max(0, Math.abs(half - (line.length >> 1)) > line.length / 4 ? line.length >> 1 : half));
    out.push(...line.slice(half), ...line.slice(0, half).reverse());
  }
  return out.map((l) => l.piece);
}
