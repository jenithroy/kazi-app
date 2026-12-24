/** The Words tab: add words, and everything about the words that are chosen. */
import { useEffect, useRef } from "react";
import { Group } from "../Controls";
import { TextRows } from "../sections";
import { WordsIcon } from "./benchIcons";

export default function WordsTab({ api, one, focus }) {
  const box = useRef(null), text = one && one.kind === "text" && one.text ? one : null, others = api.design.objects.filter((o) => o.kind === "text" && o.text && o !== text);
  // (new words, or words opened with a double click: the next thing is typing)
  useEffect(() => { if (focus && text) { box.current?.focus(); box.current?.select(); } }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="dz-actions">
        <button type="button" className={`kb-btn ${text ? "kb-btn--ghost" : "kb-btn--primary"}`} onClick={() => api.stageHooks.onCreateText(0, 0)}><WordsIcon size={15} />Add words</button>
        <button type="button" className="kb-btn kb-btn--ghost" onClick={api.createMonogram} title="Initials set into a round form, with a frame">Monogram</button>
      </div>
      {text && <Group title="The chosen words"><TextRows api={api} one={text} textRef={box} /></Group>}
      {others.length > 0 && (
        <Group title={text ? "Other words" : "Words in the design"}>
          <div className="dz-actions">{others.map((o) => <button key={o.id} type="button" className="kb-btn kb-btn--ghost dzb-word" onClick={() => api.setSelection([o.id])}>{o.name}</button>)}</div>
        </Group>
      )}
    </>
  );
}
