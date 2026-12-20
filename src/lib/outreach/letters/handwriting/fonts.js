// Loading a handwriting font and reading glyph outlines from it.
//
// The renderer draws every letter as a vector outline (so each copy of a letter can be bent a
// little differently), which needs the font's raw outlines. opentype.js reads them from the font
// file.

import { parse } from "opentype.js";

const loading = new Map();
const UNREADABLE = "A handwriting font couldn't be read. Reload the page and try again.";

/** Loads (once per page load) the font for a style. Resolves to a HandFont. */
export function loadHandFont(style) {
  let promise = loading.get(style.key);
  if (!promise) {
    promise = fetchFont(style).catch((error) => {
      loading.delete(style.key); // let the next call try again
      throw error;
    });
    loading.set(style.key, promise);
  }
  return promise;
}

async function fetchFont(style) {
  const response = await fetch(style.url);
  if (!response.ok) throw new Error(`Handwriting font "${style.key}" could not be loaded (${response.status}).`);
  const buffer = await response.arrayBuffer();
  // A host that answers unknown paths with its home page (a single-page app) would otherwise fail inside the parser with a cryptic message.
  const signature = buffer.byteLength >= 12 ? new DataView(buffer).getUint32(0) : 0;
  if (signature !== 0x00010000 && signature !== 0x74727565 && signature !== 0x4f54544f) {
    throw new Error(`Handwriting font "${style.key}" is missing or is not a font file (${style.url}).`);
  }
  // A file that starts like a font but is damaged inside makes the parser fail with a message about some missing table, or, worse, parses into
  // a font with no letters in it. Either is said plainly, and neither is kept (a rejected load is dropped from `loading`).
  try {
    const font = new HandFont(style, parse(buffer));
    font.check();
    return font;
  } catch {
    throw new Error(UNREADABLE);
  }
}

const X_HEIGHT_LETTERS = "acemnorsuvwxz";

export class HandFont {
  constructor(style, otFont) {
    this.style = style;
    this.ot = otFont;
    this.upm = otFont.unitsPerEm || 1000;
    this.glyphs = new Map();
    this.byName = null; // glyph name -> glyph, built on first use when the style lists alternates
    this.alternates = new Map(); // char -> [glyph, ...alternate glyphs]
    this.xHeight = this.measureXHeight();
    this.stem = this.measureStem();
  }

  has(char) {
    try {
      return this.ot.hasChar(char);
    } catch {
      return false;
    }
  }

  /** Throws unless the font can draw ordinary letters (every one of the presets can). */
  check() {
    for (const letter of "aeinot") {
      if (!this.has(letter) || !this.glyph(letter).ops.length) throw new Error("the font has no letter " + letter);
    }
  }

  /**
   * The designs the font has for one character: the normal glyph, then any alternates the style names by
   * suffix (Caveat has "a", "a.ss01", "a.ss02"). Drawing a different one each time is the best cure for "every a is identical".
   */
  designs(char) {
    let list = this.alternates.get(char);
    if (!list) {
      const base = this.ot.charToGlyph(char);
      list = [base];
      const suffixes = this.style.alternates || [];
      if (suffixes.length && base.name) {
        if (!this.byName) {
          this.byName = new Map();
          for (let i = 0; i < this.ot.glyphs.length; i++) {
            const g = this.ot.glyphs.get(i);
            if (g.name) this.byName.set(g.name, g);
          }
        }
        for (const suffix of suffixes) {
          const alt = this.byName.get(base.name + suffix);
          if (alt) list.push(alt);
        }
      }
      this.alternates.set(char, list);
    }
    return list;
  }

  variantCount(char) {
    return this.has(char) ? this.designs(char).length : 1;
  }

  /** Typical height of a small letter, as a fraction of the em. */
  measureXHeight() {
    const heights = [];
    for (const letter of X_HEIGHT_LETTERS) {
      if (!this.has(letter)) continue;
      const box = this.ot.charToGlyph(letter).getBoundingBox();
      if (box && Number.isFinite(box.y2)) heights.push(box.y2 / this.upm);
    }
    if (!heights.length) return 0.4;
    heights.sort((a, b) => a - b);
    return heights[heights.length >> 1];
  }

  /** Typical thickness of the font's strokes, as a fraction of the em: for a long thin shape, width ~ 2 x area / outline length. */
  measureStem() {
    let area = 0;
    let length = 0;
    for (const letter of "aceilnostu") {
      if (!this.has(letter)) continue;
      const stats = outlineStats(this.glyph(letter));
      area += stats.area;
      length += stats.length;
    }
    const stem = length > 0 ? (2 * area) / length : 0;
    return stem > 0.005 && stem < 0.2 ? stem : 0.04;
  }

  /** Cached glyph record for one character (and which of its designs): advance, and the outline as flat arrays in em units (y pointing down). */
  glyph(char, variant = 0) {
    const key = variant ? `${char}#${variant}` : char;
    let record = this.glyphs.get(key);
    if (!record) {
      const designs = this.designs(char);
      const glyph = designs[variant] || designs[0];
      const box = glyph.getBoundingBox();
      const finite = (n) => (Number.isFinite(n) ? n / this.upm : 0);
      record = {
        char,
        ref: glyph,
        advance: (glyph.advanceWidth || 0) / this.upm,
        left: finite(box.x1), // where the ink starts and ends, in em from the pen position (it can stick out past the advance)
        right: finite(box.x2),
        ...compileOutline(glyph, this.upm),
      };
      this.glyphs.set(key, record);
    }
    return record;
  }

  /** Pair kerning between two glyph records, in em units (0 when the font has none). */
  kern(left, right) {
    try {
      const value = this.ot.getKerningValue(left.ref, right.ref) / this.upm;
      return Number.isFinite(value) ? Math.max(-0.15, Math.min(0.15, value)) : 0;
    } catch {
      return 0;
    }
  }
}

export const OP_MOVE = 0;
export const OP_LINE = 1;
export const OP_QUAD = 2;
export const OP_CUBIC = 3;
export const OP_CLOSE = 4;

/** Filled area and total outline length of a compiled glyph (curves sampled), in em units. */
function outlineStats(record) {
  const { ops, pts } = record;
  let area = 0;
  let length = 0;
  let i = 0;
  let contour = [];
  let cx = 0;
  let cy = 0;
  const flush = () => {
    if (contour.length > 2) {
      let signed = 0;
      for (let n = 0; n < contour.length; n++) {
        const [x1, y1] = contour[n];
        const [x2, y2] = contour[(n + 1) % contour.length];
        signed += x1 * y2 - x2 * y1;
        length += Math.hypot(x2 - x1, y2 - y1);
      }
      area += signed / 2;
    }
    contour = [];
  };
  for (const op of ops) {
    if (op === OP_MOVE) {
      flush();
      cx = pts[i++];
      cy = pts[i++];
      contour.push([cx, cy]);
    } else if (op === OP_LINE) {
      cx = pts[i++];
      cy = pts[i++];
      contour.push([cx, cy]);
    } else if (op === OP_QUAD) {
      const x1 = pts[i++];
      const y1 = pts[i++];
      const x = pts[i++];
      const y = pts[i++];
      for (let s = 1; s <= 4; s++) {
        const t = s / 4;
        contour.push([(1 - t) * (1 - t) * cx + 2 * (1 - t) * t * x1 + t * t * x, (1 - t) * (1 - t) * cy + 2 * (1 - t) * t * y1 + t * t * y]);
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
      for (let s = 1; s <= 6; s++) {
        const t = s / 6;
        const u = 1 - t;
        contour.push([u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x, u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y]);
      }
      cx = x;
      cy = y;
    }
  }
  flush();
  return { area: Math.abs(area), length };
}

function compileOutline(glyph, upm) {
  const ops = [];
  const pts = [];
  let cx = Number.NaN;
  let cy = Number.NaN;
  for (const c of glyph.path.commands) {
    if (c.type === "M") {
      ops.push(OP_MOVE);
      pts.push(c.x / upm, -c.y / upm);
      cx = c.x;
      cy = c.y;
    } else if (c.type === "L") {
      if (c.x === cx && c.y === cy) continue; // fonts made from drawings are full of zero-length lines
      ops.push(OP_LINE);
      pts.push(c.x / upm, -c.y / upm);
      cx = c.x;
      cy = c.y;
    } else if (c.type === "Q") {
      ops.push(OP_QUAD);
      pts.push(c.x1 / upm, -c.y1 / upm, c.x / upm, -c.y / upm);
      cx = c.x;
      cy = c.y;
    } else if (c.type === "C") {
      ops.push(OP_CUBIC);
      pts.push(c.x1 / upm, -c.y1 / upm, c.x2 / upm, -c.y2 / upm, c.x / upm, -c.y / upm);
      cx = c.x;
      cy = c.y;
    } else if (c.type === "Z") {
      ops.push(OP_CLOSE);
    }
  }
  return { ops: Uint8Array.from(ops), pts: Float32Array.from(pts) };
}
