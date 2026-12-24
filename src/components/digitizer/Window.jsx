/** A small window over the page: a title, what it holds, and its buttons. Esc, the cross and a press beside it close it (not while `busy`); Tab stays inside. */
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "./icons";

const CAN = "button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled])";
export default function Window({ id, title, sub, onClose, busy, footer, children }) {
  const root = useRef(null), before = useRef(null);
  useEffect(() => {
    before.current = document.activeElement;
    (root.current?.querySelector("[data-first]") || root.current)?.focus();
    return () => { if (before.current?.isConnected) before.current.focus(); };
  }, []);
  const leave = () => { if (!busy) onClose(); };
  const keys = (e) => {
    if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); leave(); return; }
    if (e.key !== "Tab") return;
    const all = [...root.current.querySelectorAll(CAN)].filter((el) => el.offsetParent), a = all[0], z = all[all.length - 1];
    if (!a) return;
    if (e.shiftKey ? document.activeElement === a || document.activeElement === root.current : document.activeElement === z) { e.preventDefault(); (e.shiftKey ? z : a).focus(); }
  };
  return createPortal(
    <div className="dzm-back" onPointerDown={(e) => { if (e.target === e.currentTarget) leave(); }}>
      <div ref={root} className="dz-page dzm dzd" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1} onKeyDown={keys}>
        <header className="dzm-hd">
          <h2 id={`${id}-title`}>{title}</h2>
          {sub && <p>{sub}</p>}
          <button type="button" className="dz-card-x" aria-label="Close" disabled={busy} onClick={leave}><X size={16} aria-hidden="true" /></button>
        </header>
        <div className="dzd-main">{children}</div>
        <footer className="dzm-ft">{footer}</footer>
      </div>
    </div>,
    document.body,
  );
}
