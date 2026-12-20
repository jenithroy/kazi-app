// The QR code. It is drawn straight from the module matrix as hard-edged squares: no jitter, blur or ink
// effects, so it scans reliably when printed. (uqr only produces the matrix; it is MIT licensed and ~10 KB.)

import { encode } from "uqr";

const QUIET_MODULES = 2; // white border inside the box, in modules (the page around the box is white too)
const TARGET_MM = 24; // about how big the box (symbol + quiet zone) should print
const REFERENCE_DPI = 300;

/** Encodes url. Error correction Q when that costs no more than a small step up in size, else M. */
export function buildQr(url) {
  const text = String(url ?? "").trim();
  if (!text) return null;
  const options = { border: 0, boostEcc: false };
  const q = encode(text, { ...options, ecc: "Q" });
  const m = encode(text, { ...options, ecc: "M" });
  const chosen = q.version <= 5 || q.version === m.version ? q : m;
  const modules = chosen.size + 2 * QUIET_MODULES;
  // Size the box so a module is a whole number of pixels at the print resolution.
  const px = Math.max(2, Math.round((TARGET_MM / 25.4) * REFERENCE_DPI / modules));
  return { size: chosen.size, data: chosen.data, version: chosen.version, ecc: chosen === q ? "Q" : "M", modules, mm: (px * modules * 25.4) / REFERENCE_DPI };
}

/**
 * Draws the code into the square whose top-left is (x, y) mm and side mm. Modules snap to whole pixels (the
 * code can come out a pixel or two smaller than asked) and it is anchored to the box's bottom-right corner.
 */
export function drawQr(ctx, qr, box, k) {
  const boxPx = Math.round(box.mm * k);
  const unit = Math.max(1, Math.round(boxPx / qr.modules)); // pixels per module
  const total = unit * qr.modules;
  const right = Math.round((box.x + box.mm) * k);
  const bottom = Math.round((box.y + box.mm) * k);
  const x0 = right - total;
  const y0 = bottom - total;
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x0, y0, total, total);
  ctx.fillStyle = "#111111";
  for (let row = 0; row < qr.size; row++) {
    let col = 0;
    while (col < qr.size) {
      if (!qr.data[row][col]) {
        col++;
        continue;
      }
      let end = col;
      while (end < qr.size && qr.data[row][end]) end++;
      ctx.fillRect(x0 + (QUIET_MODULES + col) * unit, y0 + (QUIET_MODULES + row) * unit, (end - col) * unit, unit);
      col = end;
    }
  }
  ctx.restore();
}
