/**
 * The settings of one of the added stitches, drawn from its own list (lib/embroidery/stitch/types/index.js): a number, a choice, a switch, a colour, or a pattern or
 * motif picked by its picture. The finer ones (`more`) are folded away, and one that would change nothing (`when`) is not shown. A stitch that gets a new setting needs nothing here.
 * `open`: is there an open line among the shapes it is about? (Some settings of a line are about its ends.)
 */
import { useState } from "react";
import { NumberField, Slider, Segmented, Toggle, ColorField, Row } from "./Controls";
import { ArtPicker } from "./StitchPicker";
import { settingsFor } from "../../lib/embroidery/stitch/types/index.js";

let opened = false; // (the fold stays as it was left while the page is open)

export default function StitchSettings({ type, own, onChange, colours, open: ends }) {
  const s = settingsFor(type, own), [open, setOpen] = useState(opened), shown = type.params.filter((p) => !p.when || p.when(s, { open: ends })), fine = shown.filter((p) => p.more);
  const changed = fine.filter((p) => s[p.key] !== p.value).length;
  const row = (p) => {
    const v = s[p.key], set = (x) => onChange({ [p.key]: x, ...(x && p.brings ? p.brings(s) : null) }, p);
    if (p.kind === "toggle") return <div key={p.key} className="dz-row dz-row--stack"><Toggle checked={v} title={p.hint} onChange={set}>{p.label}</Toggle></div>;
    if (p.kind === "choice") return <Row key={p.key} label={p.label} title={p.hint} stack><Segmented label={p.label} value={v} options={p.options} onChange={set} size="wrap" /></Row>;
    if (p.kind === "colour") return <Row key={p.key} label={p.label} stack><ColorField value={v} label={p.label} used={colours.used} mine={colours.mine} onChange={set} /></Row>;
    if (p.kind === "art") return <Row key={p.key} label={p.label} stack><ArtPicker set={p.set} value={v} label={p.label} onChange={set} /></Row>;
    if (p.unit === "°" || p.unit === "%" || p.min < 0) { // (a share, an angle, or more and less than usual)
      return <Row key={p.key} label={p.label} title={p.hint} stack><Slider label={p.label} value={v} min={p.min} max={p.max} step={p.step} onChange={set} format={(x) => `${p.min < 0 && x > 0 ? "+" : ""}${Math.round(x)}${p.unit || ""}`} /></Row>;
    }
    return <Row key={p.key} label={p.label} title={p.hint} set><NumberField label={p.label} value={v} min={p.min} max={p.max} step={p.step} digits={p.digits} unit={p.unit} onChange={set} /></Row>;
  };
  return (
    <>
      {shown.filter((p) => !p.more).map(row)}
      {fine.length > 0 && <button type="button" className="dz-more" aria-expanded={open} onClick={() => { opened = !open; setOpen(!open); }}>{open ? "Fewer settings" : `More settings${changed ? ` (${changed} changed)` : ""}`}</button>}
      {open && fine.map(row)}
    </>
  );
}
