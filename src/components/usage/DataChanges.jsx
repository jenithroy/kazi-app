/**
 * Usage & Activity, "Data changes": every row added, changed or deleted in the database, newest first, with the values before and after
 * (lib/changeLog.js, migration 0076). The filters narrow what is READ, so the whole history can be searched, not only what is on screen.
 * Nothing here writes anything.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar, Btn, Card, Pill } from "../ui";
import PersonLink from "../profile/PersonLink";
import { FindBar } from "../filters/FilterMenu";
import { sinceDays } from "../../lib/activity";
import { PAGE_SIZE, fetchChangeFacets, fetchChanges, fieldName, isMissing, tableName, whoKey, whoName } from "../../lib/changeLog";

const KTM = "Asia/Kathmandu";
const PERIODS = [
  { value: "1d", label: "24 hours", days: 1, words: "the last 24 hours" },
  { value: "7d", label: "7 days", days: 7, words: "the last 7 days" },
  { value: "30d", label: "30 days", days: 30, words: "the last 30 days" },
  { value: "90d", label: "90 days", days: 90, words: "the last 90 days" },
  { value: "all", label: "All time", days: null, words: "all time" },
];
const OPS = [
  { value: "all", label: "Everything" },
  { value: "insert", label: "Added" },
  { value: "update", label: "Changed" },
  { value: "delete", label: "Deleted" },
];
const VERB = { insert: "added", update: "changed", delete: "deleted", truncate: "emptied" };
const TONE = { insert: "mint", update: "amber", delete: "terra", truncate: "terra" };
/* Columns that move on their own: still listed when a change is opened, but never what the one-line summary talks about. */
const QUIET = new Set(["updated_at", "updated_by", "last_updated"]);

function show(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value, null, 1);
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && Number.isFinite(Date.parse(s))) {
    return new Date(s).toLocaleString("en-GB", { timeZone: KTM, dateStyle: "medium", timeStyle: "short" });
  }
  return s;
}

const short = (value) => {
  const s = show(value).replace(/\s+/g, " ");
  return s.length > 40 ? `${s.slice(0, 40)}…` : s;
};

/** The line under a change: "Sales return amt: 0 → 5000", or the names of what changed when there are many. */
function summary(row) {
  if (row.note) return row.note;
  if (row.op !== "update") return "";
  const told = (row.changed || []).filter((c) => !QUIET.has(c));
  if (!told.length) return "";
  if (told.length <= 2) return told.map((c) => `${fieldName(c)}: ${short(row.old_values?.[c])} → ${short(row.new_values?.[c])}`).join(" · ");
  const named = told.slice(0, 5).map(fieldName).join(", ");
  return `${told.length} fields: ${named}${told.length > 5 ? "…" : ""}`;
}

function Values({ row }) {
  const update = row.op === "update";
  const source = update ? row.new_values : row.op === "delete" ? row.old_values : row.new_values;
  const columns = update
    ? [...(row.changed || [])].sort((a, b) => QUIET.has(a) - QUIET.has(b))
    : Object.keys(source || {}).filter((c) => source[c] !== null && source[c] !== "").sort();
  if (!columns.length) return null;
  return (
    <div className="kusg-table-wrap">
      <table className="kusg-table kdc-table">
        <thead>
          <tr>
            <th>Field</th>
            {update ? <><th>Before</th><th>After</th></> : <th>{row.op === "delete" ? "What was deleted" : "Value"}</th>}
          </tr>
        </thead>
        <tbody>
          {columns.map((c) => (
            <tr key={c}>
              <th scope="row">{fieldName(c)}</th>
              {update && <td className="kdc-old"><span>{show(row.old_values?.[c])}</span></td>}
              <td><span>{show(source?.[c])}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      {row.row_key && <p className="kdc-key mono">Record {row.row_key}</p>}
    </div>
  );
}

function Change({ row }) {
  const [open, setOpen] = useState(false);
  const who = whoName(row);
  const when = new Date(row.at);
  const line = summary(row);
  const canOpen = Boolean(row.old_values || row.new_values);
  return (
    <li className="kdc-item">
      <div className="kusg-event">
        <Avatar name={who} personId={row.person_id || undefined} size={28} />
        <div className="kusg-event-body">
          <p className="kusg-event-line">
            <strong>{row.person_id ? <PersonLink personId={row.person_id} name={who}>{who}</PersonLink> : who}</strong>{" "}
            <span className="kusg-verb">{VERB[row.op] || row.op}</span>{" "}
            <span className="kusg-tag">{tableName(row.table_name)}</span>
            {row.label && <> <b className="kdc-label">{row.label}</b></>}
          </p>
          {line && <p className="kusg-event-meta"><span>{line}</span></p>}
          {canOpen && (
            <button type="button" className="kdc-open" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {open ? "Hide details" : "Show details"}
            </button>
          )}
        </div>
        <div className="kusg-event-when">
          <Pill tone={TONE[row.op] || "neutral"}>{VERB[row.op] || row.op}</Pill>
          <span className="mono">{when.toLocaleString("en-GB", { timeZone: KTM, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
        </div>
      </div>
      {open && <Values row={row} />}
    </li>
  );
}

export default function DataChanges({ refreshKey = 0 }) {
  const [period, setPeriod] = useState("7d");
  const [table, setTable] = useState("");
  const [who, setWho] = useState("");
  const [op, setOp] = useState("all");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");

  const [rows, setRows] = useState([]);
  const [facets, setFacets] = useState([]);
  const [state, setState] = useState("loading");      // loading | ready | missing | error
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);                            // only the answer to the latest question is shown

  useEffect(() => { const t = setTimeout(() => setQuery(typed), 300); return () => clearTimeout(t); }, [typed]);

  const ask = useCallback((beforeId = null) => {
    const days = PERIODS.find((p) => p.value === period)?.days ?? null;
    return fetchChanges({ since: sinceDays(days), table, who, op, query, beforeId });
  }, [period, table, who, op, query]);

  const fail = useCallback((err) => {
    if (isMissing(err)) { setState("missing"); return; }
    console.error("Usage: could not load data changes:", err);
    setError(err?.message || "Could not load the data changes.");
    setState("error");
  }, []);

  useEffect(() => {
    const mine = ++asked.current;
    setState("loading");
    setBusy(false);
    ask().then((page) => {
      if (mine !== asked.current) return;
      setRows(page);
      setMore(page.length === PAGE_SIZE);
      setState("ready");
    }).catch((err) => { if (mine === asked.current) fail(err); });
  }, [ask, fail, refreshKey]);

  useEffect(() => { fetchChangeFacets().then(setFacets).catch(() => setFacets([])); }, [refreshKey]);

  const loadMore = async () => {
    const mine = asked.current;
    setBusy(true);
    try {
      const page = await ask(rows[rows.length - 1]?.id);
      if (mine !== asked.current) return;
      setRows((all) => [...all, ...page]);
      setMore(page.length === PAGE_SIZE);
    } catch (err) {
      if (mine === asked.current) fail(err);
    } finally {
      setBusy(false);
    }
  };

  /* The two pickers offer what the history really holds, each with how many changes it has. */
  const options = useMemo(() => {
    const count = (keyOf, nameOf, chosen) => {
      const m = new Map();
      for (const f of facets) {
        const k = keyOf(f);
        const cur = m.get(k) || { value: k, label: nameOf(f), n: 0 };
        cur.n += Number(f.changes) || 0;
        m.set(k, cur);
      }
      if (chosen && !m.has(chosen)) m.set(chosen, { value: chosen, label: chosen, n: 0 });
      return [...m.values()].sort((a, b) => a.label.localeCompare(b.label)).map((o) => ({ value: o.value, label: o.label, hint: o.n.toLocaleString() }));
    };
    return {
      table: count((f) => f.table_name, (f) => tableName(f.table_name), table),
      who: count(whoKey, whoName, who),
    };
  }, [facets, table, who]);

  const nameIn = (list, v) => list.find((o) => o.value === v)?.label || v;
  const active = [
    table && { id: "table", text: `Record: ${nameIn(options.table, table)}`, clear: () => setTable("") },
    who && { id: "who", text: `Changed by: ${nameIn(options.who, who)}`, clear: () => setWho("") },
    op !== "all" && { id: "op", text: OPS.find((o) => o.value === op)?.label, clear: () => setOp("all") },
  ].filter(Boolean);

  const filters = {
    sections: [
      { id: "period", label: "Period", kind: "chips", value: period, set: setPeriod, options: PERIODS.map(({ value, label }) => ({ value, label })) },
      { id: "op", label: "What happened", kind: "chips", value: op, set: setOp, options: OPS },
      { id: "table", label: "Record", kind: "select", value: table, set: setTable, options: [{ value: "", label: "Every record" }, ...options.table] },
      { id: "who", label: "Changed by", kind: "select", value: who, set: setWho, options: [{ value: "", label: "Everyone" }, ...options.who] },
    ],
    active,
    count: active.length,
    clear: () => { setTable(""); setWho(""); setOp("all"); },
  };

  return (
    <>
      <div className="kusg-scope fn-barrow">
        <FindBar
          filters={filters} value={typed} onChange={setTyped}
          placeholder="Search by number or name…" label="Search the data changes by invoice number, name or record ID"
        />
        <p className="kusg-now">Showing {PERIODS.find((p) => p.value === period)?.words}</p>
      </div>

      {state === "error" && <div className="kusg-error" role="alert">{error}</div>}

      {state === "loading" ? (
        <div className="kusg-empty">Loading data changes…</div>
      ) : state === "missing" ? (
        <Card title="Not switched on yet">
          <p className="kusg-empty-body">The database is not keeping a change history yet. It starts once migration 0076 has been applied.</p>
        </Card>
      ) : state === "ready" ? (
        <Card title="Data changes" sub={`${rows.length.toLocaleString()}${more ? "+" : ""} ${rows.length === 1 ? "change" : "changes"}, newest first`}>
          {rows.length === 0 ? (
            <div className="kusg-empty-sm">No changes match that.</div>
          ) : (
            <ul className="kusg-events">
              {rows.map((r) => <Change key={r.id} row={r} />)}
            </ul>
          )}
          {more && (
            <div className="kusg-more">
              <Btn kind="ghost" size="sm" disabled={busy} onClick={loadMore}>{busy ? "Loading…" : "Show more"}</Btn>
            </div>
          )}
        </Card>
      ) : null}

      <p className="kusg-foot">
        Times are Kathmandu. The database records these itself, so a change made outside the app shows too. History starts from the day it was
        switched on and cannot be edited from the app. Message text, passwords and tokens are never copied here, very large values such as
        pictures are only summarised, and the figures synced from Meta Ads are left out.
      </p>
    </>
  );
}
