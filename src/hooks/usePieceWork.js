/**
 * The piece work of ONE order, for the order card (migration 0085): who has each step, at what price, how many pieces are done,
 * and the log the database keeps of who changed what.
 *
 *   const piece = usePieceWork(orderId);        // orderId null: nothing is read
 *   piece.rows   the work handed out on the order, oldest first (fs_order_piece_work)
 *   piece.log    what happened to it, newest first (fs_order_piece_log)
 *   piece.state  "idle" | "loading" | "ready" | "error" | "missing"   ("missing": the database has no piece-work tables yet)
 *   piece.reload()
 *
 * Kept fresh the way the Production page keeps its orders: looked at again when anyone changes a row (the table is in the realtime feed;
 * half a second later, once for a run of changes), every minute while the page is on screen, and when the tab comes back. A failed look
 * keeps what was on screen and says so in `error`. What is returned is always for `orderId`: for the half second after the card moves to
 * another order it is empty and "loading", never the last order's pieces.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { subscribe } from "../lib/db";
import { fetchPieceLog, fetchPieceWork, isMissing } from "../lib/pieceWorkWrites";

const POLL_MS = 60000;
const STALE = "Could not refresh the piece work just now. This is what was loaded last.";
const IDLE = { id: null, rows: [], log: [], state: "idle", error: "" };

export default function usePieceWork(orderId) {
  const [data, setData] = useState(IDLE);
  const token = useRef(0);                 // every read takes one, so a slow answer cannot overwrite a newer one (or another order's)
  const applied = useRef(0);
  const wanted = useRef(orderId);
  wanted.current = orderId;

  const reload = useCallback(async () => {
    const id = wanted.current;
    if (!id) return;
    const mine = ++token.current;
    try {
      const [work, log] = await Promise.allSettled([fetchPieceWork(id), fetchPieceLog(id)]);
      if (mine < applied.current || wanted.current !== id) return;
      if (work.status === "rejected") throw work.reason;
      applied.current = mine;
      // the log is a courtesy: if only it fails, the pieces still show
      if (log.status === "rejected") console.warn("Could not read the piece-work log:", log.reason?.message || log.reason);
      setData((d) => ({
        id,
        rows: work.value,
        log: log.status === "fulfilled" ? log.value : (d.id === id ? d.log : []),
        state: "ready",
        error: "",
      }));
    } catch (err) {
      if (mine < applied.current || wanted.current !== id) return;
      if (isMissing(err)) { setData({ id, rows: [], log: [], state: "missing", error: "" }); return; }
      console.error("Failed to load piece work:", err);
      setData((d) => (d.id === id && d.state === "ready" ? { ...d, error: STALE } : { id, rows: [], log: [], state: "error", error: "Could not load the piece work. Try again." }));
    }
  }, []);

  // another order, or none: start over for it
  useEffect(() => {
    applied.current = ++token.current;     // whatever is still on its way is for the order before
    if (!orderId) { setData(IDLE); return; }
    setData({ id: orderId, rows: [], log: [], state: "loading", error: "" });
    reload();
  }, [orderId, reload]);

  // Somebody changed a piece of work (a colleague, or this very card): look again half a second later, once for a run of changes.
  useEffect(() => {
    if (!orderId) return undefined;
    let timer = 0;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!document.hidden) reload(); }, 500);
    };
    let stop = () => {};
    try {
      stop = subscribe("order_piece_work", later);
    } catch (err) {
      console.warn("Not watching the piece work live:", err?.message || err);
    }
    return () => { clearTimeout(timer); stop(); };
  }, [orderId, reload]);

  useEffect(() => {
    if (!orderId) return undefined;
    const look = () => { if (!document.hidden) reload(); };
    const id = setInterval(look, POLL_MS);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", look); };
  }, [orderId, reload]);

  const mine = data.id === orderId;
  return {
    rows: mine ? data.rows : [],
    log: mine ? data.log : [],
    state: mine ? data.state : orderId ? "loading" : "idle",
    error: mine ? data.error : "",
    reload,
  };
}
