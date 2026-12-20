// Drawing one placed glyph as ink on the page.
//
// A handwriting font draws the same "a" every time, which is the giveaway. So each glyph is drawn from its
// outline, and every copy of a letter gets its own smooth, tiny displacement field applied to the outline's
// points: the "a"s of one letter are never the same shape, loops open and close a little, ascenders lean
// and rise by different amounts, and the stroke thickens and thins slightly along its length. The field is
// a couple of slow sine waves, so outlines stay closed, smooth and legible.

import { OP_CLOSE, OP_CUBIC, OP_LINE, OP_MOVE, OP_QUAD } from "./fonts.js";
import { noise1, rnd } from "./prng.js";

const TAU = Math.PI * 2;

/** Width of a ballpoint's line on paper, mm. */
const PEN_MM = 0.34;

// Amplitudes of the two waves, in em: a slow one that bends and leans the whole letter and a faster one that bulges parts of it.
const SLOW_AMPLITUDE = 0.026;
const FAST_AMPLITUDE = 0.011;

/** Displacement field for one glyph instance: x and y each get two sine waves of random direction and phase. */
function makeField(base, key, amount) {
  const f = new Float64Array(16);
  for (let axis = 0; axis < 2; axis++) {
    for (let term = 0; term < 2; term++) {
      const slot = axis * 2 + term;
      const o = slot * 4;
      const b = 100 + slot * 8;
      const slow = term === 0;
      const frequency = slow ? 0.55 + 0.6 * rnd(base, key, b) : 1.5 + 1.1 * rnd(base, key, b);
      const direction = Math.PI * rnd(base, key, b + 1);
      const amplitude = (slow ? SLOW_AMPLITUDE : FAST_AMPLITUDE) * (0.5 + rnd(base, key, b + 2)) * amount;
      f[o] = amplitude;
      f[o + 1] = TAU * frequency * Math.cos(direction);
      f[o + 2] = TAU * frequency * Math.sin(direction);
      f[o + 3] = TAU * rnd(base, key, b + 3);
    }
  }
  return f;
}

/**
 * Builds the Path2D for a placed glyph in page pixels. rec is the font's glyph record (em units, y down),
 * p the placement (mm), k pixels per mm.
 */
export function glyphPath(rec, p, k, base, warpAmount) {
  const field = makeField(base, p.key, warpAmount);
  const path = new Path2D();
  const { ops, pts } = rec;
  const s = p.size * k;
  const cr = Math.cos(p.rot);
  const sr = Math.sin(p.rot);
  const ox = p.x * k;
  const oy = p.y * k;
  const sx = p.sx;
  const sy = p.sy;
  const slant = p.slant;
  let px = 0;
  let py = 0;

  // em coordinates -> displaced -> scaled/slanted -> rotated -> page pixels (result left in px, py)
  const to = (x, y) => {
    const wx = x + field[0] * Math.sin(field[1] * x + field[2] * y + field[3]) + field[4] * Math.sin(field[5] * x + field[6] * y + field[7]);
    const wy = y + field[8] * Math.sin(field[9] * x + field[10] * y + field[11]) + field[12] * Math.sin(field[13] * x + field[14] * y + field[15]);
    const ay = wy * sy;
    const ax = wx * sx - slant * ay; // y is negative above the baseline, so a positive slant leans the letter right
    px = ox + s * (ax * cr - ay * sr);
    py = oy + s * (ax * sr + ay * cr);
  };

  let i = 0;
  let cx = 0;
  let cy = 0;
  for (let n = 0; n < ops.length; n++) {
    const op = ops[n];
    if (op === OP_MOVE) {
      cx = pts[i++];
      cy = pts[i++];
      to(cx, cy);
      path.moveTo(px, py);
    } else if (op === OP_LINE) {
      const x = pts[i++];
      const y = pts[i++];
      const steps = Math.max(1, Math.ceil(Math.hypot(x - cx, y - cy) / 0.1)); // long straight strokes bend a little with the field
      for (let j = 1; j <= steps; j++) {
        to(cx + ((x - cx) * j) / steps, cy + ((y - cy) * j) / steps);
        path.lineTo(px, py);
      }
      cx = x;
      cy = y;
    } else if (op === OP_QUAD) {
      const x1 = pts[i++];
      const y1 = pts[i++];
      const x = pts[i++];
      const y = pts[i++];
      const steps = Math.min(6, Math.max(1, Math.ceil((Math.hypot(x1 - cx, y1 - cy) + Math.hypot(x - x1, y - y1)) / 0.3)));
      for (let j = 0; j < steps; j++) {
        // the piece of the curve from t0 to t1 is itself a quadratic
        const t0 = j / steps;
        const t1 = (j + 1) / steps;
        const ex = (1 - t1) * (1 - t1) * cx + 2 * (1 - t1) * t1 * x1 + t1 * t1 * x;
        const ey = (1 - t1) * (1 - t1) * cy + 2 * (1 - t1) * t1 * y1 + t1 * t1 * y;
        const sx0 = (1 - t0) * (1 - t0) * cx + 2 * (1 - t0) * t0 * x1 + t0 * t0 * x;
        const sy0 = (1 - t0) * (1 - t0) * cy + 2 * (1 - t0) * t0 * y1 + t0 * t0 * y;
        const qx = sx0 + (t1 - t0) * ((1 - t0) * (x1 - cx) + t0 * (x - x1));
        const qy = sy0 + (t1 - t0) * ((1 - t0) * (y1 - cy) + t0 * (y - y1));
        to(qx, qy);
        const cpx = px;
        const cpy = py;
        to(ex, ey);
        path.quadraticCurveTo(cpx, cpy, px, py);
      }
      cx = x;
      cy = y;
    } else if (op === OP_CUBIC) {
      const x1 = pts[i++];
      const y1 = pts[i++];
      const x2 = pts[i++];
      const y2 = pts[i++];
      const x = pts[i++];
      const y = pts[i++];
      to(x1, y1);
      const a1x = px;
      const a1y = py;
      to(x2, y2);
      const a2x = px;
      const a2y = py;
      to(x, y);
      path.bezierCurveTo(a1x, a1y, a2x, a2y, px, py);
      cx = x;
      cy = y;
    } else if (op === OP_CLOSE) {
      path.closePath();
    }
  }
  return path;
}

/** Ink colour at a pen pressure: the ink thinned towards the (white) paper. */
function inkAt(ink, pressure) {
  const mix = (c) => Math.round(255 - pressure * (255 - c));
  return `rgb(${mix(ink[0])},${mix(ink[1])},${mix(ink[2])})`;
}

/**
 * Draws every glyph placement onto ctx. env: { k, base, style, ink, stem }.
 * Every font draws its strokes at its own thickness, but one pen writes them all: where the font's stroke
 * is thinner than a ballpoint's line (PEN_MM, a little more with pressure) the outline is thickened to match.
 */
export function drawPlacements(ctx, placements, env) {
  const { k, base, style, ink, stem } = env;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const p of placements) {
    const rec = p.rec;
    if (!rec.ops.length) continue; // a space, or a glyph with no outline
    const path = glyphPath(rec, p, k, base, style.warp);
    const strength = (p.pressure - 0.82) / 0.18; // 0 = light touch, 1 = pressing hard
    const penMm = PEN_MM * style.pen * (0.86 + 0.28 * strength);
    const width = Math.max(0, penMm - stem * p.size * p.sx) * k;
    if (style.bleed > 0) {
      // ink spreading into the paper a hair beyond the stroke
      ctx.strokeStyle = `rgba(${ink[0]},${ink[1]},${ink[2]},${0.1 * p.pressure})`;
      ctx.lineWidth = width + style.bleed * k;
      ctx.stroke(path);
    }
    const colour = inkAt(ink, p.pressure);
    ctx.fillStyle = colour;
    ctx.fill(path);
    if (width > 0.05) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.stroke(path);
    }
  }
}

/** A little hand-drawn arrow from (fromX, fromY) to (toX, toY), mm: a gentle curve and two short barbs. */
export function drawArrow(ctx, arrow, env) {
  const { k, base, style, ink } = env;
  const { fromX, fromY, toX, toY } = arrow;
  const length = Math.hypot(toX - fromX, toY - fromY);
  if (length < 2) return;
  const key = 990000;
  const dx = (toX - fromX) / length;
  const dy = (toY - fromY) / length;
  const bow = (0.12 + 0.1 * rnd(base, key, 1)) * length * (rnd(base, key, 2) < 0.5 ? -1 : 1);
  const cxm = (fromX + toX) / 2 - dy * bow;
  const cym = (fromY + toY) / 2 + dx * bow;
  const colour = inkAt(ink, 0.94);
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(style.arrowWidth, 0.1) * k;
  // the shaft
  ctx.beginPath();
  const steps = 16;
  for (let n = 0; n <= steps; n++) {
    const t = n / steps;
    const x = (1 - t) * (1 - t) * fromX + 2 * (1 - t) * t * cxm + t * t * toX + 0.05 * noise1(base, key + 3, n * 0.8);
    const y = (1 - t) * (1 - t) * fromY + 2 * (1 - t) * t * cym + t * t * toY + 0.05 * noise1(base, key + 4, n * 0.8);
    if (n === 0) ctx.moveTo(x * k, y * k);
    else ctx.lineTo(x * k, y * k);
  }
  ctx.stroke();
  // the barbs, set back from the tip along the direction the curve arrives
  const tipDx = toX - cxm;
  const tipDy = toY - cym;
  const tipLen = Math.hypot(tipDx, tipDy) || 1;
  const ux = tipDx / tipLen;
  const uy = tipDy / tipLen;
  const barb = Math.min(2.2, length * 0.32);
  for (const side of [-1, 1]) {
    const a = side * (0.5 + 0.12 * rnd(base, key, 10 + side));
    const bx = -(ux * Math.cos(a) - uy * Math.sin(a));
    const by = -(ux * Math.sin(a) + uy * Math.cos(a));
    ctx.beginPath();
    ctx.moveTo(toX * k, toY * k);
    ctx.lineTo((toX + bx * barb) * k, (toY + by * barb) * k);
    ctx.stroke();
  }
  ctx.restore();
}
