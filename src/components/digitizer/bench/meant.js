/** Which shapes a choice made beside the canvas is for: a stitch on the right, a pattern on the left. */

/** The tools that put a new shape on the cloth. */
const DRAWING = ["rect", "ellipse", "text", "trace", "free", "pick"];

/**
 * `who`: the shapes. The chosen ones; with nothing chosen every shape of the design, so that what is pressed always changes something that can be seen (`whole` is true then; a hidden or a
 * locked one stays as it is, and a photo has stitches of its own). None while a new shape is being drawn, or while there are none: the choice is for that one.
 */
export function meantNow({ selected, tool, design }) {
  if (selected.length) return { who: selected, whole: false };
  if (DRAWING.includes(tool)) return { who: [], whole: false };
  const free = design.objects.filter((o) => o.visible && !o.locked), shapes = free.filter((o) => !o.photo);
  return { who: shapes.length ? shapes : free, whole: true };
}
