/**
 * Marketing › Outreach › Prospects (/marketing/outreach/prospects): everyone who is, or could be, emailed.
 *
 * One table with a search, a status filter and a tag filter, more loading as it is scrolled. Tick people to add them to a follow up, tag them, change their
 * status, put them on the do-not-contact list or delete them; the bar of those actions appears while anything is ticked and stays in view
 * as the page scrolls. A name opens that person's page (ProspectDetail); "Import CSV" opens ProspectImport.
 *
 * Everything here that changes something (add, import, the tick boxes and the bar they bring up) is only offered with Edit on the
 * Outreach tab. The database refuses anyone without it anyway; this is so the page does not offer what would fail.
 *
 * `?sequence=<id>` (set by a follow up's page) adds a hint to tick people and starts the add-to-follow-up dialog on that follow up; `?tag=`
 * starts with the tag filter set. Both are read once, when the page opens.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Ico, Icons, cn } from "../ui";
import { PAGE_SIZE, addSuppressions, addTags, deleteProspects, listProspects, prospectEmails, saveProspect, setProspectStatus, tagCounts } from "../../lib/outreach/api";
import { isValidEmail, normalizeEmail, splitTags } from "../../lib/outreach/csv";
import { Button, Card, EmptyState, Field, Notice, PageHeader, Spinner, buttonClass, inputClass, relativeTime } from "./ui";
import { Dialog, EnrollDialog, LoadMore, PROSPECT_STATUSES, ProspectStatus, prospectName } from "./parts";
import useAsk from "../billing/useAsk";
import { outreachPath, useOutreach } from "./OutreachShell";
import "./prospects.css";

// Icons this app's set has no twin for, drawn the same way as its own (components/ui.jsx `Ico`).
const ListPlus = (p) => <Ico {...p} d="M4 6h11M4 12h7M4 18h11M18 9v6M15 12h6" />;
const Upload = (p) => <Ico {...p} d="M12 16V4M7 9l5-5 5 5M4 20h16" />;
const Tag = (p) => <Ico {...p} s={<><path d="M4 4h7l9 9-7 7-9-9V4z" /><circle cx="8" cy="8" r="1.3" fill="currentColor" stroke="none" /></>} />;
const Ban = (p) => <Ico {...p} s={<><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" /></>} />;

const EMPTY_PROSPECT = { email: "", first_name: "", last_name: "", company: "", title: "", website: "", tags: "" };

function AddProspectDialog({ open, onClose, onSaved }) {
  const [form, setForm] = useState(EMPTY_PROSPECT);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  async function submit(event) {
    event.preventDefault();
    const email = normalizeEmail(form.email);
    if (!isValidEmail(email)) {
      setError("Enter a valid email address.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const row = await saveProspect(null, { ...form, email, tags: splitTags(form.tags), source: "Added by hand" });
      setForm(EMPTY_PROSPECT);
      onSaved(row);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  // The form is inside the dialog's body and its button in the footer (which never scrolls), joined by the `form` attribute; the dialog is
  // not given `onSubmit`, because that form would not be `noValidate` and the browser's own email message would replace ours.
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a prospect"
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="add-prospect" busy={saving}>
            Add prospect
          </Button>
        </>
      }
    >
      <form id="add-prospect" onSubmit={submit} noValidate className="otr-grid2">
        <div className="otr-span2">
          <Field id="new-email" label="Email">
            <input id="new-email" type="email" value={form.email} onChange={(event) => set("email", event.target.value)} className={inputClass} autoComplete="off" />
          </Field>
        </div>
        <Field id="new-first" label="First name">
          <input id="new-first" value={form.first_name} onChange={(event) => set("first_name", event.target.value)} className={inputClass} />
        </Field>
        <Field id="new-last" label="Last name">
          <input id="new-last" value={form.last_name} onChange={(event) => set("last_name", event.target.value)} className={inputClass} />
        </Field>
        <Field id="new-company" label="Company">
          <input id="new-company" value={form.company} onChange={(event) => set("company", event.target.value)} className={inputClass} />
        </Field>
        <Field id="new-title" label="Job title">
          <input id="new-title" value={form.title} onChange={(event) => set("title", event.target.value)} className={inputClass} />
        </Field>
        <Field id="new-website" label="Website">
          <input id="new-website" value={form.website} onChange={(event) => set("website", event.target.value)} className={inputClass} />
        </Field>
        <Field id="new-tags" label="Tags" hint="Comma separated">
          <input id="new-tags" value={form.tags} onChange={(event) => set("tags", event.target.value)} placeholder="streetwear, uk" className={inputClass} aria-describedby="new-tags-hint" />
        </Field>
        {error && (
          <Notice tone="error" className="otr-span2">
            {error}
          </Notice>
        )}
      </form>
    </Dialog>
  );
}

function TagDialog({ open, count, onClose, onSubmit }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Tag ${count} ${count === 1 ? "prospect" : "prospects"}`}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!splitTags(value).length}
            onClick={async () => {
              setBusy(true);
              await onSubmit(splitTags(value));
              setBusy(false);
              setValue("");
            }}
          >
            Add tags
          </Button>
        </>
      }
    >
      <Field id="bulk-tags" label="Tags" hint="Comma separated, e.g. “streetwear, london”. Use tags to group prospects for a follow up.">
        <input id="bulk-tags" value={value} onChange={(event) => setValue(event.target.value)} className={inputClass} aria-describedby="bulk-tags-hint" />
      </Field>
    </Dialog>
  );
}

export default function ProspectsList() {
  const { profile, canEdit, now, notify } = useOutreach();
  const [asking, ask] = useAsk();
  const [params] = useSearchParams();
  const forSequence = params.get("sequence") ?? "";
  const [filters, setFilters] = useState({ search: "", status: "", tag: params.get("tag") ?? "" });
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [tags, setTags] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [dialog, setDialog] = useState(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  // Search as you type, a moment after typing stops.
  useEffect(() => {
    const timeout = setTimeout(() => {
      setFilters((current) => (current.search === search ? current : { ...current, search }));
      setLimit(PAGE_SIZE);
    }, 300);
    return () => clearTimeout(timeout);
  }, [search]);

  useEffect(() => {
    let active = true;
    listProspects({ ...filters, limit }).then(
      (data) => {
        if (!active) return;
        setResult(data);
        setError(null);
      },
      (loadError) => active && setError(loadError.message),
    );
    return () => {
      active = false;
    };
  }, [filters, limit, version]);

  useEffect(() => {
    let active = true;
    tagCounts().then(
      (rows) => active && setTags(rows),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [version]);

  // What is ticked can only be what the person has seen under the current filters: a delete must never reach rows that are not on screen.
  useEffect(() => {
    setSelected(new Set());
  }, [filters]);

  const rows = useMemo(() => result?.rows ?? [], [result]);
  const ids = [...selected];
  const allOnPage = rows.length > 0 && rows.every((row) => selected.has(row.id));

  function toggle(id) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleAll() {
    setSelected((current) => {
      const next = new Set(current);
      for (const row of rows) {
        if (allOnPage) next.delete(row.id);
        else next.add(row.id);
      }
      return next;
    });
  }
  const setFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setLimit(PAGE_SIZE);
  };

  async function bulk(action, message) {
    try {
      await action();
      notify(message);
      setSelected(new Set());
      reload();
    } catch (actionError) {
      notify(actionError.message, "error");
    }
  }

  async function doNotContact() {
    const yes = await ask({
      title: "Add to the do-not-contact list?",
      body: <p>{ids.length} {ids.length === 1 ? "person" : "people"} will never be emailed by outreach, and their follow ups stop now.</p>,
      confirmLabel: "Add them",
      danger: true,
    });
    if (!yes) return;
    await bulk(
      async () => addSuppressions(await prospectEmails(ids), "manual", `Added by ${profile.email}`),
      "Added to the do-not-contact list.",
    );
  }

  async function remove() {
    const yes = await ask({
      title: `Delete ${ids.length} ${ids.length === 1 ? "prospect" : "prospects"}?`,
      body: <p>Their email history goes too. This can&rsquo;t be undone.</p>,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!yes) return;
    await bulk(() => deleteProspects(ids), `Deleted ${ids.length} ${ids.length === 1 ? "prospect" : "prospects"}.`);
  }

  const hasFilters = filters.search || filters.status || filters.tag;

  return (
    <>
      {asking}
      <PageHeader
        title="Prospects"
        description="The people at brands you want to reach. Import a spreadsheet, then add them to a follow up."
        actions={
          canEdit && (
            <>
              <Button variant="outline" onClick={() => setDialog("add")}>
                <Icons.Plus size={16} sw={1.9} aria-hidden="true" /> Add prospect
              </Button>
              <Link to={outreachPath("prospects/import")} className={buttonClass("primary")}>
                <Upload size={16} sw={1.9} aria-hidden="true" /> Import CSV
              </Link>
            </>
          )
        }
      />

      {forSequence && canEdit && (
        <Notice tone="info">
          Tick the prospects to add, then choose <strong>Add to follow up</strong>.
        </Notice>
      )}

      <Card flush>
        <div className="otr-toolbar">
          <label className="otr-search otr-pr-find">
            <span className="sr-only">Search prospects</span>
            <Icons.Search size={14} sw={1.9} aria-hidden="true" />
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email or company" className={inputClass} />
          </label>
          <label className="otr-pr-pick">
            <span className="sr-only">Status</span>
            <select value={filters.status} onChange={(event) => setFilter("status", event.target.value)} className={inputClass}>
              <option value="">All statuses</option>
              {PROSPECT_STATUSES.map((status) => (
                <option key={status.id} value={status.id}>
                  {status.label}
                </option>
              ))}
            </select>
          </label>
          <label className="otr-pr-pick">
            <span className="sr-only">Tag</span>
            <select value={filters.tag} onChange={(event) => setFilter("tag", event.target.value)} className={inputClass}>
              <option value="">All tags</option>
              {tags.map((tag) => (
                <option key={tag.tag} value={tag.tag}>
                  {tag.tag} ({tag.prospects})
                </option>
              ))}
            </select>
          </label>
        </div>

        {canEdit && selected.size > 0 && (
          <div className="otr-bulk otr-pr-sticky">
            <span className="otr-strong otr-num">{selected.size} selected</span>
            <Button variant="primary" size="sm" onClick={() => setDialog("enroll")}>
              <ListPlus size={14} sw={1.9} aria-hidden="true" /> Add to follow up
            </Button>
            <Button variant="outline" size="sm" onClick={() => setDialog("tag")}>
              <Tag size={14} sw={1.9} aria-hidden="true" /> Tag
            </Button>
            <label>
              <span className="sr-only">Set status</span>
              <select
                value=""
                onChange={(event) =>
                  event.target.value &&
                  bulk(() => setProspectStatus(ids, event.target.value), "Status updated.")
                }
                className={cn(inputClass, "otr-pr-status")}
              >
                <option value="">Set status…</option>
                {PROSPECT_STATUSES.filter((status) => !["bounced", "unsubscribed"].includes(status.id)).map((status) => (
                  <option key={status.id} value={status.id}>
                    {status.label}
                  </option>
                ))}
              </select>
            </label>
            <Button variant="outline" size="sm" onClick={doNotContact}>
              <Ban size={14} sw={1.9} aria-hidden="true" /> Do not contact
            </Button>
            <Button variant="danger" size="sm" onClick={remove}>
              <Icons.Trash size={14} sw={1.9} aria-hidden="true" /> Delete
            </Button>
            <Button variant="ghost" size="sm" className="otr-pr-push" onClick={() => setSelected(new Set())}>
              Clear selection
            </Button>
          </div>
        )}

        {error && (
          <div className="otr-pr-pad">
            <Notice tone="error">{error}</Notice>
          </div>
        )}
        {!error && !result && (
          <div className="otr-pr-pad">
            <Spinner label="Loading prospects" />
          </div>
        )}

        {result && result.total === 0 && !hasFilters && (
          <div className="otr-pr-pad">
            <EmptyState
              title="No prospects yet"
              action={
                canEdit && (
                  <Link to={outreachPath("prospects/import")} className={buttonClass("primary")}>
                    Import a CSV
                  </Link>
                )
              }
            >
              Export a list from Google Sheets, LinkedIn Sales Navigator, Apollo or anywhere else. All it needs is an email column.
            </EmptyState>
          </div>
        )}

        {result && (result.total > 0 || hasFilters) && (
          <>
            <div className="otr-table-wrap otr-pr-wrap">
              <table className="otr-table otr-pr-table">
                <thead>
                  <tr>
                    {canEdit && (
                      <th scope="col" className="otr-cell-check">
                        <input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="Select every prospect shown" />
                      </th>
                    )}
                    <th scope="col">Prospect</th>
                    <th scope="col">Company</th>
                    <th scope="col">Status</th>
                    <th scope="col">Tags</th>
                    <th scope="col">Last emailed</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((prospect) => (
                    <tr key={prospect.id} className={selected.has(prospect.id) ? "is-selected" : undefined}>
                      {canEdit && (
                        <td className="otr-cell-check">
                          <input type="checkbox" checked={selected.has(prospect.id)} onChange={() => toggle(prospect.id)} aria-label={`Select ${prospectName(prospect)}`} />
                        </td>
                      )}
                      <td>
                        <Link to={`${outreachPath("prospect")}?id=${prospect.id}`} className="otr-plain otr-strong otr-pr-clip otr-pr-clip--wide">
                          {prospectName(prospect)}
                        </Link>
                        <span className="otr-tiny otr-muted otr-pr-clip otr-pr-clip--wide">{prospect.email}</span>
                      </td>
                      <td>
                        <span className="otr-muted otr-pr-clip">{prospect.company || "—"}</span>
                      </td>
                      <td>
                        <ProspectStatus status={prospect.status} />
                      </td>
                      <td>
                        <div className="otr-chips otr-pr-tags">
                          {prospect.tags.slice(0, 3).map((tag) => (
                            <span key={tag} className="otr-pr-tag">
                              {tag}
                            </span>
                          ))}
                          {prospect.tags.length > 3 && <span className="otr-tiny otr-muted">+{prospect.tags.length - 3}</span>}
                        </div>
                      </td>
                      <td>
                        <span className="otr-tiny otr-muted otr-num otr-pr-nowrap">
                          {prospect.last_contacted_at ? relativeTime(prospect.last_contacted_at, now) : "Never"}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={canEdit ? 6 : 5} className="otr-pr-none">
                        No prospects match.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <LoadMore shown={rows.length} total={result.total} onMore={() => setLimit(rows.length + PAGE_SIZE)} label="prospects" />
          </>
        )}
      </Card>

      <AddProspectDialog
        open={dialog === "add"}
        onClose={() => setDialog(null)}
        onSaved={(row) => {
          setDialog(null);
          notify(`Added ${prospectName(row)}.`);
          reload();
        }}
      />
      <TagDialog
        open={dialog === "tag"}
        count={selected.size}
        onClose={() => setDialog(null)}
        onSubmit={async (newTags) => {
          setDialog(null);
          await bulk(() => addTags(ids, newTags), "Tags added.");
        }}
      />
      <EnrollDialog
        open={dialog === "enroll"}
        prospectIds={ids}
        initialSequenceId={forSequence}
        onClose={() => setDialog(null)}
        onDone={(message) => {
          setDialog(null);
          notify(message);
          setSelected(new Set());
          reload();
        }}
      />
    </>
  );
}
