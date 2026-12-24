/**
 * The Digitizer's canvas: a hoop on a table, the shapes in it, the stitches, and the handles to change them.
 *
 * It is plain JavaScript around one <canvas>, not React: it draws a lot (a design can have a hundred thousand stitches) and
 * follows the pointer closely. React hands it what to show through `set(props)` and hears back through `props.hooks`.
 *
 * Coordinates: millimetres in the hoop (+y down) in the design, pixels on the canvas; `view` is { k, ox, oy }:
 * pixel = mm * k + (ox, oy).
 *
 * What the pointer does depends on the tool (select, hand, rectangle, ellipse, text, trace) and on what is under it. Dragging a
 * shape moves it, dragging a handle of the box scales it (corners keep the proportions, Shift frees them), the round handle above
 * the box turns it (Shift snaps to 15 degrees), dragging empty space draws a box that selects, the wheel zooms where the pointer
 * is, and Space, the middle button, the right button or the hand tool pans. Two fingers pan and pinch. A right-click that does
 * not move asks the page for a menu (`hooks.onMenu`) about the picture or the shape under it. With the trace tool each click
 * puts a point of a shape (`hooks.onTraceAdd`); a click on the first point closes it (`hooks.onTraceFinish`).
 */
import {
  hitObject, objectBox, boxOfObjects, objectCorners, objectsInRect, moveObject, resizeByHandle, rotateObjectAbout, scaleObjectAbout,
  worldRings, localBox,
  objectMatrix,
} from "../../lib/digitizer/model.js";
import { CMD } from "../../lib/embroidery/pattern.js";
import { ThreadGL } from "./threadGL.js";
import { HOLE, patchesOf, piecesOf } from "../../lib/digitizer/cloth.js";
import { tracePolyline } from "../../lib/digitizer/trace.js";
import { column } from "../../lib/digitizer/draw";
import { lineStitch, settingsFor } from "../../lib/embroidery/stitch/types/index.js";
import { motifOf } from "../../lib/embroidery/stitch/types/art/motifs.js";
import { unpackBytes } from "../../lib/embroidery/stitch/photo/picture.js";
import { bboxOf } from "../../lib/embroidery/geometry/poly.js";
import { canPull, dragHoops, drawHoopings, dropHoops, hoverHoops, pressHoops } from "./stageHoopings";
import { dragKnife, drawKnife, dropKnife, pressKnife } from "./stageKnife";
import { dragMeasure, drawMeasure, pressMeasure } from "./stageMeasure";
import { dragFree, drawFree, dropFree, pressFree } from "./stageFree";
import { dragLetters, drawLetters, dropLetters, hoverLetters, pressLetters } from "./stageLetters";
import { doublePoint, dragPoints, drawPoints, dropPoints, hoverPoints, isPointDrag, pressPoints } from "./stagePoints";

const HANDLE_PX = 7; // half the size of a handle square
const ROTATE_OFFSET_PX = 26; // how far above the box the round handle sits
const SNAP_PX = 6;
const CLICK_PX = 4; // a press that moves less than this is a click, not a drag
const TRACE_CLOSE_PX = 9; // a click this close to the first point of a traced shape closes it
const THREAD_MM = 0.45; // sewn thread lies flat and spreads a little: about this wide

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const CURSORS = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize" };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Stage {
  constructor(canvas, props) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.props = props;
    this.view = { k: 4, ox: 0, oy: 0 };
    this.size = { w: 0, h: 0, dpr: 1 };
    this.pointers = new Map();
    this.drag = null;
    this.hover = null;
    this.spaceDown = false;
    this.guides = [];
    this.marquee = null;
    this.tracePointer = null; // where the pointer is over the hoop (mm) while tracing, for the line to the next point
    this.lastClose = null; // when and where (pixels) the last traced shape was closed
    this.dirty = true;
    this.raf = 0;
    this.fitted = false;
    this.autoFit = false; // the view is still the one a fit made (not moved or zoomed by the person since): a panel opening or the window resizing fits it again
    this.lastFit = "hoop"; // which fit that was: "hoop" or "design"
    this.themeCache = null;
    this.layer = null;
    this.areaHover = []; // the areas of the picture under the pointer (the pick tool)
    this.pointHover = null; // the point or the line under the pointer (the Edit points tool, stagePoints.js)
    this.layerTimer = 0;

    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onWheel = this.onWheel.bind(this);
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onDoubleClick = this.onDoubleClick.bind(this);
    this.onContext = (e) => e.preventDefault();

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("dblclick", this.onDoubleClick);
    canvas.addEventListener("contextmenu", this.onContext);
    this.pointerInside = false; // the pointer is over the canvas: Space is for panning it (see onKeyDown)
    canvas.addEventListener("pointerenter", () => { this.pointerInside = true; });
    this.onLeave = () => {
      if (this.stampAt) { this.stampAt = null; this.invalidate(); }
      this.pointerInside = false;
      if (this.cursorEl) this.cursorEl.textContent = "";
      if (this.tracePointer || this.pointHover) { this.tracePointer = null; this.pointHover = null; this.invalidate(); } // the line to the pointer goes with the pointer
    };
    canvas.addEventListener("pointerleave", this.onLeave);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    // Space held down when the window loses focus never gets its keyup: forget it, or the canvas pans on every drag.
    this.onBlur = () => { if (this.spaceDown) { this.spaceDown = false; this.updateCursor(); } };
    window.addEventListener("blur", this.onBlur);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement || canvas);
    this.resize();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.layerTimer);
    this.ro.disconnect();
    const c = this.canvas;
    c.removeEventListener("pointerdown", this.onPointerDown);
    c.removeEventListener("pointermove", this.onPointerMove);
    c.removeEventListener("pointerup", this.onPointerUp);
    c.removeEventListener("pointercancel", this.onPointerUp);
    c.removeEventListener("wheel", this.onWheel);
    c.removeEventListener("dblclick", this.onDoubleClick);
    c.removeEventListener("contextmenu", this.onContext);
    c.removeEventListener("pointerleave", this.onLeave);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
  }

  /** New props from React: remember them and draw again. */
  set(props) {
    const prev = this.props;
    this.props = props;
    // A different hoop (picked, typed, a new or opened design): show all of it. (Before, the view stayed as it was once it had been fitted,
    // so a bigger hoop was drawn mostly out of sight.)
    if (prev.design?.hoop !== props.design?.hoop) this.fitHoop();
    if (prev.theme !== props.theme) this.themeCache = null;
    this.invalidate();
  }

  invalidate() {
    if (this.dirty && this.raf) return;
    this.dirty = true;
    this.raf = requestAnimationFrame(() => { this.raf = 0; if (this.dirty) this.draw(); });
  }

  resize() {
    const parent = this.canvas.parentElement || this.canvas;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.floor(rect.width)), h = Math.max(1, Math.floor(rect.height));
    if (w === this.size.w && h === this.size.h && dpr === this.size.dpr) return;
    this.size = { w, h, dpr };
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    if (!this.fitted || this.autoFit) this.refit(); else this.emitView();
    this.invalidate();
  }

  /* ── the view ─────────────────────────────────────────────────────── */

  toWorld(sx, sy) { return [(sx - this.view.ox) / this.view.k, (sy - this.view.oy) / this.view.k]; }
  toScreen(wx, wy) { return [wx * this.view.k + this.view.ox, wy * this.view.k + this.view.oy]; }

  emitView() { this.props.hooks?.onView?.({ ...this.view }); }

  /** Show a box of the hoop's millimetres with some air round it. */
  fitBox(box, pad = 36) {
    const { w, h } = this.size;
    if (!box || w < 10 || h < 10) return;
    const bw = Math.max(1, box[2] - box[0]), bh = Math.max(1, box[3] - box[1]);
    const k = Math.max(0.5, Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh));
    this.view = { k, ox: w / 2 - ((box[0] + box[2]) / 2) * k, oy: h / 2 - ((box[1] + box[3]) / 2) * k };
    this.fitted = true;
    this.autoFit = true;
    this.emitView();
    this.invalidate();
  }

  fitHoop() {
    const { hoop } = this.props.design || { hoop: { w: 100, h: 100 } };
    this.lastFit = "hoop";
    this.fitBox([-hoop.w / 2, -hoop.h / 2, hoop.w / 2, hoop.h / 2]);
  }

  fitDesign() {
    const objs = (this.props.design?.objects || []).filter((o) => o.visible);
    const box = boxOfObjects(objs);
    const ref = this.refBox();
    const all = box && ref ? [Math.min(box[0], ref[0]), Math.min(box[1], ref[1]), Math.max(box[2], ref[2]), Math.max(box[3], ref[3])] : box || ref;
    if (all) { this.lastFit = "design"; this.fitBox(all); } else this.fitHoop();
  }

  /** Make the same fit again (the canvas changed size). */
  refit() { if (this.lastFit === "design") this.fitDesign(); else this.fitHoop(); }

  zoomAt(factor, sx, sy) {
    this.autoFit = false; // the person has taken the view over
    const k = clamp(this.view.k * factor, 0.4, 120);
    const f = k / this.view.k;
    this.view = { k, ox: sx - (sx - this.view.ox) * f, oy: sy - (sy - this.view.oy) * f };
    this.emitView();
    this.invalidate();
  }

  setZoom(k) { this.zoomAt(k / this.view.k, this.size.w / 2, this.size.h / 2); }

  /* ── what is where ────────────────────────────────────────────────── */

  refBox() {
    const r = this.props.reference;
    if (!r || !r.visible) return null;
    return [r.x, r.y, r.x + r.crop.w * r.mmPerPx, r.y + r.crop.h * r.mmPerPx];
  }

  selectedObjects() {
    const sel = new Set(this.props.selection || []);
    return (this.props.design?.objects || []).filter((o) => sel.has(o.id));
  }

  /** The handles of the current selection in the hoop: { corners (4 points for a single object), box, handles: {name: [x, y]}, rotate: [x, y], centre } or null. */
  selectionFrame() {
    const objs = this.selectedObjects();
    if (!objs.length) return null;
    let corners, centre;
    if (objs.length === 1) {
      const c = objectCorners(objs[0]);
      corners = c.c; centre = c.centre;
    } else {
      const b = boxOfObjects(objs);
      corners = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
      centre = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    }
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const handles = {
      nw: corners[0], n: mid(corners[0], corners[1]), ne: corners[1], e: mid(corners[1], corners[2]),
      se: corners[2], s: mid(corners[2], corners[3]), sw: corners[3], w: mid(corners[3], corners[0]),
    };
    // The rotate handle sits above the top edge, in the direction "up" of the box.
    const up = [handles.n[0] - centre[0], handles.n[1] - centre[1]];
    const ul = Math.hypot(up[0], up[1]) || 1;
    const off = ROTATE_OFFSET_PX / this.view.k;
    return { objs, corners, handles, centre, rotate: [handles.n[0] + (up[0] / ul) * off, handles.n[1] + (up[1] / ul) * off] };
  }

  hitHandle(sx, sy) {
    const frame = this.selectionFrame();
    if (!frame) return null;
    if (frame.objs.every((o) => o.locked)) return null;
    const near = (p, r = HANDLE_PX + 3) => { const [x, y] = this.toScreen(p[0], p[1]); return Math.abs(x - sx) <= r && Math.abs(y - sy) <= r; };
    const [rx, ry] = this.toScreen(frame.rotate[0], frame.rotate[1]);
    if (Math.hypot(rx - sx, ry - sy) <= HANDLE_PX + 4) return { kind: "rotate" };
    for (const h of HANDLES) if (near(frame.handles[h])) return { kind: "resize", handle: h };
    return null;
  }

  /* ── events ───────────────────────────────────────────────────────── */

  pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  onWheel(e) {
    e.preventDefault();
    const [sx, sy] = this.pos(e);
    if (e.shiftKey && !e.ctrlKey) {
      this.autoFit = false;
      this.view = { ...this.view, ox: this.view.ox - e.deltaY, oy: this.view.oy };
      this.emitView();
      this.invalidate();
      return;
    }
    const lines = e.deltaMode === 1 ? 16 : 1;
    const factor = Math.exp(-e.deltaY * lines * (e.ctrlKey ? 0.01 : 0.0015));
    this.zoomAt(factor, sx, sy);
  }

  onKeyDown(e) {
    if (e.code === "Space" && !this.isTyping(e)) {
      this.spaceDown = true; this.updateCursor();
      // Space pans here. This panel sits in a page that scrolls, where Space would also scroll the page away from under the pointer
      // (the first version of this tool lived in a page that never scrolled). Stop that while the canvas has the keyboard or the pointer,
      // and leave the key alone everywhere else on the page.
      if (e.target === this.canvas || this.pointerInside) e.preventDefault();
    }
  }
  onKeyUp(e) {
    if (e.code === "Space") { this.spaceDown = false; this.updateCursor(); }
  }
  isTyping(e) {
    const t = e.target;
    return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable || !!t.closest?.(".ksel"));
  }

  onDoubleClick(e) {
    if (this.props.tool === "trace" || this.props.tool === "pick") return; // the second click of a double click already closed the shape (or picked the area)
    const [sx, sy] = this.pos(e);
    if (this.props.tool === "points") { doublePoint(this, sx, sy); return; }
    const [x, y] = this.toWorld(sx, sy);
    const id = hitObject(this.props.design, x, y, 5 / this.view.k);
    if (id) this.props.hooks?.onOpen?.(id);
  }

  onPointerDown(e) {
    this.canvas.setPointerCapture?.(e.pointerId);
    const [sx, sy] = this.pos(e);
    this.pointers.set(e.pointerId, [sx, sy]);
    if (this.pointers.size === 2) { this.startPinch(); return; }
    if (this.pointers.size > 2) return;

    const tool = this.props.tool;
    const mode = this.props.mode;
    const panning = e.button === 1 || e.button === 2 || this.spaceDown || tool === "hand";
    if (panning) {
      // A right-click that does not move is a click (it opens the menu); one that moves is a pan.
      this.drag = { kind: "pan", sx, sy, ox: this.view.ox, oy: this.view.oy, click: e.button === 2 && e.pointerType !== "touch", moved: false };
      this.updateCursor();
      return;
    }
    if (e.button !== 0) return;

    const [x, y] = this.toWorld(sx, sy);

    if (canPull(this)) { pressHoops(this, x, y); return; }

    // The Picture tab: the picture itself is what moves and scales (and crops).
    if (mode === "picture" && this.props.reference?.visible) { this.downPicture(e, sx, sy, x, y); return; }

    // Pick tool: the area of the picture under the pointer becomes a shape.
    if (tool === "pick" && mode === "design") {
      this.hoverAreas(sx, sy, e);
      if (this.areaHover.length) this.props.hooks?.onPick?.(this.areaHover.slice(), e.shiftKey);
      this.drag = null;
      return;
    }

    // Edit points tool: the points of the selected shape.
    if (tool === "points" && mode === "design") { pressPoints(this, e, sx, sy, x, y); return; }

    if (tool === "knife" && mode === "design") { pressKnife(this, sx, sy, x, y); return; }
    if (tool === "measure" && mode === "design") { pressMeasure(this, x, y); return; }
    if (tool === "free" && mode === "design") { pressFree(this, x, y); return; }
    if (tool === "letters" && mode === "design") { pressLetters(this, e, sx, sy, x, y); return; }

    // Trace tool: a click puts a point (decided when the button comes up, so a finger that drags can move the view instead).
    if (tool === "trace" && mode === "design") {
      this.drag = { kind: "tracepoint", sx, sy, x, y, alt: e.altKey, touch: e.pointerType === "touch", moved: false };
      return;
    }

    if (tool === "rect" || tool === "ellipse") {
      this.props.hooks?.begin?.();
      this.drag = { kind: "create", tool, x0: x, y0: y, x1: x, y1: y, shift: e.shiftKey };
      return;
    }
    if (tool === "text") { this.props.hooks?.onCreateText?.(x, y); return; }
    if ((tool === "begin" || tool === "end") && mode === "design") { this.props.hooks?.onSewPlace?.(tool === "begin" ? "start" : "end", x, y); return; }
    if (tool === "stamp" && mode === "design") { this.props.hooks?.onStamp?.(x, y); return; }

    // Select tool.
    const handle = this.hitHandle(sx, sy);
    if (handle) {
      const frame = this.selectionFrame();
      this.props.hooks?.begin?.();
      this.drag = { kind: handle.kind, handle: handle.handle, start: this.selectedObjects(), frame, x0: x, y0: y };
      this.updateCursor(handle);
      return;
    }
    const id = hitObject(this.props.design, x, y, 4 / this.view.k);
    const selected = new Set(this.props.selection || []);
    if (id) {
      const mates = this.props.hooks?.mates?.([id], e.altKey) || [id]; // (its group, when it belongs to one; Alt: only the shape itself)
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        const next = new Set(selected), out = next.has(id);
        for (const m of mates) if (out) next.delete(m); else next.add(m);
        this.props.hooks?.onSelect?.([...next]);
        this.drag = null;
        return;
      }
      const stays = selected.has(id) && !e.altKey;
      if (!stays) this.props.hooks?.onSelect?.(mates);
      const ids = stays ? [...selected] : mates;
      const start = this.props.design.objects.filter((o) => ids.includes(o.id));
      this.props.hooks?.begin?.();
      this.drag = { kind: "move", start, x0: x, y0: y, moved: false };
      return;
    }
    // Empty space: a box that selects (touch: pan instead, so a finger can move around).
    if (e.pointerType === "touch") { this.drag = { kind: "pan", sx, sy, ox: this.view.ox, oy: this.view.oy }; return; }
    if (!(e.shiftKey)) this.props.hooks?.onSelect?.([]);
    this.drag = { kind: "marquee", x0: x, y0: y, base: e.shiftKey ? [...selected] : [] };
    this.marquee = [x, y, x, y];
    this.invalidate();
  }

  downPicture(e, sx, sy, x, y) {
    const ref = this.props.reference;
    const box = this.refBox();
    if (this.props.crop) {
      // Crop box handles.
      const h = this.hitBoxHandle(box, sx, sy);
      if (h) { this.props.hooks?.onCropStart?.(); this.drag = { kind: "crop", handle: h, x0: x, y0: y, crop: { ...ref.crop }, ref: { ...ref } }; return; }
    } else {
      const h = this.hitBoxHandle(box, sx, sy, true);
      if (h) { this.props.hooks?.onRefStart?.(); this.drag = { kind: "refscale", handle: h, ref: { ...ref }, box }; return; }
    }
    if (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && !this.props.crop) {
      this.props.hooks?.onRefStart?.();
      this.drag = { kind: "refmove", x0: x, y0: y, ref: { ...ref } };
    }
  }

  hitBoxHandle(box, sx, sy, cornersOnly = false) {
    if (!box) return null;
    const mid = (a, b) => (a + b) / 2;
    const pts = {
      nw: [box[0], box[1]], ne: [box[2], box[1]], se: [box[2], box[3]], sw: [box[0], box[3]],
      n: [mid(box[0], box[2]), box[1]], s: [mid(box[0], box[2]), box[3]], e: [box[2], mid(box[1], box[3])], w: [box[0], mid(box[1], box[3])],
    };
    for (const [name, p] of Object.entries(pts)) {
      if (cornersOnly && name.length === 1) continue;
      const [x, y] = this.toScreen(p[0], p[1]);
      if (Math.abs(x - sx) <= HANDLE_PX + 3 && Math.abs(y - sy) <= HANDLE_PX + 3) return name;
    }
    return null;
  }

  /** A second finger came down in the middle of an edit: close that edit (a pinch takes over), so the history is not left open. */
  abandonDrag() {
    const d = this.drag;
    if (!d) return;
    const hooks = this.props.hooks;
    if (d.kind === "move" || d.kind === "resize" || d.kind === "rotate") hooks?.end?.();
    else if (d.kind === "create") hooks?.cancel?.();
    else if (d.kind === "refmove" || d.kind === "refscale") hooks?.onRefEnd?.();
    else if (d.kind === "crop") hooks?.onCropEnd?.();
    else if (isPointDrag(d)) hooks?.points?.cancel();
    this.guides = [];
    this.marquee = null;
    this.drag = null;
    this.invalidate();
  }

  startPinch() {
    this.abandonDrag();
    const pts = [...this.pointers.values()];
    this.drag = {
      kind: "pinch",
      dist: Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) || 1,
      mid: [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2],
    };
  }

  onPointerMove(e) {
    const [sx, sy] = this.pos(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, [sx, sy]);
    const d = this.drag;
    if (this.cursorEl) { const [cx, cy] = this.toWorld(sx, sy); this.cursorEl.textContent = `${cx.toFixed(1)}, ${cy.toFixed(1)} mm`; }
    if (!d) { this.updateHover(sx, sy, e); return; }
    const hooks = this.props.hooks;
    const [x, y] = this.toWorld(sx, sy);

    if (d.kind === "pinch" && this.pointers.size >= 2) {
      const pts = [...this.pointers.values()];
      const dist = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) || 1;
      const mid = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
      this.autoFit = false;
      this.view = { ...this.view, ox: this.view.ox + (mid[0] - d.mid[0]), oy: this.view.oy + (mid[1] - d.mid[1]) };
      this.zoomAt(dist / d.dist, mid[0], mid[1]);
      d.dist = dist; d.mid = mid;
      return;
    }
    if (d.kind === "pan") {
      if (d.click && !d.moved) { if (Math.hypot(sx - d.sx, sy - d.sy) < CLICK_PX) return; d.moved = true; } // still a right-click
      this.autoFit = false;
      this.view = { ...this.view, ox: d.ox + (sx - d.sx), oy: d.oy + (sy - d.sy) };
      this.emitView();
      this.invalidate();
      return;
    }
    if (d.kind === "tracepoint") {
      if (!d.moved && Math.hypot(sx - d.sx, sy - d.sy) > CLICK_PX) {
        d.moved = true;
        if (d.touch) {
          // A finger that drags moves the view (from where it first touched, so there is no jump).
          this.drag = { kind: "pan", sx: d.sx, sy: d.sy, ox: this.view.ox, oy: this.view.oy };
          this.autoFit = false;
          this.view = { ...this.view, ox: this.drag.ox + (sx - d.sx), oy: this.drag.oy + (sy - d.sy) };
          this.emitView();
          this.invalidate();
        }
      }
      return;
    }
    if (d.kind === "move") {
      let dx = x - d.x0, dy = y - d.y0;
      if (!d.moved && Math.hypot(dx, dy) * this.view.k < 3) return; // a click, not a drag
      d.moved = true;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      ({ dx, dy } = this.snapMove(d.start, dx, dy, e.altKey));
      const ids = new Map(d.start.map((o) => [o.id, o]));
      hooks?.live?.((cur) => ({ ...cur, objects: cur.objects.map((o) => (ids.has(o.id) ? moveObject(ids.get(o.id), dx, dy) : o)) }));
      return;
    }
    if (isPointDrag(d)) { dragPoints(this, d, sx, sy, x, y, e); return; }
    if (d.kind === "knife") { dragKnife(this, d, x, y, e); return; }
    if (d.kind === "measure") { dragMeasure(this, x, y, e); return; }
    if (d.kind === "free") { dragFree(this, d, x, y); return; }
    if (d.kind === "letters") { dragLetters(this, d, sx, sy, x, y, e); return; }
    if (d.kind === "hoops") { dragHoops(this, d, x, y, e); return; }
    if (d.kind === "resize") { this.dragResize(d, x, y, e); return; }
    if (d.kind === "rotate") { this.dragRotate(d, x, y, e); return; }
    if (d.kind === "marquee") {
      this.marquee = [d.x0, d.y0, x, y];
      const rect = [Math.min(d.x0, x), Math.min(d.y0, y), Math.max(d.x0, x), Math.max(d.y0, y)];
      const inside = x >= d.x0;
      const ids = objectsInRect(this.props.design, rect, inside);
      hooks?.onSelect?.([...new Set([...d.base, ...(hooks.mates?.(ids, e.altKey) || ids)])]);
      this.invalidate();
      return;
    }
    if (d.kind === "create") {
      d.x1 = x; d.y1 = y; d.shift = e.shiftKey;
      this.invalidate();
      return;
    }
    if (d.kind === "refmove") {
      hooks?.onRefLive?.({ ...d.ref, x: d.ref.x + (x - d.x0), y: d.ref.y + (y - d.y0) });
      return;
    }
    if (d.kind === "refscale") {
      const r = d.ref, b = d.box;
      const ax = d.handle.includes("w") ? b[2] : b[0], ay = d.handle.includes("n") ? b[3] : b[1];
      const w0 = b[2] - b[0], h0 = b[3] - b[1];
      const k = Math.max(0.05, Math.max(Math.abs(x - ax) / w0, Math.abs(y - ay) / h0));
      const mm = r.mmPerPx * k;
      const nx = d.handle.includes("w") ? ax - r.crop.w * mm : ax;
      const ny = d.handle.includes("n") ? ay - r.crop.h * mm : ay;
      hooks?.onRefLive?.({ ...r, mmPerPx: mm, x: nx, y: ny });
      return;
    }
    if (d.kind === "crop") { this.dragCrop(d, x, y); return; }
  }

  dragCrop(d, x, y) {
    const r = d.ref;
    const mm = r.mmPerPx;
    // The pointer in source pixels.
    const px = (x - r.x) / mm + d.crop.x, py = (y - r.y) / mm + d.crop.y;
    const c = { ...d.crop };
    const right = d.crop.x + d.crop.w, bottom = d.crop.y + d.crop.h;
    const minPx = 8;
    if (d.handle.includes("w")) { c.x = clamp(px, 0, right - minPx); c.w = right - c.x; }
    if (d.handle.includes("e")) { c.w = clamp(px - c.x, minPx, r.srcW - c.x); }
    if (d.handle.includes("n")) { c.y = clamp(py, 0, bottom - minPx); c.h = bottom - c.y; }
    if (d.handle.includes("s")) { c.h = clamp(py - c.y, minPx, r.srcH - c.y); }
    this.props.hooks?.onCropLive?.({ ...r, crop: c, x: r.x + (c.x - d.crop.x) * mm, y: r.y + (c.y - d.crop.y) * mm });
  }

  dragResize(d, x, y, e) {
    const hooks = this.props.hooks;
    const keep = !e.shiftKey; // corners keep the proportions unless Shift is held
    if (d.start.length === 1) {
      const o0 = d.start[0];
      const next = resizeByHandle(o0, d.handle, x, y, keep && d.handle.length === 2);
      hooks?.live?.((cur) => ({ ...cur, objects: cur.objects.map((o) => (o.id === o0.id ? next : o)) }));
      return;
    }
    // A group: scale about the opposite side of the group's box.
    const b = boxOfObjects(d.start);
    const hx = d.handle.includes("w") ? -1 : d.handle.includes("e") ? 1 : 0, hy = d.handle.includes("n") ? -1 : d.handle.includes("s") ? 1 : 0;
    const ax = hx > 0 ? b[0] : hx < 0 ? b[2] : (b[0] + b[2]) / 2, ay = hy > 0 ? b[1] : hy < 0 ? b[3] : (b[1] + b[3]) / 2;
    const hxw = hx > 0 ? b[2] : hx < 0 ? b[0] : (b[0] + b[2]) / 2, hyw = hy > 0 ? b[3] : hy < 0 ? b[1] : (b[1] + b[3]) / 2;
    let a = hx ? (x - ax) / (hxw - ax || 1) : 1, c = hy ? (y - ay) / (hyw - ay || 1) : 1;
    if (keep && hx && hy) { const k = Math.max(Math.abs(a), Math.abs(c)); a = Math.sign(a || 1) * k; c = Math.sign(c || 1) * k; }
    if (Math.abs(a) < 0.02) a = 0.02 * (a < 0 ? -1 : 1);
    if (Math.abs(c) < 0.02) c = 0.02 * (c < 0 ? -1 : 1);
    const ids = new Map(d.start.map((o) => [o.id, o]));
    hooks?.live?.((cur) => ({ ...cur, objects: cur.objects.map((o) => (ids.has(o.id) ? scaleObjectAbout(ids.get(o.id), a, c, ax, ay) : o)) }));
  }

  dragRotate(d, x, y, e) {
    const hooks = this.props.hooks;
    const centre = d.frame.centre;
    let deg = (Math.atan2(y - centre[1], x - centre[0]) * 180) / Math.PI - (Math.atan2(d.y0 - centre[1], d.x0 - centre[0]) * 180) / Math.PI;
    if (e.shiftKey) {
      // Snap the object's final turn to 15 degrees when there is one object; for a group snap the turn made.
      const base = d.start.length === 1 ? d.start[0].transform.rot : 0;
      deg = Math.round((base + deg) / 15) * 15 - base;
    }
    const ids = new Map(d.start.map((o) => [o.id, o]));
    hooks?.live?.((cur) => ({ ...cur, objects: cur.objects.map((o) => (ids.has(o.id) ? rotateObjectAbout(ids.get(o.id), deg, centre[0], centre[1]) : o)) }));
  }

  /** The move, nudged so edges and centres line up with the hoop and the other objects; remembers the guide lines to draw. */
  snapMove(start, dx, dy, off) {
    this.guides = [];
    if (off) return { dx, dy };
    const box = boxOfObjects(start);
    const tol = SNAP_PX / this.view.k;
    const others = this.props.design.objects.filter((o) => o.visible && !start.some((s) => s.id === o.id));
    const hoop = this.props.design.hoop;
    const xs = [-hoop.w / 2, 0, hoop.w / 2], ys = [-hoop.h / 2, 0, hoop.h / 2];
    for (const o of others) {
      const b = objectBox(o);
      xs.push(b[0], (b[0] + b[2]) / 2, b[2]);
      ys.push(b[1], (b[1] + b[3]) / 2, b[3]);
    }
    const mine = (b) => ({ x: [b[0] + dx, (b[0] + b[2]) / 2 + dx, b[2] + dx], y: [b[1] + dy, (b[1] + b[3]) / 2 + dy, b[3] + dy] });
    const m = mine(box);
    let bx = null, by = null;
    for (const v of m.x) for (const t of xs) { const dd = t - v; if (Math.abs(dd) <= tol && (!bx || Math.abs(dd) < Math.abs(bx.d))) bx = { d: dd, at: t }; }
    for (const v of m.y) for (const t of ys) { const dd = t - v; if (Math.abs(dd) <= tol && (!by || Math.abs(dd) < Math.abs(by.d))) by = { d: dd, at: t }; }
    if (bx) { dx += bx.d; this.guides.push({ axis: "x", at: bx.at }); }
    if (by) { dy += by.d; this.guides.push({ axis: "y", at: by.at }); }
    return { dx, dy };
  }

  onPointerUp(e) {
    this.pointers.delete(e.pointerId);
    this.canvas.releasePointerCapture?.(e.pointerId);
    const d = this.drag;
    if (this.pointers.size === 1 && d?.kind === "pinch") { this.drag = null; return; }
    if (this.pointers.size > 0) return;
    this.drag = null;
    this.guides = [];
    this.marquee = null;
    const hooks = this.props.hooks;
    if (!d) return;
    if (d.kind === "move" || d.kind === "resize" || d.kind === "rotate") hooks?.end?.();
    else if (d.kind === "create") {
      // Same box as the preview shows: from where the drag began, as a square when Shift is held (toward wherever the pointer went).
      let sw = d.x1 - d.x0, sh = d.y1 - d.y0;
      if (d.shift) { const m = Math.max(Math.abs(sw), Math.abs(sh)); sw = Math.sign(sw || 1) * m; sh = Math.sign(sh || 1) * m; }
      const x0 = Math.min(d.x0, d.x0 + sw), y0 = Math.min(d.y0, d.y0 + sh);
      const w = Math.abs(sw), h = Math.abs(sh);
      hooks?.cancel?.();
      if (w * this.view.k > 6 && h * this.view.k > 6) hooks?.onCreateShape?.(d.tool, [x0, y0, x0 + w, y0 + h]);
      else hooks?.onCreateShape?.(d.tool, null, [d.x0, d.y0]); // a click: the page makes a shape of its usual size there
    } else if (d.kind === "refmove" || d.kind === "refscale") hooks?.onRefEnd?.();
    else if (d.kind === "crop") hooks?.onCropEnd?.();
    else if (d.kind === "knife") { if (e.type === "pointerup") dropKnife(this, d); }
    else if (d.kind === "free") { if (e.type === "pointerup") dropFree(this, d); }
    else if (d.kind === "letters") dropLetters(this);
    else if (d.kind === "hoops") { if (e.type === "pointerup") dropHoops(this, d); }
    else if (isPointDrag(d)) { if (e.type === "pointerup") dropPoints(this, d); else hooks?.points?.cancel(); }
    else if (d.kind === "tracepoint") { if (!d.moved && e.type === "pointerup") this.tracePress(d); }
    else if (d.kind === "pan" && d.click && !d.moved && e.type === "pointerup") this.openMenuAt(e, d.sx, d.sy);
    else if (d.kind === "pan" && d.click && d.moved) {
      // Windows sends "contextmenu" when the right button comes up, to whatever is under the pointer: after a right-drag that
      // ended over the list of objects, that would open that row's menu. The next one, a moment from now, is not wanted.
      const swallow = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
      window.addEventListener("contextmenu", swallow, true);
      setTimeout(() => window.removeEventListener("contextmenu", swallow, true), 300);
    }
    this.updateCursor();
    this.invalidate();
  }

  /** A click with the trace tool: on the first point (or the last, as a double click does) it closes the shape, anywhere else it adds a point. */
  tracePress(d) {
    const hooks = this.props.hooks;
    const pts = this.props.trace?.pts || [];
    const near = (p, px) => { const [qx, qy] = this.toScreen(p[0], p[1]); return Math.hypot(qx - d.sx, qy - d.sy) <= px; };
    // The second click of a double click on the first point has just closed the shape: it does not start the next one.
    const c = this.lastClose;
    if (c && performance.now() - c.t < 400 && Math.hypot(c.sx - d.sx, c.sy - d.sy) <= 12) return;
    // A shape is closed at its first point; a line may be too, or it ends where it is clicked twice; satin by pairs ends there as well.
    const as = this.traceKind(), least = as === "line" ? 2 : 3, round = pts.length >= 3 && as !== "pairs" && !this.props.trace?.of && near(pts[0], TRACE_CLOSE_PX);
    if (round || (pts.length >= least && near(pts[pts.length - 1], CLICK_PX))) {
      this.lastClose = { t: performance.now(), sx: d.sx, sy: d.sy };
      hooks?.onTraceFinish?.(round);
      return;
    }
    if (pts.length && near(pts[pts.length - 1], CLICK_PX)) return; // a second click on the same spot is not a second point
    hooks?.onTraceAdd?.([d.x, d.y, (this.props.traceCurve ? 1 : 0) ^ (d.alt ? 1 : 0)]); // Alt gives the other kind of point for this one click
  }

  /** What the points make: "shape", "line" or "pairs". */
  traceKind() { return this.props.trace?.of ? "line" : this.props.traceAs || "shape"; }

  /** A right-click that did not move: ask the page for the menu of what is under it (a shape, else the picture). */
  openMenuAt(e, sx, sy) {
    const p = this.props;
    if (p.tool === "trace" || p.tool === "pick" || p.mode === "stitches") return;
    const [x, y] = this.toWorld(sx, sy);
    let target = null;
    if (p.mode === "design") {
      const id = hitObject(p.design, x, y, 4 / this.view.k);
      if (id) target = { kind: "object", id };
    }
    if (!target) {
      const box = this.refBox();
      if (box && x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]) target = { kind: "picture" };
    }
    if (!target && p.mode === "design") target = { kind: "cloth" };
    if (target) p.hooks?.onMenu?.({ ...target, x: e.clientX, y: e.clientY });
  }

  /** The areas of the picture a click here would take: the one under the pointer and the close colours joined to it, or (with Ctrl) every one of its colour. */
  hoverAreas(sx, sy, e) {
    const a = this.props.areas;
    let ids = [];
    if (a) {
      const [x, y] = this.toWorld(sx, sy), i = a.set.at((x - a.x) / a.mmPerPx, (y - a.y) / a.mmPerPx);
      ids = e && (e.ctrlKey || e.metaKey) ? a.set.alike(i) : a.set.group(i, a.reach);
    }
    if (ids.join() !== this.areaHover.join()) { this.areaHover = ids; this.invalidate(); }
    return ids.length > 0;
  }

  drawAreas() {
    const p = this.props, a = p.areas;
    if (p.tool !== "pick" || p.mode !== "design" || !a || !this.areaHover.length) return;
    const { ctx } = this, k = this.view.k * a.mmPerPx, [sx, sy] = this.toScreen(a.x, a.y);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(k, k);
    ctx.lineJoin = "round";
    ctx.fillStyle = this.theme().accent;
    for (const i of this.areaHover) {
      if (!a.set.list[i]) continue;
      const path = a.set.path(i);
      ctx.globalAlpha = 0.35; ctx.fill(path, "evenodd");
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3.5 / k; ctx.stroke(path);
      ctx.strokeStyle = this.theme().accent; ctx.lineWidth = 1.5 / k; ctx.stroke(path);
    }
    ctx.restore();
  }

  updateHover(sx, sy, e) {
    const mode = this.props.mode;
    let cursor = "";
    if (this.spaceDown || this.props.tool === "hand") cursor = "grab";
    else if (canPull(this)) cursor = hoverHoops(this, sx, sy);
    else if (mode === "picture") {
      const box = this.refBox();
      const h = box && this.hitBoxHandle(box, sx, sy, !this.props.crop);
      cursor = h ? CURSORS[h] : box && !this.props.crop && this.inBox(box, sx, sy) ? "move" : "default";
    } else if (this.props.tool === "trace") {
      const [x, y] = this.toWorld(sx, sy);
      this.tracePointer = [x, y];
      const pts = this.props.trace?.pts || [];
      const [fx, fy] = pts.length ? this.toScreen(pts[0][0], pts[0][1]) : [Infinity, Infinity];
      cursor = pts.length >= 3 && Math.hypot(fx - sx, fy - sy) <= TRACE_CLOSE_PX ? "pointer" : "crosshair";
      if (pts.length) this.invalidate();
    } else if (this.props.tool === "pick") cursor = this.hoverAreas(sx, sy, e) ? "pointer" : "default";
    else if (this.props.tool === "points" && mode === "design") cursor = hoverPoints(this, sx, sy);
    else if (this.props.tool === "letters" && mode === "design") cursor = hoverLetters(this, sx, sy);
    else if (this.props.tool === "rect" || this.props.tool === "ellipse") cursor = "crosshair";
    else if (this.props.tool === "text") cursor = "text";
    else if (["begin", "end", "measure", "free"].includes(this.props.tool)) cursor = "crosshair";
    else if (this.props.tool === "stamp") { cursor = "copy"; this.stampAt = this.toWorld(sx, sy); this.invalidate(); }
    else {
      const h = this.hitHandle(sx, sy);
      if (h?.kind === "rotate") cursor = "grab";
      else if (h) cursor = CURSORS[h.handle];
      else {
        const [x, y] = this.toWorld(sx, sy);
        const id = hitObject(this.props.design, x, y, 4 / this.view.k);
        if (id !== this.hover) { this.hover = id; this.invalidate(); }
        cursor = id ? "move" : "default";
      }
    }
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
  }

  inBox(box, sx, sy) {
    const [x, y] = this.toWorld(sx, sy);
    return x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];
  }

  updateCursor(handle) {
    const d = this.drag;
    if (d?.kind === "pan") this.canvas.style.cursor = "grabbing";
    else if (handle) this.canvas.style.cursor = handle.kind === "rotate" ? "grabbing" : CURSORS[handle.handle];
    else this.canvas.style.cursor = this.spaceDown || this.props.tool === "hand" ? "grab" : "";
  }

  /* ── drawing ──────────────────────────────────────────────────────── */

  theme() {
    if (this.themeCache) return this.themeCache;
    const cs = getComputedStyle(this.canvas);
    const get = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
    this.themeCache = {
      ink: get("--kb-ink", "#0a1c14"),
      ink3: get("--kb-ink-3", "#5b6a62"),
      accent: get("--kb-accent", "#1f6e4c"),
      line: get("--kb-line-hi", "rgba(15,46,34,.2)"),
      well: get("--kb-well", "#e6ebe4"),
    };
    return this.themeCache;
  }

  draw() {
    this.dirty = false;
    const { ctx } = this;
    const { w, h, dpr } = this.size;
    const p = this.props;
    const design = p.design;
    if (!design) return;
    const th = this.theme();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { k, ox, oy } = this.view;

    // The table, then the fabric inside the hoop.
    const hoop = design.hoop;
    const [hx, hy] = this.toScreen(-hoop.w / 2, -hoop.h / 2);
    ctx.fillStyle = p.fabricColor || "#f4f1ea";
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.18)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 4;
    ctx.fillRect(hx, hy, hoop.w * k, hoop.h * k);
    ctx.restore();
    ctx.fillStyle = p.fabricColor || "#f4f1ea";
    ctx.fillRect(hx, hy, hoop.w * k, hoop.h * k);

    // Grid (10 mm, stronger every 50 mm) inside the hoop, only when it is not too dense.
    if (p.showGrid && k >= 3) this.drawGrid(hoop);

    ctx.save();
    ctx.beginPath();
    ctx.rect(hx, hy, hoop.w * k, hoop.h * k);
    ctx.clip();
    // Reference picture.
    if (p.reference && p.reference.visible && p.refImage && p.mode !== "stitches") this.drawReference();
    // The shapes (see-through while tracing, so the picture shows through them).
    const mode = p.mode;
    const tracing = (p.tool === "trace" || p.tool === "pick") && mode === "design";
    // While designing, the stitches themselves stand for the shapes, as long as they lie where the shapes are.
    const sewn = mode === "design" && p.showSewn && p.tool !== "trace" && this.stitchesFit();
    if (!sewn && (mode !== "stitches" || p.showShapes)) this.drawObjects(mode === "stitches" ? 0.18 : mode === "picture" ? 0.55 : p.tool === "trace" && tracing ? 0.5 : 1, mode === "picture");
    // The stitches.
    if ((mode === "stitches" && p.stitches) || sewn) this.drawStitches();
    ctx.restore();

    // The hoop's edge and centre marks.
    ctx.strokeStyle = th.line;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(hx + 0.5, hy + 0.5, hoop.w * k, hoop.h * k);
    ctx.setLineDash([]);
    const [cx, cy] = this.toScreen(0, 0);
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy); ctx.lineTo(cx + 6, cy); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx, cy + 6);
    ctx.stroke();

    if (p.showRulers) this.drawRulers(hoop);
    if (p.parts) drawHoopings(this);
    if (mode === "picture") this.drawPictureHandles();
    else if (mode === "design" && p.tool === "points") drawPoints(this);
    else if (mode === "design" && p.tool === "letters") drawLetters(this);
    else if (mode === "design" && p.tool === "knife") { this.drawSelection(); drawKnife(this); }
    else if (mode !== "stitches" && !tracing) this.drawSelection();
    this.drawGuides();
    this.drawMarquee();
    this.drawCreate();
    this.drawTrace();
    this.drawAreas();
    if (mode === "design" && p.stamp && this.stampAt) this.drawStamp(p.stamp, this.stampAt);
    if (mode === "design") this.drawSewPlaces();
    if (mode === "design" && p.tool === "free") drawFree(this);
    if (mode === "design" && p.tool === "measure") drawMeasure(this); else this.measured = null;
  }

  /** Where the chosen shapes begin and end, when a person has said so. */
  drawSewPlaces() {
    const { ctx } = this, { design, selection } = this.props;
    for (const o of design.objects) {
      if (!o.sew || !selection.includes(o.id)) continue;
      const m = objectMatrix(o);
      for (const [key, word, color] of [["start", "Begin", "#1f7a4d"], ["end", "End", "#b3402a"]]) {
        const p = o.sew[key];
        if (!p) continue;
        const [x, y] = this.toScreen(m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]);
        ctx.save();
        ctx.beginPath(); ctx.arc(x, y, 5.5, 0, 2 * Math.PI);
        ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
        ctx.font = "600 11px system-ui, sans-serif"; ctx.textBaseline = "middle"; ctx.lineWidth = 3; ctx.lineJoin = "round";
        ctx.strokeText(word, x + 10, y); ctx.fillText(word, x + 10, y);
        ctx.restore();
      }
    }
  }

  /** The drawing the stamp tool would put down, under the pointer. */
  drawStamp({ art, size, turn }, at) {
    const { ctx } = this, a = (turn * Math.PI) / 180, c = Math.cos(a) * size, s = Math.sin(a) * size;
    ctx.save();
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.beginPath();
    motifOf(this.props.drawing ? this.props.drawing(art) : art).pts.forEach(([u, v], i) => { const [px, py] = this.toScreen(at[0] + u * c - v * s, at[1] + u * s + v * c); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = this.theme().accent; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.restore();
  }

  drawGrid(hoop) {
    const { ctx } = this;
    const { k } = this.view;
    const step = k >= 12 ? 5 : 10;
    ctx.save();
    ctx.lineWidth = 1;
    for (let x = Math.ceil(-hoop.w / 2 / step) * step; x <= hoop.w / 2; x += step) {
      const major = Math.round(x) % 50 === 0;
      ctx.strokeStyle = major ? "rgba(60,70,90,.20)" : "rgba(60,70,90,.09)";
      const [sx, sy0] = this.toScreen(x, -hoop.h / 2), [, sy1] = this.toScreen(x, hoop.h / 2);
      ctx.beginPath(); ctx.moveTo(Math.round(sx) + 0.5, sy0); ctx.lineTo(Math.round(sx) + 0.5, sy1); ctx.stroke();
    }
    for (let y = Math.ceil(-hoop.h / 2 / step) * step; y <= hoop.h / 2; y += step) {
      const major = Math.round(y) % 50 === 0;
      ctx.strokeStyle = major ? "rgba(60,70,90,.20)" : "rgba(60,70,90,.09)";
      const [sx0, sy] = this.toScreen(-hoop.w / 2, y), [sx1] = this.toScreen(hoop.w / 2, y);
      ctx.beginPath(); ctx.moveTo(sx0, Math.round(sy) + 0.5); ctx.lineTo(sx1, Math.round(sy) + 0.5); ctx.stroke();
    }
    ctx.restore();
  }

  drawRulers(hoop) {
    const { ctx } = this;
    const { k } = this.view;
    const { w, h } = this.size;
    const th = this.theme();
    const nice = [1, 2, 5, 10, 20, 50, 100];
    const step = nice.find((n) => n * k >= 46) || 100;
    ctx.save();
    ctx.font = '500 11.5px "Geist", system-ui, sans-serif'; // the app's face (the website's own is a serif)
    ctx.fillStyle = th.ink3;
    ctx.strokeStyle = th.line;
    ctx.lineWidth = 1;
    ctx.textBaseline = "top";
    // Along the top edge of the canvas.
    const [wx0] = this.toWorld(0, 0), [wx1] = this.toWorld(w, 0);
    for (let x = Math.ceil(wx0 / step) * step; x <= wx1; x += step) {
      const [sx] = this.toScreen(x, 0);
      ctx.beginPath(); ctx.moveTo(Math.round(sx) + 0.5, 0); ctx.lineTo(Math.round(sx) + 0.5, 6); ctx.stroke();
      ctx.fillText(String(Math.round(x * 10) / 10), sx + 3, 6);
    }
    const [, wy0] = this.toWorld(0, 0), [, wy1] = this.toWorld(0, h);
    ctx.textBaseline = "alphabetic";
    for (let y = Math.ceil(wy0 / step) * step; y <= wy1; y += step) {
      const [, sy] = this.toScreen(0, y);
      ctx.beginPath(); ctx.moveTo(0, Math.round(sy) + 0.5); ctx.lineTo(6, Math.round(sy) + 0.5); ctx.stroke();
      ctx.save();
      ctx.translate(8, sy - 3);
      ctx.fillText(String(Math.round(y * 10) / 10), 0, 0);
      ctx.restore();
    }
    ctx.restore();
    void hoop;
  }

  drawReference() {
    const { ctx } = this;
    const r = this.props.reference;
    const img = this.props.refImage;
    // (sewn as a photograph it has a shape of its own: behind the stitches it would only make them look better than they are)
    if (this.props.mode === "design" && this.props.tool !== "pick" && this.props.tool !== "trace" && this.props.design.objects.some((o) => o.photo && o.source === "image" && o.visible)) return;
    const [x, y] = this.toScreen(r.x, r.y);
    const w = r.crop.w * r.mmPerPx * this.view.k, h = r.crop.h * r.mmPerPx * this.view.k;
    ctx.save();
    // Faint behind the shapes, as clear as it was set in the Picture tab while tracing over it.
    // (and half as clear while areas are picked from it, so what is stitched already stands out)
    ctx.globalAlpha = this.props.tool === "pick" && this.props.mode === "design" ? (r.opacity ?? 1) * 0.5 : this.props.mode === "picture" || this.props.tool === "trace" ? r.opacity ?? 1 : Math.min(r.opacity ?? 1, 0.35);
    if (this.props.crop) {
      // While cropping, show all of the picture dimmed, and the part kept at full strength.
      const fx = r.x - r.crop.x * r.mmPerPx, fy = r.y - r.crop.y * r.mmPerPx;
      const [ax, ay] = this.toScreen(fx, fy);
      ctx.globalAlpha = 0.3;
      ctx.drawImage(img, ax, ay, r.srcW * r.mmPerPx * this.view.k, r.srcH * r.mmPerPx * this.view.k);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(img, r.crop.x, r.crop.y, r.crop.w, r.crop.h, x, y, w, h);
    ctx.restore();
  }

  /** Path of an object's rings in screen space (closed shapes; `open`: lines, left open). */
  pathOf(rings, m, open = false) {
    const { k, ox, oy } = this.view;
    const path = new Path2D();
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const px = ring[i][0], py = ring[i][1];
        const wx = m[0] * px + m[2] * py + m[4], wy = m[1] * px + m[3] * py + m[5];
        if (i === 0) path.moveTo(wx * k + ox, wy * k + oy); else path.lineTo(wx * k + ox, wy * k + oy);
      }
      if (!open) path.closePath();
    }
    return path;
  }

  drawObjects(alpha, outlineOnly) {
    const { ctx } = this;
    const objs = this.props.design.objects;
    ctx.save();
    for (const o of objs) {
      if (!o.visible) continue;
      const t = o.transform;
      const r = (t.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
      const m = [c * t.sx, s * t.sx, -s * t.sy, c * t.sy, t.x, t.y];
      const path = this.pathOf(o.rings, m, o.open);
      if (o.photo) { this.drawPhoto(o, m, path, alpha, outlineOnly); continue; }
      const piece = piecesOf(o).find((p) => p.what !== "cord"); // (cloth is shown as cloth, a hole as what is under it)
      if (o.fill.type !== "none" && !o.open) { // (open lines are only ever sewn along their outline: a fill is never drawn for them)
        if (outlineOnly) {
          // A dark line with a light one inside it shows on any picture, whatever the shape's own colour is.
          ctx.globalAlpha = 0.95;
          ctx.strokeStyle = "rgba(10,28,20,.7)";
          ctx.lineWidth = 3;
          ctx.stroke(path);
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.2;
          ctx.stroke(path);
        } else {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = piece ? piece.color || HOLE : o.fill.color;
          ctx.fill(path, "evenodd");
        }
      }
      if (o.stroke && o.stroke.type !== "none" && !outlineOnly) {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = o.stroke.color;
        const more = lineStitch(o.stroke.type);
        const widthMm = more ? more.extent(settingsFor(more, o.stroke.params && o.stroke.params[o.stroke.type])) : o.stroke.type === "satin" ? o.stroke.width : 0.5;
        ctx.lineWidth = Math.max(1, widthMm * this.view.k);
        ctx.stroke(path);
      }
    }
    ctx.restore();
  }

  /** A photograph as the picture it is (its stitches are drawn elsewhere). */
  drawPhoto(o, m, path, alpha, outlineOnly) {
    const { ctx } = this, { k, ox, oy } = this.view, p = o.photo;
    if (outlineOnly) return;
    const pics = this.photos || (this.photos = new Map());
    let c = pics.get(p.rgb);
    if (!c) {
      const rgb = unpackBytes(p.rgb), bare = p.bare ? unpackBytes(p.bare) : null, img = new ImageData(p.w, p.h);
      for (let i = 0; i < p.w * p.h; i++) { for (let q = 0; q < 3; q++) img.data[i * 4 + q] = rgb[i * 3 + q]; img.data[i * 4 + 3] = bare && (bare[i >> 3] >> (i & 7)) & 1 ? 0 : 255; }
      c = document.createElement("canvas");
      c.width = p.w; c.height = p.h;
      c.getContext("2d").putImageData(img, 0, 0);
      pics.set(p.rgb, c);
      if (pics.size > 4) pics.delete(pics.keys().next().value);
    }
    const b = bboxOf(o.rings);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.clip(path, "evenodd");
    ctx.transform(k, 0, 0, k, ox, oy);
    ctx.transform(...m);
    ctx.drawImage(c, b[0], b[1], b[2] - b[0], b[3] - b[1]);
    ctx.restore();
  }

  /**
   * The stitches live on a layer of their own, a picture the size of the canvas, drawn once and then just placed. Stroking a
   * hundred thousand threads takes a good while on a computer without a graphics card, so it is done only when the stitches or
   * the view change, never for a hover or a selection. While the view is moving (the wheel, a pan) the old layer is
   * stretched and shifted to follow, and a sharp one is drawn a moment after it stops. The player adds only the stitches
   * that are new.
   */
  stitchLayer(st, upto) {
    // A layer of hundreds of thousands of stitches is drawn a slice at a time, a frame apart, so the page stays alive while it fills in (one
    // stroke of a million threads is a pause of a second or more on a computer without a graphics card).
    const SLICE = 120000;
    const { w, h, dpr } = this.size;
    const { k, ox, oy } = this.view;
    let L = this.layer;
    const sameBase = L && L.flat === st.flat && L.dpr === dpr && L.w === w && L.h === h && L.showJumps === !!this.props.showJumps;
    if (!sameBase) {
      const canvas = L?.canvas || document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      L = { canvas, flat: st.flat, dpr, w, h, showJumps: !!this.props.showJumps, k: 0, ox: 0, oy: 0, upto: -1, state: null, stale: false };
      this.layer = L;
    }
    const moved = L.k !== k || L.ox !== ox || L.oy !== oy;
    if (L.upto < 0 || (moved && (this.props.simPos != null || L.upto !== upto))) {
      this.paintStitches(L, st, 0, Math.min(upto, SLICE), true);
    } else if (moved) {
      // Follow the view with the old picture now; draw the sharp one when it has stopped.
      L.stale = true;
      clearTimeout(this.layerTimer);
      this.layerTimer = setTimeout(() => { if (this.layer === L) { this.paintStitches(L, st, 0, Math.min(this.layerUpto(st), SLICE), true); this.invalidate(); } }, 140);
    } else if (L.upto !== upto) {
      if (upto > L.upto) this.paintStitches(L, st, L.upto, Math.min(upto, L.upto + SLICE), false);
      else this.paintStitches(L, st, 0, Math.min(upto, SLICE), true);
    }
    if (L.upto >= 0 && L.upto < upto && !L.stale) this.invalidate(); // the rest of the stitches follow in the next frames
    return L;
  }

  layerUpto(st) {
    const total = st.flat.length / 3;
    return this.props.simPos != null ? Math.min(total, Math.max(0, Math.floor(this.props.simPos))) : total;
  }

  /** The cloth laid and cut while these stitches are sewn (lib/digitizer/cloth.js), worked out once for them. */
  clothOf(st) {
    if (!this.cloth || this.cloth.st !== st) this.cloth = { st, list: st.stops && st.stops.length && st.for ? patchesOf(st.for, st.stops) : [] };
    return this.cloth.list;
  }

  /** Paint a piece of cloth (or a hole in it) on a canvas that is in hoop millimetres. */
  paintCloth(ctx, { rings, color }) {
    const path = new Path2D();
    for (const r of rings) { r.forEach((p, i) => (i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1]))); path.closePath(); }
    ctx.fillStyle = color || HOLE;
    ctx.fill(path, "evenodd");
  }

  /** Draw stitches `from` to `to` onto the layer, with the cloth that is laid among them. */
  paintStitches(L, st, from, to, full) {
    let a = full ? 0 : from, first = full;
    for (const piece of this.clothOf(st)) {
      if (piece.at < a || piece.at >= to) continue;
      if (piece.at > a || first) this.strokeStitches(L, st, a, piece.at, first);
      const lctx = L.canvas.getContext("2d");
      lctx.setTransform(L.dpr * L.k, 0, 0, L.dpr * L.k, L.dpr * L.ox, L.dpr * L.oy);
      this.paintCloth(lctx, piece);
      a = piece.at;
      first = false;
    }
    this.strokeStitches(L, st, a, to, first);
  }

  /** Draw stitches `from` to `to` onto the layer (everything from the start when `full`), at the view as it is now. */
  strokeStitches(L, st, from, to, full) {
    const lctx = L.canvas.getContext("2d");
    const { k, ox, oy } = this.view;
    const flat = st.flat;
    const colors = st.threads.length ? st.threads : [{ r: 20, g: 20, b: 20 }];
    if (full) {
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      lctx.clearRect(0, 0, L.canvas.width, L.canvas.height);
      L.k = k; L.ox = ox; L.oy = oy;
      L.state = { thread: 0, px: null, py: null, lastX: null, lastY: null };
      from = 0;
    }
    const S = L.state;
    const paths = new Map();
    const jumps = new Path2D();
    let any = false;
    // The layer is the size of the canvas: a stitch wholly beyond one of its sides (plus a thread's width) cannot show, so it is not even
    // put in the path. Zoomed in on a big design that is nearly all of them.
    const margin = 2 + THREAD_MM;
    const vx0 = -L.ox / L.k - margin, vx1 = (L.w - L.ox) / L.k + margin, vy0 = -L.oy / L.k - margin, vy1 = (L.h - L.oy) / L.k + margin;
    for (let i = from; i < to; i++) {
      const x = flat[i * 3] / 10, y = flat[i * 3 + 1] / 10, c = flat[i * 3 + 2];
      if (c === CMD.STITCH) {
        if (S.px !== null && !((S.px < vx0 && x < vx0) || (S.px > vx1 && x > vx1) || (S.py < vy0 && y < vy0) || (S.py > vy1 && y > vy1))) {
          let p = paths.get(S.thread);
          if (!p) { p = new Path2D(); paths.set(S.thread, p); }
          p.moveTo(S.px, S.py); p.lineTo(x, y);
        }
        S.px = x; S.py = y; S.lastX = x; S.lastY = y;
      } else if (c === CMD.JUMP) {
        if (L.showJumps && S.lastX !== null) { jumps.moveTo(S.lastX, S.lastY); jumps.lineTo(x, y); any = true; }
        S.px = null; S.lastX = x; S.lastY = y;
      } else if (c === CMD.COLOR_CHANGE) {
        S.thread = Math.min(S.thread + 1, colors.length - 1);
        S.px = null;
      }
    }
    L.upto = to;
    L.stale = false;
    // Paths are in millimetres; the layer is in device pixels of the view it was drawn at.
    const dpr = L.dpr;
    lctx.setTransform(dpr * L.k, 0, 0, dpr * L.k, dpr * L.ox, dpr * L.oy);
    lctx.lineCap = "round";
    lctx.lineJoin = "round";
    const lw = Math.max(THREAD_MM, 0.7 / L.k); // a thread is never thinner than a pixel on screen
    for (const [thread, path] of paths) {
      const t = colors[thread];
      lctx.lineWidth = lw;
      // A thread is a little darker at its edges and lighter along its middle; kept gentle so a colour reads as itself
      // (white thread must not look grey, and a picture's brightness must survive the preview).
      lctx.strokeStyle = `rgb(${Math.round(t.r * 0.8)},${Math.round(t.g * 0.8)},${Math.round(t.b * 0.8)})`;
      lctx.stroke(path);
      lctx.lineWidth = lw * 0.62;
      lctx.strokeStyle = `rgb(${Math.min(255, Math.round(t.r * 1.1 + 8))},${Math.min(255, Math.round(t.g * 1.1 + 8))},${Math.min(255, Math.round(t.b * 1.1 + 8))})`;
      lctx.stroke(path);
    }
    if (any) {
      lctx.lineWidth = 1 / L.k;
      lctx.strokeStyle = "rgba(220,60,40,.8)";
      lctx.setLineDash([3 / L.k, 3 / L.k]);
      lctx.stroke(jumps);
      lctx.setLineDash([]);
    }
  }

  /** Whether the stitches still lie where the shapes are, in their colours. Right after a shape is moved, added or recoloured they do not, until new ones are made: the plain shapes are shown until then. */
  stitchesFit() {
    const { stitches: st, design } = this.props;
    if (!st || !st.flat || !st.for || st.imported) return false;
    if (this.drag && this.drag.kind !== "pan" && this.drag.kind !== "marquee") return false;
    if (st.for === design) return true;
    const m = this.fitMemo;
    if (m && m.st === st && m.design === design) return m.fits;
    const was = st.for.objects, now = design.objects;
    const fits = was.length === now.length && now.every((o, i) => {
      const a = was[i];
      return a === o || (a.id === o.id && a.rings === o.rings && a.transform === o.transform && a.visible === o.visible && a.fill.color === o.fill.color && a.stroke.color === o.stroke.color);
    });
    this.fitMemo = { st, design, fits };
    return fits;
  }

  /** The graphics card's thread drawer, or null where there is none (it is looked for once). */
  cardThreads() {
    if (this.card === undefined) this.card = ThreadGL.make();
    if (this.card && this.card.lost) this.card = null;
    return this.card;
  }

  /** The stitches as lit threads. Gives where the needle is after `upto` records. */
  drawCardStitches(card, st, upto) {
    const { ctx } = this;
    const { w, h, dpr } = this.size;
    const { k, ox, oy } = this.view;
    card.load(st);
    const d = card.drawn, cloth = this.clothOf(st).filter((p) => p.at < upto);
    if (cloth.length) { // the stitches up to each piece of cloth, then the cloth, then the rest
      let from = 0;
      const go = (to) => { if (to > from) { card.draw({ w, h, dpr, k, ox, oy, from, upto: to, threadMm: THREAD_MM }); ctx.drawImage(card.canvas, 0, 0, w, h); from = to; } };
      for (const piece of cloth) {
        go(piece.at);
        ctx.save();
        ctx.translate(ox, oy);
        ctx.scale(k, k);
        this.paintCloth(ctx, piece);
        ctx.restore();
      }
      go(upto);
    } else if (card.slow && d && d.w === w && d.h === h && d.upto === upto && (d.k !== k || d.ox !== ox || d.oy !== oy)) {
      const s = k / d.k; // the old picture follows the view; the sharp one comes when it has stopped
      ctx.drawImage(card.canvas, ox - d.ox * s, oy - d.oy * s, w * s, h * s);
      clearTimeout(this.layerTimer);
      this.layerTimer = setTimeout(() => { card.drawn = null; card.draw({ w: this.size.w, h: this.size.h, dpr: this.size.dpr, ...this.view, upto, threadMm: THREAD_MM }); card.slow = true; this.invalidate(); }, 140);
    } else {
      card.draw({ w, h, dpr, k, ox, oy, upto, threadMm: THREAD_MM });
      ctx.drawImage(card.canvas, 0, 0, w, h);
    }
    if (this.props.showJumps) {
      if (!this.jumps || this.jumps.flat !== st.flat || this.jumps.upto !== upto) {
        const path = new Path2D(), f = st.flat;
        let lx = null, ly = null;
        for (let i = 0; i < upto; i++) {
          const x = f[i * 3] / 10, y = f[i * 3 + 1] / 10, c = f[i * 3 + 2];
          if (c === CMD.JUMP && lx !== null) { path.moveTo(lx, ly); path.lineTo(x, y); }
          if (c === CMD.JUMP || c === CMD.STITCH) { lx = x; ly = y; }
        }
        this.jumps = { flat: st.flat, upto, path };
      }
      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(k, k);
      ctx.lineWidth = 1 / k;
      ctx.strokeStyle = "rgba(220,60,40,.8)";
      ctx.setLineDash([3 / k, 3 / k]);
      ctx.stroke(this.jumps.path);
      ctx.restore();
    }
    for (let i = upto - 1; i >= 0; i--) { const c = st.flat[i * 3 + 2]; if (c === CMD.STITCH || c === CMD.JUMP) return { lastX: st.flat[i * 3] / 10, lastY: st.flat[i * 3 + 1] / 10 }; }
    return { lastX: null, lastY: null };
  }

  drawStitches() {
    const { ctx } = this;
    const st = this.props.stitches; // { flat: Int32Array, threads: [{r,g,b}] }
    if (!st || !st.flat) return;
    const upto = this.layerUpto(st);
    const { w, h } = this.size;
    const { k, ox, oy } = this.view;
    const card = this.cardThreads();
    ctx.save();
    let L;
    if (card) L = { state: this.drawCardStitches(card, st, upto) };
    else {
      L = this.stitchLayer(st, upto);
      const s = k / L.k;
      ctx.drawImage(L.canvas, ox - L.ox * s, oy - L.oy * s, w * s, h * s);
    }
    // Places where many needle holes crowd together: a ring round each, so they can be found and fixed.
    if (this.props.showProblems && st.checks?.crowded?.length) {
      ctx.strokeStyle = "#e23b2e";
      ctx.lineWidth = 2;
      for (const p of st.checks.crowded) {
        ctx.beginPath();
        ctx.arc(p.x * k + ox, p.y * k + oy, 8 + Math.min(10, p.holes / 3), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (this.props.simPos != null && L.state && L.state.lastX !== null) {
      ctx.fillStyle = "#e23b2e";
      ctx.beginPath();
      ctx.arc(L.state.lastX * k + ox, L.state.lastY * k + oy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawSelection() {
    const { ctx } = this;
    const th = this.theme();
    const sel = new Set(this.props.selection || []);
    const objs = this.props.design.objects;
    ctx.save();
    // Hover outline.
    if (this.hover && !sel.has(this.hover) && this.props.tool === "select") {
      const o = objs.find((x) => x.id === this.hover);
      if (o) { ctx.strokeStyle = th.accent; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.7; this.strokeObject(o); }
    }
    for (const o of objs) {
      if (!sel.has(o.id)) continue;
      ctx.strokeStyle = th.accent;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.9;
      this.strokeObject(o);
    }
    ctx.globalAlpha = 1;
    const frame = this.selectionFrame();
    if (frame) {
      const pts = frame.corners.map((c) => this.toScreen(c[0], c[1]));
      ctx.strokeStyle = th.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
      ctx.stroke();
      const locked = frame.objs.every((o) => o.locked);
      if (!locked) {
        const [rx, ry] = this.toScreen(frame.rotate[0], frame.rotate[1]);
        const [nx, ny] = this.toScreen(frame.handles.n[0], frame.handles.n[1]);
        ctx.beginPath(); ctx.moveTo(nx, ny); ctx.lineTo(rx, ry); ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.arc(rx, ry, HANDLE_PX - 1, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        for (const hname of HANDLES) {
          const [x, y] = this.toScreen(frame.handles[hname][0], frame.handles[hname][1]);
          ctx.fillStyle = "#fff";
          ctx.fillRect(x - HANDLE_PX + 1, y - HANDLE_PX + 1, (HANDLE_PX - 1) * 2, (HANDLE_PX - 1) * 2);
          ctx.strokeRect(x - HANDLE_PX + 1, y - HANDLE_PX + 1, (HANDLE_PX - 1) * 2, (HANDLE_PX - 1) * 2);
        }
      }
      // Size label under the box.
      const box = boxOfObjects(frame.objs);
      const label = `${(box[2] - box[0]).toFixed(1)} × ${(box[3] - box[1]).toFixed(1)} mm`;
      const [lx, ly] = this.toScreen((box[0] + box[2]) / 2, box[3]);
      ctx.font = '600 12px "Geist", system-ui, sans-serif';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = th.accent;
      ctx.beginPath();
      ctx.roundRect(lx - tw / 2 - 6, ly + 12, tw + 12, 20, 2); // square-ish corners, like the rest of the site
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.fillText(label, lx, ly + 26);
    }
    ctx.restore();
  }

  strokeObject(o) {
    const t = o.transform;
    const r = (t.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    this.ctx.stroke(this.pathOf(o.rings, [c * t.sx, s * t.sx, -s * t.sy, c * t.sy, t.x, t.y], o.open));
  }

  drawPictureHandles() {
    const { ctx } = this;
    const th = this.theme();
    const box = this.refBox();
    if (!box) return;
    const a = this.toScreen(box[0], box[1]), b = this.toScreen(box[2], box[3]);
    ctx.save();
    ctx.strokeStyle = th.accent;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    const mid = (u, v) => (u + v) / 2;
    const pts = this.props.crop
      ? [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]], [mid(a[0], b[0]), a[1]], [mid(a[0], b[0]), b[1]], [a[0], mid(a[1], b[1])], [b[0], mid(a[1], b[1])]]
      : [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
    for (const [x, y] of pts) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(x - HANDLE_PX + 1, y - HANDLE_PX + 1, (HANDLE_PX - 1) * 2, (HANDLE_PX - 1) * 2);
      ctx.strokeRect(x - HANDLE_PX + 1, y - HANDLE_PX + 1, (HANDLE_PX - 1) * 2, (HANDLE_PX - 1) * 2);
    }
    ctx.restore();
  }

  drawGuides() {
    if (!this.guides.length) return;
    const { ctx } = this;
    const { w, h } = this.size;
    ctx.save();
    ctx.strokeStyle = "#e23b8a";
    ctx.lineWidth = 1;
    for (const g of this.guides) {
      ctx.beginPath();
      if (g.axis === "x") { const [x] = this.toScreen(g.at, 0); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); }
      else { const [, y] = this.toScreen(0, g.at); ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); }
      ctx.stroke();
    }
    ctx.restore();
  }

  drawMarquee() {
    if (!this.marquee) return;
    const { ctx } = this;
    const th = this.theme();
    const [x0, y0] = this.toScreen(this.marquee[0], this.marquee[1]), [x1, y1] = this.toScreen(this.marquee[2], this.marquee[3]);
    ctx.save();
    ctx.fillStyle = "rgba(31,110,76,.10)";
    ctx.strokeStyle = th.accent;
    ctx.setLineDash(x1 >= x0 ? [] : [4, 3]);
    ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.restore();
  }

  drawCreate() {
    const d = this.drag;
    if (!d || d.kind !== "create") return;
    const { ctx } = this;
    const th = this.theme();
    let w = d.x1 - d.x0, h = d.y1 - d.y0;
    if (d.shift) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
    const [x0, y0] = this.toScreen(d.x0, d.y0), [x1, y1] = this.toScreen(d.x0 + w, d.y0 + h);
    ctx.save();
    ctx.strokeStyle = th.accent;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    if (d.tool === "ellipse") { ctx.beginPath(); ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2); ctx.stroke(); }
    else ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.restore();
  }

  /** The shape being traced by hand: the line so far, where the next point would take it (dashed, with the inside tinted), and the points. */
  drawTrace() {
    const p = this.props;
    if (p.tool !== "trace" || p.mode !== "design") return;
    const pts = p.trace?.pts || [];
    if (!pts.length) return;
    const { ctx } = this;
    const th = this.theme();
    const live = this.tracePointer;
    const pathOf = (line, close) => {
      const path = new Path2D();
      line.forEach((pt, i) => { const [sx, sy] = this.toScreen(pt[0], pt[1]); if (i) path.lineTo(sx, sy); else path.moveTo(sx, sy); });
      if (close) path.closePath();
      return path;
    };
    // A dark line with a light one inside it shows on any picture.
    const stroke = (path, dark, light) => {
      ctx.strokeStyle = "rgba(10,28,20,.8)"; ctx.lineWidth = dark; ctx.stroke(path);
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = light; ctx.stroke(path);
    };
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const as = this.traceKind();
    if (as === "pairs") { this.drawPairs(pts, live, stroke, pathOf); ctx.restore(); return; }
    if (live) {
      const next = [...pts, [live[0], live[1], p.traceCurve ? 1 : 0]];
      if (as === "shape" && next.length >= 3) { ctx.fillStyle = "rgba(31,110,76,.16)"; ctx.fill(pathOf(tracePolyline(next, true), true), "evenodd"); }
      ctx.setLineDash([6, 5]);
      stroke(pathOf(tracePolyline(next, false)), 3, 1.2);
      ctx.setLineDash([]);
    }
    if (pts.length >= 2) stroke(pathOf(tracePolyline(pts, false)), 3.6, 1.8);
    // The points: a square is a corner and a circle is a curve point. The first is larger, and rings when a click on it would close the shape.
    const [fx, fy] = this.toScreen(pts[0][0], pts[0][1]);
    const [lx, ly] = live ? this.toScreen(live[0], live[1]) : [Infinity, Infinity];
    const closable = pts.length >= 3 && !p.trace?.of && Math.hypot(lx - fx, ly - fy) <= TRACE_CLOSE_PX;
    pts.forEach((pt, i) => {
      const [sx, sy] = this.toScreen(pt[0], pt[1]);
      const r = i === 0 ? 6 : 4.5;
      ctx.beginPath();
      if (pt[2]) ctx.arc(sx, sy, r, 0, Math.PI * 2); else ctx.rect(sx - r, sy - r, r * 2, r * 2);
      ctx.strokeStyle = "rgba(10,28,20,.85)"; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = i === 0 ? th.accent : "#ffffff"; ctx.fill();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.2; ctx.stroke();
    });
    if (closable) { ctx.beginPath(); ctx.arc(fx, fy, 11, 0, Math.PI * 2); ctx.strokeStyle = th.accent; ctx.lineWidth = 2.5; ctx.stroke(); }
    ctx.restore();
  }

  /** Satin by pairs while it is drawn: both sides, and the pairs across it. */
  drawPairs(pts, live, stroke, pathOf) {
    const { ctx } = this, th = this.theme(), all = live ? [...pts, [live[0], live[1], this.props.traceCurve ? 1 : 0]] : pts, made = all.length >= 3 ? column(all) : null;
    if (made) { const path = pathOf(made.ring, true); ctx.fillStyle = "rgba(31,110,76,.16)"; ctx.fill(path, "evenodd"); stroke(path, 3.2, 1.4); }
    ctx.setLineDash([5, 4]);
    for (let i = 0; i + 1 < all.length; i += 2) stroke(pathOf([all[i], all[i + 1]]), 2.6, 1.1);
    ctx.setLineDash([]);
    pts.forEach((pt, i) => {
      const [x, y] = this.toScreen(pt[0], pt[1]);
      ctx.beginPath(); if (pt[2]) ctx.arc(x, y, 4.5, 0, Math.PI * 2); else ctx.rect(x - 4.5, y - 4.5, 9, 9);
      ctx.strokeStyle = "rgba(10,28,20,.85)"; ctx.lineWidth = 3; ctx.stroke(); ctx.fillStyle = i % 2 ? "#ffffff" : th.accent; ctx.fill(); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.2; ctx.stroke();
    });
  }
}

export { localBox, worldRings };
