/**
 * Marketing > Outreach > Cold calls: every brand with a phone number, for the person who phones them. A row opens the brand;
 * what the call ended in, a note and when to call back are saved there (migration 0096). The brands are Outreach's own.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { BentoGrid, BentoPage, EmptyNote } from "../components/bento/Bento";
import { Icons } from "../components/ui";
import DataTable from "../components/table/DataTable";
import { FilterChips, SearchBox } from "../components/table/Bar";
import FinPane from "../components/finance/FinPane";
import { Chip, NameCell, plural, usePhoneRows } from "../components/finance/parts";
import CallDialog from "../components/coldcalls/CallDialog";
import CopyButton from "../components/coldcalls/CopyButton";
import { useAuth } from "../context/AuthContext";
import { sectionCanEdit } from "../utils/permissions";
import useMedia from "../hooks/useMedia";
import { supabase } from "../lib/db";
import { STATUS_LABEL, STATUS_TONE, VIEWS, VIEW_LABEL, callDay, countByStatus, inView, searchRows, siteName, toRow, today } from "../lib/coldCalls";
import "../components/finance/finance.css";
import "../components/coldcalls/coldcalls.css";

const PAGE = 1000;                            // one read stops here (the server's row limit)
const REFUSED = "You do not have permission to log calls.";
const noTable = (error) => /PGRST200|PGRST205|42P01|does not exist|schema cache/i.test(`${error?.code} ${error?.message}`);

async function fetchBrands() {
  const all = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("outreach_prospects")
      .select("id, company, website, email, phone, city, country, calls:outreach_calls(id, outcome, note, callback_on, created_at, caller:people(full_name))")
      .not("phone", "is", null).neq("phone", "")
      .order("company").order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...data);
    if (data.length < PAGE) return all;
  }
}

export default function ColdCalls() {
  const { profile } = useAuth();
  const canEdit = sectionCanEdit(profile, "cold_calls");

  const [brands, setBrands] = useState([]);
  const [status, setStatus] = useState("loading");
  const [failed, setFailed] = useState(null);
  const [view, setView] = useState("new");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState(null);
  const narrow = useMedia("(max-width: 768px)"); // the number column gives the name more room on a phone

  const load = useCallback(async () => {
    try {
      setBrands(await fetchBrands());
      setStatus("ready");
      setFailed(null);
    } catch (error) {
      console.error("Cold calls could not be loaded:", error);
      setFailed(error);
      setStatus((s) => (s === "ready" ? s : "error"));
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const back = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  const loading = status === "loading";
  const rows = useMemo(() => brands.map(toRow).filter((r) => r.phones.length > 0), [brands]);
  const searched = useMemo(() => searchRows(rows, query), [rows, query]);
  const counts = useMemo(() => countByStatus(searched), [searched]);
  const shown = useMemo(() => searched.filter((r) => inView(r, view)), [searched, view]);
  const [capped, more] = usePhoneRows(shown);
  const open = openId ? rows.find((r) => r.id === openId) || null : null;
  const due = useMemo(() => rows.filter((r) => r.callbackOn && r.callbackOn <= today()).length, [rows]);

  async function save(row, { outcome, note, callbackOn }) {
    const { error } = await supabase.from("outreach_calls").insert({
      prospect_id: row.id, outcome, note: note.trim() || null,
      callback_on: outcome === "call_back" ? callbackOn || null : null,
    });
    if (error) return { ok: false, message: error.code === "42501" ? REFUSED : error.message };
    await load();
    return { ok: true };
  }

  const columns = useMemo(() => [
    {
      id: "brand", label: "Brand", grow: true, min: 140, max: 420, sort: (r) => r.name.toLowerCase(),
      render: (r, { dropped }) => (
        <NameCell
          main={r.name} rest={r.place || siteName(r.website)} title={[r.name, r.email, r.website].filter(Boolean).join(" · ")}
          extra={[dropped.has("status") && STATUS_LABEL[r.status]]}
        />
      ),
    },
    {
      id: "phone", label: "Phone", width: narrow ? 188 : 260,
      render: (r) => (
        <span className="cc-cell">
          <span title={r.phones.join(", ")}>{r.phones[0]}{r.phones.length > 1 && <small> +{r.phones.length - 1} more</small>}</span>
          <CopyButton className="dt-act" text={r.phones[0]} />
        </span>
      ),
    },
    {
      id: "status", label: "Status", width: 150, drop: 2, sort: (r) => r.callbackOn || STATUS_LABEL[r.status],
      render: (r) => <Chip tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}{r.callbackOn ? ` ${callDay(r.callbackOn)}` : ""}</Chip>,
    },
    { id: "note", label: "Note", width: 240, drop: 4, render: (r) => <span className="dt-clip dt-dim" title={r.note || undefined}>{r.note}</span> },
    {
      id: "called", label: "Last call", width: 100, drop: 3, first: "desc", sort: (r) => Date.parse(r.calledAt) || 0,
      render: (r) => <span className="dt-num dt-dim">{r.calledAt ? callDay(r.calledAt) : "—"}</span>,
    },
  ], [narrow]);

  const empty = rows.length === 0
    ? "No brands with a phone number. Import a list with a phone column on the Outreach page."
    : query.trim() ? "Nothing matches that." : "Nothing here.";

  return (
    <BentoPage className="fn-page cc-page">
      <header className="kb-head kb-head--stack">
        <div className="kb-head-l">
          <h1>Cold calls</h1>
          <p className="kb-head-sub">
            <span>{loading ? "Loading…" : `${countByStatus(rows).new} not called · ${rows.length} with a phone number${due ? ` · ${due} to call back today` : ""}`}</span>
          </p>
        </div>
      </header>

      {failed && (
        <div className="fn-banner" role="alert">
          <Icons.Alert size={16} sw={1.9} aria-hidden="true" />
          <span>{noTable(failed) ? "The database has not been updated for cold calls yet (migration 0096)." : "The list could not be loaded. Check your connection."}</span>
          <button type="button" onClick={load}>Try again</button>
        </div>
      )}

      <BentoGrid layout="coldcalls">
        <FinPane
          title="Brands" note={loading ? "" : `${shown.length} ${plural(shown.length, "brand")}`}
          tools={(
            <>
              <FilterChips
                label="Status" value={view} onChange={setView}
                options={VIEWS.map((v) => ({ value: v, label: VIEW_LABEL[v], count: counts[v], tone: v === "call_back" && due > 0 ? "warn" : undefined }))}
              />
              <SearchBox value={query} onChange={setQuery} placeholder="Search name or number" label="Search brands by name, number or note" />
            </>
          )}
          actions={(
            <button type="button" className="kb-btn kb-btn--ghost" onClick={load} disabled={loading}>
              <Icons.RefreshCw size={13} sw={2} aria-hidden="true" /> Refresh
            </button>
          )}
        >
          <DataTable
            className="fn-dense fn-book" label="Brands to call" rows={capped} rowKey={(r) => r.id} columns={columns}
            defaultSort={{ id: "brand", dir: "asc" }} onOpen={(r) => setOpenId(r.id)} activeKey={openId || undefined}
            rowLabel={(r) => `Open ${r.name}, ${STATUS_LABEL[r.status]}`}
            loading={loading}
            empty={<EmptyNote icon={<Icons.Phone size={22} sw={1.5} />}>{empty}</EmptyNote>}
          />
          {more}
        </FinPane>
      </BentoGrid>

      {open && <CallDialog key={open.id} row={open} canEdit={canEdit} onSave={save} onClose={() => setOpenId(null)} />}
    </BentoPage>
  );
}
