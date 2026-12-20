// Handwritten-letter renderer: draws a letter in a handwriting style, with a QR code, in the staff member's
// browser (a Cloudflare Worker on the free plan has far too little CPU time to do this).
//
//   const canvas = await renderLetterCanvas({ body, seed, qrUrl }, { style: "caveat", ink: "blue", page: "a5", dpi: 110 });
//   const pdf = await buildPrintPdf([{ letter, address }], { includeAddressPage: true });
//
// The heavy parts (font parser, QR encoder, layout, jsPDF) are loaded on first use, so importing this file
// only costs the few constants below.

import { DEFAULT_STYLE_KEY, FONT_STYLES, INKS as INK_LIST, PAGE_SIZES as PAGE_SIZE_LIST } from "./styles.js";

/** Handwriting presets for a picker: [{ key, label, sample }]. */
export const HAND_STYLES = FONT_STYLES.map(({ key, label, sample }) => ({ key, label, sample }));

export const DEFAULT_HAND_STYLE = DEFAULT_STYLE_KEY;

/** Pen colours: [{ key: 'blue' | 'black', label }]. */
export const INKS = INK_LIST.map(({ key, label }) => ({ key, label }));

/** Paper sizes: [{ key: 'a5' | 'a4', label, mm: [width, height] }]. */
export const PAGE_SIZES = PAGE_SIZE_LIST.map(({ key, label, mm }) => ({ key, label, mm: [...mm] }));

/**
 * letter: { body, seed, qrUrl, slug?, dateText?, qrCaption? }
 *   body is plain text (already containing the greeting and sign-off), "\n" line breaks, a blank line between paragraphs.
 *   dateText defaults to today ("20 December 2026"), qrCaption to "Scan to take a look".
 * options: { style?, ink?, page?, dpi? }  dpi defaults to 300 (use about 110 for an on-screen preview).
 * Resolves to one canvas per page: normally one, a second only when a long letter will not fit.
 */
export async function renderLetterPages(letter, options) {
  const { renderPages } = await import("./render.js");
  return renderPages(letter, options);
}

/** The first page as a canvas. */
export async function renderLetterCanvas(letter, options) {
  const { renderCanvas } = await import("./render.js");
  return renderCanvas(letter, options);
}

/** The first page as a PNG Blob. */
export async function renderLetterPng(letter, options) {
  const { renderCanvas, canvasToPng } = await import("./render.js");
  return canvasToPng(await renderCanvas(letter, options));
}

/**
 * items: [{ letter, address?: { name?, line1, line2?, city, postalCode, country? } }]
 * options: as above plus { includeAddressPage?: boolean } (a plain printed A5 page with the address after each letter).
 * Resolves to one PDF Blob with a page per letter page (and per address page).
 */
export async function buildPrintPdf(items, options) {
  const { makePrintPdf } = await import("./pdf.js");
  return makePrintPdf(items, options);
}
