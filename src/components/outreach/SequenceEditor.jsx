/**
 * Marketing › Outreach › one follow up (/follow-up?id=…): write its emails, set how many days each follow-up email waits for a reply, choose the
 * mailbox they come from and when they go out, preview them for a real prospect, activate or pause it, and see who is in it. With no `?id=` in
 * the address it is a new follow up, started from the built-in template: the first email and two follow-ups. (The id is in the query string, not
 * the path, as it was on the website this screen came from. Called a sequence in the database and in the names of these files.)
 *
 * The left column is the emails (sequenceForm.js has the form's shape; SequenceStepCard.jsx is one email), the right column is the sending
 * settings, the preview (SequencePreview.jsx) and the "More" card; under both, the prospects in the follow up (SequenceProspects.jsx).
 * The emails and settings are saved only when Save is pressed; activate, pause, archive, copy and delete act at once. Activating needs
 * everything saved and a working mailbox chosen, so a follow up cannot start sending from a half-written state. An email that has already gone
 * to prospects still in the follow up can be edited but not moved or removed.
 *
 * Permission: someone who may look but not change (`canEdit` false in OutreachShell) sees the same page with the fields read-only and every
 * button that saves, sends, activates, copies, archives or deletes left out. The database refuses those writes anyway; this keeps the page
 * from offering them. The preview still works for everyone.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Ico, Icons, cn } from "../ui";
import { deleteSequence, getSequence, listMailboxes, saveSequence, sendTestEmail, setSequenceStatus } from "../../lib/outreach/api";
import { WEEKDAY_LABELS, describeWindow } from "../../../worker/lib/outreach/schedule.js";
import { Button, Card, Field, Notice, PageHeader, Spinner, inputClass } from "./ui";
import { SEQUENCE_STATUS, StatusBadge, percent, prospectName } from "./parts";
import useAsk from "../billing/useAsk";
import { outreachPath, useOutreach } from "./OutreachShell";
import SequenceStepCard from "./SequenceStepCard";
import SequencePreview from "./SequencePreview";
import SequenceProspects from "./SequenceProspects";
import { NEW_FOLLOW_UP_WAIT, TIME_ZONES, emptyForm, settingsFrom, snapshot, toForm, validate, withKey } from "./sequenceForm";
import "./sequences.css";

const Archive = (p) => <Ico {...p} s={<><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8M10 12h4" /></>} />;

/** Keyed by id, so switching to another follow up (or a new one) starts from a clean slate. */
export default function SequenceEditor() {
  const [params] = useSearchParams();
  const id = params.get("id");
  return <SequenceEditorBody key={id ?? "new"} id={id} />;
}

function SequenceEditorBody({ id }) {
  const navigate = useNavigate();
  const { canEdit, notify } = useOutreach();
  const [asking, ask] = useAsk();
  const [sequence, setSequence] = useState(null);
  const [form, setForm] = useState(() => (id ? null : emptyForm()));
  const [saved, setSaved] = useState(() => (id ? null : snapshot(emptyForm())));
  const [mailboxes, setMailboxes] = useState([]);
  const [enrolled, setEnrolled] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [formError, setFormError] = useState(null);
  const [busy, setBusy] = useState(null);
  const fields = useRef(new Map());
  const pendingCursor = useRef(null);

  const load = useCallback(
    () =>
      getSequence(id).then(
        (row) => {
          if (!row) {
            setLoadError("This follow up doesn't exist any more.");
            return;
          }
          const next = toForm(row);
          setSequence(row);
          setForm(next);
          setSaved(snapshot(next));
        },
        (error) => setLoadError(error.message),
      ),
    [id],
  );

  useEffect(() => {
    if (id) load();
  }, [id, load]);

  useEffect(() => {
    let active = true;
    listMailboxes().then(
      (rows) => active && setMailboxes(rows.filter((mailbox) => mailbox.status !== "disconnected")),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);

  const dirty = form && saved !== null && snapshot(form) !== saved;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Put the cursor back after a variable is inserted.
  useEffect(() => {
    const pending = pendingCursor.current;
    if (!pending) return;
    pendingCursor.current = null;
    const element = fields.current.get(pending.field);
    if (element) {
      element.focus();
      element.setSelectionRange(pending.position, pending.position);
    }
  });

  const registerField = useCallback((key, element) => {
    if (element) fields.current.set(key, element);
    else fields.current.delete(key);
  }, []);
  const onEnrolledLoaded = useCallback((rows) => setEnrolled(rows), []);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  function changeStep(index, key, value) {
    if (key === "insert") {
      const step = form.steps[index];
      // Insert into whichever of this step's fields was focused last, else the message.
      const subject = fields.current.get(`${step.key}:subject`);
      const target = document.activeElement === subject ? "subject" : "body";
      const element = fields.current.get(`${step.key}:${target}`);
      const current = step[target];
      const start = element?.selectionStart ?? current.length;
      const end = element?.selectionEnd ?? current.length;
      const next = current.slice(0, start) + value + current.slice(end);
      pendingCursor.current = { field: `${step.key}:${target}`, position: start + value.length };
      setForm((currentForm) => ({
        ...currentForm,
        steps: currentForm.steps.map((item, i) => (i === index ? { ...item, [target]: next } : item)),
      }));
      return;
    }
    setForm((current) => ({
      ...current,
      steps: current.steps.map((item, i) => {
        if (i !== index) return item;
        // An exact wait (the same number twice) stays exact while its first number is changed.
        if (key === "wait_days" && String(item.wait_days_max) === String(item.wait_days)) return { ...item, wait_days: value, wait_days_max: value };
        return { ...item, [key]: value };
      }),
    }));
  }

  function moveStep(index, direction) {
    setForm((current) => {
      const steps = [...current.steps];
      const target = index + direction;
      [steps[index], steps[target]] = [steps[target], steps[index]];
      return { ...current, steps };
    });
  }

  async function removeStep(index) {
    const yes = await ask({ title: `Remove email ${index + 1}?`, body: <p>It goes when you save.</p>, confirmLabel: "Remove", danger: true });
    if (!yes) return;
    setForm((current) => ({ ...current, steps: current.steps.filter((_, i) => i !== index) }));
  }

  async function save() {
    const problem = validate(form);
    setFormError(problem);
    if (problem) return null;
    setBusy("save");
    try {
      const savedId = await saveSequence(id, settingsFrom(form), form.steps);
      notify("Follow up saved.");
      if (!id) {
        setSaved(snapshot(form));
        navigate(`${outreachPath("follow-up")}?id=${savedId}`, { replace: true });
      } else {
        await load();
      }
      return savedId;
    } catch (error) {
      setFormError(error.message);
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function changeStatus(status) {
    const mailbox = mailboxes.find((row) => row.id === form.mailbox_id);
    if (status === "active") {
      if (dirty) return setFormError("Save your changes before activating.");
      if (!mailbox) return setFormError("Choose the mailbox this follow up sends from, then save.");
      if (mailbox.status === "error") return setFormError(`${mailbox.email} needs reconnecting first (open Mailboxes in Mail).`);
    }
    setBusy(status);
    try {
      await setSequenceStatus(id, status);
      notify(
        status === "active"
          ? `Active. Emails go out ${describeWindow(form).replace(/^Every day/, "every day")}${mailbox?.status === "paused" ? " once the mailbox is resumed" : ""}.`
          : status === "paused"
            ? sequence?.status === "archived"
              ? "Restored as paused. Activate it when you're ready."
              : "Paused. Nobody gets another email until you resume — replies are still tracked."
            : "Archived. Nothing more is sent from it.",
      );
      await load();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function duplicate() {
    setBusy("duplicate");
    try {
      const copyId = await saveSequence(
        null,
        { ...settingsFrom(form), name: `${form.name.trim()} (copy)` },
        form.steps.map(({ wait_days, wait_days_max, subject, body }) => ({ wait_days, wait_days_max, subject, body })),
      );
      notify("Copied. You're now editing the copy.");
      navigate(`${outreachPath("follow-up")}?id=${copyId}`);
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    const yes = await ask({
      title: `Delete “${form.name}”?`,
      body: <p>Its prospects are taken out of it. This can&rsquo;t be undone.</p>,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!yes) return;
    try {
      await deleteSequence(id);
      notify("Follow up deleted.");
      navigate(outreachPath("follow-ups"), { replace: true });
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function sendTest(position) {
    setBusy(`test-${position}`);
    try {
      const result = await sendTestEmail(id, position, enrolled[0]?.id ?? null);
      notify(`Test of email ${position} sent to ${result.to}${enrolled[0] ? `, filled in for ${prospectName(enrolled[0])}` : " with sample details"}.`);
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy(null);
    }
  }

  if (loadError) return <Notice tone="error">{loadError}</Notice>;
  if (!form) return <Spinner label="Loading the follow up" />;

  const status = sequence?.status ?? "draft";
  const mailbox = mailboxes.find((row) => row.id === form.mailbox_id);
  const lockedThrough = sequence?.lockedThrough ?? 0;
  const isLocked = (step) => Boolean(step.position) && step.position <= lockedThrough;
  const stepStats = new Map((sequence?.stepStats ?? []).map((row) => [row.step_position, row]));
  const zones = TIME_ZONES.includes(form.timezone) ? TIME_ZONES : [form.timezone, ...TIME_ZONES];
  const stats = sequence?.stats;

  return (
    <>
      {asking}
      <Link to={outreachPath("follow-ups")} className="otr-seq-back">
        <Icons.ChevronLeft size={14} aria-hidden="true" /> Follow ups
      </Link>
      <PageHeader
        title={id ? form.name || "Untitled follow up" : "New follow up"}
        description={
          stats
            ? `${stats.enrolled} prospects · ${stats.active} in progress · ${stats.replied} replied (${percent(stats.replied, stats.contacted)}) · ${stats.bounced} bounced`
            : "Write the first email and the follow-up emails that go out by themselves when nobody replies. Each follow-up waits a range of days after the email before it, and the exact day is picked once for each prospect."
        }
        actions={
          <div className="otr-row">
            {id && <StatusBadge map={SEQUENCE_STATUS} status={status} />}
            {canEdit && id && status !== "active" && status !== "archived" && (
              <Button variant="accent" onClick={() => changeStatus("active")} busy={busy === "active"}>
                <Icons.Play size={14} aria-hidden="true" /> Activate
              </Button>
            )}
            {canEdit && id && status === "active" && (
              <Button variant="outline" onClick={() => changeStatus("paused")} busy={busy === "paused"}>
                <Icons.Pause size={14} aria-hidden="true" /> Pause
              </Button>
            )}
            {canEdit && (
              <Button variant="primary" onClick={save} busy={busy === "save"} disabled={!dirty && Boolean(id)}>
                Save
              </Button>
            )}
          </div>
        }
      />

      {formError && <Notice tone="error">{formError}</Notice>}
      {id && status === "active" && !mailbox && <Notice tone="warn">This follow up has no mailbox, so nothing is being sent. Choose one and save.</Notice>}
      {id && status === "active" && mailbox && mailbox.status !== "active" && (
        <Notice tone="warn">
          {mailbox.email} is {mailbox.status === "paused" ? "paused" : "not connected"}, so this follow up isn&rsquo;t sending.
        </Notice>
      )}

      <div className="otr-cols">
        <div className="otr-stack otr-stack--lg otr-seq-col">
          <Field id="sequence-name" label="Follow up name">
            <input
              id="sequence-name"
              value={form.name}
              onChange={(event) => set("name", event.target.value)}
              readOnly={!canEdit}
              placeholder="e.g. UK streetwear brands — autumn"
              className={inputClass}
            />
          </Field>

          {form.steps.map((step, index) => (
            <SequenceStepCard
              key={step.key}
              step={step}
              index={index}
              locked={isLocked(step)}
              canMoveUp={index > 0 && !isLocked(step) && !isLocked(form.steps[index - 1])}
              canMoveDown={index < form.steps.length - 1 && !isLocked(step) && !isLocked(form.steps[index + 1])}
              canRemove={form.steps.length > 1 && !isLocked(step)}
              stats={stepStats.get(index + 1)}
              unsubscribeLink={form.unsubscribe_link}
              canTest={Boolean(id) && !dirty && Boolean(form.mailbox_id) && !busy}
              readOnly={!canEdit}
              onChange={changeStep}
              onMove={moveStep}
              onRemove={removeStep}
              onTest={sendTest}
              registerField={registerField}
            />
          ))}
          {canEdit && (
            <div>
              <Button
                variant="outline"
                onClick={() => set("steps", [...form.steps, withKey({ ...NEW_FOLLOW_UP_WAIT, subject: "", body: "" })])}
                disabled={form.steps.length >= 20}
              >
                <Icons.Plus size={14} aria-hidden="true" /> Add a follow-up
              </Button>
            </div>
          )}
          <p className="otr-small otr-muted otr-p0">
            A follow-up email only goes out if the prospect hasn&rsquo;t replied. Prospects who reply, bounce or opt out never receive the next one.
          </p>
          {form.steps.length > 4 && (
            <p className="otr-small otr-muted otr-p0" role="note">
              Most replies come from the first two or three follow-ups; more than that tends to annoy people.
            </p>
          )}
        </div>

        <div className="otr-stack otr-stack--lg otr-seq-col">
          <Card title="Sending">
            <fieldset className="otr-seq-plain" disabled={!canEdit}>
              <div className="otr-stack">
                {allMailboxes ? (
                  <p className="otr-p0 otr-small">Sends from every connected mailbox. Each brand hears from the same one throughout.</p>
                ) : (
                <Field
                  id="sequence-mailbox"
                  label="Send from"
                  hint={mailboxes.length ? undefined : "No mailboxes yet — connect one in Mail."}
                >
                  <select
                    id="sequence-mailbox"
                    value={form.mailbox_id}
                    onChange={(event) => set("mailbox_id", event.target.value)}
                    aria-describedby={mailboxes.length ? undefined : "sequence-mailbox-hint"}
                    className={inputClass}
                  >
                    <option value="">Choose a mailbox…</option>
                    {mailboxes.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.from_name ? `${row.from_name} <${row.email}>` : row.email}
                        {row.status !== "active" ? ` (${row.status})` : ""}
                      </option>
                    ))}
                  </select>
                </Field>
                )}
                <fieldset className="otr-seq-days">
                  <legend>Sending days</legend>
                  <div className="otr-chips">
                    {WEEKDAY_LABELS.map((label, i) => {
                      const day = i + 1;
                      const on = form.send_days.includes(day);
                      return (
                        <button
                          key={label}
                          type="button"
                          aria-pressed={on}
                          className={cn("otr-chip otr-seq-day", on && "is-on")}
                          onClick={() => set("send_days", on ? form.send_days.filter((d) => d !== day) : [...form.send_days, day].sort())}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <div className="otr-seq-pair">
                  <Field id="send-from" label="From">
                    <input id="send-from" type="time" value={form.send_from} onChange={(event) => set("send_from", event.target.value)} className={inputClass} />
                  </Field>
                  <Field id="send-until" label="Until">
                    <input id="send-until" type="time" value={form.send_until} onChange={(event) => set("send_until", event.target.value)} className={inputClass} />
                  </Field>
                </div>
                <Field id="send-zone" label="Time zone" hint="Use the prospects' time zone, so emails arrive in their working day.">
                  <select id="send-zone" value={form.timezone} onChange={(event) => set("timezone", event.target.value)} aria-describedby="send-zone-hint" className={inputClass}>
                    {zones.map((zone) => (
                      <option key={zone} value={zone}>
                        {zone.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </Field>
                <label className="otr-check">
                  <input
                    type="checkbox"
                    checked={form.stop_on_domain_reply}
                    onChange={(event) => set("stop_on_domain_reply", event.target.checked)}
                    aria-labelledby="stop-on-domain-reply-label"
                    aria-describedby="stop-on-domain-reply-note"
                  />
                  <span>
                    <span id="stop-on-domain-reply-label">Stop for the whole company when anyone there replies</span>
                    <small id="stop-on-domain-reply-note">So colleagues don&rsquo;t keep getting follow-up emails after someone has answered.</small>
                  </span>
                </label>
                <label className="otr-check">
                  <input
                    type="checkbox"
                    checked={form.unsubscribe_link}
                    onChange={(event) => set("unsubscribe_link", event.target.checked)}
                    aria-labelledby="unsubscribe-link-label"
                    aria-describedby="unsubscribe-link-note"
                  />
                  <span>
                    <span id="unsubscribe-link-label">Add an unsubscribe link</span>
                    <small id="unsubscribe-link-note">
                      Adds a link and one-click unsubscribe headers. Without it, make sure the first email says how to opt out — replies like
                      &ldquo;remove me&rdquo; are always honoured.
                    </small>
                  </span>
                </label>
              </div>
            </fieldset>
          </Card>

          <SequencePreview form={form} mailbox={mailbox} enrolled={enrolled} />

          {id && canEdit && (
            <Card title="More">
              <div className="otr-row">
                <Button variant="outline" size="sm" onClick={duplicate} busy={busy === "duplicate"}>
                  <Icons.Copy size={14} aria-hidden="true" /> Duplicate
                </Button>
                {status !== "archived" ? (
                  <Button variant="outline" size="sm" onClick={() => changeStatus("archived")}>
                    <Archive size={14} aria-hidden="true" /> Archive
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => changeStatus("paused")}>
                    <Archive size={14} aria-hidden="true" /> Restore
                  </Button>
                )}
                {!stats?.contacted && (
                  <Button variant="danger" size="sm" onClick={remove}>
                    <Icons.Trash size={14} aria-hidden="true" /> Delete
                  </Button>
                )}
              </div>
              <p className="otr-small otr-muted otr-p0 otr-mt">
                Archiving stops all sending and hides the follow up from lists. Follow ups that have sent emails can&rsquo;t be deleted, so their
                history stays.
              </p>
            </Card>
          )}
        </div>
      </div>

      {id && <SequenceProspects sequenceId={id} stepCount={form.steps.length} onEnrolledLoaded={onEnrolledLoaded} />}
    </>
  );
}
