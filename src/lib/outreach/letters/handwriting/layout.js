// Turning a letter's text into positioned, individually varied glyphs. Everything here is in millimetres on
// the page, so the layout is identical whatever dpi the page is later drawn at.
//
// What makes the result read as one person's quick hand rather than a font:
//  - each line has its own slight slope, a slowly wandering baseline and a drifting left margin;
//  - each word has its own small tilt, lift and size, and each letter a little more of the same;
//  - word gaps, letter advances and line spacing are all irregular;
//  - the right edge is ragged (lines are not filled to the margin);
//  - the pen "pressure" (ink strength and line weight) drifts along the line.

import { noise1, rnd, srnd } from "./prng.js";

const DEG = Math.PI / 180;
const SHRINK_STEPS = [1, 0.975, 0.95, 0.925, 0.9, 0.875, 0.85];
const PARAGRAPH_GAP = 0.75; // extra gap before a paragraph, in line pitches
const QR_GAP_MM = 6; // clear space between the last line of text and the QR block
const ARROW_ROOM_MM = 9; // between the caption and the QR, for the little arrow
const DATE_KEY = 900000; // keys for the random numbers of the date and caption, away from the body's 0..n
const CAPTION_KEY = 950000;

/** Splits cleaned text into hard lines of words. A blank line marks "paragraph gap before the next line". */
export function tokenise(text) {
  const lines = [];
  let gi = 0;
  let blank = false;
  for (const raw of text.split("\n")) {
    const words = [];
    const pattern = /\S+/g;
    let match;
    while ((match = pattern.exec(raw))) words.push({ text: match[0], gi0: gi + match.index });
    gi += raw.length + 1;
    if (!words.length) {
      blank = true;
      continue;
    }
    lines.push({ words, para: blank && lines.length > 0 });
    blank = false;
  }
  return lines;
}

/**
 * Plans the whole letter: picks the type size (shrinking a little if that saves a second page), wraps and
 * paginates the text and produces every glyph placement, plus where the QR goes.
 * Returns { pages: [{ placements, qr, arrow }], shrink, size }.
 */
export function planLetter({ font, style, geom, base, tokens, dateText, caption, qr }) {
  const qrMm = qr ? qr.mm : 0;
  const qrTop = geom.h - geom.mb - qrMm;
  const ctx = { font, style, geom, base, tokens, qrTop, qrMm, hasDate: Boolean(dateText), variants: chooseVariants(font, tokens, base) };

  let chosen = null;
  for (const shrink of SHRINK_STEPS) {
    const attempt = flow(ctx, shrink);
    if (attempt.pages.length === 1 && attempt.lastBaseline <= attempt.limitWithQr) {
      chosen = attempt;
      break;
    }
  }
  if (!chosen) {
    chosen = flow(ctx, 1); // it will not fit on one page even smaller: keep the full size and spill over
    makeRoomForQr(ctx, chosen);
  }

  const pages = chosen.pages.map((page, index) => {
    const placements = [];
    for (const line of page.lines) placeLine(ctx, chosen, line, placements);
    const out = { placements, qr: null, arrow: null };
    if (index === 0 && ctx.hasDate) placeDate(ctx, chosen, dateText, placements);
    if (qr && index === chosen.pages.length - 1) {
      out.qr = { x: geom.w - geom.mr - qrMm, y: qrTop, mm: qrMm };
      if (caption) out.arrow = placeCaption(ctx, chosen, caption, out.qr, placements);
    }
    return out;
  });
  return { pages, shrink: chosen.shrink, size: chosen.size };
}

// ---------------------------------------------------------------------------------------------------------------

/** One full flow of the text at one shrink factor: wrapped lines assigned to pages, the QR not yet considered. */
function flow(ctx, shrink) {
  const { font, style, geom, base } = ctx;
  const xh = geom.xh * shrink; // wanted x-height of the writing, mm
  const size = (xh * style.sizeScale) / font.xHeight; // the em, mm
  const pitch = xh * geom.lineFactor * style.lineFactor; // baseline to baseline, mm
  const spaceW = 0.8 * xh * style.wordGap; // a word gap is about as wide as a small letter is tall
  const metrics = { shrink, xh, size, pitch, spaceW };

  const lines = wrap(ctx, metrics);
  markBlocks(lines);

  const firstBaselineTop = geom.mt + 0.72 * size;
  const bodyStart0 = ctx.hasDate ? firstBaselineTop + pitch * 1.75 : firstBaselineTop;
  const limitFull = geom.h - geom.mb - 0.3 * size;
  const limitWithQr = ctx.qrTop - (ctx.qrMm ? QR_GAP_MM : 0) - 0.3 * size;
  const layout = { ...metrics, pages: [], limitWithQr, firstBaselineTop, lastBaseline: 0 };

  const step = (line) => pitch * (1 + 0.035 * srnd(base, 700, line.no)) + (line.para ? pitch * PARAGRAPH_GAP : 0);
  let page = null;
  let y = 0;
  const startPage = () => {
    page = { lines: [] };
    layout.pages.push(page);
  };
  const put = (line) => {
    line.y = page.lines.length ? y + step(line) : layout.pages.length === 1 ? bodyStart0 : firstBaselineTop;
    if (!page.lines.length) line.para = false; // no paragraph gap at the top of a page
    page.lines.push(line);
    y = line.y;
  };

  startPage();
  for (const line of lines) {
    if (page.lines.length && y + step(line) > limitFull) {
      // A page break is needed before this line. Do not leave a lone first line of a paragraph at the bottom,
      // a lone last line at the top, or a short sign-off split in two: move the break back a little.
      const first = page.lines[0].idx;
      let cut = line.idx;
      const inBlock = line.idx - line.blockStart;
      if (inBlock > 0) {
        if (inBlock === 1) cut = line.blockStart;
        else if (line.blockEnd - line.idx === 0 && inBlock >= 3) cut = line.idx - 1;
        else if (line.blockEnd === lines.length - 1 && line.blockEnd - line.blockStart < 4) cut = line.blockStart;
      }
      if (cut <= first) cut = line.idx;
      const moved = page.lines.splice(cut - first);
      startPage();
      for (const m of moved) put(m);
    }
    put(line);
  }
  const lastLine = page.lines.at(-1);
  layout.lastBaseline = lastLine ? lastLine.y : 0;
  return layout;
}

/** Numbers the lines and tells each which block (run of lines between blank lines) it belongs to. */
function markBlocks(lines) {
  let start = 0;
  lines.forEach((line, i) => {
    line.idx = i;
    if (line.para || i === 0) start = i;
    line.blockStart = start;
  });
  let end = lines.length - 1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (i === lines.length - 1 || lines[i + 1].para) end = i;
    lines[i].blockEnd = end;
  }
}

/** The text fits on its pages but the last page has no room for the QR: move a few of its last lines onto a new page. */
function makeRoomForQr(ctx, chosen) {
  if (!ctx.qrMm) return;
  const last = chosen.pages[chosen.pages.length - 1];
  if (!last.lines.length || last.lines.at(-1).y <= chosen.limitWithQr) return;
  const first = last.lines[0].idx;
  const tail = last.lines.at(-1);
  // keep a short closing block (the sign-off) together, otherwise take the last three lines
  let cut = tail.blockEnd - tail.blockStart < 4 ? tail.blockStart : tail.idx - 2;
  if (cut <= first) cut = Math.max(first, tail.idx - 2);
  const moved = last.lines.splice(Math.max(cut - first, 0));
  let y = chosen.firstBaselineTop;
  moved.forEach((line, i) => {
    if (i > 0) y += chosen.pitch * (1 + 0.035 * srnd(ctx.base, 700, line.no)) + (line.para ? chosen.pitch * PARAGRAPH_GAP : 0);
    line.y = y;
  });
  chosen.pages.push({ lines: moved });
  chosen.pages = chosen.pages.filter((p) => p.lines.length);
}

// ---------------------------------------------------------------------------------------------------------------
// Wrapping

/**
 * Which of a letter's designs to draw for each character of the body, keyed by character index. A letter
 * is never drawn with the same design twice running, so "ll" or two "e"s in a word look written separately.
 */
function chooseVariants(font, tokens, base) {
  const chosen = new Map();
  const last = new Map();
  for (const token of tokens) {
    for (const word of token.words) {
      let units = 0;
      for (const char of word.text) {
        const count = font.variantCount(char);
        if (count > 1) {
          const prev = last.has(char) ? last.get(char) : -1;
          let v = Math.floor(rnd(base, word.gi0 + units, 13) * (prev >= 0 ? count - 1 : count));
          if (prev >= 0 && v >= prev) v++;
          chosen.set(word.gi0 + units, v);
          last.set(char, v);
        }
        units += char.length;
      }
    }
  }
  return chosen;
}

function variantFor(ctx, char, gi) {
  if (ctx.variants.has(gi)) return ctx.variants.get(gi);
  const count = ctx.font.variantCount(char); // the date and caption: plain random
  return count > 1 ? Math.floor(rnd(ctx.base, gi, 13) * count) : 0;
}

/** One word as glyphs with their (jittered, kerned) advances. words are { text, gi0 }; gi0 keys the random numbers. */
function shapeWord(ctx, metrics, word) {
  const { font, style, base } = ctx;
  const chars = Array.from(word.text);
  const glyphs = [];
  let width = 0;
  let units = 0;
  for (let i = 0; i < chars.length; i++) {
    const gi = word.gi0 + units;
    const rec = font.glyph(chars[i], variantFor(ctx, chars[i], gi));
    units += chars[i].length;
    let adv = (rec.advance + style.tracking) * metrics.size * (1 + 0.02 * srnd(base, gi, 1) * style.glyphJitter);
    if (i + 1 < chars.length) adv += font.kern(font.glyph(chars[i]), font.glyph(chars[i + 1])) * metrics.size;
    glyphs.push({ rec, adv, gi });
    width += adv;
  }
  // Ink that sticks out past the first and last letter (a swashy capital W, an f) must not run into the next word.
  const first = glyphs[0];
  const last = glyphs[glyphs.length - 1];
  const head = first ? Math.max(0, -first.rec.left) * metrics.size : 0;
  const tail = last ? Math.max(0, last.rec.right - last.rec.advance) * metrics.size : 0;
  return { glyphs, width, gi0: word.gi0, head, tail };
}

/** Splits a word that is wider than a whole line into pieces that each fit (never hyphenated). */
function breakWord(word, limit) {
  const pieces = [];
  let glyphs = [];
  let width = 0;
  const piece = (list, w) => ({ glyphs: list, width: w, gi0: list[0].gi, head: 0, tail: 0 });
  for (const g of word.glyphs) {
    if (glyphs.length && width + g.adv > limit) {
      pieces.push(piece(glyphs, width));
      glyphs = [];
      width = 0;
    }
    glyphs.push(g);
    width += g.adv;
  }
  if (glyphs.length) pieces.push(piece(glyphs, width));
  return pieces;
}

function lineBox(ctx, no) {
  const { geom, base } = ctx;
  const drift = 0.8 * noise1(base, 40, no / 3.5) + 0.3 * srnd(base, 41, no); // the left margin wanders about a millimetre
  const x0 = geom.ml + drift;
  const slack = geom.textW * 0.045 * rnd(base, 42, no); // some lines stop a little short
  const right = geom.ml + geom.textW - slack;
  return { x0, avail: Math.max(right - x0, geom.textW * 0.5) };
}

function wrap(ctx, metrics) {
  const { base, tokens } = ctx;
  const lines = [];
  let no = 0;
  let line = null;
  let box = null;
  const open = (para) => {
    line = { no: no++, para, words: [], width: 0, x0: 0, y: 0 };
    box = lineBox(ctx, line.no);
    line.x0 = box.x0;
    lines.push(line);
  };
  for (const token of tokens) {
    open(token.para);
    for (const raw of token.words) {
      const shaped = shapeWord(ctx, metrics, raw);
      const gapFor = () => metrics.spaceW * (0.86 + 0.36 * rnd(base, Math.max(raw.gi0 - 1, 0), 2)) + (line.words.length ? line.words.at(-1).tail + shaped.head : 0);
      if (line.words.length && line.width + gapFor() + shaped.width > box.avail) open(false);
      const pieces = shaped.width > box.avail ? breakWord(shaped, box.avail) : [shaped];
      pieces.forEach((piece, i) => {
        if (i > 0) open(false);
        piece.gapBefore = line.words.length ? gapFor() : 0;
        line.words.push(piece);
        line.width += piece.gapBefore + piece.width;
      });
    }
  }
  return lines;
}

// ---------------------------------------------------------------------------------------------------------------
// Placement: one record per glyph, ready to be drawn

/** The slowly changing "hand" at position x along line number `no`: baseline wander, size, slant, pressure. */
function hand(ctx, metrics, no, x) {
  const { base, style } = ctx;
  return {
    lift: metrics.xh * (0.16 * noise1(base, 20 + (no % 7), x / 19 + no * 1.7) + 0.07 * noise1(base, 28, x / 6.5 + no * 3.1)),
    size: 1 + 0.025 * noise1(base, 22, x / 40 + no * 0.9),
    slant: style.slant + 0.03 * noise1(base, 23, x / 55 + no * 0.5),
    pressure: 0.925 + 0.075 * noise1(base, 24, (x / 18 + no * 0.37) * 0.6),
  };
}

/** One glyph instance: the line's own slant and wander plus this word's and this letter's small differences. */
function glyphAt(ctx, metrics, g, x, y, rot, size, h) {
  const { base, style } = ctx;
  const j = style.glyphJitter;
  return {
    rec: g.rec,
    key: g.gi,
    x,
    y: y + h.lift + srnd(base, g.gi, 4) * 0.045 * metrics.xh * j,
    size: metrics.size * size * h.size * (1 + 0.03 * srnd(base, g.gi, 5) * j),
    rot: rot + srnd(base, g.gi, 3) * 0.7 * DEG * j,
    sx: 1 + 0.045 * srnd(base, g.gi, 6) * j,
    sy: 1 + 0.025 * srnd(base, g.gi, 7) * j,
    slant: h.slant + 0.025 * srnd(base, g.gi, 8) * j,
    pressure: Math.min(1, Math.max(0.82, h.pressure + 0.03 * srnd(base, g.gi, 9))),
  };
}

function placeLine(ctx, metrics, line, out) {
  const { base, style } = ctx;
  const slope = srnd(base, 50, line.no) * 0.4 * DEG * style.lineJitter;
  const tilt = Math.tan(slope);
  let x = line.x0;
  for (const word of line.words) {
    x += word.gapBefore;
    const wj = style.wordJitter;
    const wordRot = slope + srnd(base, word.gi0, 10) * 0.5 * DEG * wj;
    const wordLift = srnd(base, word.gi0, 11) * 0.07 * metrics.xh * wj;
    const wordSize = 1 + 0.018 * srnd(base, word.gi0, 12) * wj;
    for (const g of word.glyphs) {
      const h = hand(ctx, metrics, line.no, x);
      out.push(glyphAt(ctx, metrics, g, x, line.y + (x - line.x0) * tilt + wordLift, wordRot, wordSize, h));
      x += g.adv;
    }
  }
}

/** One short run (the date, one row of the caption) laid out on a single line, left- or right-aligned at anchorX. */
function placeRun(ctx, metrics, words, anchorX, baseline, align, runNo) {
  const { base, style } = ctx;
  const shaped = words.map((w) => shapeWord(ctx, metrics, w));
  const gaps = shaped.map((w, i) => (i ? metrics.spaceW * (0.9 + 0.2 * rnd(base, w.gi0, 2)) + shaped[i - 1].tail + w.head : 0));
  const total = shaped.reduce((sum, w, i) => sum + w.width + gaps[i], 0);
  const x0 = align === "right" ? anchorX - total : anchorX;
  const slope = srnd(base, 51, runNo) * 0.5 * DEG * style.lineJitter;
  const tilt = Math.tan(slope);
  const out = [];
  let x = x0;
  shaped.forEach((word, i) => {
    x += gaps[i];
    const wordRot = slope + srnd(base, word.gi0, 10) * 0.5 * DEG * style.wordJitter;
    for (const g of word.glyphs) {
      const h = hand(ctx, metrics, runNo, x);
      out.push(glyphAt(ctx, metrics, g, x, baseline + (x - x0) * tilt, wordRot, 1, h));
      x += g.adv;
    }
  });
  return out;
}

const RUN_SCALE = 0.95; // the date and caption are a touch smaller than the body

function runMetrics(metrics) {
  return { ...metrics, size: metrics.size * RUN_SCALE, xh: metrics.xh * RUN_SCALE, spaceW: metrics.spaceW * RUN_SCALE };
}

function runWords(text, firstKey) {
  return text
    .split(/ +/)
    .filter(Boolean)
    .map((w, i) => ({ text: w, gi0: firstKey + i * 40 }));
}

function placeDate(ctx, metrics, dateText, out) {
  const { geom } = ctx;
  const rm = runMetrics(metrics);
  out.push(...placeRun(ctx, rm, runWords(dateText, DATE_KEY), geom.w - geom.mr, geom.mt + 0.72 * rm.size, "right", DATE_KEY));
}

/** Draws the caption to the left of the QR, centred on it, in at most three rows; returns the arrow's end points. */
function placeCaption(ctx, metrics, caption, qr, out) {
  const { geom } = ctx;
  const rm = runMetrics(metrics);
  const right = qr.x - ARROW_ROOM_MM;
  const maxWidth = Math.max(right - geom.ml, 30);
  const words = runWords(caption, CAPTION_KEY);
  const rows = [[]];
  let width = 0;
  for (const word of words) {
    const w = shapeWord(ctx, rm, word).width;
    const row = rows[rows.length - 1];
    if (row.length && width + rm.spaceW + w > maxWidth) {
      rows.push([]);
      width = 0;
    }
    rows[rows.length - 1].push(word);
    width += (rows[rows.length - 1].length > 1 ? rm.spaceW : 0) + w;
  }
  const shown = rows.slice(0, 3);
  const pitch = metrics.pitch * 0.9;
  const centre = qr.y + qr.mm / 2;
  const firstBaseline = centre + 0.35 * rm.xh - ((shown.length - 1) * pitch) / 2;
  shown.forEach((row, i) => out.push(...placeRun(ctx, rm, row, right, firstBaseline + i * pitch, "right", CAPTION_KEY + i)));
  const arrowY = firstBaseline + ((shown.length - 1) * pitch) / 2 - 0.45 * rm.xh;
  return { fromX: right + 1.6, fromY: arrowY, toX: qr.x - 1.4, toY: centre };
}
