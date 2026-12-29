/**
 * Marketing › Outreach › Do not contact (/marketing/outreach/do-not-contact): the addresses and whole domains outreach must never email.
 *
 * Enrolling skips them and any follow up a listed person is in stops at once. Unsubscribes, bounces and "remove me" replies are added to the
 * list automatically (by the unsubscribe link and by the Worker's pass over the mailboxes); a person adds an address or a domain here by
 * hand, or from a prospect's page. Anyone with Edit on the Outreach tab can add. Taking someone off is for directors and system admins
 * only (`isAdmin`), because it lets them be emailed again; the database enforces the same.
 */
import { useEffect, useState } from "react";
import { Icons } from "../ui";
import { PAGE_SIZE, addSuppressions, listSuppressions, removeSuppression } from "../../lib/outreach/api";
import { normalizeEmail } from "../../lib/outreach/csv";
import { Badge, Button, Card, EmptyState, Field, Notice, PageHeader, Spinner, inputClass, relativeTime } from "./ui";
import { LoadMore } from "./parts";
import useAsk from "../billing/useAsk";
import { useOutreach } from "./OutreachShell";
import "./prospects.css";

const REASONS = {
  unsubscribed: { label: "Unsubscribed", tone: "amber" },
  bounced: { label: "Bounced", tone: "red" },
  not_interested: { label: "Not interested", tone: "neutral" },
  complained: { label: "Complained", tone: "red" },
  manual: { label: "Added by hand", tone: "neutral" },
};

const VALUE = /^([^@\s]+@)?[^@\s]+\.[^@\s]+$/;

export default function SuppressionList() {
  const { isAdmin, canEdit, profile, now, notify } = useOutreach();
  const [asking, ask] = useAsk();
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState(null);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setQuery(search);
      setLimit(PAGE_SIZE);
    }, 300);
    return () => clearTimeout(timeout);
  }, [search]);

  useEffect(() => {
    let active = true;
    listSuppressions({ search: query, limit }).then(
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
  }, [query, limit, version]);

  async function add(event) {
    event.preventDefault();
    const values = text
      .split(/[\s,;]+/)
      .map((value) => normalizeEmail(value).replace(/^@/, ""))
      .filter(Boolean);
    const invalid = values.filter((value) => !VALUE.test(value));
    if (!values.length) return setFormError("Enter at least one email address or domain.");
    if (invalid.length) return setFormError(`These don't look like an email address or a domain: ${invalid.slice(0, 5).join(", ")}`);
    setFormError(null);
    setAdding(true);
    try {
      const added = await addSuppressions(values, "manual", note.trim() || `Added by ${profile.email}`);
      notify(`Added ${added} to the list${added < values.length ? ` (${values.length - added} were already on it)` : ""}.`);
      setText("");
      setNote("");
      setVersion((value) => value + 1);
    } catch (addError) {
      setFormError(addError.message);
    } finally {
      setAdding(false);
    }
  }

  async function remove(entry) {
    const yes = await ask({
      title: "Take them off the list?",
      body: <p>{entry.value} could then be emailed again.</p>,
      confirmLabel: "Take off",
      danger: true,
    });
    if (!yes) return;
    try {
      await removeSuppression(entry.id);
      notify("Removed from the list.");
      setVersion((value) => value + 1);
    } catch (removeError) {
      notify(removeError.message, "error");
    }
  }

  const pager = result && <LoadMore shown={result.rows.length} total={result.total} onMore={() => setLimit(result.rows.length + PAGE_SIZE)} label="entries" />;

  return (
    <>
      {asking}
      <PageHeader
        title="Do not contact"
        description="Nobody on this list is ever emailed by outreach — enrolments skip them and any follow up they're in stops at once. Unsubscribes, bounces and “remove me” replies are added automatically."
      />

      {canEdit && (
        <Card title="Add to the list">
          <form onSubmit={add} noValidate className="otr-pr-addform">
            <Field id="dnc-values" label="Email addresses or domains" hint="One per line, or separated by commas. A domain (brand.com) blocks everyone there.">
              <textarea id="dnc-values" rows={4} value={text} onChange={(event) => setText(event.target.value)} placeholder={"someone@brand.com\ncompetitor.com"} className={inputClass} aria-describedby="dnc-values-hint" />
            </Field>
            <div className="otr-stack">
              <Field id="dnc-note" label="Note (optional)">
                <input id="dnc-note" value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Asked on a call" className={inputClass} />
              </Field>
              <Button type="submit" variant="primary" busy={adding}>
                Add
              </Button>
            </div>
          </form>
          {formError && (
            <Notice tone="error" className="otr-mt">
              {formError}
            </Notice>
          )}
        </Card>
      )}

      <label className="otr-search otr-pr-searchbox">
        <span className="sr-only">Search the list</span>
        <Icons.Search size={14} sw={1.9} aria-hidden="true" />
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search" className={inputClass} />
      </label>

      {error && <Notice tone="error">{error}</Notice>}
      {!error && !result && <Spinner label="Loading the list" />}
      {result && result.rows.length === 0 && (
        <>
          <EmptyState title={query ? "No matches" : "The list is empty"} />
          {pager}
        </>
      )}
      {result && result.rows.length > 0 && (
        <Card flush>
          <div className="otr-table-wrap otr-pr-wrap">
            <table className="otr-table otr-pr-supp">
              <thead>
                <tr>
                  <th scope="col">Address or domain</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Note</th>
                  <th scope="col">Added</th>
                  {isAdmin && (
                    <th scope="col">
                      <span className="sr-only">Remove</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      {entry.value}
                      {!entry.value.includes("@") && <span className="otr-tiny otr-muted otr-pr-ml">(whole domain)</span>}
                    </td>
                    <td>
                      <Badge tone={REASONS[entry.reason]?.tone}>{REASONS[entry.reason]?.label ?? entry.reason}</Badge>
                    </td>
                    <td>
                      <span className="otr-tiny otr-muted otr-pr-clip otr-pr-clip--wide">{entry.note || "—"}</span>
                    </td>
                    <td>
                      <span className="otr-tiny otr-muted otr-num otr-pr-nowrap">{relativeTime(entry.created_at, now)}</span>
                    </td>
                    {isAdmin && (
                      <td className="otr-pr-end">
                        <Button variant="ghost" size="sm" onClick={() => remove(entry)} aria-label={`Remove ${entry.value}`}>
                          <Icons.Trash size={14} sw={1.9} aria-hidden="true" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pager}
        </Card>
      )}
    </>
  );
}
