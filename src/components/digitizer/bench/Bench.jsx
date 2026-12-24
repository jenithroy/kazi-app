/**
 * What is on the page. Everything has a name, and a place that says what it is for:
 *
 *   top      the design's name and size, undo and redo, new, open, save, and Download
 *   left     Picture, Draw, Patterns, Words, Shape, Colours, Hoop: each opens its tools and settings beside it
 *   middle   the hoop, with the buttons for a chosen shape right above that shape
 *   right    how it is stitched: every stitch as a sewn sample, its settings, the thread, the sewing order
 *   bottom   zoom, what is shown, the sewing to watch, the threads used
 *
 * In a window too narrow for both sides the right one becomes a tab on the left ("Stitch"), so one of them is open at a time.
 */
import { useLayoutEffect, useRef } from "react";
import StageCanvas from "../StageCanvas";
import TraceBar from "../TraceBar";
import FreeBar from "../FreeBar";
import PickBar from "../PickBar";
import PointsBar from "../PointsBar";
import LettersBar from "../LettersBar";
import KnifeBar from "../KnifeBar";
import StampBar from "../StampBar";
import WorkSign from "../WorkSign";
import { TOOL_ICONS } from "../toolIcons";
import { chosenOf } from "../sections";
import { X } from "../icons";
import TopBar from "./TopBar";
import BottomBar from "./BottomBar";
import FloatBar from "./FloatBar";
import StitchSide from "./StitchSide";
import FilesSide from "./FilesSide";
import PictureTab from "./PictureTab";
import DrawTab from "./DrawTab";
import PatternsTab from "./PatternsTab";
import WordsTab from "./WordsTab";
import ShapeTab from "./ShapeTab";
import HoopTab from "./HoopTab";
import ColoursTab from "./ColoursTab";
import { ColoursIcon, DrawIcon, HoopIcon, PatternIcon, PictureIcon, ShapeIcon, StitchIcon, WordsIcon } from "./benchIcons";
import "./bench.css";

const NAV = [
  { id: "picture", label: "Picture", icon: <PictureIcon />, title: "A logo or a photo: its colours, size and crop" },
  { id: "draw", label: "Draw", icon: <DrawIcon />, title: "Draw shapes, or take them from the picture" },
  { id: "patterns", label: "Patterns", icon: <PatternIcon />, title: "Patterns, small drawings and stamps: ready ones, and your own" },
  { id: "words", label: "Words", icon: <WordsIcon />, title: "Words and initials" },
  { id: "shape", label: "Shape", icon: <ShapeIcon />, title: "Size, place, order, borders, copies" },
  { id: "colours", label: "Colours", icon: <ColoursIcon />, title: "The threads and the cloth of the whole design, and versions in other colours" },
  { id: "hoop", label: "Hoop", icon: <HoopIcon />, title: "The hoop and the fabric" },
];
const STITCH = { id: "stitch", label: "Stitch", icon: <StitchIcon />, title: "How the shapes are stitched" };
const NARROW = 1000; // px of the page's own width: under this only one side is open at a time
const LOW = 720; // px of its height: under this the sewing order starts folded, so that the settings of a stitch are in sight

/** What to do next, over the canvas. */
function Strip({ children, onDone, done = "Done" }) {
  return (
    <div className="dz-tracebar" role="group">
      <span className="dz-tracebar-msg" role="status">{children}</span>
      <div className="dz-tracebar-ctl"><button type="button" className="dz-tool dz-tool--text is-on" onClick={onDone}>{done}</button></div>
    </div>
  );
}

export default function Bench({ api, stageRef, empty, ready, dragOver, pickFile, onOpenFile, tryExample, help }) {
  const root = useRef(null), { bench, tool, mode } = api, c = chosenOf(api), { narrow, setNarrow, setLow } = bench;
  useLayoutEffect(() => {
    const el = root.current;
    const measure = () => { setNarrow(el.clientWidth < NARROW); setLow(el.clientHeight < LOW); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [setNarrow, setLow]);

  const tab = bench.tab === "stitch" && !narrow ? "shape" : bench.tab, nav = narrow ? [...NAV, STITCH] : NAV, editing = mode === "design";
  const busyTool = editing && ["trace", "pick", "points", "knife", "stamp"].includes(tool);
  const toggleFiles = () => { bench.setFiles(!bench.files); if (narrow) bench.openTab("stitch"); };
  const right = bench.files ? <FilesSide api={api} onClose={() => bench.setFiles(false)} /> : <StitchSide api={api} />;

  return (
    <div ref={root} className={`dzb${narrow ? " is-narrow" : ""}${tab ? "" : " no-side"}`}>
      <TopBar api={api} ready={ready} empty={empty} filesOpen={bench.files} onFiles={toggleFiles} onOpenFile={onOpenFile} helpOpen={help.open} onHelp={help.toggle} onHelpNear={help.near} />

      <nav className="dzb-nav" aria-label="Tools">
        <button type="button" className={`dzb-nav-b${tool === "select" && editing ? " is-on" : ""}`} aria-pressed={tool === "select" && editing} title="Choose and move shapes (V)" data-tour="select" onClick={() => api.setTool("select")}>{TOOL_ICONS.select}<span>Select</span></button>
        <button type="button" className={`dzb-nav-b${tool === "hand" ? " is-on" : ""}`} aria-pressed={tool === "hand"} title="Move the view (H, or hold Space and drag)" onClick={() => api.setTool(tool === "hand" ? "select" : "hand")}>{TOOL_ICONS.hand}<span>Move view</span></button>
        <i className="dzb-nav-sep" aria-hidden="true" />
        {nav.map((t) => (
          <button key={t.id} type="button" className={`dzb-nav-b dzb-nav-t${tab === t.id ? " is-open" : ""}`} aria-expanded={tab === t.id} title={t.title} data-tour={`tab-${t.id}`} onClick={() => bench.openTab(tab === t.id && !narrow ? null : t.id)}>{t.icon}<span>{t.label}</span></button>
        ))}
      </nav>

      {tab && (
        <aside className={`dzb-side${tab === "stitch" ? " dzb-right" : ""}`} aria-label={nav.find((t) => t.id === tab)?.label}>
          {tab === "stitch" ? right : (
            <>
              <div className="dzb-chosen"><b>{nav.find((t) => t.id === tab)?.label}</b><button type="button" className="dz-card-x dzb-side-x" aria-label="Close" title="Close, for a bigger canvas" onClick={() => bench.openTab(null)}><X size={14} aria-hidden="true" /></button></div>
              <div className="dz-panel" key={tab}>
                {tab === "picture" && <PictureTab api={api} pickFile={pickFile} tryExample={tryExample} onPlace={() => api.bench.place(false)} empty={empty} />}
                {tab === "draw" && <DrawTab api={api} />}
                {tab === "patterns" && <PatternsTab api={api} />}
                {tab === "words" && <WordsTab api={api} one={c && c.one} focus={bench.focus} />}
                {tab === "shape" && <ShapeTab api={api} c={c} />}
                {tab === "colours" && <ColoursTab api={api} />}
                {tab === "hoop" && <HoopTab api={api} />}
              </div>
            </>
          )}
        </aside>
      )}

      <section className={`dz-canvas-wrap${busyTool || bench.placing ? " is-tracing" : ""}`} aria-label="Canvas">
        <StageCanvas api={api} stageRef={stageRef} />
        {editing && tool === "trace" && <TraceBar api={api} />}
        {editing && tool === "free" && <FreeBar api={api} />}
        {editing && tool === "pick" && <PickBar api={api} />}
        {editing && tool === "points" && !empty && <PointsBar api={api} />}
        {editing && tool === "letters" && <LettersBar api={api} />}
        {editing && tool === "knife" && !empty && <KnifeBar api={api} />}
        {editing && tool === "stamp" && <StampBar api={api} />}
        {editing && ["rect", "ellipse", "text"].includes(tool) && <Strip onDone={() => api.setTool("select")} done="Cancel">{tool === "text" ? "Click where the words should go." : "Drag on the cloth to draw it, or press Enter for one in the middle."}</Strip>}
        {editing && (tool === "begin" || tool === "end") && <Strip onDone={() => api.setTool("select")} done="Cancel">{c && c.one ? `Click where “${c.one.name}” should ${tool === "begin" ? "begin" : "end"}.` : "Choose one shape first."}</Strip>}
        {editing && tool === "measure" && <Strip onDone={() => api.setTool("select")}>Drag from one place to another. Shift keeps it straight.</Strip>}
        {bench.placing && <Strip onDone={bench.placed}>{api.crop ? "Drag the white handles to cut the picture." : "Drag the picture to move it, or a corner to change its size."}</Strip>}
        {bench.watching && !bench.imported && !api.sim.playing && <Strip onDone={api.stopSim} done="Back to the design">This is the sewing up to here.</Strip>}
        <FloatBar api={api} c={c} stageRef={stageRef} onWords={() => { bench.openTab("words"); }} onStitch={narrow ? () => bench.openTab("stitch") : null} />
        {empty && tool === "select" && (
          <div className="dz-empty-stage">
            <div className="dz-card-empty dzb-start">
              <h2>What do you want to sew?</h2>
              <div className="dzb-starts">
                <button type="button" onClick={pickFile}><PictureIcon size={26} /><b>A picture</b><small>A logo or a photo becomes stitches</small></button>
                <button type="button" onClick={() => api.stageHooks.onCreateText(0, 0)}><WordsIcon size={26} /><b>Words</b><small>Type them and choose a font</small></button>
                <button type="button" onClick={() => { bench.openTab("draw"); api.setTool("rect"); }}><DrawIcon size={26} /><b>My own drawing</b><small>Shapes, lines, ready drawings</small></button>
              </div>
              <div className="dz-actions dz-actions--center">
                {api.restorable && <button type="button" className="kb-btn kb-btn--primary" onClick={api.restore}>Open my last design</button>}
                <button type="button" className="kb-btn kb-btn--ghost" onClick={tryExample}>Try the Kazi logo</button>
              </div>
              <p className="dz-hint">You can also drop a picture here, or paste one with Ctrl+V. Nothing is uploaded.</p>
            </div>
          </div>
        )}
        <WorkSign api={api} />
        {api.notice && (
          <div className={`dz-note dz-note--${api.notice.kind}`} role="status">
            <span>{api.notice.text}</span>
            <button type="button" aria-label="Dismiss" onClick={api.dismissNotice}>×</button>
          </div>
        )}
        {dragOver && <div className="dz-drop" aria-hidden="true">Drop to open</div>}
      </section>

      <BottomBar api={api} zoomPct={(api.view.k / 3.7795) * 100} onZoom={(f) => stageRef.current?.zoomAt(f, stageRef.current.size.w / 2, stageRef.current.size.h / 2)} onFit={() => stageRef.current?.fitHoop()} />

      {!narrow && <aside className="dzb-side dzb-right" aria-label={bench.files ? "Files and machine" : "Stitch"} data-tour="stitch">{right}</aside>}
    </div>
  );
}
