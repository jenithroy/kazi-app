/** One file for every name of a list: the chosen words are changed, the rest of the design stays. */
import { useMemo, useState } from "react";
import Select from "../Select";
import { NumberField, Row, Segmented } from "./Controls";
import Window from "./Window";
import { FORMAT_CHOICES } from "../../lib/digitizer/formatsInfo";
import { MOST_NAMES, rowsFrom } from "../../lib/digitizer/names";

const few = (list) => `${list.slice(0, 6).join(", ")}${list.length > 6 ? ` and ${list.length - 6} more` : ""}`;
export default function NamesWindow({ api }) {
  const { open, state, close, stop, makeNames } = api.names, { design } = api, texts = open.ids.map((id) => design.objects.find((o) => o.id === id)).filter(Boolean), more = texts.length > 1;
  const [list, setList] = useState(""), [format, setFormat] = useState("dst"), [most, setMost] = useState(() => Math.max(10, Math.round(design.hoop.w - 10))), [stay, setStay] = useState("middle"), [only, setOnly] = useState("all");
  const { rows, left } = useMemo(() => rowsFrom(list, texts.length), [list, texts.length]), others = design.objects.length > texts.length, busy = !!state && !state.done, done = state && state.done;
  const footer = busy ? (
    <>
      <p role="status">{`${state.at + 1} of ${state.of}: ${state.name}`}</p>
      <button type="button" className="kb-btn" onClick={stop}>Stop</button>
    </>
  ) : (
    <>
      {done && <p role="status">{`Saved ${done.file}`}</p>}
      <button type="button" className="kb-btn" onClick={close}>{done ? "Close" : "Cancel"}</button>
      <button type="button" className="kb-btn kb-btn--primary" disabled={!rows.length} onClick={() => makeNames(rows, { format, most, stay, only: only === "words" })}>{rows.length ? `Make ${rows.length} ${rows.length === 1 ? "file" : "files"}` : "Make the files"}</button>
    </>
  );
  return (
    <Window id="dz-names" title="A file for every name" sub={more ? `${texts.length} words change` : `“${texts[0]?.name || ""}” changes, the rest stays`} onClose={close} busy={busy} footer={footer}>
      <div className="dzd-two">
        <label className="dzd-list">
          <span>{more ? `One on each line: ${texts.map((o) => o.name).join(", ")}` : "One name on each line"}</span>
          <textarea data-first value={list} disabled={busy} spellCheck={false} placeholder={more ? "Ram Thapa, 10\nSita Rai, 7" : "Ram Thapa\nSita Rai"} onChange={(e) => setList(e.target.value)} />
          <small>{left ? `${rows.length} names. The last ${left} are left out: at most ${MOST_NAMES} at a time.` : rows.length ? `${rows.length} ${rows.length === 1 ? "name" : "names"}` : "You can paste a column from a spreadsheet."}</small>
        </label>
        <div className="dzd-set">
          <Row label="At most" title="A longer name is made smaller until it fits"><NumberField label="The widest a name may be" value={most} min={5} max={1000} digits={0} step={5} unit="mm" onChange={setMost} /></Row>
          <Row label="Stays put" stack title="What does not move when a name is longer or shorter"><Segmented label="What stays in its place" value={stay} onChange={setStay} options={[{ value: "left", label: "Left edge" }, { value: "middle", label: "Middle" }, { value: "right", label: "Right edge" }]} /></Row>
          {others && <Row label="In each file" stack><Segmented label="What is in each file" value={only} onChange={setOnly} options={[{ value: "all", label: "Whole design" }, { value: "words", label: "Only the name" }]} /></Row>}
          <Row label="File type"><Select value={format} label="File type" variant="field" options={FORMAT_CHOICES.map((f) => ({ value: f.id, label: f.label }))} onChange={setFormat} /></Row>
          {done ? (
            <div className="dzd-notes">
              <p>{done.count === 1 ? "One file is made." : `${done.count} files are in one zip, with a list of their sizes.`}</p>
              {done.small.length > 0 && <p>{`Made smaller to fit: ${few(done.small)}.`}</p>}
              {done.tiny.length > 0 && <p className="is-warn">{`Too small to read once sewn: ${few(done.tiny)}. Give them more width, or use “Thread letters”.`}</p>}
              {done.big.length > 0 && <p className="is-warn">{`Bigger than the hoop: ${few(done.big)}.`}</p>}
              {done.missing.length > 0 && <p className="is-warn">{`This font has no ${done.missing.map((ch) => `“${ch}”`).join(", ")}: left out.`}</p>}
              {done.empty > 0 && <p className="is-warn">{`${done.empty} had nothing to sew.`}</p>}
            </div>
          ) : <p className="dz-hint">The names use the font and the stitching of the words you chose. The design on the page is not changed.</p>}
        </div>
      </div>
    </Window>
  );
}
