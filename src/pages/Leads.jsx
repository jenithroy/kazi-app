/**
 * Sales > Leads: everybody who has asked for something and not bought yet, from both websites and from Meta's lead forms.
 * A row opens the lead; what the team does about it (contacted, quoted, won, lost; a note; an order) is done there.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BentoGrid, BentoPage, EmptyNote } from "../components/bento/Bento";
import { Icons } from "../components/ui";
import DataTable from "../components/table/DataTable";
import { FilterChips } from "../components/table/Bar";
import { FindBar } from "../components/filters/FilterMenu";
import useFilters from "../components/filters/useFilters";
import FinPane from "../components/finance/FinPane";
import { Chip, NameCell, plural, usePhoneRows } from "../components/finance/parts";
import LeadDialog from "../components/leads/LeadDialog";
import { useAuth } from "../context/AuthContext";
import { sectionCanEdit } from "../utils/permissions";
import { fetchAll, subscribe, supabase, updateRow } from "../lib/db";
import { fetchMetaLeads } from "../lib/metaAds";
import {
  SITE_LABEL, SOURCE_LABEL, STATUS_LABEL, STATUS_TONE, inView, leadName, mergeLeads, metaStatus, searchLeads, when,
} from "../lib/leads";
import "../components/finance/finance.css";
import "../components/leads/leads.css";

const VIEWS = [["new", "New"], ["open", "Open"], ["won", "Won"], ["lost", "Lost"], ["all", "All"]];
const WEB_PAGE = 1000;                        // one read stops here (the server's row limit)
const REFUSED = "You do not have permission to change this lead.";

const clip = (text, n = 140) => {
  const one = String(text ?? "").replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};
const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" }) : "");
const noTable = (error) => /PGRST205|42P01|does not exist|schema cache/i.test(`${error?.code} ${error?.message}`);

export default function Leads() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const canEdit = sectionCanEdit(profile, "leads");
  // Making an order also marks the lead won, so it takes Edit on both.
  const canOrder = canEdit && sectionCanEdit(profile, "orders");

  const [data, setData] = useState({ web: [], meta: [] });
  const [status, setStatus] = useState("loading");
  const [lost, setLost] = useState({ web: null, meta: null });
  const [view, setView] = useState(null);                  // null until a person chooses: New when there is something new, else All
  const [query, setQuery] = useState("");
  const [openKey, setOpenKey] = useState(null);
  const [notice, setNotice] = useState(null);              // null, or { text, sales }
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    const [web, meta] = await Promise.allSettled([
      fetchAll("leads", { orderBy: "createdAt", orderDir: "desc", limit: WEB_PAGE }),
      fetchMetaLeads(),
    ]);
    if (mine !== seq.current) return;                      // a newer look is on its way
    setLost({ web: web.status === "rejected" ? web.reason : null, meta: meta.status === "rejected" ? meta.reason : null });
    if (web.status === "rejected" && meta.status === "rejected") {
      console.error("Leads could not be loaded:", web.reason, meta.reason);
      setStatus((s) => (s === "ready" ? s : "error"));
      return;
    }
    setData((prev) => ({
      web: web.status === "fulfilled" ? web.value : prev.web,
      meta: meta.status === "fulfilled" ? meta.value : prev.meta,
    }));
    setStatus("ready");
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let timer = 0;
    const later = () => { clearTimeout(timer); timer = setTimeout(load, 800); };
    const offs = ["leads", "meta_leads"].map((c) => subscribe(c, later));
    const back = () => { if (!document.hidden) later(); };
    document.addEventListener("visibilitychange", back);
    return () => {
      clearTimeout(timer);
      offs.forEach((off) => off());
      document.removeEventListener("visibilitychange", back);
    };
  }, [load]);

  const loading = status === "loading";
  const rows = useMemo(() => mergeLeads(data.web, data.meta), [data]);
  const searched = useMemo(() => searchLeads(rows, query), [rows, query]);

  const filterDefs = useMemo(() => [
    {
      id: "site", label: "From", kind: "chips", test: (l, v) => l.site === v,
      options: [{ value: "all", label: "All" }, ...Object.entries(SITE_LABEL).map(([value, label]) => ({ value, label }))],
    },
    { id: "source", label: "Form", kind: "select", of: (l) => SOURCE_LABEL[l.source], any: "Any form", none: "No form" },
    { id: "received", label: "Received between", kind: "dates", get: (l) => day(l.at), pill: "Received" },
  ], []);
  const tf = useFilters(filterDefs, searched);

  const counts = useMemo(() => Object.fromEntries(VIEWS.map(([v]) => [v, tf.rows.filter((l) => inView(l, v)).length])), [tf.rows]);
  const waiting = useMemo(() => rows.filter((l) => l.status === "new").length, [rows]);
  const chosen = view ?? (loading || waiting > 0 ? "new" : "all");
  const shown = useMemo(() => tf.rows.filter((l) => inView(l, chosen)), [tf.rows, chosen]);
  const [capped, more] = usePhoneRows(shown);
  const open = openKey ? rows.find((l) => l.key === openKey) || null : null;
  const narrowed = Boolean(query.trim()) || tf.count > 0;

  /* ── what a lead's card does ───────────────────────────── */

  async function save(lead, next) {
    const meta = lead.table === "meta_leads";
    const wanted = meta ? metaStatus(next.status) : next.status;
    try {
      const row = await updateRow(lead.table, lead.id, { status: wanted, notes: next.notes });
      // a change the database turns away does not raise: the row just comes back as it was
      if (!row || row.status !== wanted || (row.notes || "") !== next.notes) return { ok: false, message: REFUSED };
    } catch (err) {
      console.error("A lead could not be saved:", err);
      return { ok: false, message: err?.message || "Couldn't save. Try again." };
    }
    load();
    return { ok: true };
  }

  async function remove(lead) {
    const { data: gone, error } = await supabase.from("leads").delete().eq("id", lead.id).select("id");
    if (error) return { ok: false, message: error.message };
    if (!gone?.length) return { ok: false, message: REFUSED };
    load();
    return { ok: true };
  }

  async function order(lead) {
    const { data: made, error } = await supabase.rpc("lead_to_order", { p_lead: lead.id });
    if (error) return { ok: false, message: error.message };
    setNotice({ text: `Order ${made?.ref || lead.ref} is on the Sales page, waiting to be sent to production.`, sales: true });
    load();
    return { ok: true };
  }

  const columns = useMemo(() => [
    {
      id: "who", label: "Lead", grow: true, min: 200, max: 720, sort: (l) => leadName(l).toLowerCase(),
      render: (l, { dropped }) => (
        <NameCell
          main={leadName(l)} rest={clip(l.summary || l.message)}
          title={[leadName(l), l.email, l.phone, l.summary || l.message].filter(Boolean).join(" · ")}
          extra={[dropped.has("site") && SITE_LABEL[l.site], dropped.has("source") && SOURCE_LABEL[l.source], dropped.has("status") && STATUS_LABEL[l.status], dropped.has("when") && when(l.at)]}
        />
      ),
    },
    { id: "site", label: "From", width: 96, drop: 5, sort: (l) => SITE_LABEL[l.site] || "", render: (l) => <Chip>{SITE_LABEL[l.site]}</Chip> },
    { id: "source", label: "Form", width: 110, drop: 4, sort: (l) => SOURCE_LABEL[l.source] || "", render: (l) => <span className="dt-clip dt-dim">{SOURCE_LABEL[l.source]}</span> },
    { id: "status", label: "Status", width: 108, drop: 3, sort: (l) => STATUS_LABEL[l.status] || "", render: (l) => <Chip tone={STATUS_TONE[l.status]}>{STATUS_LABEL[l.status]}</Chip> },
    {
      id: "when", label: "Received", width: 112, drop: 2, first: "desc", sort: (l) => Date.parse(l.at) || 0,
      render: (l) => <span className="dt-num dt-dim" title={l.at ? new Date(l.at).toLocaleString("en-GB") : undefined}>{when(l.at)}</span>,
    },
  ], []);

  const note = loading ? "" : narrowed ? `${shown.length} of ${rows.length}` : `${shown.length} ${plural(shown.length, "lead")}`;
  const empty = rows.length === 0
    ? "No leads yet. A quote form, popup or lead ad shows up here as soon as somebody sends one."
    : narrowed ? "Nothing matches that." : chosen === "new" ? "Nothing new. Everyone has been looked at." : "Nothing here.";

  return (
    <BentoPage className="fn-page ld-page">
      <header className="kb-head kb-head--stack">
        <div className="kb-head-l">
          <h1>Leads</h1>
          <p className="kb-head-sub"><span>{loading ? "Loading…" : `${waiting} new · ${rows.length} in all`}</span></p>
        </div>
      </header>

      {notice && (
        <div className="fn-banner fn-banner--good" role="status">
          <Icons.Info size={16} sw={1.9} aria-hidden="true" />
          <span>{notice.text}</span>
          {notice.sales && <button type="button" onClick={() => navigate("/sales")}>Open Sales</button>}
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss"><Icons.X size={14} sw={2} aria-hidden="true" /></button>
        </div>
      )}
      {status === "ready" && lost.web && (
        <div className="fn-banner" role="status">
          <Icons.Alert size={16} sw={1.9} aria-hidden="true" />
          <span>{noTable(lost.web) ? "The database has not been updated for website leads yet (migration 0094), so only Meta's leads are shown." : "Website leads could not be loaded, so some may be missing or out of date."}</span>
        </div>
      )}
      {status === "ready" && lost.meta && (
        <div className="fn-banner" role="status">
          <Icons.Alert size={16} sw={1.9} aria-hidden="true" />
          <span>Meta's leads could not be loaded, so some may be missing or out of date.</span>
        </div>
      )}
      {data.web.length >= WEB_PAGE && (
        <div className="fn-banner" role="status">
          <Icons.Info size={16} sw={1.9} aria-hidden="true" />
          <span>Only the newest {WEB_PAGE.toLocaleString("en-GB")} website leads are shown.</span>
        </div>
      )}

      {status === "error" ? (
        <div className="kb-error" role="alert">
          <p>Leads could not load. Check your connection and try again.</p>
          <button type="button" className="kb-btn kb-btn--ghost" onClick={load}>Try again</button>
        </div>
      ) : (
        <BentoGrid layout="leads">
          <FinPane
            title="All leads" note={note}
            tools={(
              <>
                <FilterChips
                  label="Show" value={chosen} onChange={setView}
                  options={VIEWS.map(([value, label]) => ({ value, label, count: counts[value], tone: value === "new" && counts.new > 0 ? "warn" : undefined }))}
                />
                <FindBar value={query} onChange={setQuery} placeholder="Search leads" label="Search leads by name, e-mail, company or what they asked for" filters={tf} />
              </>
            )}
            actions={(
              <button type="button" className="kb-btn kb-btn--ghost" onClick={load} disabled={loading}>
                <Icons.RefreshCw size={13} sw={2} aria-hidden="true" /> Refresh
              </button>
            )}
          >
            <DataTable
              className="fn-dense fn-book" label="Leads" rows={capped} rowKey={(l) => l.key} columns={columns}
              defaultSort={{ id: "when", dir: "desc" }} onOpen={(l) => setOpenKey(l.key)} activeKey={openKey || undefined}
              rowLabel={(l) => `Open the lead from ${leadName(l)}, ${STATUS_LABEL[l.status]}`}
              loading={loading}
              empty={<EmptyNote icon={<Icons.Users size={22} sw={1.5} />}>{empty}</EmptyNote>}
            />
            {more}
          </FinPane>
        </BentoGrid>
      )}

      {open && (
        <LeadDialog
          key={open.key} lead={open} canEdit={canEdit} canOrder={canOrder}
          onSave={save} onDelete={remove} onOrder={order} onOpenSales={() => navigate("/sales")}
          onClose={() => setOpenKey(null)}
        />
      )}
    </BentoPage>
  );
}
