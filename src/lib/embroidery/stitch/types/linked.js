/** Line stitches that sew a set of lines at once: lines that touch in one go, and lines whose points are the needle holes themselves. */
import { sewLines } from "./graph.js";
import { cutLong } from "./rows.js";

const DOT = 0.65; // mm: a line shorter than this is a dot, and no needle can make it smaller
/** A dot long enough to be sewn: the line, straight on past both its ends. */
function dot(line) {
  let l = 0;
  for (let i = 1; i < line.length; i++) l += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  if (l >= DOT || l < 1e-6) return line;
  const a = line[0], b = line[line.length - 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return [[m[0] - (u[0] * DOT) / 2, m[1] - (u[1] * DOT) / 2], [m[0] + (u[0] * DOT) / 2, m[1] + (u[1] * DOT) / 2]];
}

/** Lines that touch are one drawing: it is gone round so that the thread is not cut in it, each line there and back (or three times, or once where that can be). */
export const linkedLines = (lines, s, { start = null } = {}) => sewLines(lines.filter((l) => l.length > 1).map(dot), { len: s.len, thread: s.thread, start, least: 0.3 });

const LONGEST = 12; // mm: more than any machine can make in one stitch

/** Stitches a person has moved by hand, or that came from a machine file: every point is a needle hole, in the order they are in. Only a stitch no machine can make is cut in two. */
export const singleStitches = (lines) => cutLong(lines, LONGEST);
