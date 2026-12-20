/**
 * Marketing › Outreach › Mail › Mailboxes: the Google Workspace accounts Outreach sends from. Their settings open in a panel on the Mail screen (MailboxDrawer.jsx).
 *
 * Each person connects their own account (the button goes to Google and comes back to /marketing/outreach/connect, ConnectCallback.jsx), so
 * prospects hear from a real colleague and the emails sit in that person's Sent folder. Every mailbox has a card: the sender name, the
 * signature, the most it may send in 24 hours, optional warm-up (a low start that grows each day, because a sudden jump in volume looks
 * like spam) and the random pause between two emails. A mailbox can be paused (it still reads replies) or disconnected (Google's access is
 * revoked; its sent history stays).
 *
 * Who may change what is the database's rule (migration 0084); it is only mirrored here so the page does not offer what would fail. With Edit
 * on the Outreach tab a person can connect an account and change the mailboxes they connected; a director or system admin (`isAdmin`) can
 * change anyone's. Everyone with the tab can look.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Ico, Icons } from "../ui";
import { connectUrl, disconnectMailbox, updateMailbox } from "../../lib/outreach/api";
import { effectiveDailyLimit } from "../../../worker/lib/outreach/schedule.js";
import { Button, Card, EmptyState, Field, Notice, Spinner, inputClass } from "./ui";
import { MAILBOX_STATUS, StatusBadge } from "./parts";
import useAsk from "../billing/useAsk";
import { useOutreach } from "./OutreachShell";
import "./overview.css";

// Icons this app's set does not have, drawn the same way (components/ui.jsx `Ico`).
const Mail = (p) => <Ico {...p} s={<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>} />;
const PLUG = (
  <>
    <path d="M9 3v5M15 3v5" />
    <path d="M6 8h12v2a6 6 0 01-12 0V8z" />
    <path d="M12 16v5" />
  </>
);
const Plug = (p) => <Ico {...p} s={PLUG} />;
const Unplug = (p) => <Ico {...p} s={<>{PLUG}<path d="M3.5 3.5l17 17" /></>} />;

const toForm = (mailbox) => ({
  from_name: mailbox.from_name,
  signature: mailbox.signature,
  daily_limit: String(mailbox.daily_limit),
  warmup_enabled: mailbox.warmup_enabled,
  warmup_start: String(mailbox.warmup_start),
  warmup_increment: String(mailbox.warmup_increment),
  min_gap_minutes: String(Math.round(mailbox.min_gap_seconds / 60)),
  max_gap_minutes: String(Math.round(mailbox.max_gap_seconds / 60)),
});

function validate(form) {
  const number = (value) => Number.parseInt(value, 10);
  if (!form.from_name.trim()) return "Add the name prospects see in their inbox.";
  if (!(number(form.daily_limit) >= 1 && number(form.daily_limit) <= 500)) return "The daily limit must be between 1 and 500.";
  if (form.warmup_enabled && !(number(form.warmup_start) >= 1 && number(form.warmup_increment) >= 1)) return "Warm-up numbers must be at least 1.";
  const min = number(form.min_gap_minutes);
  const max = number(form.max_gap_minutes);
  if (!(min >= 1 && min <= 60)) return "The shortest gap must be between 1 and 60 minutes.";
  if (!(max >= min && max <= 120)) return "The longest gap must be at least the shortest, and at most 120 minutes.";
  return null;
}

/** `canChange`: this person may change this mailbox (see the header comment); otherwise its form is read-only. */
export function MailboxCard({ mailbox, sent, canChange, now, onSaved, onDisconnect, onReconnect }) {
  const { notify, canEdit } = useOutreach();
  const [form, setForm] = useState(() => toForm(mailbox));
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const saved = useMemo(() => JSON.stringify(toForm(mailbox)), [mailbox]);
  const dirty = JSON.stringify(form) !== saved;
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const connected = ["active", "paused"].includes(mailbox.status);
  const limitToday = effectiveDailyLimit(
    {
      ...mailbox,
      daily_limit: Number.parseInt(form.daily_limit, 10) || mailbox.daily_limit,
      warmup_enabled: form.warmup_enabled,
      warmup_start: Number.parseInt(form.warmup_start, 10) || mailbox.warmup_start,
      warmup_increment: Number.parseInt(form.warmup_increment, 10) || mailbox.warmup_increment,
    },
    now,
  );

  async function save(values) {
    setSaving(true);
    setError(null);
    try {
      const row = await updateMailbox(mailbox.id, values);
      onSaved(row);
      return row;
    } catch (saveError) {
      setError(saveError.message);
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function onSubmit(event) {
    event.preventDefault();
    const problem = validate(form);
    setError(problem);
    if (problem) return;
    const row = await save({
      from_name: form.from_name.trim(),
      signature: form.signature.trimEnd(),
      daily_limit: Number.parseInt(form.daily_limit, 10),
      warmup_enabled: form.warmup_enabled,
      warmup_start: Number.parseInt(form.warmup_start, 10),
      warmup_increment: Number.parseInt(form.warmup_increment, 10),
      min_gap_seconds: Number.parseInt(form.min_gap_minutes, 10) * 60,
      max_gap_seconds: Number.parseInt(form.max_gap_minutes, 10) * 60,
    });
    if (row) {
      setForm(toForm(row));
      notify("Mailbox saved.");
    }
  }

  async function togglePause() {
    const row = await save({ status: mailbox.status === "paused" ? "active" : "paused" });
    if (row) notify(row.status === "paused" ? `Paused ${row.email}. Replies are still read.` : `${row.email} is sending again.`);
  }

  return (
    <Card
      className="otr-mbx"
      title={
        <span className="otr-row">
          <Mail size={14} aria-hidden="true" /> <span className="otr-mbx-email">{mailbox.email}</span> <StatusBadge map={MAILBOX_STATUS} status={mailbox.status} />
        </span>
      }
      description={
        connected
          ? `${sent} of ${limitToday} sent in the last 24 hours${form.warmup_enabled && limitToday < (Number.parseInt(form.daily_limit, 10) || 0) ? " — warming up" : ""}.`
          : mailbox.status === "error"
            ? "Google stopped accepting this mailbox's access. Reconnect it to carry on."
            : "Disconnected. Reconnect to send from it again; its history is kept."
      }
      actions={
        (canChange || (canEdit && !connected && onReconnect)) && (
          <div className="otr-row otr-row--end">
            {/* Reconnecting is signing in with the same Google account again; anyone who may connect a mailbox may do it for one that has stopped working. */}
            {canEdit && !connected && onReconnect && (
              <Button variant="primary" size="sm" onClick={onReconnect}>
                <Plug size={14} aria-hidden="true" /> Reconnect
              </Button>
            )}
            {canChange && connected && (
              <Button variant="outline" size="sm" onClick={togglePause} disabled={saving}>
                {mailbox.status === "paused" ? <Icons.Play size={14} aria-hidden="true" /> : <Icons.Pause size={14} aria-hidden="true" />}
                {mailbox.status === "paused" ? "Resume" : "Pause"}
              </Button>
            )}
            {canChange && mailbox.status !== "disconnected" && (
              <Button variant="danger" size="sm" onClick={() => onDisconnect(mailbox)}>
                <Unplug size={14} aria-hidden="true" /> Disconnect
              </Button>
            )}
          </div>
        )
      }
    >
      {mailbox.last_error && (
        <Notice tone={mailbox.status === "error" ? "error" : "warn"} className="otr-mb">
          {mailbox.last_error}
        </Notice>
      )}
      {!canChange && (
        <p className="otr-p0 otr-mb otr-small otr-muted">Only the person who connected this mailbox, or an admin, can change it.</p>
      )}
      <form onSubmit={onSubmit} noValidate className="otr-grid2">
        <Field id={`from-${mailbox.id}`} label="Sender name" hint="Shown in the prospect's inbox — use a real person's name.">
          <input id={`from-${mailbox.id}`} value={form.from_name} onChange={(event) => set("from_name", event.target.value)} className={inputClass} disabled={!canChange} />
        </Field>
        <Field id={`limit-${mailbox.id}`} label="Daily limit" hint="Most in any 24 hours. 30–50 keeps a mailbox's reputation safe.">
          <input id={`limit-${mailbox.id}`} type="number" min="1" max="500" value={form.daily_limit} onChange={(event) => set("daily_limit", event.target.value)} className={inputClass} disabled={!canChange} />
        </Field>
        <div className="otr-span2">
          <Field id={`signature-${mailbox.id}`} label="Signature" hint="Added under every email. Plain text; {{sender_name}} and other variables work here too.">
            <textarea id={`signature-${mailbox.id}`} rows={4} value={form.signature} onChange={(event) => set("signature", event.target.value)} placeholder={"Sam Rai\nKazi Manufacturing · kazimanufacturing.com"} className={inputClass} disabled={!canChange} />
          </Field>
        </div>
        <fieldset className="otr-fieldset otr-span2" disabled={!canChange}>
          <legend>Warm-up and pacing</legend>
          <label className="otr-check otr-mb">
            <input type="checkbox" checked={form.warmup_enabled} onChange={(event) => set("warmup_enabled", event.target.checked)} />
            <span>
              Warm up gradually
              <small>A sudden jump in volume from a mailbox looks like spam. Start low and add a few each day.</small>
            </span>
          </label>
          <div className="otr-grid4">
            <Field id={`ws-${mailbox.id}`} label="Start at (per day)">
              <input id={`ws-${mailbox.id}`} type="number" min="1" value={form.warmup_start} onChange={(event) => set("warmup_start", event.target.value)} className={inputClass} disabled={!form.warmup_enabled} />
            </Field>
            <Field id={`wi-${mailbox.id}`} label="Add each day">
              <input id={`wi-${mailbox.id}`} type="number" min="1" value={form.warmup_increment} onChange={(event) => set("warmup_increment", event.target.value)} className={inputClass} disabled={!form.warmup_enabled} />
            </Field>
            <Field id={`gmin-${mailbox.id}`} label="Gap from (min)">
              <input id={`gmin-${mailbox.id}`} type="number" min="1" max="60" value={form.min_gap_minutes} onChange={(event) => set("min_gap_minutes", event.target.value)} className={inputClass} />
            </Field>
            <Field id={`gmax-${mailbox.id}`} label="Gap to (min)">
              <input id={`gmax-${mailbox.id}`} type="number" min="1" max="120" value={form.max_gap_minutes} onChange={(event) => set("max_gap_minutes", event.target.value)} className={inputClass} />
            </Field>
          </div>
          <p className="otr-p0 otr-mt otr-small otr-muted">
            Today&rsquo;s limit: {limitToday}. Each email is followed by a random pause between the two gaps.
          </p>
        </fieldset>
        {error && (
          <Notice tone="error" className="otr-span2">
            {error}
          </Notice>
        )}
        {canChange && (
          <div className="otr-span2">
            <Button type="submit" variant="primary" busy={saving} disabled={!dirty}>
              Save
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}

/**
 * The mailboxes themselves, for the panel that opens from Mail (MailboxDrawer.jsx): connect an account, and for each mailbox its settings, pause
 * and disconnect. Mail owns the list and the counts (it draws them in its sidebar too) and hands them in; what is changed here is handed back
 * through `onSaved` (one mailbox as the database now has it) and `onReload` (after a disconnect). `focusId` scrolls to one mailbox.
 */
export default function MailboxesPanel({ mailboxes, sent, error, onSaved, onReload, focusId }) {
  const { personId, canEdit, isAdmin, now, notify } = useOutreach();
  const [asking, ask] = useAsk();
  const [connecting, setConnecting] = useState(false);

  // Once for each mailbox asked for. The list is handed in again after every save and reload, and scrolling back to the mailbox each time would take the
  // person away from whatever they had scrolled to or were typing in.
  const scrolledTo = useRef(null);
  useEffect(() => {
    if (!focusId) {
      scrolledTo.current = null;
      return;
    }
    if (!mailboxes || scrolledTo.current === focusId) return;
    const card = document.getElementById(`mbx-${focusId}`);
    if (!card) return;                          // not drawn yet (or not here): try again when the list comes in
    scrolledTo.current = focusId;
    card.scrollIntoView({ block: "start" });
  }, [focusId, mailboxes]);

  async function connect() {
    setConnecting(true);
    try {
      window.location.assign(await connectUrl());
    } catch (connectError) {
      notify(connectError.message, "error");
      setConnecting(false);
    }
  }

  async function disconnect(mailbox) {
    const yes = await ask({
      title: `Disconnect ${mailbox.email}?`,
      body: <p>Follow ups sending from it will be paused, and Kazi&rsquo;s access to the account is revoked. Its sent history stays.</p>,
      confirmLabel: "Disconnect",
      danger: true,
    });
    if (!yes) return;
    try {
      const result = await disconnectMailbox(mailbox.id);
      notify(
        result.paused_sequences
          ? `Disconnected. ${result.paused_sequences} follow up${result.paused_sequences === 1 ? " was" : "s were"} paused — choose another mailbox for ${result.paused_sequences === 1 ? "it" : "them"}.`
          : "Disconnected.",
      );
      onReload();
    } catch (disconnectError) {
      notify(disconnectError.message, "error");
    }
  }

  const mayChange = (mailbox) => canEdit && (isAdmin || Boolean(personId && mailbox.connected_by === personId));

  return (
    <div className="otr-mailboxes">
      {asking}
      {canEdit && (
        <>
          <div>
            <Button variant="primary" onClick={connect} busy={connecting}>
              {!connecting && <Plug size={16} aria-hidden="true" />} Connect a Google account
            </Button>
          </div>
          <Notice tone="info" title="Before connecting">
            <p>
              Sign in with the Workspace account you want to send from. Google asks to let Kazi <strong>send email</strong> and{" "}
              <strong>read your mail</strong>. Outreach only reads it to spot replies, bounces and out-of-office messages from prospects,
              and keeps nothing else. You can disconnect at any time here or in your Google account&rsquo;s security settings.
            </p>
          </Notice>
        </>
      )}

      {error && <Notice tone="error">{error}</Notice>}
      {!error && !mailboxes && <Spinner label="Loading mailboxes" />}
      {mailboxes && mailboxes.length === 0 && (
        <EmptyState title="No mailboxes yet">
          Each person sending outreach connects their own account, so prospects hear from a real colleague.
          {!canEdit && " Someone with Edit on the Outreach tab can connect one."}
        </EmptyState>
      )}
      {mailboxes?.map((mailbox) => (
        <div key={mailbox.id} id={`mbx-${mailbox.id}`}>
          <MailboxCard mailbox={mailbox} sent={sent[mailbox.id] ?? 0} canChange={mayChange(mailbox)} now={now} onSaved={onSaved} onDisconnect={disconnect} onReconnect={connect} />
        </div>
      ))}
    </div>
  );
}
