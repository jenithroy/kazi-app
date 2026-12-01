import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useBankDing from "../hooks/useBankDing";
import { useAuth } from "../context/AuthContext";
import { useCurrency } from "../context/CurrencyContext";
import { financeTabAllowed, sectionVisible } from "../utils/permissions";
import { isNative } from "../utils/native";
import { Icons, cn } from "./ui";
import "./bank-ding.css";

// A computer: a mouse or trackpad is the main pointer. Phones and tablets, and the phone app, stay quiet.
const onComputer = () => !isNative && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

const SHOW_FOR = 12_000;
const alertsState = () => ("Notification" in window ? Notification.permission : "unsupported");

/**
 * "Ding" when money goes into or out of the bank, while the site is open on a computer: a sound, a card in the corner, and (once
 * allowed) the computer's own notification when the site is not the window in front. For people who may open Finance's Bank tab.
 */
export default function BankDing() {
  const { profile } = useAuth();
  const { fmt } = useCurrency();
  const [computer] = useState(onComputer);
  const enabled = computer && sectionVisible(profile, "finance") && financeTabAllowed(profile, "bank");

  const [alerts, setAlerts] = useState(alertsState);

  const title = (t) => `${t.type === "Debit" ? "Money out −" : "Money in +"}${fmt(t.amount)}`;
  const titleRef = useRef(title);
  titleRef.current = title;

  // The system notification, only when this site is not what the person is looking at.
  const onNew = useCallback((fresh) => {
    if (alertsState() !== "granted" || (!document.hidden && document.hasFocus())) return;
    fresh.slice(-3).forEach((t) => {
      try {
        const note = new Notification(titleRef.current(t), {
          body: t.remarks || t.description || "Bank transaction",
          icon: "/kazi-logo-trimmed.png",
          tag: `kazi-bank-${t.id}`,       // one per transaction, however many tabs are open
          silent: true,                   // the page's own ding is the sound
        });
        note.onclick = () => { window.focus(); note.close(); };
      } catch { /* this browser does not allow it from a page */ }
    });
  }, []);

  const { txns, muted, dismiss } = useBankDing({ enabled, onNew });

  // The card goes by itself, but only once it has been in front of somebody: one that arrived while they were away waits.
  const [held, setHeld] = useState(false);       // the pointer is on it
  useEffect(() => {
    if (!txns.length || held || muted) return undefined;
    let timer = 0;
    const arm = () => {
      clearTimeout(timer);
      if (!document.hidden && document.hasFocus()) timer = setTimeout(dismiss, SHOW_FOR);
    };
    arm();
    window.addEventListener("focus", arm);
    window.addEventListener("blur", arm);
    document.addEventListener("visibilitychange", arm);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", arm);
      window.removeEventListener("blur", arm);
      document.removeEventListener("visibilitychange", arm);
    };
  }, [txns, held, muted, dismiss]);

  useEffect(() => { if (!txns.length) setHeld(false); }, [txns]);

  const askAlerts = async () => {
    try { setAlerts(await Notification.requestPermission()); } catch { setAlerts(alertsState()); }
  };

  if (!txns.length) return null;
  const latest = txns[txns.length - 1];
  const out = latest.type === "Debit";
  const note = latest.remarks || latest.description;
  // A line typed in by hand carries no balance; only the bank's own alerts do.
  const balance = latest.balance === null || latest.balance === undefined ? null : fmt(latest.balance);

  return createPortal(
    <div className={cn("kding", out && "kding--out")} role="status" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <div className="kding-top">
        <span className="kding-title">{title(latest)}</span>
        <button type="button" className="kding-x" aria-label="Dismiss" onClick={dismiss}><Icons.X size={14} sw={2} /></button>
      </div>
      {note && <div className="kding-note" title={note}>{note}</div>}
      {balance && <div className="kding-sub">Balance {balance}</div>}
      {txns.length > 1 && <div className="kding-sub">+ {txns.length - 1} more new</div>}
      {muted && <div className="kding-sub">Click anywhere on the page to turn the sound on.</div>}
      {alerts === "default" && (
        <button type="button" className="kding-allow" onClick={askAlerts}>Also alert me when I am in another window</button>
      )}
    </div>,
    document.body
  );
}
