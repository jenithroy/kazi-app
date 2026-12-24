/**
 * What is about the file that comes out, in parts (bench/FilesSide.jsx puts them together): what the design comes to (stitches, colours, size,
 * time), anything that will not sew well, the threads in the order they are loaded, the machine's settings, and the buttons that save the file.
 */
import { Group, Row, NumberField, Toggle } from "./Controls";
import { Working } from "./WorkSign";
import { FORMAT_CHOICES } from "../../lib/digitizer/formatsInfo";
import { HOOPS, SEWING } from "../../lib/digitizer/model";
import { formatMinutes } from "../../lib/digitizer/stats";
import { stopText } from "../../lib/digitizer/cloth";
import { rgbToHex } from "../../lib/embroidery/thread/chart";
import { nameOf } from "../../lib/digitizer/threadCharts";

const n = (v) => Number(v).toLocaleString("en-GB");

/** What the design comes to, and anything about it that will not sew well. */
export function DesignFacts({ api }) {
  const { design, summary, stitches, generating, genError, stale } = api, settings = design.settings || {}, hoop = design.hoop;
  const tooBig = summary && (summary.widthMm > hoop.w + 0.05 || summary.heightMm > hoop.h + 0.05), warnings = (stitches?.warnings || []).filter((w) => !w.quiet); // (a quiet one is said where the stitch is picked)
  return (
    <Group title="This design" action={generating ? <Working api={api} /> : stale && !genError ? <span className="dz-busy">Updating…</span> : null}>
      {genError && <p className="dz-warn" role="alert">{genError}{stale ? " The numbers and threads below are from before this change, and saving is off until it is fixed." : ""}</p>}
      {summary ? (
        <dl className="dz-facts">
          <div><dt>Stitches</dt><dd>{n(summary.stitches)}</dd></div>
          <div><dt>Colours</dt><dd>{summary.colours ?? summary.blocks.length}{summary.blocks.length > (summary.colours ?? summary.blocks.length) ? ` · ${summary.blocks.length - 1} changes` : ""}</dd></div>
          <div><dt>Size</dt><dd>{summary.widthMm.toFixed(1)} × {summary.heightMm.toFixed(1)} mm</dd></div>
          <div title={`A guess, for one machine head at ${n(700)} stitches a minute`}><dt>Time</dt><dd>{formatMinutes(summary.minutes)}</dd></div>
          <div><dt>Trims</dt><dd>{summary.trims}</dd></div>
          {summary.stops > 0 && <div title="The machine stands still for you to lay or trim cloth"><dt>Stops</dt><dd>{summary.stops}</dd></div>}
          <div><dt>Thread</dt><dd>~{summary.threadMetres.toFixed(1)} m</dd></div>
        </dl>
      ) : <p className="dz-hint">{generating ? "Making the stitches…" : "No stitches yet."}</p>}
      {tooBig && !settings.split && (
        <div className="dz-warn">
          <p>The design is bigger than the {hoop.w} × {hoop.h} mm hoop. Make it smaller, or use a bigger hoop.</p>
          <button type="button" className="kb-btn kb-btn--ghost" onClick={() => {
            const fit = HOOPS.filter((h) => h.w >= summary.widthMm + 4 && h.h >= summary.heightMm + 4).sort((a, b) => a.w * a.h - b.w * b.h)[0];
            api.setHoop(fit ? fit.w : Math.ceil(summary.widthMm + 6), fit ? fit.h : Math.ceil(summary.heightMm + 6));
          }}>Use the smallest hoop that fits</button>{" "}
          <button type="button" className="kb-btn kb-btn--ghost" onClick={() => api.setDesign({ settings: api.partSettings(hoop) })}>Sew it in parts</button>
        </div>
      )}
      {warnings.map((w, i) => <p key={i} className="dz-warn">{w.message}</p>)}
      {(settings.sewing || 1) < SEWING && (
        <div className="dz-warn">
          <p>This design was made before the stitching got better, so it is sewn exactly as it was then. With the new stitching the cloth is covered as in production files, letters are sewn without cuts inside them, and there are far fewer trims.</p>
          <button type="button" className="kb-btn kb-btn--ghost" onClick={() => api.setDesign({ settings: { ...settings, sewing: SEWING } })}>Use the new stitching</button>
        </div>
      )}
    </Group>
  );
}

/** The threads in the order they are loaded, with the stops for a person's hands. */
export function ThreadOrder({ api }) {
  const { summary } = api;
  if (!summary) return null;
  return (
    <Group title={summary.stops ? "Threads and stops, in order" : "Threads, in the order they are loaded"}>
      <ol className="dz-threads">
        {(summary.stops ? summary.steps : summary.blocks).map((b, i) => {
          const hex = b.thread ? rgbToHex(b.thread.r, b.thread.g, b.thread.b) : "#cccccc";
          return (
            <li key={i}>
              {b.stop && <p className="dz-stop">{stopText(b.stop)}</p>}
              <span className="dz-onum">{i + 1}</span>
              <span className="dz-dot dz-dot--lg" style={{ background: hex }} />
              <span className="dz-pal-n">{nameOf(hex)}<small>{hex}</small></span>
              <span className="dz-pal-p">{n(b.stitches)}</span>
            </li>
          );
        })}
      </ol>
    </Group>
  );
}

/** When the thread is cut, the shortest stitch, tie stitches, and where the middle is. */
export function MachineSettings({ api }) {
  const { design, summary } = api, settings = design.settings || {}, shortest = settings.sewing >= 2 ? 0.3 : 0.2;
  const trimOver = settings.trimOver ?? 3, lock = settings.lock ?? true, centre = settings.centre ?? true;
  const setSettings = (patch) => api.setDesign({ settings: { ...settings, ...patch } }, "coalesce");
  return (
    <Group title="Machine settings">
      <Row label="Cut thread on jumps over">
        <NumberField label="Trim distance in millimetres" value={trimOver} min={0.5} max={30} digits={1} step={0.5} unit="mm" onChange={(v) => setSettings({ trimOver: v })} />
      </Row>
      <Row label="No stitch shorter than" title="Very short stitches break thread and wear a hole in the cloth. Tie stitches stay.">
        <NumberField label="Shortest stitch in millimetres" value={settings.shortest ?? shortest} min={shortest} max={1.5} digits={1} step={0.1} unit="mm" onChange={(v) => setSettings({ shortest: v <= shortest ? undefined : v })} />
      </Row>
      <Toggle checked={lock} onChange={(v) => setSettings({ lock: v })}>Add tie stitches at every start and cut</Toggle>
      <Toggle checked={centre} onChange={(v) => setSettings({ centre: v })}>Put the middle of the design at the middle of the hoop in the file</Toggle>
      {summary?.stops > 0 && <Toggle checked={!!settings.hoopOut} onChange={(v) => setSettings({ hoopOut: v })}>Bring the hoop to the front at every stop, to reach the cloth</Toggle>}
    </Group>
  );
}

/** A button for every kind of file, and what else can be saved. */
export function SaveFormats({ api }) {
  const { design, summary, stitches, generating, stale, exporting } = api, ready = !!stitches && !stale && !generating && !!summary?.stitches && api.partsReady;
  return (
    <Group title={api.inParts ? `Save the ${api.parts.places.length} files` : "Save the file"}>
      <div className="dz-formats">
        {FORMAT_CHOICES.map((f) => (
          <button key={f.id} type="button" className={`dz-format${f.main ? " is-main" : ""}`} disabled={!ready || exporting} onClick={() => api.exportFormats([f.id])} title={`Save as ${f.label}`}>
            <strong>{f.label}</strong>
            <span>{f.who}</span>
          </button>
        ))}
      </div>
      <div className="dz-actions">
        <button type="button" className="kb-btn kb-btn--ghost" disabled={!ready || exporting} onClick={() => api.exportFormats(FORMAT_CHOICES.map((f) => f.id))}>Save all six</button>
        <button type="button" className="kb-btn kb-btn--ghost" disabled={!ready} onClick={() => api.exportPreview()}>Save a picture</button>
        <button type="button" className="kb-btn kb-btn--ghost" disabled={!ready} onClick={() => api.printProduction()}>Print the sheet</button>
        {design.objects.some((o) => o.visible && !o.open && o.fill.type === "applique") && <button type="button" className="kb-btn kb-btn--ghost" onClick={api.exportPieces} title="The outlines of the pieces of cloth in real size (SVG), for a cutting machine">Save the cloth pieces</button>}
      </div>
    </Group>
  );
}
