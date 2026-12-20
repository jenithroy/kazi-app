// The renderer: letter in, canvases out. Loaded on demand by index.js so the font parser, QR encoder and
// layout code stay out of the main bundle until a letter is first drawn.

import { loadHandFont } from "./fonts.js";
import { drawArrow, drawPlacements } from "./ink.js";
import { planLetter, tokenise } from "./layout.js";
import { letterSeed } from "./prng.js";
import { buildQr, drawQr } from "./qr.js";
import { INK_RGB, pageGeometry, resolveStyle } from "./styles.js";
import { cleanText } from "./text.js";

export const DEFAULT_CAPTION = "Scan to take a look";
const MAX_CAPTION_CHARS = 120;
const MAX_PAGES = 8; // a 300 dpi A5 page is a 17 MB bitmap: refuse rather than freeze the tab on a runaway text
const CANVAS_REFUSED = "Your browser can't draw a page this big. Try a smaller paper size or a lower resolution.";

/** Today's date as "20 December 2026". */
export function defaultDateText(now = new Date()) {
  try {
    return now.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  } catch {
    return "";
  }
}

function normaliseOptions(options, styleOverride) {
  const o = options || {};
  const dpi = Number(o.dpi);
  return {
    style: styleOverride || resolveStyle(o.style),
    ink: Object.prototype.hasOwnProperty.call(INK_RGB, o.ink) ? INK_RGB[o.ink] : INK_RGB.blue,
    geom: pageGeometry(o.page),
    dpi: Number.isFinite(dpi) && dpi > 0 ? Math.min(Math.max(dpi, 50), 600) : 300,
  };
}

/** Turns one line of free text (date, caption) into something drawable in one row. */
function oneLine(text, font, max) {
  return cleanText(text, (c) => font.has(c)).replace(/\n+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, max);
}

/**
 * letter: { body, seed, qrUrl, dateText?, qrCaption? }  options: { style, ink, page, dpi }
 * Resolves to one canvas per page (just the first when firstOnly is set, so a long letter's other pages are
 * not drawn for nothing). styleOverride is for tests that try fonts outside the presets.
 */
export async function renderPages(letter, options = {}, styleOverride = null, firstOnly = false) {
  if (!letter || typeof letter !== "object") throw new TypeError("A letter object is needed to draw a letter.");
  const opts = normaliseOptions(options, styleOverride);
  const font = await loadHandFont(opts.style);
  const has = (c) => font.has(c);

  const body = cleanText(letter.body, has);
  const dateText = letter.dateText === undefined || letter.dateText === null ? defaultDateText() : oneLine(String(letter.dateText), font, 60);
  let qr = null;
  try {
    qr = buildQr(letter.qrUrl);
  } catch {
    throw new Error("The link for the QR code is too long to fit in a QR code.");
  }
  const captionText = letter.qrCaption === undefined || letter.qrCaption === null ? DEFAULT_CAPTION : String(letter.qrCaption);
  const caption = qr ? oneLine(captionText, font, MAX_CAPTION_CHARS) : "";
  const base = letterSeed(letter.seed, String(letter.body ?? ""));

  const plan = planLetter({ font, style: opts.style, geom: opts.geom, base, tokens: tokenise(body), dateText, caption, qr });
  if (plan.pages.length > MAX_PAGES) {
    throw new Error(`This letter is too long to print: it would take ${plan.pages.length} pages (the most is ${MAX_PAGES}). Shorten it.`);
  }
  return (firstOnly ? plan.pages.slice(0, 1) : plan.pages).map((page) => drawPage(page, qr, base, opts, font));
}

function drawPage(page, qr, base, opts, font) {
  const { geom, dpi, style, ink } = opts;
  const k = dpi / 25.4;
  // A browser that is short of memory (or has a smaller limit for a canvas) hands back no drawing context, or throws, rather than a canvas.
  let canvas = null;
  let ctx = null;
  try {
    canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(geom.w * k));
    canvas.height = Math.max(1, Math.round(geom.h * k));
    ctx = canvas.getContext("2d", { alpha: false });
  } catch {
    ctx = null;
  }
  if (!ctx) throw new Error(CANVAS_REFUSED);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const env = { k, base, style, ink, stem: font.stem };
  drawPlacements(ctx, page.placements, env);
  if (page.arrow) drawArrow(ctx, page.arrow, env);
  if (page.qr && qr) drawQr(ctx, qr, page.qr, k);
  return canvas;
}

export async function renderCanvas(letter, options, styleOverride) {
  const pages = await renderPages(letter, options, styleOverride, true);
  return pages[0];
}

export function canvasToPng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The browser could not encode the letter as a PNG."))), "image/png");
  });
}
