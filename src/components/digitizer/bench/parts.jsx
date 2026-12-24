/** Small pieces the tabs share: a tool as a tile with its name, a button with an icon, and a part that folds. */
import { DownIcon } from "./benchIcons";

/** A tool: its picture with its name under it. `keys` is the key that picks it. */
export function Tile({ icon, label, keys, on, onClick, disabled, title }) {
  return (
    <button type="button" className={`dzb-tile${on ? " is-on" : ""}`} aria-pressed={on} disabled={disabled} title={`${title || label}${keys ? ` (${keys})` : ""}`} onClick={onClick}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

export function Tiles({ title, children }) {
  return (
    <section className="dz-group">
      <header><h3>{title}</h3></header>
      <div className="dzb-tiles">{children}</div>
    </section>
  );
}

/** A part of a panel that can be folded away. Whether it is open is remembered under `id`. */
export function Fold({ api, id, title, note, open: first = false, children }) {
  const all = api.prefs.folds || {}, open = all[id] ?? first;
  return (
    <section className={`dz-group dzb-fold${open ? " is-open" : ""}`}>
      <button type="button" className="dzb-fold-hd" aria-expanded={open} onClick={() => api.setPrefs({ folds: { ...all, [id]: !open } })}>
        <span>{title}</span>{note != null && <small>{note}</small>}<DownIcon size={14} />
      </button>
      {open && children}
    </section>
  );
}
