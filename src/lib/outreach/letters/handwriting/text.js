// Getting arbitrary text into something one handwriting font can draw: no empty boxes, ever.
// A character the font has is kept. One it lacks is swapped for the closest plain equivalent
// (curly quotes -> straight, ligatures -> letter pairs, accents stripped), emoji are dropped,
// and anything else becomes a single "?".

const PLAIN_MAP = {
  "\u2018": "'", "\u2019": "'", "\u201A": "'", "\u201B": "'", "\u2032": "'", "\u02BC": "'", "`": "'", "\u00B4": "'",
  "\u201C": '"', "\u201D": '"', "\u201E": '"', "\u201F": '"', "\u2033": '"', "\u00AB": '"', "\u00BB": '"',
  "\u2026": "...",
  "\u2013": "-", "\u2014": "-", "\u2012": "-", "\u2015": "-", "\u2212": "-", "\u2010": "-", "\u2011": "-",
  "\u2022": "-", "\u00B7": "-", "\u25CF": "-", "\u25AA": "-", "\u2023": "-",
  "\u20AC": "EUR", "\u2122": "TM", "\u00A9": "(c)", "\u00AE": "(R)", "\u00B0": " deg", "\u00D7": "x", "\u00F7": "/",
  "\u00B1": "+/-", "\u00BD": "1/2", "\u00BC": "1/4", "\u00BE": "3/4", "\u2190": "<-", "\u2192": "->",
  "\u00DF": "ss", "\u00E6": "ae", "\u00C6": "AE", "\u0153": "oe", "\u0152": "OE",
  "\u00F8": "o", "\u00D8": "O", "\u00F0": "d", "\u00D0": "D", "\u00FE": "th", "\u00DE": "Th",
  "\u0142": "l", "\u0141": "L", "\u0111": "d", "\u0110": "D", "\u0131": "i", "\u0130": "I",
};

const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Presentation}\u{1F1E6}-\u{1F1FF}\u20E3\uFE0F\u200D]/u;
const COMBINING = /[\u0300-\u036F]/g;
const MARK = /^\p{M}$/u;
// Zero-width space, non-joiner and joiner. Pasted web text uses them between words, so they stand for a space (taking them out would
// run the two words together); the spaces they leave behind are collapsed below.
const ZERO_WIDTH_BREAK = /[\u200B-\u200D]/g;
// A combining mark that follows a space, a line break or the start of the text has no letter to sit on.
const ORPHAN_MARKS = /(^|\s)\p{M}+/gu;
const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\uFE00-\uFE0E]/g;
const SPACES = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\t\v\f]/g;
const CONTROLS = /[\u0000-\u0008\u000E-\u001F\u007F-\u009F]/g;

/**
 * Cleans text for one font. hasGlyph(char) says whether that font can draw a single character.
 * Line breaks are kept as "\n"; every other run of spaces is collapsed later by the layout.
 */
export function cleanText(input, hasGlyph) {
  let text = String(input ?? "");
  text = text.replace(/\r\n?|\u2028|\u2029|\u0085/g, "\n");
  try {
    text = text.normalize("NFC");
  } catch {
    /* very old engines: keep the text as it is */
  }
  text = text.replace(ZERO_WIDTH_BREAK, " ").replace(INVISIBLE, "").replace(SPACES, " ").replace(CONTROLS, "");
  text = text.replace(ORPHAN_MARKS, "$1");

  let out = "";
  let lastWasSubstitute = false;
  for (const char of text) {
    if (char === "\n" || char === " ") {
      out += char;
      lastWasSubstitute = false;
      continue;
    }
    if (hasGlyph(char)) {
      out += char;
      lastWasSubstitute = false;
      continue;
    }
    // A mark whose letter was left out or that the font can't draw would be a "?" of its own, so it is dropped.
    if (MARK.test(char)) continue;
    const swap = swapFor(char, hasGlyph);
    if (swap !== null) {
      out += swap;
      lastWasSubstitute = false;
      continue;
    }
    if (EMOJI.test(char)) continue;
    // Anything else (other scripts, symbols): one "?" per run so a name in another script is not a wall of them.
    if (!lastWasSubstitute && hasGlyph("?")) out += "?";
    lastWasSubstitute = true;
  }
  // Dropping an emoji can leave two spaces, or a space before a line break.
  return out.replace(/ {2,}/g, " ").replace(/ +\n/g, "\n").replace(/\n +/g, "\n");
}

function swapFor(char, hasGlyph) {
  const mapped = PLAIN_MAP[char];
  if (mapped !== undefined && drawable(mapped, hasGlyph)) return mapped;
  // "é" -> "e": take the accent off.
  let stripped = "";
  try {
    stripped = char.normalize("NFD").replace(COMBINING, "");
  } catch {
    stripped = "";
  }
  if (stripped && stripped !== char && drawable(stripped, hasGlyph)) return stripped;
  if (stripped && stripped !== char) {
    const viaMap = PLAIN_MAP[stripped];
    if (viaMap !== undefined && drawable(viaMap, hasGlyph)) return viaMap;
  }
  // A mapping whose own letters are missing (rare) falls through to "?".
  return null;
}

function drawable(text, hasGlyph) {
  for (const c of text) if (c !== " " && !hasGlyph(c)) return false;
  return true;
}
