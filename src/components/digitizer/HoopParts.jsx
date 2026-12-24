/** "Sew it in parts": the design split over a hoop that is smaller than it. The hoop, how many hoopings it comes to, a look at each of them, and what the operator has to know. */
import Select from "../Select";
import { Group, NumberField, Row, Segmented, Toggle } from "./Controls";
import { HOOPS } from "../../lib/digitizer/model";
import { allHoops, hoopOf } from "../../lib/digitizer/myHoops";
import { formatMinutes } from "../../lib/digitizer/stats";

const list = (n) => (n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` : `${n[0]}`);

/** The hoop to begin with: the biggest there is that is smaller than the design's own. */
const smaller = (hoop) => HOOPS.filter((h) => h.w * h.h < hoop.w * hoop.h && h.id !== "cap").sort((a, b) => b.w * b.h - a.w * a.h)[0] || { w: hoop.w, h: hoop.h };

export default function HoopParts({ api }) {
  const { design, parts, partsReady, partsError, inParts, shownPart } = api, split = design.settings?.split, places = parts?.places || [];
  const set = (hoop) => { api.setShownPart(0); api.setDesign({ settings: api.partSettings(hoop) }); };
  const over = places.map((p, i) => (p.over ? i + 1 : 0)).filter(Boolean), lone = places.map((p, i) => (i && p.from === null ? i + 1 : 0)).filter(Boolean);
  return (
    <Group title="Smaller hoop">
      <Toggle checked={!!split} onChange={(on) => set(on ? smaller(design.hoop) : null)} title="For a design that is bigger than what your machine can sew at once">Sew the design in parts</Toggle>
      {split && (
        <>
          <Row label="Hoop">
            <Select value={hoopOf(split.w, split.h)?.id || "custom"} label="Hoop for the parts" variant="field" searchable={false} options={[...allHoops().map((h) => ({ value: h.id, label: h.label })), { value: "custom", label: "Custom size" }]} onChange={(v) => { const h = allHoops().find((x) => x.id === v); if (h) set(h); }} />
          </Row>
          <Row label="Size (mm)" title="How much the machine can sew in one hooping">
            <div className="dz-pair">
              <NumberField label="Width of the smaller hoop in millimetres" value={split.w} min={40} max={1000} digits={0} unit="W" onChange={(v) => set({ w: v, h: split.h })} />
              <NumberField label="Height of the smaller hoop in millimetres" value={split.h} min={40} max={1000} digits={0} unit="H" onChange={(v) => set({ w: split.w, h: v })} />
            </div>
          </Row>
          {partsError ? <p className="dz-warn" role="alert">{partsError}</p> : !partsReady ? <p className="dz-hint">Working out the parts…</p> : !inParts ? <p className="dz-hint">It fits this hoop in one piece.</p> : (
            <>
              <Row label="Show" stack>
                <Segmented label="Which part is shown" size="wrap" value={String(shownPart)} onChange={(v) => { api.stopSim(); api.setShownPart(Number(v)); }} options={[{ value: "0", label: "All" }, ...places.map((p, i) => ({ value: String(i + 1), label: String(i + 1), title: `${p.summary.stitches.toLocaleString("en-GB")} stitches, ${formatMinutes(p.summary.minutes)}` }))]} />
              </Row>
              <Row label="Hoops across" title="More hoops than it takes give you more places for the seams"><NumberField label="Hoops beside each other" value={api.hoops.across} min={1} max={12} digits={0} step={1} onChange={(v) => api.hoops.count("xs", v)} /></Row>
              <Row label="Hoops down"><NumberField label="Hoops below each other" value={api.hoops.down} min={1} max={12} digits={0} step={1} onChange={(v) => api.hoops.count("ys", v)} /></Row>
              <div className="dz-actions">
                <button type="button" className={`kb-btn kb-btn--ghost${api.hoops.moving ? " is-on" : ""}`} aria-pressed={api.hoops.moving} onClick={() => { if (!api.hoops.moving) { api.stopSim(); api.setShownPart(0); } api.hoops.setMoving(!api.hoops.moving); }} title="Drag a hoop on the cloth. The ones in its row and column go along, and the design always stays covered">{api.hoops.moving ? "Done moving" : "Move the hoops"}</button>
                {split.w !== split.h && <button type="button" className="kb-btn kb-btn--ghost" onClick={() => { api.setShownPart(0); api.hoops.turn(); }}>Turn the hoop</button>}
                {api.hoops.own && <button type="button" className="kb-btn kb-btn--ghost" onClick={api.hoops.auto}>Automatic</button>}
              </div>
              <p className="dz-hint">
                {places.length} hoopings, one file for each. {parts.cut.length ? `${parts.cut.length === 1 ? "One shape is" : `${parts.cut.length} shapes are`} cut where two hoopings meet.` : "No shape is cut."} Crosses in a thread of their own show where the hoop goes next: pull them out at the end.
              </p>
              {over.length > 0 && <p className="dz-warn">There is no room beside the design for the crosses of hooping {list(over)}, so they lie on it. A bigger hoop gives them room.</p>}
              {lone.length > 0 && <p className="dz-warn">Hooping {list(lone)} touches no other, so it has no crosses. Place it by measure: the printed sheet says where.</p>}
            </>
          )}
        </>
      )}
    </Group>
  );
}
