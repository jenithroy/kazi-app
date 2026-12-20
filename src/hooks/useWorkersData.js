/**
 * The workers on the Employees page: the list of people paid per piece (migration 0085).
 *
 * Looks again every minute while the page is on screen and when the tab comes back, because nobody else's change reaches it otherwise;
 * `reload()` is the page's own look after a write. A failed look keeps what was on screen and says so; only the very first read has
 * nothing to fall back on. `state` is "loading", "ready", "error", or "missing" when the database has no workers table yet (the
 * migration is not applied): the people list above still works, and the section says why it is empty.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchWorkers, isMissing } from "../lib/pieceWorkWrites";

const POLL_MS = 60000;
export const STALE = "Could not refresh just now. This is what was loaded last.";

const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" });

export default function useWorkersData() {
  const [rows, setRows] = useState([]);
  const [state, setState] = useState("loading");          // loading | ready | error | missing
  const [stale, setStale] = useState("");
  const token = useRef(0);                                // every read takes one, so a slow answer cannot overwrite a newer one
  const applied = useRef(0);
  const ready = useRef(false);
  ready.current = state === "ready";

  const reload = useCallback(async () => {
    const mine = ++token.current;
    try {
      const list = await fetchWorkers();
      if (mine < applied.current) return;
      applied.current = mine;
      setRows(list);
      setStale("");
      setState("ready");
    } catch (err) {
      if (mine < applied.current) return;
      if (isMissing(err)) { setState("missing"); return; }
      console.error("Failed to load workers:", err);
      if (ready.current) setStale(STALE);
      else setState("error");
    }
  }, []);

  // A read already under way began before a write the page now knows about: what it brings back is older than what is on screen.
  const supersede = useCallback(() => { token.current += 1; applied.current = token.current; }, []);

  // What a write has just returned, put into the list at once; the look-again that follows confirms it.
  const patch = useCallback((row) => {
    if (!row?.id) return;
    supersede();
    setRows((prev) => (prev.some((r) => r.id === row.id)
      ? prev.map((r) => (r.id === row.id ? { ...r, ...row } : r))
      : [...prev, row].sort(byName)));
    setState((s) => (s === "ready" ? s : "ready"));
  }, [supersede]);

  const drop = useCallback((id) => {
    supersede();
    setRows((prev) => prev.filter((r) => r.id !== id));
  }, [supersede]);

  useEffect(() => { reload(); }, [reload]);

  useEffect(() => {
    // Only once it has loaded: a page showing "could not load" waits for Try again.
    const look = () => { if (!document.hidden && ready.current) reload(); };
    const id = setInterval(look, POLL_MS);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", look); };
  }, [reload]);

  return { rows, state, stale, reload, patch, drop };
}
