/**
 * What a design lays on the cloth or cuts out of it: the pieces of appliqué, the holes of cutwork, the cords. For showing them under the stitches, for telling the person at the machine what
 * to do when it stops, and for a drawing a cutting machine can read.
 */
import { worldRings } from "./model.js";
import { bboxOf } from "../embroidery/geometry/poly.js";
import { offsetRings } from "../embroidery/geometry/clip.js";
import { fillStitch, lineStitch, settingsFor } from "../embroidery/stitch/types/index.js";
import { fileSafe } from "./image.js";

/** What is seen through a hole cut in the cloth. */
export const HOLE = "#949e98";

const own = (part) => part.params && part.params[part.type];
const made = new WeakMap(); // object -> its pieces (an object is never changed in place)

/** The pieces of an object: [{ what: "lay" | "cut" | "cord", rings (mm in the hoop), color (null: a hole) }]. */
export function piecesOf(obj) {
  let list = made.get(obj);
  if (list) return list;
  list = [];
  if (!obj.open && obj.fill.type === "applique") list.push({ what: "lay", rings: worldRings(obj), color: settingsFor(fillStitch("applique"), own(obj.fill)).cloth });
  if (!obj.open && obj.fill.type === "cutwork") list.push({ what: "cut", rings: worldRings(obj), color: null });
  if (obj.stroke.type === "cord") {
    const s = settingsFor(lineStitch("cord"), own(obj.stroke)), half = s.width / 2;
    const rings = worldRings(obj).flatMap((line) => {
      if (!obj.open) { const out = offsetRings([line], half), into = offsetRings([line], -half); return [...out, ...into]; }
      // an open line there and back, a hair apart, grown to the cord's width
      return line.length > 1 ? offsetRings([[...line, ...line.slice().reverse().map(([x, y]) => [x + 0.004, y + 0.004])]], half) : [];
    });
    list.push({ what: "cord", rings, color: s.colour });
  }
  made.set(obj, list);
  return list;
}

/** What is laid or cut while a design is sewn: [{ at: the record of the stitches it is there from, rings, color }], in the order it happens. `stops` is the engine's list. */
export function patchesOf(design, stops) {
  const out = [];
  for (const { at, jobs } of stops || []) for (const { id, what } of jobs) {
    const o = design.objects.find((x) => x.id === id), p = o && piecesOf(o).find((q) => q.what === what);
    if (p) out.push({ at, rings: p.rings, color: p.color });
  }
  return out;
}

const SAY = { lay: ["Lay the cloth for", "Lay the pieces of cloth for"], trim: ["Trim the cloth close to the line on", "Trim the cloth close to the line on"], cut: ["Cut the cloth out inside the lines of", "Cut the cloth out inside the lines of"], cord: ["Lay the cord on", "Lay the cords on"] };

/** What a person does at a stop, as a sentence. */
export function stopText({ at, jobs }) {
  if (!jobs.length) return "The machine stops here."; // (a stop in a file that was opened)
  if (jobs[0].what === "look") return "Does the needle come down on the crosses that are there? If not, move the cloth and start again."; // (hoopings.js)
  const parts = Object.keys(SAY).map((what) => {
    const names = [...new Set(jobs.filter((j) => j.what === what).map((j) => j.name || "the shape"))];
    if (!names.length) return "";
    const list = names.length > 4 ? `${jobs.filter((j) => j.what === what).length} shapes` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
    return `${SAY[what][names.length > 1 ? 1 : 0]} ${list}.`;
  }).filter(Boolean);
  const hand = jobs.filter((j) => j.what === "hand"), said = [...new Set(hand.filter((j) => j.say).map((j) => `${j.say.trim().replace(/[.\s]+$/, "")}.`))], quiet = [...new Set(hand.filter((j) => !j.say).map((j) => j.name || "a shape"))];
  if (quiet.length) parts.push(`You asked for a stop before ${quiet.slice(0, 4).join(", ")}${quiet.length > 4 ? " and others" : ""}.`);
  return `${at ? "" : "Before it starts: "}${[...said, ...parts].join(" ")}`;
}

/** The pieces of cloth a design needs, each with its size. */
export function clothPieces(design) {
  return design.objects.filter((o) => o.visible !== false && !o.open && o.fill.type === "applique").map((o) => {
    const { rings, color } = piecesOf(o)[0], b = bboxOf(rings);
    return { id: o.id, name: o.name || "Piece", color, rings, w: b[2] - b[0], h: b[3] - b[1] };
  });
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** The pieces as an SVG in real size, laid next to each other, for a cutting machine or to print and cut round. `room` is added all round each piece (mm). Null when there are none. */
export function cutterDrawing(design, { room = 0 } = {}) {
  const pieces = clothPieces(design);
  if (!pieces.length) return null;
  const gap = 6, wide = Math.max(200, ...pieces.map((p) => p.w + 2 * gap + 2 * room));
  let x = gap, y = gap, row = 0, w = 0;
  const paths = pieces.map((p) => {
    const rings = room ? offsetRings(p.rings, room) : p.rings, b = bboxOf(rings), pw = b[2] - b[0], ph = b[3] - b[1];
    if (x > gap && x + pw + gap > wide) { x = gap; y += row + gap; row = 0; }
    const d = rings.map((r) => `M${r.map((q) => `${(q[0] - b[0] + x).toFixed(2)} ${(q[1] - b[1] + y).toFixed(2)}`).join("L")}Z`).join("");
    x += pw + gap; row = Math.max(row, ph); w = Math.max(w, x);
    return `<path d="${d}" fill="none" stroke="#ff0000" stroke-width="0.1"><title>${esc(p.name)}</title></path>`;
  });
  const h = y + row + gap, f = (v) => +v.toFixed(2);
  return { count: pieces.length, filename: `${fileSafe(design.name)} cloth pieces.svg`, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}mm" height="${f(h)}mm" viewBox="0 0 ${f(w)} ${f(h)}">\n${paths.join("\n")}\n</svg>\n` };
}
