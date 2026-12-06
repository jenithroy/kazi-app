import { useEffect, useRef, useState } from "react";
import { CLOCK_NOTE_MAX, CLOCK_NOTE_MIN, fmtClock } from "../../lib/attendance";

/**
 * Change ONE of a person's clock times for a day: the clock-in or the clock-out, never both at once. A time box and the note that has
 * to go with the change (why it is being changed: it is kept on the day and in the change history). `onSave(time, note)` resolves to
 * `true` when it saved (the caller then closes this) or to a sentence saying what went wrong, which is shown and leaves the box open so
 * nothing typed is lost. Escape cancels; Ctrl or Cmd + Enter saves.
 */
export default function ClockEditor({ row, which, onSave, onCancel }) {
  const isIn = which === "in";
  const current = fmtClock(isIn ? row.inAt : row.outAt);          // "" when that time was never recorded
  const [time, setTime] = useState(current);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const box = useRef(null);

  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);

  const reason = note.trim();
  const changed = time !== "" && time !== current;
  const ready = changed && reason.length >= CLOCK_NOTE_MIN;

  async function save() {
    if (busy || !ready) return;
    setBusy(true);
    setProblem("");
    const result = await onSave(time, reason);
    if (result !== true) { setProblem(typeof result === "string" ? result : "Not saved. Try again."); setBusy(false); }
  }

  function onKeyDown(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onCancel(); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
  }

  const label = isIn ? "Clock-in" : "Clock-out";
  return (
    <div className="at-noter at-clk" onKeyDown={onKeyDown}>
      <div className="at-clk-row">
        <label className="at-clk-time">
          <span>{label} time{current ? <small> (now {current})</small> : <small> (none recorded)</small>}</span>
          <input ref={box} type="time" value={time} disabled={busy} aria-label={`${label} time for ${row.name}`} onChange={(e) => setTime(e.target.value)} />
        </label>
      </div>
      <textarea
        className="at-noter-box"
        rows={2}
        maxLength={CLOCK_NOTE_MAX}
        value={note}
        placeholder="Why is it being changed? (required)"
        aria-label={`Why ${row.name}'s ${label.toLowerCase()} is being changed`}
        aria-required="true"
        disabled={busy}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="at-noter-foot">
        {problem
          ? <span className="at-noter-err" role="alert">{problem}</span>
          : <span className="at-noter-count">{changed && reason.length < CLOCK_NOTE_MIN ? "Say why in a few words." : ""}</span>}
        <button type="button" className="kb-btn kb-btn--ghost" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className="kb-btn kb-btn--primary" onClick={save} disabled={busy || !ready}>
          {busy ? "Saving…" : `Save ${label.toLowerCase()}`}
        </button>
      </div>
    </div>
  );
}
