/** The settings of a frame and of ornaments while they have just been made: a picture for every form, nine places to put an ornament, and what goes with them. */
import { useMemo } from "react";
import { Row } from "./Controls";
import StitchSettings from "./StitchSettings";
import { canFill, FRAMES, frameOf, frameShapes, PLACES } from "../../lib/digitizer/frames";
import { drawingOf } from "../../lib/digitizer/myArt";

const num = (key, label, min, max, step = 0.5, digits = 1, unit = "mm") => ({ key, label, kind: "number", value: min, min, max, step, digits, unit });
const pick = (key, label, ...options) => ({ key, label, kind: "choice", value: options[0][0], options: options.map(([value, text, title]) => ({ value, label: text, title })) });
const NONE = { used: [], mine: [] };

/** A form as lines in a box of 52 by 32. */
function picture(form) {
  const w = form.even ? 26 : 40, h = form.even ? 26 : 22;
  return frameShapes([[[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]], { form: form.id, own: { count: form.id === "wreath" ? 6 : form.id === "seal" ? 16 : 14, corner: form.id === "corners" ? 0 : 40 }, margin: 0, count: 1, gap: 2 })
    .flatMap((s) => s.rings.map((r) => ({ r, open: s.open })));
}
let pictures = null;
function icons() {
  if (pictures) return pictures;
  pictures = FRAMES.map((f) => {
    const list = picture(f), xs = list.flatMap((l) => l.r.map((p) => p[0])), ys = list.flatMap((l) => l.r.map((p) => p[1])), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), k = Math.min(44 / (x1 - x0), 26 / (y1 - y0));
    return { id: f.id, label: f.label, d: list.map(({ r, open }) => `M${r.map((p) => `${(26 + (p[0] - (x0 + x1) / 2) * k).toFixed(1)} ${(16 + (p[1] - (y0 + y1) / 2) * k).toFixed(1)}`).join("L")}${open ? "" : "Z"}`).join("") };
  });
  return pictures;
}

export function FrameSettings({ opts, onChange }) {
  const form = frameOf(opts.form), list = useMemo(icons, []);
  const params = [
    ...(form.open || form.leaves ? [] : [pick("as", "Made of", ["line", "A line"], ["patch", "Filled, with an edge", "A filled piece under the shapes with a line round it, like a badge"], ["fill", "Filled"])]),
    num("margin", "Free inside", -20, 100),
    ...(form.leaves || opts.as === "fill" ? [] : [num("count", "Lines", 1, 6, 1, 0, ""), ...(opts.count > 1 ? [num("gap", "Between them", 0.5, 30)] : [])]),
  ];
  return (
    <>
      <Row label="Form" stack>
        <div className="dz-textshapes" role="radiogroup" aria-label="Form of the frame">
          {list.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={form.id === f.id} aria-label={f.label} title={f.label} className={form.id === f.id ? "is-on" : ""} onClick={() => onChange({ form: f.id })}>
              <svg viewBox="0 0 52 32" width="52" height="32" aria-hidden="true"><path d={f.d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" /></svg>
            </button>
          ))}
        </div>
      </Row>
      <StitchSettings type={{ id: form.id, params: form.params }} own={opts.owns[form.id]} colours={NONE} onChange={(patch) => onChange({ owns: { ...opts.owns, [form.id]: { ...opts.owns[form.id], ...patch } } })} />
      <StitchSettings type={{ id: "frame", params }} own={opts} colours={NONE} onChange={onChange} />
    </>
  );
}

export function OrnamentSettings({ opts, onChange, alone }) {
  const on = new Set(opts.places.split(" "));
  const toggle = (id) => { const next = new Set(on); if (next.has(id)) next.delete(id); else next.add(id); if (next.size) onChange({ places: PLACES.map((p) => p[0]).filter((p) => next.has(p)).join(" ") }); };
  const params = [
    num("size", "Size", 2, 150),
    ...(alone ? [] : [num("distance", "From the shapes", -30, 100), pick("face", "They stand", ["same", "All alike"], ["mirror", "In pairs", "The right side is a mirror image of the left"], ["out", "Heads outwards"])]),
    ...(canFill(drawingOf(opts.art)) ? [{ key: "solid", label: "Filled in", kind: "toggle", value: true }] : []),
  ];
  return (
    <>
      <StitchSettings type={{ id: "ornament", params: [{ key: "art", label: "Ornament", kind: "art", set: "motifs", value: "heart" }] }} own={opts} colours={NONE} onChange={onChange} />
      {!alone && (
        <Row label="Places" stack>
          <div className="dz-places" role="group" aria-label="Places of the ornaments">
            {PLACES.map(([id, , , label]) => <button key={id} type="button" aria-pressed={on.has(id)} aria-label={label} title={label} className={on.has(id) ? "is-on" : ""} onClick={() => toggle(id)} />)}
          </div>
        </Row>
      )}
      <StitchSettings type={{ id: "ornaments", params }} own={opts} colours={NONE} onChange={onChange} />
    </>
  );
}
