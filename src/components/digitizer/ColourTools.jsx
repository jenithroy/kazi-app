/** The colours of the whole design: versions of it in other threads, all colours changed at once, and the thread chart that is used. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Select from "../Select";
import { ColorField, Group, Row, Slider } from "./Controls";
import { objectMatrix } from "../../lib/digitizer/model";
import { FORMAT_CHOICES } from "../../lib/digitizer/formatsInfo";
import { chooseWay, MOST_WAYS, threadsIn, waysNow } from "../../lib/digitizer/ways";
import { allCharts, chooseChart, forgetChart, nameOf, watchCharts } from "../../lib/digitizer/threadCharts";
import { THREADS } from "../../lib/embroidery/thread/chart";

const B = ({ on, children, title, disabled, danger }) => <button type="button" className={`kb-btn ${danger ? "kb-btn--danger" : "kb-btn--ghost"}`} onClick={on} title={title} disabled={disabled}>{children}</button>;

const paths = new WeakMap(); // the outline of an object -> its path (recolouring keeps the outlines)
function pathOf(o) {
  let p = paths.get(o.rings);
  if (!p) { p = new Path2D(); for (const r of o.rings) { r.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); if (!o.open) p.closePath(); } paths.set(o.rings, p); }
  return p;
}
/** A design in a few pixels: its shapes in their flat colours. */
function WayPic({ design }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current, ctx = c.getContext("2d"), { w, h } = design.hoop, dpr = Math.min(2, window.devicePixelRatio || 1), W = c.clientWidth || 90, H = c.clientHeight || 64;
    c.width = W * dpr; c.height = H * dpr;
    ctx.fillStyle = design.fabricColor; ctx.fillRect(0, 0, c.width, c.height);
    const k = Math.min(W / w, H / h) * dpr;
    for (const o of design.objects) {
      if (!o.visible || o.photo) continue;
      const m = objectMatrix(o);
      ctx.setTransform(k * m[0], k * m[1], k * m[2], k * m[3], c.width / 2 + k * m[4], c.height / 2 + k * m[5]);
      const p = pathOf(o);
      if (!o.open && o.fill.type !== "none") { ctx.fillStyle = o.fill.color; ctx.fill(p, "evenodd"); }
      if (o.open || o.stroke.type !== "none") { ctx.strokeStyle = o.stroke.color; ctx.lineWidth = Math.max(o.stroke.type === "satin" || o.stroke.type === "column" ? o.stroke.width : 0.5, (1.2 * dpr) / k) / (Math.abs(o.transform.sx) || 1); ctx.stroke(p); }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }, [design]);
  return <canvas ref={ref} className="dz-way-pic" aria-hidden="true" />;
}

export function WaysGroup({ api }) {
  const { design, ways: w } = api, view = useMemo(() => waysNow(design), [design]), [format, setFormat] = useState("dst"), now = view && view.list.find((q) => q.id === view.now);
  const pics = useMemo(() => (view ? view.list.map((q) => (q.id === view.now ? design : chooseWay(design, q.id))) : []), [view, design]);
  if (!design.objects.length) return null;
  return (
    <Group title="Colour versions">
      {view ? (
        <>
          <div className="dz-ways" role="radiogroup" aria-label="Colour versions">
            {view.list.map((q, i) => <button key={q.id} type="button" role="radio" aria-checked={q.id === view.now} className={`dz-way${q.id === view.now ? " is-on" : ""}`} onClick={() => w.choose(q.id)}><WayPic design={pics[i]} /><span>{q.name}</span></button>)}
          </div>
          <Row label="Name"><input className="dz-text" type="text" value={now.name} maxLength={40} aria-label="Name of this version" onChange={(e) => w.rename(now.id, e.target.value)} /></Row>
          <div className="dz-actions">
            <B on={w.add} disabled={view.list.length >= MOST_WAYS} title="Begins with the colours you see now">One more</B>
            <B on={() => w.remove(now.id)} title="Undo (Ctrl+Z) brings it back">Delete this one</B>
          </div>
          {w.busy ? <div className="dz-actions"><span className="dz-hint" role="status">{`Sewing version ${w.busy.at + 1} of ${w.busy.of}…`}</span><B on={w.stop}>Stop</B></div> : (
            <>
              <div className="dz-actions"><B on={w.picture} title="All versions beside each other, to show someone who is to choose">Save a picture of all</B></div>
              <div className="dz-pair">
                <Select value={format} label="File type for the versions" variant="field" searchable={false} options={FORMAT_CHOICES.map((f) => ({ value: f.id, label: f.label }))} onChange={setFormat} />
                <B on={() => w.files(format)} title="One zip with a file for each version and a list of its threads">Save files</B>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <p className="dz-hint">The same design in other threads and on another cloth. Go from one to the other with a click.</p>
          <div className="dz-actions"><B on={w.add}>Make a second version</B></div>
        </>
      )}
    </Group>
  );
}

export function ToneGroup({ api }) {
  const { ways: w, selection } = api, t = w.tone, list = useMemo(() => threadsIn(api.design, selection.length ? selection : null), [api.design, selection]);
  if (!list.length) return null;
  return (
    <Group title={selection.length ? "Colours of the chosen shapes" : "All colours at once"}>
      <Row label="Turn" title="Round the colour wheel: red, yellow, green, blue" stack><Slider label="Turn all colours round the colour wheel" value={t.hue} min={-180} max={180} step={5} format={(v) => `${v}°`} onChange={(v) => w.setTone({ hue: v })} /></Row>
      <Row label="Stronger" stack><Slider label="Stronger or paler" value={t.strong} min={-100} max={100} step={5} format={(v) => `${v > 0 ? "+" : ""}${v}%`} onChange={(v) => w.setTone({ strong: v })} /></Row>
      <Row label="Lighter" stack><Slider label="Lighter or darker" value={t.light} min={-80} max={80} step={5} format={(v) => `${v > 0 ? "+" : ""}${v}%`} onChange={(v) => w.setTone({ light: v })} /></Row>
      <div className="dz-actions"><B on={w.swap} disabled={list.length < 2} title="Every thread takes the place of the next one. Press again for another mix">Swap them round</B></div>
    </Group>
  );
}

export function ThreadsUsed({ api }) {
  const list = useMemo(() => threadsIn(api.design), [api.design]);
  useSyncExternalStore(watchCharts, allCharts, allCharts); // (the names are those of the chart in use)
  if (!list.length || list.length > 40) return null;
  return (
    <Group title="Threads in the design">
      <ul className="dz-used">{list.map((c) => <li key={c}><ColorField value={c} label={nameOf(c)} used={list} onChange={(hex) => api.ways.replace(c, hex)} /><span>{nameOf(c)}</span></li>)}</ul>
    </Group>
  );
}

export function ChartGroup({ api }) {
  const charts = useSyncExternalStore(watchCharts, allCharts, allCharts), on = charts.find((c) => c.on), file = useRef(null), [sure, setSure] = useState(false);
  return (
    <Group title="Thread chart">
      <Row label="Pick from"><Select value={on ? on.id : ""} label="Thread chart" variant="field" searchable={false} options={[{ value: "", label: `Plain colours (${THREADS.length})` }, ...charts.map((c) => ({ value: c.id, label: `${c.label} (${c.threads.length})` }))]} onChange={(id) => { setSure(false); chooseChart(id || null); }} /></Row>
      <div className="dz-actions">
        <B on={() => file.current.click()} title="A list from the maker of your thread, saved as CSV or text: a number or name and a colour on each line">Add your thread chart</B>
        <B on={api.ways.match} disabled={!api.design.objects.length} title="Every colour of the design becomes the nearest thread of this chart">Match the design to it</B>
        {on && !sure && <B on={() => setSure(true)}>Delete this chart</B>}
        {on && sure && <B danger on={() => { forgetChart(on.id); setSure(false); }}>Delete “{on.label}”</B>}
        <input ref={file} type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) api.ways.addChart(f); }} />
      </div>
      {!charts.length && <p className="dz-hint">Your thread shop has the list. Save it as CSV: one thread on each line, like “1147, Red, #c8102e”.</p>}
    </Group>
  );
}
