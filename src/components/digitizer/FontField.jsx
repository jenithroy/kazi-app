/** The font of a text: the page's own list, the fonts installed on this computer (when the person lets the browser show them), or one from a file. */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Select from "../Select";
import { Row } from "./Controls";
import { FONTS, OWN, THREAD_FONT, addFontFile, fontLabel, fontsOfComputer } from "../../lib/digitizer/text";
import { allAlphabets, alphabetOf, isMine, removeAlphabet, watchAlphabets } from "../../lib/digitizer/myLetters";

let known = null; // the fonts of this computer, once the person has shown them
const opened = new Set(); // the ids of the fonts opened from a file

export default function FontField({ api, value, onChange }) {
  const [, redraw] = useState(0), [asking, setAsking] = useState(false), file = useRef(null), can = typeof window !== "undefined" && !!window.queryLocalFonts;
  // Allowed before: they are there without asking.
  useEffect(() => {
    if (known || !can || !navigator.permissions) return;
    let on = true;
    navigator.permissions.query({ name: "local-fonts" }).then((p) => (p.state === "granted" ? fontsOfComputer() : null)).then((list) => { if (list && list.length) { known = list; if (on) redraw((n) => n + 1); } }).catch(() => {});
    return () => { on = false; };
  }, [can]);
  const show = async () => {
    setAsking(true); // (a computer with hundreds of fonts may need a while)
    try {
      const list = await fontsOfComputer();
      if (list && list.length) { known = list; redraw((n) => n + 1); api.notify(`${list.length} fonts of this computer are in the list now.`); }
      else api.notify("The browser did not show any fonts. Allow \"Fonts\" for this page in the browser's site settings, or open a font file.", "error");
    } catch (e) { api.notify(`The fonts could not be read: ${e.message}`, "error"); }
    setAsking(false);
  };
  const open = async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try { const id = await addFontFile(f); opened.add(id); onChange(id); } catch { api.notify("That file is not a font the browser can read. Use a .ttf, .otf, .woff or .woff2 file.", "error"); }
  };
  const mine = useSyncExternalStore(watchAlphabets, allAlphabets, allAlphabets), carried = Object.values(api.design.alphabets || {}).filter((a) => isMine(a.id) && !mine.some((m) => m.id === a.id));
  const [sure, setSure] = useState(null), has = isMine(value) ? alphabetOf(value, api.design.alphabets) : null, stored = has && mine.some((a) => a.id === has.id);
  const own = [...new Set([...opened, ...(known || []).map((f) => OWN + f), ...(String(value).startsWith(OWN) ? [value] : [])])];
  return (
    <>
      <Row label="Font">
        <Select value={value} label="Font" variant="field" options={[{ value: THREAD_FONT.id, label: THREAD_FONT.label }, ...[...mine, ...carried].map((a) => ({ value: a.id, label: a.label })), ...FONTS.map((f) => ({ value: f.id, label: f.label })), ...own.map((id) => ({ value: id, label: fontLabel(id) }))]} onChange={onChange} />
      </Row>
      {has && <p className="dz-hint">{`It has ${Object.keys(has.glyphs).sort((a, b) => a.localeCompare(b)).join(" ")}`}</p>}
      <div className="dz-actions">
        {stored && sure !== has.id && <button type="button" className="kb-btn kb-btn--ghost" onClick={() => setSure(has.id)} title="Take them out of the font list of this computer">Delete these letters</button>}
        {stored && sure === has.id && <button type="button" className="kb-btn kb-btn--danger" onClick={() => { removeAlphabet(has.id); setSure(null); }} title="Designs that use them keep their own copy">Delete “{has.label}” for good</button>}
        {can && !known && <button type="button" className="kb-btn kb-btn--ghost" onClick={show} disabled={asking} title="The browser asks once whether this page may see them">{asking ? "Reading the fonts…" : "Fonts on this computer"}</button>}
        <button type="button" className="kb-btn kb-btn--ghost" onClick={() => file.current.click()}>Open a font file</button>
        <input ref={file} type="file" accept=".ttf,.otf,.woff,.woff2" hidden onChange={open} />
      </div>
    </>
  );
}
