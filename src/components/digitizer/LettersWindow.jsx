/** Shapes kept as letters: under each one the person types which letter it is. The set is then in the font list of all words. */
import { useMemo, useState, useSyncExternalStore } from "react";
import Select from "../Select";
import { Row, Toggle } from "./Controls";
import Window from "./Window";
import { graphemes } from "../../lib/digitizer/lettering";
import { allAlphabets, watchAlphabets } from "../../lib/digitizer/myLetters";

const NEW = "new";
export default function LettersWindow({ api }) {
  const { open, close, keepAsLetters } = api.names, { pieces } = open, sets = useSyncExternalStore(watchAlphabets, allAlphabets, allAlphabets);
  const [named, setNamed] = useState(() => pieces.map(() => "")), [to, setTo] = useState(NEW), [label, setLabel] = useState(""), [write, setWrite] = useState(true);
  const count = new Set(named.map((s) => s.trim()).filter(Boolean)).size, twice = named.map((s, i) => s.trim() && named.findIndex((q) => q.trim() === s.trim()) < i);
  const pics = useMemo(() => pieces.map((p) => { const [x0, y0, x1, y1] = p.box, m = Math.max(x1 - x0, y1 - y0) * 0.08 || 1; return { box: `${x0 - m} ${y0 - m} ${x1 - x0 + 2 * m} ${y1 - y0 + 2 * m}`, d: p.rings.map((r) => `M${r.map((q) => q.join(" ")).join("L")}Z`).join("") }; }), [pieces]);
  const all = (v) => { const list = graphemes(v).filter((ch) => ch.trim()); setNamed(pieces.map((_, i) => list[i] || "")); };
  return (
    <Window id="dz-letters" title="Keep as letters" sub="Say which letter each shape is" onClose={close} footer={(
      <>
        <button type="button" className="kb-btn" onClick={close}>Cancel</button>
        <button type="button" className="kb-btn kb-btn--primary" disabled={!count} onClick={() => keepAsLetters(named, { id: to === NEW ? undefined : to, label: label.trim() || undefined, write })}>{count ? `Keep ${count} ${count === 1 ? "letter" : "letters"}` : "Keep them"}</button>
      </>
    )}>
      <label className="dzd-all"><span>All at once, in this order</span><input data-first type="text" value={named.join("")} spellCheck={false} autoComplete="off" placeholder="ABC" onChange={(e) => all(e.target.value)} /></label>
      <ul className="dzd-pieces">
        {pics.map((p, i) => (
          <li key={i} className={twice[i] ? "is-twice" : ""}>
            <svg viewBox={p.box} aria-hidden="true"><path d={p.d} fillRule="evenodd" /></svg>
            <input type="text" value={named[i]} maxLength={12} spellCheck={false} autoComplete="off" aria-label={`Shape ${i + 1} is the letter`} onChange={(e) => setNamed(named.map((q, k) => (k === i ? e.target.value.trim() : q)))} />
            {twice[i] && <small>Twice</small>}
          </li>
        ))}
      </ul>
      <div className="dzd-set">
        {sets.length > 0 && <Row label="Put into"><Select value={to} label="Put into" variant="field" options={[{ value: NEW, label: "New letters" }, ...sets.map((a) => ({ value: a.id, label: a.label }))]} onChange={setTo} /></Row>}
        {to === NEW && <Row label="Name"><input className="dzd-text" type="text" value={label} maxLength={40} placeholder="My letters" aria-label="Name of the letters" onChange={(e) => setLabel(e.target.value)} /></Row>}
        <Toggle checked={write} onChange={setWrite}>Put words in these letters on the cloth</Toggle>
        <p className="dz-hint">A shape without a letter is left out. The letters are kept on this computer, and a design that uses them carries them along.</p>
      </div>
    </Window>
  );
}
