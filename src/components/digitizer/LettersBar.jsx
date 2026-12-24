/** The strip over the canvas while the "Move letters" tool is on. */
export default function LettersBar({ api }) {
  const v = api.letterView, n = v ? v.chosen.length : 0, name = n === 1 ? v.list.find((l) => l.n === v.chosen[0])?.name : "", act = api.letterTool, touched = v && v.list.some((l) => l.change);
  const msg = !v ? "Getting the letters…" : v.joined && !n ? "In this font the letters join, so a whole line moves." : !n ? "Click a letter, then drag it. Shift and click takes more." : `${n === 1 ? `“${name.slice(0, 12)}”` : `${n} letters`}: drag to move, the round handle turns, the square one makes it bigger.`;
  return (
    <div className="dz-tracebar" role="group" aria-label="Move letters" onMouseDown={(e) => { if (e.target.closest("button")) e.preventDefault(); }}>
      <span className="dz-tracebar-msg" role="status">{msg}</span>
      <div className="dz-tracebar-ctl">
        <button type="button" className="dz-tool dz-tool--text" disabled={!n} onClick={() => act.reset(false)} title="Put the chosen letters back in their places (Delete)">Put back</button>
        <button type="button" className="dz-tool dz-tool--text" disabled={!touched} onClick={() => act.reset(true)}>Put all back</button>
        <button type="button" className="dz-tool dz-tool--text is-on" onClick={() => api.setTool("select")} title="Esc">Done</button>
      </div>
    </div>
  );
}
