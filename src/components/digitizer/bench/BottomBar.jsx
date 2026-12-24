/** Under the canvas: how close it is seen and what is shown, the sewing to watch, and the threads in the order they are loaded. */
import { useMemo } from "react";
import Select from "../../Select";
import { Needle, GridFour, MagnifyingGlassMinus, MagnifyingGlassPlus, Pause, Play, Ruler } from "../icons";
import { JumpIcon, SpotIcon } from "./benchIcons";
import { rgbToHex } from "../../../lib/embroidery/thread/chart";
import { nameOf } from "../../../lib/digitizer/threadCharts";

const n = (v) => Number(v).toLocaleString("en-GB");
const SPEEDS = [{ value: 800, label: "Slow" }, { value: 3000, label: "Normal" }, { value: 12000, label: "Fast" }, { value: 40000, label: "Very fast" }];

function Player({ api }) {
  const flat = api.sewn?.flat, total = flat ? flat.length / 3 : 0, { sim } = api;
  // The slider moves one step per record (a jump or a cut is a step too), but people count stitches.
  const before = useMemo(() => {
    if (!flat) return null;
    const count = new Uint32Array(flat.length / 3 + 1);
    for (let i = 0; i < flat.length / 3; i++) count[i + 1] = count[i] + (flat[i * 3 + 2] === 0 ? 1 : 0);
    return count;
  }, [flat]);
  const at = Math.min(total, Math.max(0, Math.round(sim.pos ?? total)));
  return (
    <div className="dzb-player" role="group" aria-label="Watch it being sewn" data-tour="player">
      <button type="button" className="dzb-play" disabled={!total} title={sim.playing ? "Pause" : "Watch it being sewn"} onClick={sim.playing ? api.pauseSim : api.playSim}>
        {sim.playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}<span>{sim.playing ? "Pause" : "Play"}</span>
      </button>
      <input type="range" aria-label="How far through the stitching" min={0} max={total} step={1} value={sim.pos ?? total} disabled={!total} style={{ "--p": `${total ? (at / total) * 100 : 100}%` }} onChange={(e) => api.seekSim(Number(e.target.value))} />
      <output title="Stitch number">{before ? `${n(before[at])} / ${n(before[total])}` : "0"}</output>
      <Select variant="pill" on={false} searchable={false} label="Playback speed" value={sim.speed} options={SPEEDS} minWidth={130} onChange={(v) => api.setSimSpeed(Number(v))} />
    </div>
  );
}

/** The threads in the order they are loaded. Pressing one chooses everything sewn in it. */
function Threads({ api }) {
  const s = api.summary;
  if (!s || !s.blocks.length) return null;
  const list = s.blocks.map((b, i) => ({ i, hex: b.thread ? rgbToHex(b.thread.r, b.thread.g, b.thread.b) : "#cccccc", n: b.stitches }));
  return (
    <div className="dzb-threads" role="group" aria-label="Threads, in the order they are loaded" data-tour="threads-used">
      {list.map((t) => <button key={t.i} type="button" style={{ background: t.hex }} title={`${t.i + 1}. ${nameOf(t.hex)}, ${n(t.n)} stitches: press to choose everything in this thread`} aria-label={`Thread ${t.i + 1}, ${nameOf(t.hex)}`} onClick={() => api.chooseThread(t.hex)}><span>{t.i + 1}</span></button>)}
    </div>
  );
}

const Look = ({ on, icon, label, title, flip }) => <button type="button" className={`dzb-look${on ? " is-on" : ""}`} aria-pressed={on} title={title} onClick={flip}>{icon}<span>{label}</span></button>;

export default function BottomBar({ api, zoomPct, onZoom, onFit }) {
  const { prefs, setPrefs } = api, crowded = api.stitches?.checks?.crowdedCount > 0;
  return (
    <footer className="dzb-foot">
      <div className="dzb-foot-row">
        <div className="dzb-view" role="toolbar" aria-label="Zoom">
          <button type="button" className="dz-chip-btn" aria-label="Zoom out" title="Zoom out" onClick={() => onZoom(1 / 1.25)}><MagnifyingGlassMinus size={16} aria-hidden="true" /></button>
          <span className="dz-zoom-pct" aria-live="polite">{Math.round(zoomPct)}%</span>
          <button type="button" className="dz-chip-btn" aria-label="Zoom in" title="Zoom in" onClick={() => onZoom(1.25)}><MagnifyingGlassPlus size={16} aria-hidden="true" /></button>
          <button type="button" className="dz-chip-btn dz-chip-btn--text" title="Show the whole hoop (F)" onClick={onFit}>Fit</button>
        </div>
        <Player api={api} />
      </div>
      <div className="dzb-foot-row">
        <div className="dzb-view" role="toolbar" aria-label="What is shown" data-tour="view">
          <Look on={prefs.showSewn !== false} icon={<Needle size={15} aria-hidden="true" />} label="Thread" title="Show the shapes as they are sewn" flip={() => setPrefs({ showSewn: prefs.showSewn === false })} />
          <Look on={!!prefs.showGrid} icon={<GridFour size={15} aria-hidden="true" />} label="Grid" title="Lines every 10 mm" flip={() => setPrefs({ showGrid: !prefs.showGrid })} />
          <Look on={!!prefs.showRulers} icon={<Ruler size={15} aria-hidden="true" />} label="Rulers" title="Rulers in millimetres" flip={() => setPrefs({ showRulers: !prefs.showRulers })} />
          <Look on={!!prefs.showJumps} icon={<JumpIcon size={15} />} label="Jumps" title="Show where the machine moves without sewing" flip={() => setPrefs({ showJumps: !prefs.showJumps })} />
          {crowded && <Look on={!!prefs.showProblems} icon={<SpotIcon size={15} />} label="Crowded spots" title="Ring the places where many needle holes lie close together" flip={() => setPrefs({ showProblems: !prefs.showProblems })} />}
        </div>
        <Threads api={api} />
      </div>
    </footer>
  );
}
