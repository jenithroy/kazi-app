/**
 * Marketing › Outreach › one prospect (/marketing/outreach/prospect?id=<prospect id>).
 *
 * The id is in the query string (not the path) because the website this screen came from was a static export; here it stays that way so
 * the links between the screens read the same. On the left, the person's details to edit (email, name, company, status, tags, notes and
 * any custom fields, which emails can use as {{name}}). On the right, the follow ups they are in (how far each has got, how many follow-ups are
 * left and when the next goes out), with pause / resume / stop, and every
 * email sent to or received from them, newest first, with a link to the thread in Gmail.
 *
 * Without Edit on the Outreach tab the page is for reading: the details are greyed out and the buttons that change anything are gone.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Ico, Icons, cn } from "../ui";
import { addSuppressions, deleteProspects, getProspect, removeEnrollment, saveProspect, updateEnrollments } from "../../lib/outreach/api";
import { isValidEmail, normalizeEmail, splitTags } from "../../lib/outreach/csv";
import { normalizeKey } from "../../../worker/lib/outreach/template.js";
import { describeWait } from "../../../worker/lib/outreach/schedule.js";
import { Button, Card, Field, Notice, PageHeader, Spinner, inputClass } from "./ui";
import { ENROLLMENT_STATUS, EnrollDialog, PROSPECT_STATUSES, ProspectStatus, StatusBadge, formatDateTime, gmailThreadUrl, prospectName } from "./parts";
import useAsk from "../billing/useAsk";
import { outreachPath, useOutreach } from "./OutreachShell";
import { formatShortDate } from "./mailModel";
import "./prospects.css";

// Icons this app's set has no twin for, drawn the same way as its own (components/ui.jsx `Ico`).
const ArrowLeft = (p) => <Ico {...p} d="M19 12H5M11 6l-6 6 6 6" />;
const ArrowUpRight = (p) => <Ico {...p} d="M7 17L17 7M9 7h8v8" />;
const ListPlus = (p) => <Ico {...p} d="M4 6h11M4 12h7M4 18h11M18 9v6M15 12h6" />;
const Mail = (p) => <Ico {...p} s={<><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="M3.5 7.5l8.5 6 8.5-6" /></>} />;
const MailCheck = (p) => <Ico {...p} s={<><path d="M21 11V7.5a2 2 0 00-2-2H5a2 2 0 00-2 2v9a2 2 0 002 2h8" /><path d="M3.5 7.5l8.5 6 8.5-6" /><path d="M16 17.5l2 2 4-4" /></>} />;
const MailX = (p) => <Ico {...p} s={<><path d="M21 12V7.5a2 2 0 00-2-2H5a2 2 0 00-2 2v9a2 2 0 002 2h8" /><path d="M3.5 7.5l8.5 6 8.5-6" /><path d="M16.5 16.5l4 4M20.5 16.5l-4 4" /></>} />;

const TEXT_FIELDS = [
  ["first_name", "First name"],
  ["last_name", "Last name"],
  ["company", "Company"],
  ["title", "Job title"],
  ["website", "Website"],
  ["phone", "Phone"],
  ["linkedin_url", "LinkedIn"],
  ["city", "City"],
  ["country", "Country"],
];

const toForm = (prospect) => ({
  email: prospect.email,
  ...Object.fromEntries(TEXT_FIELDS.map(([key]) => [key, prospect[key] ?? ""])),
  tags: prospect.tags.join(", "),
  notes: prospect.notes ?? "",
  status: prospect.status,
  fields: Object.entries(prospect.fields ?? {}).map(([key, value]) => ({ key, value: String(value) })),
});

const MESSAGE_ICON = { sequence: Mail, test: Mail, reply: Icons.Reply, auto_reply: MailCheck, bounce: MailX };
const MESSAGE_LABEL = {
  sequence: (m) => `Email ${m.step_position} sent`,
  test: () => "Test email",
  reply: () => "Replied",
  auto_reply: () => "Automatic reply",
  bounce: () => "Bounced",
};

/** "Email 2 of 3 sent · next follow-up on Thu 8 Jan · 1 follow-up left". Until a day has been picked it says the range instead. */
function enrollmentLine(enrollment, now) {
  const steps = enrollment.sequence?.steps ?? [];
  const total = steps.length;
  const sent = enrollment.last_step_position;
  const parts = [sent ? (total ? `Email ${sent} of ${total} sent` : `Sent email ${sent}`) : "Nothing sent yet"];
  const left = total ? Math.max(total - Math.max(sent, 1), 0) : 0;
  if (enrollment.status === "active") {
    if (!sent) {
      const second = steps.find((step) => step.position === 2);
      parts.push(
        second
          ? `first email goes out in the next sending window, then a follow-up email ${describeWait(second.wait_days, second.wait_days_max)} later`
          : "first email goes out in the next sending window",
      );
    } else if (left > 0) {
      parts.push(new Date(enrollment.next_send_at).getTime() <= now ? "next follow-up is due" : `next follow-up on ${formatShortDate(enrollment.next_send_at)}`);
    }
  }
  if (["active", "paused", "error"].includes(enrollment.status) && left > 0) parts.push(`${left} ${left === 1 ? "follow-up email" : "follow-up emails"} left`);
  return parts.join(" · ");
}

function Timeline({ messages }) {
  const [open, setOpen] = useState(() => new Set());
  if (!messages.length) return <p className="otr-pr-text otr-muted">No emails yet.</p>;
  return (
    <ol className="otr-pr-timeline">
      {messages.map((message) => {
        const Icon = MESSAGE_ICON[message.kind] ?? Mail;
        const expanded = open.has(message.id);
        const hasBody = message.direction === "outbound" && Boolean(message.body);
        const hasThread = Boolean(message.gmail_thread_id && message.mailbox?.email);
        return (
          <li key={message.id} className="otr-pr-event">
            <span
              className={cn("otr-pr-dot", message.direction === "inbound" && (message.kind === "bounce" ? "is-bounce" : "is-in"))}
              aria-hidden="true"
            >
              <Icon size={14} sw={1.9} />
            </span>
            <div className="otr-grow">
              <div className="otr-pr-evhead">
                <span>
                  <span className="otr-strong">{MESSAGE_LABEL[message.kind]?.(message)}</span>
                  {message.sequence?.name && <span className="otr-muted"> · {message.sequence.name}</span>}
                </span>
                <time dateTime={message.occurred_at} className="otr-tiny otr-muted">
                  {formatDateTime(message.occurred_at)}
                </time>
              </div>
              <p className="otr-p0 otr-trunc otr-tiny otr-muted">
                {message.direction === "inbound" ? `From ${message.from_email}` : `From ${message.from_email} to ${message.to_email}`} — {message.subject}
              </p>
              {message.direction === "inbound" && message.snippet && <blockquote className="otr-pr-quote">{message.snippet}</blockquote>}
              {(hasBody || hasThread) && (
                <div className="otr-pr-evlinks">
                  {hasBody && (
                    <button
                      type="button"
                      onClick={() =>
                        setOpen((current) => {
                          const next = new Set(current);
                          if (next.has(message.id)) next.delete(message.id);
                          else next.add(message.id);
                          return next;
                        })
                      }
                      className="otr-link otr-small otr-pr-linkbtn"
                      aria-expanded={expanded}
                    >
                      {expanded ? "Hide email" : "Show email"}
                    </button>
                  )}
                  {hasThread && (
                    <a
                      href={gmailThreadUrl(message.mailbox.email, message.gmail_thread_id)}
                      target="_blank"
                      rel="noopener"
                      className="otr-link otr-small otr-pr-ext"
                    >
                      Open in Gmail <ArrowUpRight size={12} sw={1.9} aria-hidden="true" />
                    </a>
                  )}
                </div>
              )}
              {hasBody && expanded && <pre className="otr-pre otr-pr-body">{message.body}</pre>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function ProspectDetail() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const id = params.get("id");
  const { profile, canEdit, now, notify } = useOutreach();
  const [asking, ask] = useAsk();
  const [prospect, setProspect] = useState(null);
  const [form, setForm] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [enrolling, setEnrolling] = useState(false);

  const load = useCallback(
    () =>
      getProspect(id).then(
        (row) => {
          if (!row) {
            setLoadError("This prospect doesn't exist any more.");
            return;
          }
          setProspect(row);
          setForm(toForm(row));
        },
        (error) => setLoadError(error.message),
      ),
    [id],
  );

  useEffect(() => {
    if (id) load();
  }, [id, load]);

  const dirty = useMemo(() => prospect && form && JSON.stringify(form) !== JSON.stringify(toForm(prospect)), [prospect, form]);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const setField = (index, part, value) =>
    setForm((current) => ({ ...current, fields: current.fields.map((field, i) => (i === index ? { ...field, [part]: value } : field)) }));

  async function onSubmit(event) {
    event.preventDefault();
    const email = normalizeEmail(form.email);
    if (!isValidEmail(email)) {
      setFormError("Enter a valid email address.");
      return;
    }
    const fields = {};
    for (const { key, value } of form.fields) {
      const clean = normalizeKey(key);
      if (clean && value.trim()) fields[clean] = value.trim();
    }
    setSaving(true);
    setFormError(null);
    try {
      await saveProspect(prospect.id, { ...form, email, tags: splitTags(form.tags), fields });
      await load();
      notify("Prospect saved.");
    } catch (error) {
      setFormError(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function changeEnrollment(enrollment, status) {
    try {
      const values = { status };
      if (status === "active") Object.assign(values, { status_detail: null, next_send_at: enrollment.status === "error" ? new Date().toISOString() : enrollment.next_send_at });
      if (status === "stopped") values.status_detail = `Stopped by ${profile.name || profile.email}`;
      await updateEnrollments([enrollment.id], values);
      await load();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function remove(enrollment) {
    try {
      await removeEnrollment(enrollment.id);
      await load();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function doNotContact() {
    const yes = await ask({
      title: "Never email them again?",
      body: <p>{prospect.email} goes on the do-not-contact list, and any follow up they&rsquo;re in stops now.</p>,
      confirmLabel: "Never email",
      danger: true,
    });
    if (!yes) return;
    try {
      await addSuppressions([prospect.email], prospect.status === "not_interested" ? "not_interested" : "manual", `Added by ${profile.email}`);
      await load();
      notify("Added to the do-not-contact list.");
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function deleteProspect() {
    const yes = await ask({
      title: `Delete ${prospectName(prospect)}?`,
      body: <p>Their email history goes too. Their address stays on the do-not-contact list, so they&rsquo;re never imported and emailed again.</p>,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!yes) return;
    try {
      await addSuppressions([prospect.email], "manual", "Prospect deleted");
      await deleteProspects([prospect.id]);
      notify("Deleted. The address stays on the do-not-contact list.");
      navigate(outreachPath("prospects"), { replace: true });
    } catch (error) {
      notify(error.message, "error");
    }
  }

  if (!id) return <Notice tone="error">No prospect chosen.</Notice>;
  if (loadError) return <Notice tone="error">{loadError}</Notice>;
  if (!prospect || !form) return <Spinner label="Loading the prospect" />;

  const inFlight = prospect.enrollments.some((enrollment) => ["active", "paused", "error"].includes(enrollment.status));

  return (
    <>
      {asking}
      <Link to={outreachPath("prospects")} className="otr-pr-back">
        <ArrowLeft size={14} sw={1.9} aria-hidden="true" /> Prospects
      </Link>
      <PageHeader
        title={prospectName(prospect)}
        description={[prospect.title, prospect.company, prospect.email].filter(Boolean).join(" · ")}
        actions={
          canEdit && (
            <>
              <Button variant="outline" onClick={() => setEnrolling(true)} disabled={inFlight} title={inFlight ? "Already in a follow up" : undefined}>
                <ListPlus size={16} sw={1.9} aria-hidden="true" /> Add to a follow up
              </Button>
              <Button variant="outline" onClick={doNotContact}>
                Do not contact
              </Button>
              <Button variant="danger" onClick={deleteProspect}>
                <Icons.Trash size={14} sw={1.9} aria-hidden="true" /> Delete
              </Button>
            </>
          )
        }
      />

      <div className="otr-pr-cols">
        <form onSubmit={onSubmit} noValidate>
          <Card title="Details" actions={<ProspectStatus status={prospect.status} />}>
            <fieldset className="otr-pr-lock" disabled={!canEdit}>
              <div className="otr-grid2">
                <div className="otr-span2">
                  <Field id="p-email" label="Email">
                    <input id="p-email" type="email" value={form.email} onChange={(event) => set("email", event.target.value)} className={inputClass} />
                  </Field>
                </div>
                {TEXT_FIELDS.map(([key, label]) => (
                  <Field key={key} id={`p-${key}`} label={label}>
                    <input id={`p-${key}`} value={form[key]} onChange={(event) => set(key, event.target.value)} className={inputClass} />
                  </Field>
                ))}
                <Field id="p-status" label="Status">
                  <select id="p-status" value={form.status} onChange={(event) => set("status", event.target.value)} className={inputClass}>
                    {PROSPECT_STATUSES.map((status) => (
                      <option key={status.id} value={status.id}>
                        {status.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field id="p-tags" label="Tags" hint="Comma separated">
                  <input id="p-tags" value={form.tags} onChange={(event) => set("tags", event.target.value)} className={inputClass} aria-describedby="p-tags-hint" />
                </Field>
                <div className="otr-span2">
                  <Field id="p-notes" label="Notes">
                    <textarea id="p-notes" rows={3} value={form.notes} onChange={(event) => set("notes", event.target.value)} className={inputClass} />
                  </Field>
                </div>
              </div>

              {(canEdit || form.fields.length > 0) && (
                <fieldset className="otr-fieldset otr-mt">
                  <legend>Custom fields</legend>
                  <p className="otr-hint otr-pr-fhint">Use them in emails as {"{{name}}"} — e.g. an icebreaker line written for this person.</p>
                  <div className="otr-stack">
                    {form.fields.map((field, index) => (
                      <div key={index} className="otr-pr-fieldrow">
                        <div className="otr-pr-fieldkey">
                          <input value={field.key} onChange={(event) => setField(index, "key", event.target.value)} placeholder="name" aria-label={`Field ${index + 1} name`} className={cn(inputClass, "otr-input--mono")} />
                        </div>
                        <div className="otr-pr-fieldval">
                          <input value={field.value} onChange={(event) => setField(index, "value", event.target.value)} placeholder="value" aria-label={`Field ${index + 1} value`} className={inputClass} />
                        </div>
                        {canEdit && (
                          <Button variant="ghost" size="sm" onClick={() => set("fields", form.fields.filter((_, i) => i !== index))} aria-label={`Remove field ${index + 1}`}>
                            <Icons.X size={14} sw={1.9} aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    ))}
                    {canEdit && (
                      <div>
                        <Button variant="outline" size="sm" onClick={() => set("fields", [...form.fields, { key: "", value: "" }])}>
                          <Icons.Plus size={14} sw={1.9} aria-hidden="true" /> Add a field
                        </Button>
                      </div>
                    )}
                  </div>
                </fieldset>
              )}
            </fieldset>

            {formError && (
              <Notice tone="error" className="otr-mt">
                {formError}
              </Notice>
            )}
            {(canEdit || prospect.source) && (
              <div className="otr-row otr-mt-lg">
                {canEdit && (
                  <Button type="submit" variant="primary" busy={saving} disabled={!dirty}>
                    Save
                  </Button>
                )}
                {prospect.source && <span className="otr-tiny otr-muted">Source: {prospect.source}</span>}
              </div>
            )}
          </Card>
        </form>

        <div className="otr-stack">
          <Card title="Follow ups">
            {prospect.enrollments.length === 0 ? (
              <p className="otr-pr-text otr-muted">Not in any follow up.</p>
            ) : (
              <ul className="otr-list">
                {prospect.enrollments.map((enrollment) => (
                  <li key={enrollment.id} className="otr-pr-text">
                    <div className="otr-row otr-row--between">
                      <span>
                        <span className="otr-muted">In follow up </span>
                        {enrollment.sequence ? (
                          <Link to={`${outreachPath("follow-up")}?id=${enrollment.sequence.id}`} className="otr-plain otr-strong">
                            {enrollment.sequence.name}
                          </Link>
                        ) : (
                          <span className="otr-strong">a deleted follow up</span>
                        )}
                      </span>
                      <StatusBadge map={ENROLLMENT_STATUS} status={enrollment.status} />
                    </div>
                    <p className="otr-pr-sub otr-tiny otr-muted">{enrollmentLine(enrollment, now)}</p>
                    {enrollment.status_detail && enrollment.status_detail !== ENROLLMENT_STATUS[enrollment.status]?.label && (
                      <p className={cn("otr-pr-sub otr-tiny", enrollment.status === "error" ? "otr-pr-bad" : "otr-muted")}>{enrollment.status_detail}</p>
                    )}
                    {canEdit && ["active", "paused", "error"].includes(enrollment.status) && (
                      <div className="otr-row otr-mt-sm">
                        {enrollment.status === "active" && (
                          <Button variant="outline" size="sm" onClick={() => changeEnrollment(enrollment, "paused")}>
                            Pause
                          </Button>
                        )}
                        {enrollment.status !== "active" && (
                          <Button variant="outline" size="sm" onClick={() => changeEnrollment(enrollment, "active")}>
                            {enrollment.status === "error" ? "Retry" : "Resume"}
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" onClick={() => changeEnrollment(enrollment, "stopped")}>
                          Stop
                        </Button>
                        {enrollment.last_step_position === 0 && (
                          <Button variant="ghost" size="sm" onClick={() => remove(enrollment)}>
                            Remove
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Emails">
            <Timeline messages={prospect.messages} />
          </Card>
        </div>
      </div>

      <EnrollDialog
        open={enrolling}
        prospectIds={[prospect.id]}
        onClose={() => setEnrolling(false)}
        onDone={(message) => {
          setEnrolling(false);
          notify(message);
          load();
        }}
      />
    </>
  );
}
