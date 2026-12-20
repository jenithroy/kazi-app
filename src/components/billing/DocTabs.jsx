/**
 * The three kinds of document as tabs, each with how many there are in the period on screen, and after them `extra` tabs of their own (Requests:
 * { id, label, count, hot }; `hot` lights the count when something is waiting). A row of pills at every width (there are only a few, and short):
 * the arrow keys move between them, Home and End jump to the first and last.
 */
import { useEffect, useRef } from "react";
import { KINDS, WORDS } from "../../lib/billing";

export default function DocTabs({ value, onChange, counts, extra = [] }) {
  const listRef = useRef(null);
  const ids = [...KINDS, ...extra.map((tab) => tab.id)];
  // a phone's row of tabs scrolls sideways: the one chosen (Requests is the last) is brought into view
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ inline: "nearest", block: "nearest" }); }, [value]);

  function onKey(e) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
    const at = ids.indexOf(value);
    const next = e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : (at + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length;
    e.preventDefault();
    onChange(ids[next]);
    requestAnimationFrame(() => listRef.current?.querySelector('[aria-selected="true"]')?.focus());
  }

  return (
    <div ref={listRef} className="dt-tabs bl-doctabs" role="tablist" aria-label="Kind of document" onKeyDown={onKey}>
      {KINDS.map((k) => (
        <button
          key={k} type="button" role="tab" id={`bl-tab-${k}`} aria-selected={value === k} aria-controls="fin-pane"
          tabIndex={value === k ? 0 : -1} className="dt-tab" onClick={() => onChange(k)}
        >
          {WORDS[k].tab}
          {counts[k] != null && <i>{counts[k]}</i>}
        </button>
      ))}
      {extra.map((tab) => (
        <button
          key={tab.id} type="button" role="tab" id={`bl-tab-${tab.id}`} aria-selected={value === tab.id} aria-controls="fin-pane"
          tabIndex={value === tab.id ? 0 : -1} className="dt-tab" onClick={() => onChange(tab.id)}
        >
          {tab.label}
          {tab.count != null && <i className={tab.hot ? "bl-hot" : undefined}>{tab.count}{tab.hot && <span className="fn-sr"> waiting</span>}</i>}
        </button>
      ))}
    </div>
  );
}
