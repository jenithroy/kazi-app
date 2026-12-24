/**
 * How one shape is begun, tied and left: object.sew = { start: [x, y], end: [x, y], tieIn, tieOff: "none" | "firm", after: "cut" | "keep", before: "stop" (the machine stands still before it), say (what is to be
 * done then) }, each only when a person has set it. The two places are in
 * the shape's own frame, so they move, grow and turn with it. The engine (stitch/engine.js, stitch/plan.js) does the rest by itself.
 */
const place = (p) => (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [p[0], p[1]] : null);
const ONE_OF = { tieIn: ["none", "firm"], tieOff: ["none", "firm"], after: ["cut", "keep"], before: ["stop"] };

/** Only what is set, and only what can be: undefined when that is nothing. */
export function cleanSew(sew) {
  if (!sew || typeof sew !== "object" || Array.isArray(sew)) return undefined;
  const out = {};
  for (const k of ["start", "end"]) { const p = place(sew[k]); if (p) out[k] = p; }
  for (const [k, list] of Object.entries(ONE_OF)) if (list.includes(sew[k])) out[k] = sew[k];
  if (out.before && typeof sew.say === "string" && sew.say.trim()) out.say = sew.say.slice(0, 80);
  return Object.keys(out).length ? out : undefined;
}

/** The object with a change to it (a value of null or "auto" takes a setting away). */
export function withSew(o, patch) {
  const sew = cleanSew({ ...o.sew, ...patch }), { sew: _was, ...rest } = o;
  return sew ? { ...rest, sew } : rest;
}

/** The two places moved by (dx, dy) in the shape's own frame. */
export const sewMoved = (sew, dx, dy) => sew && { ...sew, ...(sew.start ? { start: [sew.start[0] + dx, sew.start[1] + dy] } : {}), ...(sew.end ? { end: [sew.end[0] + dx, sew.end[1] + dy] } : {}) };
/** Without the two places: a piece of the shape is another shape. */
export const sewOfPiece = (sew) => cleanSew(sew && { ...sew, start: null, end: null });
