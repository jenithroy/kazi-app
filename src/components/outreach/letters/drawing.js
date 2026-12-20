// The one door to the handwriting drawing code (src/lib/outreach/letters/handwriting). It pulls in the PDF library, so it is loaded
// the first time a person previews or downloads something, not with the Letters screen.
import { letterForRender } from "../../../lib/outreach/lettersApi";
import { envelopeFor } from "./lettersMeta";

let loading = null;

/** Resolves to the drawing module ({ HAND_STYLES, INKS, PAGE_SIZES, renderLetterPages, buildPrintPdf, ... }). A failed load can be tried again. */
export function loadHandwriting() {
  if (!loading) {
    loading = import("../../../lib/outreach/letters/handwriting").catch((cause) => {
      loading = null;
      throw new Error("The handwriting drawing code couldn't be loaded. Check your connection and try again.", { cause });
    });
  }
  return loading;
}

/** Hands a file to the browser as a download. */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // A big PDF can take the browser a moment to start saving.
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

/** The drawing options a letter uses when the person has not picked others: the settings. */
export const defaultDrawing = (settings, hw) => ({
  style: settings.hand_style || hw?.DEFAULT_HAND_STYLE,
  ink: settings.ink || "blue",
  page: settings.page_size || "a5",
});

/** One PDF for these letters, drawn at print quality. */
export async function makePrintPdf(letters, settings, { includeAddressPage = false, style, ink, page, dpi = 300 } = {}) {
  const hw = await loadHandwriting();
  const base = defaultDrawing(settings, hw);
  const items = letters.map((letter) => ({ letter: letterForRender(letter, settings), address: envelopeFor(letter) }));
  return hw.buildPrintPdf(items, { style: style ?? base.style, ink: ink ?? base.ink, page: page ?? base.page, dpi, includeAddressPage });
}

/** One letter as a PDF, drawn at print quality, saved straight away. */
export async function downloadLetterPdf(letter, settings, { includeAddressPage = false } = {}) {
  saveBlob(await makePrintPdf([letter], settings, { includeAddressPage }), `letter-${letter.slug}.pdf`);
}

// A pack of this many letters at 300 dpi is already a lot of memory for one tab, so a bigger one is made as several files.
export const PACK_SIZE = 25;

const today = () => new Date().toLocaleDateString("en-CA");

/**
 * Makes the print pack for these letters and saves it. More than PACK_SIZE letters become several files, one after the other.
 * `onProgress(done, total)` is told before each file. Resolves to how many files were saved.
 */
export async function downloadPrintPack(letters, settings, { includeAddressPage = false, onProgress } = {}) {
  const parts = [];
  for (let i = 0; i < letters.length; i += PACK_SIZE) parts.push(letters.slice(i, i + PACK_SIZE));
  for (let i = 0; i < parts.length; i += 1) {
    onProgress?.(i + 1, parts.length);
    const blob = await makePrintPdf(parts[i], settings, { includeAddressPage });
    const suffix = parts.length > 1 ? `-part-${i + 1}-of-${parts.length}` : "";
    saveBlob(blob, `kazi-letters-${today()}${suffix}.pdf`);
  }
  return parts.length;
}
