/**
 * The printed sheet for the person at the machine: the picture, the numbers, what to put behind the cloth and which needle, the threads in the order they are loaded, what is done at each stop,
 * and, for a design sewn in several places of a smaller hoop (hoopings.js), where the hoop goes each time.
 */
import { rgbToHex } from "../embroidery/thread/chart.js";
import { nameOf } from "./threadCharts.js";
import { fabricAdvice } from "../embroidery/stitch/presets.js";
import { stopText } from "./cloth.js";
import { formatMinutes } from "./stats.js";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const n = (v) => v.toLocaleString("en-GB");
const list = (words) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : words[0] || "");

/** How far a spot is from the middle, in words: "3.0 mm left and 12.5 mm down". */
export function wayText(x, y) {
  const one = (v, neg, pos) => (Math.abs(v) < 0.05 ? "" : `${Math.abs(v).toFixed(1)} mm ${v < 0 ? neg : pos}`), parts = [one(x, "left", "right"), one(y, "up", "down")].filter(Boolean);
  return parts.join(" and ") || "in the middle";
}

/** Where the design's middle is, in words, for a sheet of a design that was not centred. */
function placeText({ bounds: b }) {
  if (!b) return "at";
  const x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2, part = (v, neg, pos) => (Math.abs(v) < 0.05 ? "" : `${Math.abs(v).toFixed(1)} mm ${v < 0 ? neg : pos}`), text = [part(x, "left of", "right of"), part(y, "above", "below")].filter(Boolean);
  return text.length ? text.join(" and ") : "at";
}

/** The threads in the order they are loaded: one row for each time the machine is started, which is a change of thread or a stop for the operator's hands (which most machines read as a change to the same thread). */
function threadTable(summary) {
  const rows = (summary.steps && summary.stops ? summary.steps : summary.blocks).map((b, i) => {
    const t = b.thread, hex = t ? rgbToHex(t.r, t.g, t.b) : "#cccccc", halt = b.stop ? `<tr class="stop"><td></td><td colspan="4"><strong>${b.stop.at ? "Stop." : ""}</strong> ${esc(stopText(b.stop))}</td></tr>` : "";
    return `${halt}<tr><td>${i + 1}</td><td><span class="sw" style="background:${hex}"></span></td><td>${esc(t ? nameOf(hex) : "")}</td><td class="mono">${hex}</td><td class="num">${n(b.stitches)}</td></tr>`;
  });
  return `<table><thead><tr><th>Step</th><th>Colour</th><th>Thread</th><th>Hex</th><th class="num">Stitches</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

/** The places of the hoop drawn over the design: the picture, a frame with a number for each, and the crosses. */
function map({ hoop, crosses, places }, picture) {
  const { url, box } = picture, x0 = Math.min(box[0], ...places.map((p) => p.x - hoop.w / 2)), y0 = Math.min(box[1], ...places.map((p) => p.y - hoop.h / 2)), x1 = Math.max(box[2], ...places.map((p) => p.x + hoop.w / 2)), y1 = Math.max(box[3], ...places.map((p) => p.y + hoop.h / 2));
  const size = Math.max(x1 - x0, y1 - y0) / 100, f = (v) => v.toFixed(1), colors = ["#1f5fbf", "#b3431c", "#2c7a3f", "#7a3aa0", "#9a7400", "#0f7a80"];
  const frames = places.map((p, i) => {
    const c = colors[i % colors.length], inset = (i % 3) * size * 0.35; // (frames that share a side are told apart)
    return `<rect x="${f(p.x - hoop.w / 2 + inset)}" y="${f(p.y - hoop.h / 2 + inset)}" width="${f(hoop.w - 2 * inset)}" height="${f(hoop.h - 2 * inset)}" fill="none" stroke="${c}" stroke-width="${f(size * 0.45)}" stroke-dasharray="${f(size * 2)} ${f(size)}"/>
      <circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(size * 3)}" fill="#fff" fill-opacity=".9" stroke="${c}" stroke-width="${f(size * 0.4)}"/><text x="${f(p.x)}" y="${f(p.y + size * 1.5)}" font-size="${f(size * 4.2)}" text-anchor="middle" font-family="sans-serif" font-weight="700" fill="${c}">${i + 1}</text>`;
  });
  const marks = crosses.map(([x, y]) => `<path d="M${f(x - 4)} ${f(y)}h8M${f(x)} ${f(y - 4)}v8" stroke="#e6007e" stroke-width="${f(size * 0.6)}" fill="none"/>`);
  return `<svg class="map" viewBox="${f(x0 - size)} ${f(y0 - size)} ${f(x1 - x0 + 2 * size)} ${f(y1 - y0 + 2 * size)}" role="img" aria-label="Where the hoop goes"><image href="${url}" x="${f(box[0])}" y="${f(box[1])}" width="${f(box[2] - box[0])}" height="${f(box[3] - box[1])}" opacity=".55"/>${frames.join("")}${marks.join("")}</svg>`;
}

/** The pages for a design sewn in parts. `middle` is the middle of the design, from which the places are measured. */
function partsHtml(parts, fileNames, picture) {
  const { hoop, places } = parts, b = picture.bounds, middle = b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : [0, 0], lone = places.map((p, i) => (i && p.from === null ? i + 1 : 0)).filter(Boolean), over = places.map((p, i) => (p.over ? i + 1 : 0)).filter(Boolean);
  const rows = places.map((p, i) => `<tr><td><strong>${i + 1}</strong></td><td>${esc(fileNames[i] || "")}</td><td>${wayText(p.x - middle[0], p.y - middle[1])}</td><td>${p.from === null ? (i ? "measure" : "first") : `crosses of ${p.from + 1}`}</td><td class="num">${n(p.summary.stitches)}</td><td class="num">${esc(formatMinutes(p.summary.minutes))}</td></tr>`).join("");
  return `<h2 class="page">Sewn in ${places.length} hoopings of ${hoop.w} × ${hoop.h} mm</h2>
    <div class="grid"><div class="pic">${map(parts, picture)}</div><ol class="how">
      <li>Mark the middle of the design on the cloth, and from there the middle of each hooping by the table below.</li>
      <li>Sew file 1. It ends with crosses in a thread of their own. Leave them in.</li>
      <li>Put the cloth in the hoop again round the next middle. The next file starts on those crosses: move and turn the cloth until the needle comes down on both, then let it sew.</li>
      <li>Do the same for each file, in order. Pull the crosses out when all are sewn.</li>
    </ol></div>
    <table><thead><tr><th>No.</th><th>File</th><th>Middle of the hoop, from the middle of the design</th><th>Put by</th><th class="num">Stitches</th><th class="num">Time</th></tr></thead><tbody>${rows}</tbody></table>
    ${lone.length ? `<p class="note">Hooping ${list(lone)} has no cloth in common with one before it, so it has no crosses: place it by measure.</p>` : ""}
    ${over.length ? `<p class="note">For hooping ${list(over)} there was no room for the crosses beside the design, so they lie on it.</p>` : ""}
    ${places.map((p, i) => `<section class="part"><h3>${i + 1}. ${esc(fileNames[i] || "")}</h3>${threadTable(p.summary)}</section>`).join("")}`;
}

/**
 * The sheet as a page of its own.
 * @param {object} design
 * @param {object} summary  the numbers of the whole design (stats.js)
 * @param {string} previewUrl  the picture of it
 * @param {object} o  `fabricLabel`; `fileNames`: the files it belongs to; `centred`: the middle of the design is the middle of the hoop in them; `parts`: the design in parts, each with its `summary` (hoopings.js);
 *   `pictureBox`: where the picture lies in the design, [x0, y0, x1, y1] mm (for the drawing of the parts)
 */
export function productionSheetHtml(design, summary, previewUrl, { fabricLabel = "", fileNames = [], centred = true, parts = null, pictureBox = null } = {}) {
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), split = parts && parts.places.length > 1 && pictureBox;
  const advice = fabricAdvice(design.fabric).map(([what, text]) => `<dt>${esc(what)}</dt><dd>${esc(text)}</dd>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(design.name)} – production sheet</title><style>
    @page { size: A4; margin: 14mm; }
    body { font: 13px/1.45 system-ui, "Segoe UI", Arial, sans-serif; color: #111; margin: 0; }
    h1 { font-size: 20px; margin: 0 0 2px; } h2 { font-size: 17px; margin: 22px 0 12px; } h3 { font-size: 14px; margin: 18px 0 0; } .sub { color: #555; margin: 0 0 14px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; align-items: start; }
    .pic { border: 1px solid #ccc; border-radius: 8px; padding: 8px; text-align: center; } .pic img, .map { max-width: 100%; max-height: 360px; } .map { width: 100%; }
    dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 4px 14px; } dt { color: #555; } dd { margin: 0; font-weight: 600; } .advice { margin-top: 12px; padding-top: 10px; border-top: 1px solid #ddd; } .advice dd { font-weight: 400; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; } th, td { padding: 6px 8px; border-bottom: 1px solid #ddd; text-align: left; } tr, .part h3 { break-inside: avoid; } .part h3 { break-after: avoid; }
    th { font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: #555; } .num { text-align: right; font-variant-numeric: tabular-nums; }
    .mono { font-family: ui-monospace, Consolas, monospace; } .sw { display: inline-block; width: 22px; height: 14px; border-radius: 3px; border: 1px solid #0003; vertical-align: middle; }
    .stop td { background: #fff4d6; } .note { margin-top: 16px; color: #555; font-size: 11.5px; } .how { margin: 0; padding-left: 18px; } .how li { margin-bottom: 8px; } .page { break-before: page; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  </style></head><body>
    <h1>${esc(design.name)}</h1><p class="sub">Embroidery production sheet · ${esc(date)}</p>
    <div class="grid">
      <div class="pic"><img src="${previewUrl}" alt="The stitched design"></div>
      <div><dl>
        <dt>Size</dt><dd>${summary.widthMm.toFixed(1)} × ${summary.heightMm.toFixed(1)} mm</dd>
        <dt>Hoop</dt><dd>${split ? `${parts.hoop.w} × ${parts.hoop.h} mm, ${parts.places.length} times` : `${design.hoop.w} × ${design.hoop.h} mm`}</dd>
        <dt>Fabric</dt><dd>${esc(fabricLabel || design.fabric)}</dd>
        <dt>Stitches</dt><dd>${n(summary.stitches)}</dd>
        <dt>Colours</dt><dd>${summary.colours ?? summary.blocks.length} (${summary.colorChanges} change${summary.colorChanges === 1 ? "" : "s"})</dd>
        <dt>Trims</dt><dd>${summary.trims}</dd>
        ${summary.stops ? `<dt>Stops</dt><dd>${summary.stops} for the operator</dd>` : ""}
        <dt>Thread</dt><dd>about ${summary.threadMetres.toFixed(1)} m (top thread)</dd>
        <dt>Time</dt><dd>${esc(formatMinutes(summary.minutes))} on one head</dd>
        ${fileNames.length ? `<dt>File${fileNames.length > 1 ? "s" : ""}</dt><dd>${esc(fileNames.join(", "))}</dd>` : ""}
      </dl>
      ${advice ? `<dl class="advice">${advice}</dl>` : ""}</div>
    </div>
    ${split ? "" : threadTable(summary)}
    <p class="note">${split ? "" : centred ? "The design is centred on the middle of the hoop. " : `The design is not centred: its middle is ${placeText(summary)} the middle of the hoop. `}Colour names are the nearest in a plain chart: match the spool by eye or by your thread maker's chart. Sew a test on the same cloth first.</p>
    ${split ? partsHtml(parts, fileNames, { url: previewUrl, box: pictureBox, bounds: summary.bounds }) : ""}
  </body></html>`;
}

/** Open the sheet in a window and print it. Returns false if the browser blocked the window. */
export function printSheet(html) {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  let printed = false;
  const go = () => { if (printed) return; printed = true; try { w.focus(); w.print(); } catch { /* the window was closed */ } };
  w.onload = go;
  setTimeout(go, 600); // some browsers never fire onload for a window written to by hand
  return true;
}
