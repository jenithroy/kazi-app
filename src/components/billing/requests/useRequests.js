/**
 * The quote and sample requests for Billing › Requests.
 *
 * While the Requests tab (or one request's pop-up) is on screen the whole list is read, then again every minute (the Worker finds new
 * ones every minute), when the window is brought back, and when a person asks. While it is not, only the number waiting for the team is
 * read (one cheap count, for the badge on the tab), so a person doing the invoices does not pull the list down every minute for nothing.
 * A request changed from here goes into the list at once, from the answer the database gave, so the screen never waits for the next read.
 *
 * `status`: "loading" | "ready" | "error" | "missing" (the database has no requests tables yet: migration 0088 has not been applied).
 * A refresh that fails after the list has loaded keeps what is on screen and says so in `error`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TODO_STATUSES, countRequestsToDo, isMissingTable, listRequests } from "../../../lib/outreach/requests";

const REFRESH_MS = 60_000;

export default function useRequests({ active = true } = {}) {
  const [state, setState] = useState({ status: "loading", rows: [], total: 0, error: null });
  const [waiting, setWaiting] = useState(null);                  // what the count alone found, while the list is not wanted
  const latest = useRef(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const { rows, total } = await listRequests();
      if (alive.current && mine === latest.current) setState({ status: "ready", rows, total, error: null });
    } catch (error) {
      if (!alive.current || mine !== latest.current) return;
      setState((was) => {
        if (isMissingTable(error)) return { status: "missing", rows: [], total: 0, error };
        return was.status === "ready" ? { ...was, error } : { status: "error", rows: [], total: 0, error };
      });
    }
  }, []);

  const count = useCallback(async () => {
    try {
      const n = await countRequestsToDo();
      if (alive.current) setWaiting(n);
    } catch (error) {
      if (alive.current && isMissingTable(error)) setState((was) => (was.status === "missing" ? was : { status: "missing", rows: [], total: 0, error }));
      // any other failure: the badge simply stays as it was
    }
  }, []);

  useEffect(() => {
    const read = active ? load : count;
    read();
    const visible = () => document.visibilityState === "visible";
    const tick = setInterval(() => { if (visible()) read(); }, REFRESH_MS);
    const back = () => { if (visible()) read(); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [active, load, count]);

  /** Puts a request the database has just answered with into the list (a new one at the top), without waiting for the next read. */
  const patch = useCallback((row) => {
    if (!row?.id) return;
    setState((was) => {
      const known = was.rows.some((r) => r.id === row.id);
      const { created, ...clean } = row;          // outreach_request_create_manual adds `created`: it is not a column
      void created;
      return { ...was, rows: known ? was.rows.map((r) => (r.id === row.id ? { ...r, ...clean } : r)) : [clean, ...was.rows] };
    });
  }, []);

  const listed = useMemo(() => state.rows.filter((r) => TODO_STATUSES.includes(r.status)).length, [state.rows]);
  // the number for the tab: from the list while the list is being kept up to date, else from the count; null until either has answered
  const todo = active && state.status === "ready" ? listed : (waiting ?? (state.status === "ready" ? listed : null));
  return { ...state, todo, reload: load, patch };
}
