/**
 * The Patterns tab: every pattern and small drawing, ours and the person's own. A click puts one on the chosen shapes (with nothing chosen: on all of them), the way that is picked above the
 * list, or it goes on the cloth as a stamp. The maker opens from here.
 */
import { useMemo, useState } from "react";
import { Segmented } from "../Controls";
import { ArtPreview, useArtGroups } from "../StitchPicker";
import { useMyArt } from "../useArt";
import { isOwn } from "../../../lib/embroidery/stitch/types/art/own.js";
import { Plus } from "../icons";
import { meantNow } from "./meant";

const SETS = [{ value: "patterns", label: "Patterns" }, { value: "motifs", label: "Small drawings" }];
const WAYS = {
  patterns: [{ value: "pressed", label: "Pressed in", title: "A solid fill with the pattern in its needle holes" }, { value: "lines", label: "Fine lines", title: "The lines themselves: the cloth shows between them" }],
  motifs: [
    { value: "stamp", label: "Stamp", title: "Click on the cloth to put one there" },
    { value: "motifs", label: "Fill", title: "Many small ones set out over the chosen shape" },
    { value: "line", label: "Edge", title: "One after the other along the edge of the chosen shape, or along a line" },
  ],
};

export default function PatternsTab({ api }) {
  const [set, setSet] = useState(api.prefs.artSet === "motifs" ? "motifs" : "patterns"), [ways, setWays] = useState({ patterns: "pressed", motifs: "stamp" }), [word, setWord] = useState(""), [picked, setPicked] = useState(null);
  const groups = useArtGroups(set, word), mine = useMyArt(), way = ways[set], { selected, tool, design } = api, { who, whole } = useMemo(() => meantNow({ selected, tool, design }), [selected, tool, design]), one = picked && isOwn(picked) ? api.art.find(picked) : null;
  // What is in use on the chosen shape, or lies ready for the next one.
  const now = useMemo(() => {
    if (set === "motifs" && way === "stamp") return api.tool === "stamp" ? api.stamp.art : null;
    const kind = { pressed: "patterned", lines: "linework", motifs: "motif", line: "motif" }[way], from = who[0] || api.nextStyle, part = way === "line" ? from.stroke : from.fill;
    return part.type === kind ? (part.params && part.params[kind] && part.params[kind].art) || null : null;
  }, [set, way, api.tool, api.stamp.art, who, api.nextStyle]);
  const chooseSet = (v) => { setSet(v); setPicked(null); api.setPrefs({ artSet: v }); };
  const use = (id) => {
    setPicked(id);
    if (way === "stamp") { api.art.startStamp(id); return; }
    const done = api.art.useIt(id, way, who.map((o) => o.id));
    if (done === "next") api.notify("It is ready for the next shape you draw.");
    else if (done === "shapes" && whole && who.length > 1) api.notify(`All ${who.length} shapes have it now. Ctrl+Z takes it back.`);
  };
  const keep = (id) => { const kept = api.art.saveDrawing(api.art.find(id)); if (kept) api.notify(`“${kept.label}” is kept with your own patterns.`); };
  const remove = (id) => { const gone = api.art.find(id); api.art.removeDrawing(id); setPicked(null); api.notify(`“${gone.label}” is deleted from your own patterns. Designs that use it keep it.`); };
  return (
    <>
      <button type="button" className="kb-btn kb-btn--primary dzb-make" onClick={() => api.art.open({ set, as: way === "stamp" ? "motifs" : way })}><Plus size={14} aria-hidden="true" />Draw my own pattern</button>
      <Segmented label="Which kind" value={set} onChange={chooseSet} options={SETS} size="two" />
      <div className="dzb-way">
        <span>Use it as</span>
        <Segmented label="Use it as" value={way} onChange={(v) => { setWays((w) => ({ ...w, [set]: v })); if (api.tool === "stamp" && v !== "stamp") api.setTool("select"); }} options={WAYS[set]} size="wrap" />
      </div>
      <p className="dz-hint">{way === "stamp" ? "Choose a drawing, then click on the cloth." : !who.length ? "Click one for the next shape you draw." : who.length === 1 ? `Click one to use it on “${who[0].name}”.` : whole ? `Click one to use it on all ${who.length} shapes, or click a shape on the cloth first.` : `Click one to use it on the ${who.length} chosen shapes.`}</p>
      {one && (
        <div className="dzb-mine" role="group" aria-label={`Your pattern ${one.label}`}>
          <b>{one.label}</b>
          {mine.some((a) => a.id === picked) ? (
            <>
              <button type="button" className="kb-btn kb-btn--ghost" onClick={() => api.art.open({ art: one, set, as: way === "stamp" ? "motifs" : way })}>Change</button>
              <button type="button" className="kb-btn kb-btn--ghost" onClick={() => api.art.open({ art: one, copy: true, set, as: way === "stamp" ? "motifs" : way })}>Copy</button>
              <button type="button" className="kb-btn kb-btn--ghost kb-btn--danger" onClick={() => remove(picked)}>Delete</button>
            </>
          ) : <button type="button" className="kb-btn kb-btn--ghost" onClick={() => keep(picked)}>Keep it with my own</button>}
        </div>
      )}
      <input type="search" className="dzb-find" value={word} placeholder="Search" aria-label="Search by name" onChange={(e) => setWord(e.target.value)} />
      {!groups.length && <p className="dz-hint">Nothing has that name.</p>}
      {groups.map((g) => (
        <section key={g.title} className="dz-group dzb-artgroup">
          <header><h3>{g.title}</h3><small>{g.items.length}</small></header>
          <div className="dzb-art" role="group" aria-label={g.title}>
            {g.items.map((a) => <button key={a.id} type="button" title={a.label} aria-label={a.label} aria-pressed={now === a.id} className={now === a.id ? "is-on" : ""} onClick={() => use(a.id)}><ArtPreview set={set} id={a.id} /></button>)}
          </div>
        </section>
      ))}
    </>
  );
}
