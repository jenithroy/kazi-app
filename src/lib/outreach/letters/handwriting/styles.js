// The look of the letters: the handwriting presets, the inks and the paper sizes, with the tuning numbers
// that keep each font at a believable size and spacing on the page.

export const FONT_BASE_URL = "/fonts/handwriting";

/** Fills in a style's tuning numbers. folder/file point at public/fonts/handwriting/<folder>/<file>. */
export function makeStyle(spec) {
  return {
    sizeScale: 1, // optical size of the letters relative to the other fonts (1 = same x-height)
    lineFactor: 1, // line spacing relative to the standard
    wordGap: 1, // width of the space between words
    tracking: 0, // extra space after every letter, in em
    slant: 0, // extra lean, as a shear (0.1 is about 6 degrees)
    pen: 1, // thickness of the pen's line relative to a standard ballpoint (thin fonts are thickened up to it)
    bleed: 0.05, // soft halo of "ink spreading into the paper", in mm
    warp: 1, // how much each copy of a letter is bent out of shape
    glyphJitter: 1, // letter-to-letter irregularity (tilt, lift, size, spacing)
    wordJitter: 1, // word-to-word irregularity
    lineJitter: 1, // how much each line's slope varies
    arrowWidth: 0.2, // pen line of the little arrow by the QR code, in mm
    alternates: [], // glyph-name suffixes of the font's alternate letter designs, e.g. [".ss01", ".ss02"]
    ...spec,
    url: `${FONT_BASE_URL}/${spec.folder}/${spec.file}`,
  };
}

/**
 * The presets. `sample` is a one-line preview for pickers; the same words everywhere so the hands can be compared.
 * Fonts live in public/fonts/handwriting/<folder>/ (see the README there for sources and licences).
 */
const SAMPLE = "Thanks so much for your time, Sam";
export const FONT_STYLES = [
  makeStyle({
    key: "caveat",
    label: "Quick ballpoint",
    sample: SAMPLE,
    folder: "caveat",
    file: "Caveat-Regular.ttf",
    alternates: [".ss01", ".ss02"], // Caveat draws every letter three ways
    slant: 0.04,
  }),
  makeStyle({
    key: "kalam",
    label: "Neat print",
    sample: SAMPLE,
    folder: "kalam",
    file: "Kalam-Regular.ttf",
    wordGap: 0.95,
    slant: 0.04,
    warp: 1.1, // the most regular of the four, so its letters are bent a little more
  }),
  makeStyle({
    key: "zeyada",
    label: "Casual cursive",
    sample: SAMPLE,
    folder: "zeyada",
    file: "Zeyada.ttf",
    glyphJitter: 0.85, // letters nearly join, so keep each one closer to the line
  }),
  makeStyle({
    key: "nothing-you-could-do",
    label: "Relaxed slant",
    sample: SAMPLE,
    folder: "nothingyoucoulddo",
    file: "NothingYouCouldDo.ttf",
    tracking: -0.03,
    glyphJitter: 0.85,
  }),
];

export const DEFAULT_STYLE_KEY = "caveat";

export function resolveStyle(key) {
  return FONT_STYLES.find((s) => s.key === key) || FONT_STYLES.find((s) => s.key === DEFAULT_STYLE_KEY) || FONT_STYLES[0];
}

export const INKS = [
  { key: "blue", label: "Blue ballpoint" },
  { key: "black", label: "Black ink" },
];

/** RGB of each ink as it lands on white paper at full pressure. */
export const INK_RGB = {
  blue: [29, 63, 158],
  black: [26, 26, 26],
};

export const PAGE_SIZES = [
  { key: "a5", label: "A5 (148 × 210 mm)", mm: [148, 210] },
  { key: "a4", label: "A4 (210 × 297 mm)", mm: [210, 297] },
];

/** Margins, writing size and line spacing for a page. The A5 margins are 16 / 14 / 20 / 18 mm; bigger sheets scale them up. */
export function pageGeometry(key) {
  const size = PAGE_SIZES.find((p) => p.key === key) || PAGE_SIZES[0];
  const [w, h] = size.mm;
  const f = w / 148;
  const ml = 16 * f;
  const mr = 14 * f;
  return {
    key: size.key,
    w,
    h,
    ml,
    mr,
    mt: 20 * f,
    mb: 18 * f,
    textW: w - ml - mr,
    xh: 2.5 * (1 + (f - 1) * 0.5), // x-height of the writing, mm
    lineFactor: 2.95, // baseline to baseline, in x-heights
  };
}
