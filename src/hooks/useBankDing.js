import { useCallback, useEffect, useState } from "react";
import { fetchAll, subscribe } from "../lib/db";
import { playDing, unlockDingOnGesture } from "../lib/ding";

/**
 * Watches the bank for new transactions, dings, and hands back the ones to show.
 *
 * The live feed says "something moved" at once; a look every minute catches what it misses (a laptop that slept, a tab the browser
 * slowed down in the background). Both run the same check, so a transaction is announced once however it was noticed. Only new rows
 * count: what was already there when the page opened, and edits and deletions, stay quiet.
 */

const LOOK_EVERY = 60_000;
const LATEST = 20;
const RUNG_KEY = "kazi_bank_rung";      // ids already sounded, shared by every open tab

/** Rows not met before and made no earlier than the newest one there at the start, oldest first. */
export function newTransactions(rows, { since, seen }) {
  return rows
    .filter((r) => !seen.has(r.id) && (!since || Date.parse(r.createdAt) >= Date.parse(since)))
    .reverse();
}

function readRung() {
  try {
    const ids = JSON.parse(localStorage.getItem(RUNG_KEY));
    return Array.isArray(ids) ? ids : [];
  } catch { return []; }
}

// One tab sounds for each transaction. A tab that cannot make a sound (never clicked) leaves it for one that can.
async function ringOnce(txns) {
  const ring = async () => {
    const rung = readRung();
    const quiet = txns.filter((t) => !rung.includes(t.id));
    if (!quiet.length) return true;
    const heard = await playDing(quiet[quiet.length - 1].type === "Debit" ? "out" : "in");
    if (heard) {
      try { localStorage.setItem(RUNG_KEY, JSON.stringify([...rung, ...quiet.map((t) => t.id)].slice(-100))); } catch { /* not remembered */ }
    }
    return heard;
  };
  return navigator.locks ? navigator.locks.request(RUNG_KEY, ring) : ring();
}

export default function useBankDing({ enabled, onNew }) {
  const [txns, setTxns] = useState([]);
  const [muted, setMuted] = useState(false);     // the browser has not let the sound play yet

  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    let busy = false;
    let again = false;
    let start = null;      // { since, seen } from the first look

    const check = async () => {
      if (busy) { again = true; return; }
      busy = true;
      try {
        const rows = await fetchAll("bank_transactions", {
          orderBy: "createdAt", orderDir: "desc", limit: LATEST, columns: ["id", "type", "amount", "balance", "remarks", "description", "createdAt"],
        });
        if (!alive) return;
        if (!start) {
          start = { since: rows[0]?.createdAt || "", seen: new Set(rows.map((r) => r.id)) };
          return;
        }
        const fresh = newTransactions(rows, start);
        if (!fresh.length) return;
        fresh.forEach((r) => start.seen.add(r.id));
        setTxns((held) => [...held, ...fresh]);
        onNew?.(fresh);
        const heard = await ringOnce(fresh);
        if (alive) setMuted(!heard);
      } catch (error) {
        console.warn("Bank ding: could not look for new transactions:", error?.message || error);
      } finally {
        busy = false;
        if (again && alive) { again = false; check(); }
      }
    };

    const stopUnlock = unlockDingOnGesture();
    check();
    const stopLive = subscribe("bank_transactions", check);
    const timer = setInterval(check, LOOK_EVERY);
    const onBack = () => { if (!document.hidden) check(); };
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("online", check);

    return () => {
      alive = false;
      stopUnlock();
      stopLive();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("online", check);
      setTxns([]);
      setMuted(false);
    };
  }, [enabled, onNew]);

  const dismiss = useCallback(() => { setTxns([]); setMuted(false); }, []);

  return { txns, muted, dismiss };
}
