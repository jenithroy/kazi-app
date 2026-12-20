/**
 * Billing › Requests: the people who answered an outreach email asking for a quote or a sample, one line each. A row opens the request in its
 * pop-up (RequestDialog), where the team decides what to do. What is waiting for the team comes first ("To do": new ones, ones that need a
 * look, and samples whose address has arrived); the rest is one press away.
 */
import { useMemo, useState } from "react";
import { EmptyNote } from "../../bento/Bento";
import { Icons } from "../../ui";
import DataTable from "../../table/DataTable";
import { FilterChips, SearchBox } from "../../table/Bar";
import FinPane from "../../finance/FinPane";
import { Chip, NameCell, plural, usePhoneRows } from "../../finance/parts";
import { KIND_LABEL, ago, groupOf, requestName, statusLabel, statusTone } from "../../../lib/outreach/requests";

const GROUPS = [["todo", "To do"], ["progress", "In progress"], ["done", "Done"], ["dismissed", "Dismissed"], ["all", "All"]];
const KINDS = [["all", "All types"], ["quote", "Quotes"], ["sample", "Samples"]];

const clip = (text, n = 140) => {
  const one = String(text ?? "").replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

function haystack(r) {
  return [requestName(r), r.company, r.contact_name, r.contact_email, r.summary, r.reply_excerpt, KIND_LABEL[r.kind], statusLabel(r.kind, r.status), r.assigned_name, r.quotation_number]
    .filter(Boolean).join(" ").toLowerCase();
}

/** Every word typed has to be somewhere in the request. */
export function searchRequests(rows, query) {
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return rows;
  return rows.filter((r) => { const text = haystack(r); return words.every((w) => text.includes(w)); });
}

export default function RequestsPane({ requests, canEdit, openId, onOpen }) {
  const { rows, status, error, total } = requests;
  const loading = status === "loading";
  const [group, setGroup] = useState(null);                 // null until a person chooses: To do when there is something to do, else All
  const [kind, setKind] = useState("all");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    const c = { todo: 0, progress: 0, done: 0, dismissed: 0, all: rows.length };
    for (const r of rows) c[groupOf(r)]++;
    return c;
  }, [rows]);
  const chosen = group ?? (loading || counts.todo > 0 ? "todo" : "all");        // while it loads, the choice a person usually wants (so it does not jump)
  const inGroup = useMemo(() => rows.filter((r) => chosen === "all" || groupOf(r) === chosen), [rows, chosen]);
  const kindCounts = useMemo(() => ({ all: inGroup.length, quote: inGroup.filter((r) => r.kind === "quote").length, sample: inGroup.filter((r) => r.kind === "sample").length }), [inGroup]);
  const ofKind = useMemo(() => inGroup.filter((r) => kind === "all" || r.kind === kind), [inGroup, kind]);
  const shown = useMemo(() => searchRequests(ofKind, query), [ofKind, query]);
  const [capped, more] = usePhoneRows(shown);
  const narrowed = Boolean(query.trim()) || kind !== "all";

  const columns = useMemo(() => [
    { id: "kind", label: "Type", width: 86, drop: 6, sort: (r) => r.kind, render: (r) => <Chip tone={r.kind === "sample" ? "info" : undefined}>{KIND_LABEL[r.kind]}</Chip> },
    {
      id: "who", label: "Request", grow: true, min: 200, max: 680, sort: (r) => requestName(r).toLowerCase(),
      render: (r, { dropped }) => (
        <NameCell
          main={requestName(r)} rest={clip(r.summary || r.reply_excerpt)}
          title={[requestName(r), r.contact_email, r.summary || r.reply_excerpt].filter(Boolean).join(" · ")}
          extra={[dropped.has("kind") && KIND_LABEL[r.kind], dropped.has("status") && statusLabel(r.kind, r.status), dropped.has("when") && ago(r.created_at)]}
        />
      ),
    },
    { id: "status", label: "Status", width: 150, drop: 3, sort: (r) => statusLabel(r.kind, r.status), render: (r) => <Chip tone={statusTone(r.status)}>{statusLabel(r.kind, r.status)}</Chip> },
    { id: "by", label: "Taken by", width: 130, drop: 5, sort: (r) => (r.assigned_name || "").toLowerCase(), render: (r) => <span className="dt-clip dt-dim">{r.assigned_name || "—"}</span> },
    {
      id: "when", label: "Raised", width: 112, drop: 4, first: "desc", sort: (r) => r.created_at || "",
      render: (r) => <span className="dt-num dt-dim" title={r.created_at ? new Date(r.created_at).toLocaleString("en-GB") : undefined}>{ago(r.created_at)}</span>,
    },
  ], []);

  const note = loading ? "" : narrowed ? `${shown.length} of ${inGroup.length}` : `${shown.length} ${plural(shown.length, "request")}`;
  const empty = status === "missing"
    ? "Requests are not set up on this database yet."
    : rows.length === 0
      ? "No quote or sample requests yet. When someone answers an outreach email asking for prices or a sample, it shows up here and the team is told."
      : narrowed || query.trim() ? "Nothing matches that." : chosen === "todo" ? "Nothing is waiting for the team." : "Nothing here.";

  return (
    <FinPane
      title="Requests" note={note}
      id="fin-pane" labelledBy="bl-tab-requests" tour="billing-requests"
      tools={(
        <>
          <FilterChips
            label="Show" value={chosen} onChange={setGroup}
            options={GROUPS.map(([value, label]) => ({ value, label, count: counts[value], tone: value === "todo" && counts.todo > 0 ? "warn" : undefined }))}
          />
          <FilterChips label="Type" value={kind} onChange={setKind} options={KINDS.map(([value, label]) => ({ value, label, count: kindCounts[value] }))} />
          <SearchBox value={query} onChange={setQuery} placeholder="Search requests" label="Search requests by company, person, what they asked for or status" />
        </>
      )}
      actions={(
        <button type="button" className="kb-btn kb-btn--ghost" onClick={requests.reload} disabled={loading}>
          <Icons.RefreshCw size={13} sw={2} aria-hidden="true" /> Refresh
        </button>
      )}
    >
      {!canEdit && status !== "missing" && <p className="fn-viewonly">View only. You do not have permission to act on requests.</p>}
      {status === "error" && (
        <div className="fn-note" role="alert">
          <Icons.Alert size={15} sw={1.9} aria-hidden="true" />
          <span>The requests could not be loaded. {error?.message ? `(${error.message})` : ""}</span>
          <button type="button" onClick={requests.reload}>Try again</button>
        </div>
      )}
      {status === "ready" && error && (
        <div className="fn-note" role="status">
          <Icons.Alert size={15} sw={1.9} aria-hidden="true" />
          <span>The list could not be refreshed just now, so it may be a little out of date.</span>
          <button type="button" onClick={requests.reload}>Try again</button>
        </div>
      )}
      {status === "missing" && (
        <div className="fn-note" role="status">
          <Icons.Info size={15} sw={1.9} aria-hidden="true" />
          <span>The database has not been updated for requests yet (migration 0088), so nothing can be shown here. Ask whoever looks after the system to apply it.</span>
        </div>
      )}
      {status === "ready" && total > rows.length && (
        <p className="rq-capnote">Showing the newest {rows.length} of {total} requests.</p>
      )}
      <DataTable
        className="fn-dense fn-book rq-table" label="Requests" rows={capped} rowKey={(r) => r.id} columns={columns}
        defaultSort={{ id: "when", dir: "desc" }} onOpen={(r) => onOpen(r.id)} activeKey={openId || undefined}
        rowLabel={(r) => `Open the ${KIND_LABEL[r.kind].toLowerCase()} request from ${requestName(r)}, ${statusLabel(r.kind, r.status)}`}
        loading={loading}
        empty={<EmptyNote icon={<Icons.Send size={22} sw={1.5} />}>{empty}</EmptyNote>}
      />
      {more}
    </FinPane>
  );
}
