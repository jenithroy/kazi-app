/**
 * Embroidery Digitizer: a picture or some lettering in, a machine embroidery file out.
 *
 * This file is the page round the workspace: the files that are chosen, dropped or pasted, the keys, the help and the tour. What is on the screen is
 * components/digitizer/bench/Bench.jsx, and it fills everything under the site's top bar, edge to edge.
 *
 * It runs entirely in the browser and keeps nothing in the database: the picture is read on this computer, the stitches are made by the
 * engine in src/lib/embroidery (in a Web Worker), and the last design is remembered on this computer.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "../components/ui";
import Modal from "../components/Modal";
import CanvasMenu from "../components/digitizer/CanvasMenu";
import Help from "../components/digitizer/Help";
import { warmHelp } from "../components/digitizer/helpClips"; // (the first clip is fetched while the pointer is on the "?", so the help opens on a moving picture)
import Tour, { tourSeen } from "../components/digitizer/Tour";
import PatternMaker from "../components/digitizer/PatternMaker";
import NamesWindow from "../components/digitizer/NamesWindow";
import LettersWindow from "../components/digitizer/LettersWindow";
import { ArtContext } from "../components/digitizer/useArt";
import { useDigitizer } from "../components/digitizer/useDigitizer";
import Bench from "../components/digitizer/bench/Bench";
import { useBench } from "../components/digitizer/bench/useBench";
import { PICTURE_TYPES } from "../lib/digitizer/image";
import "../components/digitizer/digitizer.css";

/** Machine embroidery files the page can open to look at and convert. */
const STITCH_FILE = /\.(dst|pes|pec|exp|jef|vp3|xxx|u01)$/i;

/** The picture the "try it" button opens, so a visitor can see the whole thing work without finding a logo of their own. */
const EXAMPLE_PICTURE = { url: "/kazi-logo-trimmed.png", name: "Kazi logo.png" };

// A dropdown keeps its own keys: a letter typed on it must not pick a tool, nor Delete remove the shapes.
const isTyping = (e) => {
  const t = e.target;
  return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable || !!t.closest?.(".ksel"));
};

/** A tick box or a slider has no words to undo in it: Ctrl+Z after a click on one is meant for the design. */
const hasWords = (e) => !(e.target.tagName === "INPUT" && ["checkbox", "range", "radio"].includes(e.target.type));

export default function Digitizer() {
  const stageRef = useRef(null), api = useBench(useDigitizer(), stageRef);
  const pageRef = useRef(null);
  const overRef = useRef(false); // the pointer is over the editor
  const fileInput = useRef(null);
  const designInput = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const { design } = api;

  // The help ("?": every feature in a few words) and the tour of the screen. The tour starts by itself only for someone who has never seen it.
  const [helpOpen, setHelpOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const helpToggle = useRef(null);
  helpToggle.current = () => setHelpOpen((o) => !o);
  useEffect(() => {
    // Not in a browser driven by a script (a test, a crawler): a tour over the page would take its clicks.
    if (tourSeen() || navigator.webdriver) return undefined;
    let t = 0;
    const go = () => { t = setTimeout(() => setTourOpen(true), 900); };
    t = setTimeout(go, 1200); // once the page has settled
    return () => clearTimeout(t);
  }, []);

  const pickFile = useCallback(() => fileInput.current?.click(), []);

  const onFiles = useCallback((files) => {
    const file = files && files[0];
    if (!file) return;
    if (/\.json$/i.test(file.name) || file.type === "application/json") api.openDesignFile(file);
    else if (STITCH_FILE.test(file.name)) api.openStitchFile(file);
    else api.loadPictureFile(file);
  }, [api]);

  const tryExample = useCallback(async () => {
    try {
      const res = await fetch(EXAMPLE_PICTURE.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      api.loadPictureFile(new File([blob], EXAMPLE_PICTURE.name, { type: blob.type || "image/png" }));
    } catch {
      api.notify("The example picture could not be loaded. Choose a picture of your own instead.", "error");
    }
  }, [api]);

  // A picture or machine file dropped anywhere on the page is opened here: left alone, the browser would open it in this tab and
  // the work would be gone. (The canvas has its own drop handler, which marks the event as dealt with.)
  const filesRef = useRef(onFiles);
  useEffect(() => { filesRef.current = onFiles; });
  useEffect(() => {
    const hasFiles = (e) => !!e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
    const over = (e) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (!e.__dzHandled && e.dataTransfer.files?.length) filesRef.current(e.dataTransfer.files);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("drop", drop); };
  }, []);

  // A picture copied anywhere (a screenshot, a picture from a web page, a file copied in the file manager) is opened by Ctrl+V.
  useEffect(() => {
    const onPaste = (e) => {
      if (document.querySelector(".kmodal-overlay, .dz-tour, .dzm-back")) return;
      const data = e.clipboardData;
      if (!data) return;
      const files = [...(data.files || [])];
      if (!files.length) for (const item of data.items || []) { const f = item.kind === "file" ? item.getAsFile() : null; if (f) files.push(f); }
      const file = files.find((f) => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|svg|json)$/i.test(f.name) || STITCH_FILE.test(f.name));
      if (!file) return;
      if (isTyping(e) && [...(data.types || [])].includes("text/plain")) return; // words pasted into a box stay words
      e.preventDefault();
      // A screenshot arrives called "image.png": give it a name that means something (it names the design).
      const ext = { "image/jpeg": "jpg", "image/svg+xml": "svg" }[file.type] || file.type.split("/")[1] || "png";
      filesRef.current([/^image\.\w+$/i.test(file.name) ? new File([file], `Pasted picture.${ext}`, { type: file.type }) : file]);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  /* ── keyboard ─────────────────────────────────────────────────────── */
  const latest = useRef(api);
  useEffect(() => { latest.current = api; });
  useEffect(() => {
    const onKey = (e) => {
      const a = latest.current;
      // These keys belong to the editor, not to the whole page: Ctrl+A, Ctrl+D (bookmark) and the plain letters are the browser's
      // everywhere else on it. They act only while the keyboard focus is in the editor or the pointer is over it.
      const root = pageRef.current;
      if (!root || !(root.contains(document.activeElement) || overRef.current)) return;
      const mod = e.ctrlKey || e.metaKey, undoing = mod && ["z", "y"].includes(e.key.toLowerCase());
      const look = mod && e.altKey && !e.shiftKey && (e.code === "KeyC" || e.code === "KeyV"); // the stitching of a shape, copied and given on
      if ((e.altKey && !look) || (isTyping(e) && (!undoing || hasWords(e)))) return;
      if (document.querySelector(".kmodal-overlay, .dz-tour, .dzm-back")) return;
      if (e.key === "?" && !mod) { e.preventDefault(); helpToggle.current?.(); return; }
      const key = e.key.toLowerCase();
      const tracing = a.tool === "trace" && !!a.trace; // a shape is half drawn: its keys come first
      const editing = a.tool === "points" && a.mode === "design" && !!a.points.object; // and with the Edit points tool the points'
      if (mod && key === "z") { e.preventDefault(); if (tracing && !e.shiftKey) a.traceBack(); else if (e.shiftKey) a.redo(); else a.undo(); return; }
      if (mod && key === "y") { e.preventDefault(); a.redo(); return; }
      if (mod && key === "s") { e.preventDefault(); a.saveDesignFile(); return; }
      if (mod && key === "a" && editing) { e.preventDefault(); a.pointActions.all(); return; }
      if (mod && key === "a") { e.preventDefault(); a.setSelection(a.design.objects.filter((o) => !o.locked).map((o) => o.id)); return; }
      if (mod && key === "d") { e.preventDefault(); if (a.selection.length) a.duplicate(a.selection); return; }
      if (mod && key === "g") { e.preventDefault(); if (e.shiftKey) a.handle.ungroup(); else a.handle.group(); return; }
      if (look) { e.preventDefault(); if (e.code === "KeyC") a.handle.copyLook(); else a.handle.pasteLook(); return; }
      if (mod) return; // (Ctrl+C, X and V come as the browser's own events: useHandle.js)
      if (a.bench?.placing) { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); a.bench.placed(); } else if (key === "f") stageRef.current?.fitDesign(); return; }
      const ae = document.activeElement;
      const free = !ae || ae === document.body || ae.tagName === "CANVAS" || !!ae.closest?.(".dzb-nav, .dzb-tiles"); // not on some other button, which Enter must press (the tool that was just picked is no such button)
      if (tracing) {
        if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); a.traceBack(); return; }
        if (e.key === "Escape") { a.traceCancel(); return; }
        if (e.key === "Enter" && free) { e.preventDefault(); a.traceFinish(); return; }
        // Half a shape is not thrown away by a tool key pressed by mistake (H, to move around, is the usual one): Space or a right-drag moves the view.
        if (["v", "e", "k", "h", "r", "o", "t", "p", "c"].includes(key)) return;
      }
      if (editing) {
        const chosen = a.points.sel.length > 0;
        if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); if (chosen) a.pointActions.remove(); else a.notify("Click a point first. To delete the whole shape, press V and then Delete."); return; }
        if (e.key === "Escape") { if (a.points.adding) a.pointActions.setAdding(null); else if (chosen) a.stageHooks.points.choose([]); else a.setTool("select"); return; }
        if (e.key.startsWith("Arrow")) {
          e.preventDefault();
          const d = e.shiftKey ? 1 : 0.1;
          if (chosen) a.pointActions.nudge(e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0, e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0);
          return;
        }
      }
      if (a.tool === "letters" && a.mode === "design" && a.letterView) {
        const some = a.letterView.chosen.length > 0, act = a.letterTool;
        if (e.key === "Escape") { if (some) act.choose([]); else a.setTool("select"); return; }
        if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); if (some) act.reset(false); return; }
        if (e.key === "Tab" && ae && ae.tagName === "CANVAS") { e.preventDefault(); act.next(e.shiftKey ? -1 : 1); return; }
        if (e.key.startsWith("Arrow")) { e.preventDefault(); const d = e.shiftKey ? 1 : 0.1; if (some) act.nudge(e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0, e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0); return; }
      }
      // With the trace tool the selected shape has no handles on screen, so keys that would act on it do nothing.
      if (a.tool === "trace" && (e.key === "Delete" || e.key === "Backspace" || e.key.startsWith("Arrow") || e.key === "[" || e.key === "]")) return;
      if (e.key === "Delete" || e.key === "Backspace") { if (a.selection.length) { e.preventDefault(); a.removeObjects(a.selection); } return; }
      if (e.key === "Escape") { a.setSelection([]); a.setTool("select"); a.stopSim(); return; }
      if (e.key === "Enter" && free && (a.tool === "text" || a.tool === "rect" || a.tool === "ellipse")) {
        // Without a pointer: the shape or the words go in the middle of the hoop.
        e.preventDefault();
        if (a.tool === "text") a.stageHooks.onCreateText(0, 0); else a.stageHooks.onCreateShape(a.tool, null, [0, 0]);
        return;
      }
      if (key === "v") a.setTool("select");
      else if (key === "e") a.setTool("points");
      else if (key === "k") a.setTool("knife");
      else if (key === "m") a.setTool(a.tool === "measure" ? "select" : "measure");
      else if (key === "h") a.setTool("hand");
      else if (key === "r") a.setTool("rect");
      else if (key === "o") a.setTool("ellipse");
      else if (key === "t") a.setTool("text");
      else if (key === "p" || key === "l" || key === "b") { a.traceCancel(); a.setPrefs({ traceAs: { p: "shape", l: "line", b: "pairs" }[key] }); a.setTool("trace"); }
      else if (key === "d") a.setTool("free");
      else if (key === "c") { if (a.hasImage) a.setTool("pick"); }
      else if (key === "f") stageRef.current?.fitHoop();
      else if (e.key === "[") { if (a.selection.length) a.stepOrder(a.selection, -1); }
      else if (e.key === "]") { if (a.selection.length) a.stepOrder(a.selection, 1); }
      else if (e.key.startsWith("Arrow") && a.selection.length) {
        e.preventDefault();
        const d = e.shiftKey ? 1 : 0.1;
        a.nudge(a.selection, e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0, e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const empty = !design.objects.length && !design.reference && !api.stitches;
  const s = api.summary;
  // The machine file can be saved as soon as the stitches are made and match the design (not while they are being remade).
  const ready = !!api.stitches && !api.stale && !api.generating && !!s?.stitches && api.partsReady;
  // What the pattern pickers anywhere on the page need: the drawings the design carries, and the way to the maker.
  const openMaker = api.art.open, designArt = api.design.art, artShared = useMemo(() => ({ art: designArt, make: openMaker }), [designArt, openMaker]);

  return (
    <ArtContext.Provider value={artShared}>
    {/* The whole page is a drop target for a picture or a machine file. (`kb`: the app's page frame, see bento.css.) */}
    <div
      ref={pageRef}
      className={cn("kb dz-page", dragOver && "is-drop")}
      onPointerEnter={() => { overRef.current = true; }}
      onPointerLeave={() => { overRef.current = false; }}
      onDragOver={(e) => { if (e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
      onDrop={(e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); e.nativeEvent.__dzHandled = true; setDragOver(false); onFiles(e.dataTransfer.files); } }}
    >
      <h1 className="dz-sr">Embroidery Digitizer</h1>
      <div className="dzb-box">
        <Bench api={api} stageRef={stageRef} empty={empty} ready={ready} dragOver={dragOver} pickFile={pickFile} onOpenFile={() => designInput.current?.click()} tryExample={tryExample} help={{ open: helpOpen, near: warmHelp, toggle: () => setHelpOpen((o) => !o) }} />
      </div>

      {helpOpen && <Help onClose={() => setHelpOpen(false)} onTour={() => { setHelpOpen(false); setTourOpen(true); }} onTestSheet={(id) => { setHelpOpen(false); api.openTestSheet(id); }} />}
      {tourOpen && <Tour api={api} onClose={() => setTourOpen(false)} />}

      <input ref={fileInput} type="file" accept={PICTURE_TYPES} hidden aria-label="Choose a picture" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
      <input ref={designInput} type="file" accept=".json,application/json,.dst,.pes,.pec,.exp,.jef,.vp3,.xxx,.u01" hidden aria-label="Open a saved design or a machine file" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />

      {api.menu && <CanvasMenu api={api} />}

      {api.replacing && (
        <Modal
          title="Replace your current design?"
          size="sm"
          glass
          onClose={api.cancelReplace}
          footer={(
            <>
              <button type="button" className="ghost-button" onClick={api.cancelReplace}>Keep working</button>
              <button type="button" className="primary-button" onClick={api.confirmReplace}>Replace it</button>
            </>
          )}
        >
          <p>You have changes that are not saved. If you {api.replacing.what}, they are gone. Press Save design first if you want to keep them.</p>
        </Modal>
      )}
    </div>
    {api.maker && <PatternMaker api={api} how={api.maker} onClose={api.art.close} />}
    {api.names.open?.what === "names" && <NamesWindow api={api} />}
    {api.names.open?.what === "letters" && <LettersWindow api={api} />}
    </ArtContext.Provider>
  );
}
