// Print PDF: every letter page as a full-page image, optionally followed by a plain printed address page.
// jsPDF is a dynamic import so it stays out of the main bundle.

import { canvasToPng, renderPages } from "./render.js";
import { pageGeometry } from "./styles.js";

const ADDRESS_PAGE_MM = [148, 210]; // A5 portrait
const UK_NAMES = /^(uk|u\.k\.|gb|great britain|united kingdom|england|scotland|wales|northern ireland)$/i;
// Characters the PDF's built-in Helvetica (Windows ANSI) can show beyond Latin-1.
const WIN_ANSI_EXTRA = "\u2018\u2019\u201A\u201C\u201D\u201E\u2013\u2014\u2026\u2022\u20AC\u2122\u2020\u2021\u2030\u2039\u203A";

/** Keeps only what Helvetica in a PDF can print; accents are stripped where the letter is not available. */
function toWinAnsi(text) {
  let out = "";
  for (const char of String(text ?? "").replace(/[\r\n\t]+/g, " ")) {
    const code = char.codePointAt(0);
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WIN_ANSI_EXTRA.includes(char)) {
      out += char;
      continue;
    }
    let plain = "";
    try {
      plain = char.normalize("NFD").replace(/[\u0300-\u036F]/g, "");
    } catch {
      plain = "";
    }
    out += /^[\x20-\x7e]+$/.test(plain) ? plain : "?";
  }
  return out.replace(/ {2,}/g, " ").trim();
}

/** The address as the lines to print: post town and postcode in capitals, the way Royal Mail machines like them. */
export function addressLines(address) {
  if (!address) return [];
  const lines = [address.name, address.line1, address.line2, address.city && String(address.city).toUpperCase(), address.postalCode && String(address.postalCode).toUpperCase()];
  const country = String(address.country ?? "").trim();
  if (country && !UK_NAMES.test(country)) lines.push(country.toUpperCase());
  return lines.map(toWinAnsi).filter(Boolean);
}

function drawAddressPage(doc, address) {
  const lines = addressLines(address);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(150, 150, 150);
  doc.text("Envelope", 16, 16);
  doc.setTextColor(0, 0, 0);
  if (!lines.length) {
    doc.setFontSize(12);
    doc.setTextColor(150, 150, 150);
    doc.text("No postal address was given for this letter.", 16, 80);
    return;
  }
  doc.setFontSize(17);
  let y = 84;
  for (const line of lines) {
    doc.text(line, 34, y);
    y += 8.2;
  }
}

/**
 * items: [{ letter, address? }]. options: { style, ink, page, dpi (default 300), includeAddressPage }.
 * One letter is drawn at a time and its canvas freed straight away, so a long batch does not hold every page in memory.
 */
export async function makePrintPdf(items, options = {}) {
  if (!Array.isArray(items) || !items.length) throw new Error("buildPrintPdf needs at least one letter.");
  const opts = options || {};
  const { jsPDF } = await import("jspdf");
  const { w: pageW, h: pageH } = pageGeometry(opts.page);
  const renderOptions = { ...opts, dpi: opts.dpi ?? 300 };

  let doc = null;
  const startPage = (w, h) => {
    if (!doc) doc = new jsPDF({ unit: "mm", format: [w, h], orientation: "portrait", compress: true });
    else doc.addPage([w, h], "portrait");
  };

  for (const item of items) {
    if (!item || !item.letter) throw new TypeError("Every item for buildPrintPdf needs a letter.");
    const canvases = await renderPages(item.letter, renderOptions);
    for (const canvas of canvases) {
      const bytes = new Uint8Array(await (await canvasToPng(canvas)).arrayBuffer());
      canvas.width = 0; // give the pixels back before the next page is drawn
      canvas.height = 0;
      startPage(pageW, pageH);
      doc.addImage(bytes, "PNG", 0, 0, pageW, pageH, undefined, "FAST");
    }
    if (opts.includeAddressPage) {
      startPage(ADDRESS_PAGE_MM[0], ADDRESS_PAGE_MM[1]);
      drawAddressPage(doc, item.address);
    }
  }

  const slug = items.length === 1 ? items[0].letter.slug : "";
  doc.setProperties({ title: slug ? `Letter ${slug}` : `Letters (${items.length})` });
  return doc.output("blob");
}
