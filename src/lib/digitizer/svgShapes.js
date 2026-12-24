/**
 * A drawing in an SVG file as shapes of the design, with its own exact outlines: nothing is traced. Paths, the basic shapes, groups, `use`, transforms, and colours from attributes, `style`
 * and simple rules of a <style> block. What has no outline here (pictures, text that was not turned into paths, effects) is counted, so the page can say what was left out.
 *
 * The file is only read as text by the small reader below: nothing in it is run, shown or fetched. Works in the browser, a worker and Node.
 */
import { differenceRings, offsetRings, penRings, ruledRings, unionShapes } from "../embroidery/geometry/clip.js";
import { bboxOf } from "../embroidery/geometry/poly.js";
import { makeObject } from "./model.js";

const MM_PER_PX = 25.4 / 96, UNITS = { px: 1, "": 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, q: 96 / 101.6 };
const MOST = 4000; // shapes; a drawing with more than this is a picture of texture, and is better read as one
const DEPTH = 40;

/* ── the file as a tree ─────────────────────────────────────────────── */

const ENTITIES = { lt: "<", gt: ">", amp: "&", quot: "\"", apos: "'" };
const plain = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === "#" ? String.fromCodePoint(Math.min(0x10ffff, parseInt(e.slice(e[1] === "x" || e[1] === "X" ? 2 : 1), e[1] === "x" || e[1] === "X" ? 16 : 10) || 32)) : ENTITIES[e] ?? m));

/** @returns {{ tag: string, attrs: object, kids: object[], text: string }} the outermost element, or throws in plain words */
export function readXml(text) {
  const root = { tag: "", attrs: {}, kids: [], text: "" }, stack = [root], re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?[^>]*>|<\/\s*([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/gi;
  for (let m; (m = re.exec(text)); ) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) { const tag = m[2].replace(/^.*:/, ""); for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; } }
    else if (m[3]) {
      const attrs = {}, el = { tag: m[3].replace(/^.*:/, ""), attrs, kids: [], text: "" };
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].replace(/^xlink:/, "")] = plain(a[2] ?? a[3]);
      top.kids.push(el);
      if (!m[5] && stack.length < 200) stack.push(el);
    } else if (m[6]) top.text += plain(m[6]);
  }
  const svg = root.kids.find((k) => k.tag === "svg");
  if (!svg) throw new Error("This file has no SVG drawing in it.");
  return svg;
}

/* ── transforms: [a, b, c, d, e, f] ─────────────────────────────────── */

const ONE = [1, 0, 0, 1, 0, 0];
const times = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const put = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const sizeOf = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
const NUM = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
const nums = (s) => (String(s || "").match(NUM) || []).map(Number);

export function readTransform(text) {
  let m = ONE;
  for (const [, name, inside] of String(text || "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = nums(inside), rad = Math.PI / 180;
    if (name === "matrix" && v.length === 6) m = times(m, v);
    else if (name === "translate" && v.length) m = times(m, [1, 0, 0, 1, v[0], v[1] || 0]);
    else if (name === "scale" && v.length) m = times(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
    else if (name === "rotate" && v.length) { const c = Math.cos(v[0] * rad), s = Math.sin(v[0] * rad), [x, y] = [v[1] || 0, v[2] || 0]; m = times(times(times(m, [1, 0, 0, 1, x, y]), [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -x, -y]); }
    else if (name === "skewX" && v.length) m = times(m, [1, 0, Math.tan(v[0] * rad), 1, 0, 0]);
    else if (name === "skewY" && v.length) m = times(m, [1, Math.tan(v[0] * rad), 0, 1, 0, 0]);
  }
  return m;
}

/* ── outlines ───────────────────────────────────────────────────────── */

/** An arc of an ellipse between two points, as the SVG standard describes it, as points no further than `tol` from the curve. */
function arc(p, rx, ry, turn, big, sweep, q, tol, out) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry || (p[0] === q[0] && p[1] === q[1])) { out.push(q); return; }
  const f = (turn * Math.PI) / 180, c = Math.cos(f), s = Math.sin(f), dx = (p[0] - q[0]) / 2, dy = (p[1] - q[1]) / 2, x = c * dx + s * dy, y = -s * dx + c * dy, over = (x / rx) ** 2 + (y / ry) ** 2;
  if (over > 1) { rx *= Math.sqrt(over); ry *= Math.sqrt(over); }
  const k = (big === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * ry) ** 2 / ((rx * y) ** 2 + (ry * x) ** 2) - 1)), cx1 = (k * rx * y) / ry, cy1 = (-k * ry * x) / rx, cx = c * cx1 - s * cy1 + (p[0] + q[0]) / 2, cy = s * cx1 + c * cy1 + (p[1] + q[1]) / 2;
  const a0 = Math.atan2((y - cy1) / ry, (x - cx1) / rx); let da = Math.atan2((-y - cy1) / ry, (-x - cx1) / rx) - a0;
  if (sweep && da < 0) da += 2 * Math.PI; else if (!sweep && da > 0) da -= 2 * Math.PI;
  const n = Math.max(2, Math.min(400, Math.ceil(Math.abs(da) / (2 * Math.acos(Math.max(0, 1 - tol / Math.max(rx, ry, tol)))))));
  for (let i = 1; i < n; i++) { const a = a0 + (da * i) / n, u = rx * Math.cos(a), v = ry * Math.sin(a); out.push([cx + c * u - s * v, cy + s * u + c * v]); }
  out.push(q);
}
function cubic(p, a, b, q, tol, out) {
  const bend = Math.max(Math.hypot(p[0] - 2 * a[0] + b[0], p[1] - 2 * a[1] + b[1]), Math.hypot(a[0] - 2 * b[0] + q[0], a[1] - 2 * b[1] + q[1])), n = Math.max(1, Math.min(200, Math.ceil(Math.sqrt((0.75 * bend) / tol))));
  for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; out.push([w[0] * p[0] + w[1] * a[0] + w[2] * b[0] + w[3] * q[0], w[0] * p[1] + w[1] * a[1] + w[2] * b[1] + w[3] * q[1]]); }
}

const NEEDS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
/** The `d` of a path as lines: [{ pts, closed }]. It is read up to the first thing that makes no sense, as browsers do. `tol`: how far a curve may be off, in the path's own units. */
export function readPath(d, tol = 0.05) {
  const out = [], s = String(d || "");
  let i = 0, at = [0, 0], begin = [0, 0], last = "", ctl = null, line = null;
  const space = () => { while (i < s.length && /[\s,]/.test(s[i])) i++; };
  const number = (flag) => { space(); if (flag) { const c = s[i]; if (c !== "0" && c !== "1") return NaN; i++; return Number(c); } const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(s.slice(i, i + 40)); if (!m) return NaN; i += m[0].length; return Number(m[0]); };
  const open = () => { if (!line) { line = { pts: [begin.slice()], closed: false }; out.push(line); } return line.pts; };
  for (let cmd = ""; ; ) {
    space();
    if (i >= s.length) break;
    if (/[a-z]/i.test(s[i])) cmd = s[i++]; else if (!cmd || /z/i.test(cmd)) break; else if (cmd === "m") cmd = "l"; else if (cmd === "M") cmd = "L";
    const k = cmd.toLowerCase(), rel = cmd === k, need = NEEDS[k];
    if (need === undefined) break;
    if (k === "z") { if (line) line.closed = true; line = null; at = begin.slice(); last = k; continue; }
    const v = [];
    for (let n = 0; n < need; n++) v.push(number(k === "a" && (n === 3 || n === 4)));
    if (v.some((q) => !Number.isFinite(q))) break;
    const X = (n) => v[n] + (rel ? at[0] : 0), Y = (n) => v[n] + (rel ? at[1] : 0);
    if (k === "m") { at = [X(0), Y(1)]; begin = at.slice(); line = null; last = k; continue; }
    const pts = open(), from = at;
    if (k === "l") pts.push((at = [X(0), Y(1)]));
    else if (k === "h") pts.push((at = [X(0), at[1]]));
    else if (k === "v") pts.push((at = [at[0], v[0] + (rel ? at[1] : 0)]));
    else if (k === "c" || k === "s") {
      const a = k === "c" ? [X(0), Y(1)] : /[cs]/.test(last) && ctl ? [2 * from[0] - ctl[0], 2 * from[1] - ctl[1]] : from, o = k === "c" ? 2 : 0, b = [X(o), Y(o + 1)];
      at = [X(o + 2), Y(o + 3)]; cubic(from, a, b, at, tol, pts); ctl = b;
    } else if (k === "q" || k === "t") {
      const a = k === "q" ? [X(0), Y(1)] : /[qt]/.test(last) && ctl ? [2 * from[0] - ctl[0], 2 * from[1] - ctl[1]] : from, o = k === "q" ? 2 : 0;
      at = [X(o), Y(o + 1)]; cubic(from, [from[0] + (2 / 3) * (a[0] - from[0]), from[1] + (2 / 3) * (a[1] - from[1])], [at[0] + (2 / 3) * (a[0] - at[0]), at[1] + (2 / 3) * (a[1] - at[1])], at, tol, pts); ctl = a;
    } else if (k === "a") { at = [X(5), Y(6)]; arc(from, v[0], v[1], v[2], !!v[3], !!v[4], at, tol, pts); }
    last = k;
  }
  return out.filter((l) => l.pts.length > 1);
}

const length = (v, whole = 0) => { const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*([a-z%]*)/i.exec(String(v ?? "")); if (!m) return null; const u = m[2].toLowerCase(); return u === "%" ? (Number(m[1]) / 100) * whole : Number(m[1]) * (UNITS[u] ?? 1); };

/** The outline of one element in its own units, or null when it is not something that has one. */
function outlineOf(el, tol, view) {
  const a = el.attrs, n = (key, whole = view.w) => length(a[key], whole) || 0;
  if (el.tag === "path") return readPath(a.d, tol);
  if (el.tag === "polygon" || el.tag === "polyline") { const v = nums(a.points), pts = []; for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]); return pts.length > 1 ? [{ pts, closed: el.tag === "polygon" }] : []; }
  if (el.tag === "line") return [{ pts: [[n("x1"), n("y1", view.h)], [n("x2"), n("y2", view.h)]], closed: false }];
  if (el.tag === "circle" || el.tag === "ellipse") {
    const rx = el.tag === "circle" ? n("r") : n("rx"), ry = el.tag === "circle" ? rx : n("ry", view.h), cx = n("cx"), cy = n("cy", view.h);
    return rx > 0 && ry > 0 ? readPath(`M${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}Z`, tol) : [];
  }
  if (el.tag === "rect") {
    const x = n("x"), y = n("y", view.h), w = n("width"), h = n("height", view.h);
    if (!(w > 0 && h > 0)) return [];
    const r1 = length(a.rx, view.w), r2 = length(a.ry, view.h), rx = Math.min(w / 2, Math.max(0, r1 ?? r2 ?? 0)), ry = Math.min(h / 2, Math.max(0, r2 ?? r1 ?? 0));
    return readPath(rx && ry ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`, tol);
  }
  return null;
}

/* ── colours ────────────────────────────────────────────────────────── */

const NAMED = { black: "000000", white: "ffffff", red: "ff0000", green: "008000", blue: "0000ff", yellow: "ffff00", orange: "ffa500", purple: "800080", pink: "ffc0cb", brown: "a52a2a", gray: "808080", grey: "808080", silver: "c0c0c0", gold: "ffd700", navy: "000080", teal: "008080", maroon: "800000", olive: "808000", lime: "00ff00", aqua: "00ffff", cyan: "00ffff", fuchsia: "ff00ff", magenta: "ff00ff", crimson: "dc143c", tomato: "ff6347", coral: "ff7f50", salmon: "fa8072", khaki: "f0e68c", beige: "f5f5dc", ivory: "fffff0", indigo: "4b0082", violet: "ee82ee", orchid: "da70d6", plum: "dda0dd", turquoise: "40e0d0", skyblue: "87ceeb", steelblue: "4682b4", royalblue: "4169e1", darkblue: "00008b", darkgreen: "006400", darkred: "8b0000", darkorange: "ff8c00", darkgray: "a9a9a9", darkgrey: "a9a9a9", lightgray: "d3d3d3", lightgrey: "d3d3d3", lightblue: "add8e6", lightgreen: "90ee90", forestgreen: "228b22", seagreen: "2e8b57", chocolate: "d2691e", sienna: "a0522d", tan: "d2b48c", dimgray: "696969", dimgrey: "696969", slategray: "708090", slategrey: "708090", whitesmoke: "f5f5f5", hotpink: "ff69b4", deeppink: "ff1493", firebrick: "b22222", goldenrod: "daa520" };
const hex2 = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");

/** "#rrggbb", or null for none; `colours`: the gradients of the file by name. */
export function readColour(text, own = "#000000", colours = new Map()) {
  const s = String(text ?? "").trim().toLowerCase();
  if (!s || s === "none" || s === "transparent") return null;
  if (s === "currentcolor") return own;
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) { const h = m[1]; if (h.length === 3 || h.length === 4) return h[3] === "0" ? null : `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`; if (h.length === 6 || h.length === 8) return h.slice(6) === "00" ? null : `#${h.slice(0, 6)}`; return null; }
  m = /^rgba?\(([^)]*)\)/.exec(s);
  if (m) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map((q) => (q.endsWith("%") ? [(parseFloat(q) * 255) / 100, parseFloat(q) / 100] : [parseFloat(q), parseFloat(q)])); return v.length < 3 || v.slice(0, 3).some((q) => !Number.isFinite(q[0])) || (v[3] && v[3][1] === 0) ? null : `#${v.slice(0, 3).map((q) => hex2(q[0])).join("")}`; }
  m = /^hsla?\(\s*([-\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/.exec(s);
  if (m) { const h = (((m[1] % 360) + 360) % 360) / 30, S = m[2] / 100, L = m[3] / 100, f = (n) => { const k = (n + h) % 12; return L - S * Math.min(L, 1 - L) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return `#${[0, 8, 4].map((n) => hex2(255 * f(n))).join("")}`; }
  m = /^url\(\s*["']?#([^"')]+)["']?\s*\)\s*(.*)$/.exec(String(text).trim());
  if (m) return colours.get(m[1]) ?? readColour(m[2], own, colours);
  return NAMED[s] ? `#${NAMED[s]}` : null;
}

const LOOKS = ["fill", "stroke", "stroke-width", "fill-rule", "color", "opacity", "fill-opacity", "stroke-opacity", "display", "visibility", "stop-color", "stop-opacity"];
const declared = (text) => { const out = {}; for (const part of String(text || "").split(";")) { const k = part.indexOf(":"); if (k > 0) out[part.slice(0, k).trim().toLowerCase()] = part.slice(k + 1).replace(/!important/i, "").trim(); } return out; };

/** The rules of the <style> blocks for a tag, a .class or a #name (longer selectors are not understood and left alone). */
function rulesOf(svg) {
  const rules = new Map(), walk = (el) => { if (el.tag === "style") for (const [, names, body] of el.text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) for (const name of names.split(",").map((q) => q.trim())) if (/^[.#]?[\w-]+$/.test(name)) rules.set(name, { ...rules.get(name), ...declared(body) }); el.kids.forEach(walk); };
  walk(svg);
  return rules;
}
function looksOf(el, rules) {
  const a = el.attrs, out = {};
  for (const k of LOOKS) if (a[k] !== undefined) out[k] = a[k];
  Object.assign(out, rules.get(el.tag));
  for (const c of String(a.class || "").split(/\s+/)) if (c) Object.assign(out, rules.get(`.${c}`));
  if (a.id) Object.assign(out, rules.get(`#${a.id}`));
  return Object.assign(out, declared(a.style));
}

/** The one colour a gradient is sewn in: the mean of its stops. */
function gradientsOf(byId, rules) {
  const out = new Map(), stops = (el, deep = 0) => { const own = el.kids.filter((k) => k.tag === "stop"), more = !own.length && deep < 5 && byId.get(String(el.attrs.href || "").replace(/^#/, "")); return more ? stops(more, deep + 1) : own; };
  for (const [id, el] of byId) if (/Gradient$/.test(el.tag)) {
    const list = stops(el).map((k) => { const l = looksOf(k, rules); return readColour(l["stop-color"] ?? "black", l.color); }).filter(Boolean);
    if (list.length) out.set(id, `#${[1, 3, 5].map((i) => hex2(list.reduce((s, h) => s + parseInt(h.slice(i, i + 2), 16), 0) / list.length)).join("")}`);
  }
  return out;
}

/* ── the drawing ────────────────────────────────────────────────────── */

const area = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };

/**
 * @param {string} text  the file
 * @returns {{ width: number, height: number, sized: boolean, shapes: { name: string, rings: number[][][], open: boolean, fill: string | null, stroke: string | null, width: number }[], left: { text: number, pictures: number, other: number, many: boolean } }}
 *   all in millimetres; `sized`: the file says how big it is in real units. `rings` are the outline of a filled shape, or the lines of an open one; `width`: how wide its line is drawn.
 */
export function readSvg(text) {
  const svg = readXml(String(text)), rules = rulesOf(svg), byId = new Map(), left = { text: 0, pictures: 0, other: 0, many: false }, shapes = [];
  (function index(el, deep) { if (el.attrs.id && !byId.has(el.attrs.id)) byId.set(el.attrs.id, el); if (deep < DEPTH * 4) el.kids.forEach((k) => index(k, deep + 1)); })(svg, 0);
  const box = nums(svg.attrs.viewBox), real = (v) => v !== undefined && !/%\s*$/.test(v), W = real(svg.attrs.width) ? length(svg.attrs.width) : null, H = real(svg.attrs.height) ? length(svg.attrs.height) : null;
  const vb = box.length === 4 && box[2] > 0 && box[3] > 0 ? box : [0, 0, W || 300, H || 150], w = W || (H ? (H * vb[2]) / vb[3] : vb[2]), h = H || (w * vb[3]) / vb[2], k = Math.min(w / vb[2], h / vb[3]);
  const base = times([MM_PER_PX, 0, 0, MM_PER_PX, 0, 0], [k, 0, 0, k, (w - vb[2] * k) / 2 - vb[0] * k, (h - vb[3] * k) / 2 - vb[1] * k]), view = { w: vb[2], h: vb[3] }, colours = gradientsOf(byId, rules);
  const seen = (v) => v === undefined || !(parseFloat(v) <= 0.02);
  const walk = (el, m, from, deep, used) => {
    if (deep > DEPTH || left.many) return;
    if (["defs", "symbol", "clipPath", "mask", "pattern", "marker", "style", "script", "metadata", "title", "desc", "linearGradient", "radialGradient", "filter", "foreignObject"].includes(el.tag) && !(used && el.tag === "symbol")) return;
    const own = looksOf(el, rules), look = { ...from, ...own };
    if (own.display === "none" || !seen(own.opacity)) return;
    let at = times(m, readTransform(el.attrs.transform));
    if (el.tag === "use") {
      const id = String(el.attrs.href || "").replace(/^#/, ""), of = byId.get(id);
      if (of && !used?.has(id)) walk(of, times(at, [1, 0, 0, 1, length(el.attrs.x, view.w) || 0, length(el.attrs.y, view.h) || 0]), look, deep + 1, new Set([...(used || []), id]));
      return;
    }
    if (el.tag === "svg" && deep) at = times(at, [1, 0, 0, 1, length(el.attrs.x, view.w) || 0, length(el.attrs.y, view.h) || 0]);
    if (el.tag === "text") { left.text++; return; }
    if (el.tag === "image") { left.pictures++; return; }
    const size = sizeOf(at), lines = size > 0 && look.visibility !== "hidden" ? outlineOf(el, 0.02 / size, view) : null;
    if (lines && lines.length) {
      const fill = seen(look["fill-opacity"]) ? readColour(look.fill ?? "black", look.color, colours) : null, stroke = seen(look["stroke-opacity"]) ? readColour(look.stroke, look.color, colours) : null, width = Math.max(0, (length(look["stroke-width"] ?? 1, view.w) || 0) * size);
      const world = lines.map((l) => ({ pts: l.pts.map(([x, y]) => put(at, x, y)), closed: l.closed || Math.hypot(l.pts[0][0] - l.pts[l.pts.length - 1][0], l.pts[0][1] - l.pts[l.pts.length - 1][1]) * size < 0.01 })), name = el.attrs.id || el.attrs.label || "";
      const thread = stroke && width > 0 ? stroke : null;
      if (fill && el.tag !== "line") {
        const raw = world.map((l) => l.pts).filter((r) => r.length > 2), rings = ruledRings(raw, look["fill-rule"] === "evenodd").filter((r) => Math.abs(area(r)) > 0.01);
        if (rings.length) shapes.push({ name, rings, open: false, fill, stroke: thread && world.every((l) => l.closed) ? thread : null, width });
      }
      // a line that is not the edge of something filled: closed ones come back to where they began
      if (thread && (!fill || el.tag === "line" || !world.every((l) => l.closed))) shapes.push({ name, rings: world.map((l) => (l.closed ? [...l.pts, l.pts[0].slice()] : l.pts)), open: true, fill: null, stroke: thread, width });
      if (shapes.length >= MOST) left.many = true;
    } else if (!lines && !["g", "svg", "a", "switch", "symbol"].includes(el.tag)) left.other++;
    if (!lines) for (const kid of el.kids) walk(kid, at, look, deep + 1, used);
  };
  walk(svg, base, {}, 0, null);
  return { width: w * MM_PER_PX, height: h * MM_PER_PX, sized: /(mm|cm|in|pt|pc|q)\s*$/i.test(svg.attrs.width || ""), shapes, left };
}

/* ── as shapes of the design ────────────────────────────────────────── */

const FINE = 0.9, WIDEST = 7; // mm: a line thinner than the first is one bold thread, one wider than the second is an area
const UNDER = 0.4; // mm that a shape reaches under the one on top of it, so that no cloth shows between them when the thread pulls
const meets = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * The drawing as shapes, in the middle of the hoop: as big as the file says when it says so and it fits, otherwise as big as the hoop allows. What lies hidden under something else is not sewn twice.
 * @param {{ hoop, name, at }} o  `at`: { x, y, w } puts the drawing's upper left corner there, that wide (the picture of it lies there)
 * @returns {{ objects: object[], left: object, ground: boolean, scaled: boolean }}  `ground`: a plain background was left out
 */
export function svgObjects(text, { hoop = { w: 100, h: 100 }, name = "Drawing", at = null } = {}) {
  const svg = readSvg(text);
  let list = svg.shapes.flatMap((s) => (s.open && s.width > WIDEST ? [{ ...s, open: false, fill: s.stroke, stroke: null, rings: penRings(s.rings, s.width) }] : [s])), ground = false;
  // a sheet of one colour behind everything is the paper it was drawn on
  while (list.length > 1 && !list[0].open && list[0].rings.length === 1) { const b = bboxOf(list[0].rings); if ((b[2] - b[0]) * (b[3] - b[1]) < 0.96 * svg.width * svg.height || Math.abs(area(list[0].rings[0])) < 0.96 * svg.width * svg.height) break; list = list.slice(1); ground = true; }
  if (!list.length) return { objects: [], left: svg.left, ground, scaled: false };
  const b = bboxOf(list.flatMap((s) => s.rings)), w = Math.max(0.1, b[2] - b[0]), h = Math.max(0.1, b[3] - b[1]), fits = svg.sized && w <= hoop.w && h <= hoop.h, k = at ? at.w / svg.width : fits ? 1 : Math.min((hoop.w * 0.9) / w, (hoop.h * 0.9) / h), cx = at ? -at.x / k : (b[0] + b[2]) / 2, cy = at ? -at.y / k : (b[1] + b[3]) / 2;
  const placed = list.map((s) => ({ ...s, width: s.width * k, rings: s.rings.map((r) => r.map(([x, y]) => [(x - cx) * k, (y - cy) * k])) }));
  // from the top down: each filled shape loses what is covered by those above it
  const above = [], out = [];
  for (const s of placed.slice().reverse()) {
    if (s.open) { out.push(s); continue; }
    const box = bboxOf(s.rings), over = above.filter((a) => meets(a.box, box));
    let rings = s.rings;
    if (over.length) { const cover = offsetRings(unionShapes(over.map((a) => a.rings)), -UNDER); if (cover.length) rings = differenceRings(rings, cover).filter((r) => Math.abs(area(r)) > 0.3); }
    above.push({ box, rings: s.rings });
    if (rings.length) out.push({ ...s, rings });
  }
  let n = 0;
  const objects = out.reverse().map((s) => {
    const line = s.stroke ? (s.width < FINE ? { type: "bean", len: 2.2 } : { type: "satin", width: Math.min(WIDEST, Math.max(1, s.width)) }) : { type: "none" }, called = (/^[\p{L}][\p{L}\p{N} _-]{1,30}$/u.test(s.name) && !/^(path|rect|circle|polygon|g|svg|layer|shape)[\d_-]*$/i.test(s.name) ? s.name.replace(/_/g, " ") : `${name} ${++n}`).trim();
    const o = makeObject({ name: called, rings: s.rings, fill: s.open ? { type: "none", color: s.stroke } : { type: "auto", color: s.fill }, stroke: { ...line, ...(s.stroke ? { color: s.stroke } : {}) } });
    return s.open ? { ...o, open: true } : o;
  });
  return { objects, left: svg.left, ground, scaled: Math.abs(k - 1) > 1e-6 };
}
