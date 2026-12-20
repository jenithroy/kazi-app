/**
 * Pieces the Outreach screens share: the status words and colours, how a prospect is named, a dialog, a pager and the "add to a follow up" dialog.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Modal from "../Modal";
import { Icons } from "../ui";
import { enroll, listSequences } from "../../lib/outreach/api";
import { Badge, Button, Field, Notice, inputClass } from "./ui";
import { outreachPath } from "./OutreachShell";

export const PROSPECT_STATUSES = [
  { id: "new", label: "New", tone: "neutral" },
  { id: "contacted", label: "Contacted", tone: "blue" },
  { id: "replied", label: "Replied", tone: "green" },
  { id: "interested", label: "Interested", tone: "green" },
  { id: "meeting", label: "Meeting booked", tone: "green" },
  { id: "customer", label: "Customer", tone: "green" },
  { id: "not_interested", label: "Not interested", tone: "neutral" },
  { id: "bounced", label: "Bounced", tone: "red" },
  { id: "unsubscribed", label: "Unsubscribed", tone: "amber" },
];
const PROSPECT_STATUS = Object.fromEntries(PROSPECT_STATUSES.map((status) => [status.id, status]));

export const ENROLLMENT_STATUS = {
  active: { label: "In progress", tone: "blue" },
  paused: { label: "Paused", tone: "neutral" },
  error: { label: "Needs attention", tone: "red" },
  completed: { label: "Finished, no reply", tone: "neutral" },
  replied: { label: "Replied", tone: "green" },
  bounced: { label: "Bounced", tone: "red" },
  unsubscribed: { label: "Unsubscribed", tone: "amber" },
  stopped: { label: "Stopped", tone: "neutral" },
};

export const SEQUENCE_STATUS = {
  draft: { label: "Draft", tone: "neutral" },
  active: { label: "Active", tone: "green" },
  paused: { label: "Paused", tone: "amber" },
  archived: { label: "Archived", tone: "neutral" },
};

export const MAILBOX_STATUS = {
  active: { label: "Connected", tone: "green" },
  paused: { label: "Paused", tone: "amber" },
  error: { label: "Reconnect needed", tone: "red" },
  disconnected: { label: "Disconnected", tone: "neutral" },
};

export function ProspectStatus({ status }) {
  const meta = PROSPECT_STATUS[status] ?? { label: status, tone: "neutral" };
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function StatusBadge({ map, status }) {
  const meta = map[status] ?? { label: status, tone: "neutral" };
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function prospectName(prospect) {
  if (!prospect) return "Deleted prospect";
  return [prospect.first_name, prospect.last_name].filter(Boolean).join(" ") || prospect.email;
}

/** Opens a thread in Gmail, in the right account when several are signed in: https://mail.google.com/mail/u/<mailbox email>/#all/<thread id>. */
export function gmailThreadUrl(mailboxEmail, threadId) {
  const account = mailboxEmail ? encodeURIComponent(mailboxEmail).replace("%40", "@") : "0";
  return `https://mail.google.com/mail/u/${account}/#all/${encodeURIComponent(threadId)}`;
}

export const formatDateTime = (iso) =>
  iso
    ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso))
    : "";

export const percent = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");

/**
 * A dialog (this app's Modal, in glass). `open` false renders nothing. `actions` sit in the footer and never scroll; `wide` is the larger size.
 * Everything inside carries `.otr-dialog`, which is what outreach.css styles the dialog's fields and buttons by.
 */
export function Dialog({ open, onClose, title, description, children, actions, wide = false, onSubmit }) {
  if (!open) return null;
  return (
    <Modal
      glass
      title={title}
      subtitle={description}
      onClose={onClose}
      onSubmit={onSubmit}
      size={wide ? "lg" : "sm"}
      footer={actions ? <div className="otr-dialog otr-row" style={{ justifyContent: "flex-end" }}>{actions}</div> : undefined}
    >
      <div className="otr-dialog">{children}</div>
    </Modal>
  );
}

export function Pagination({ page, total, pageSize, onPage, label = "results" }) {
  if (total <= pageSize) return null;
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <div className="otr-pager">
      <span className="otr-num">
        {from.toLocaleString("en-GB")}–{to.toLocaleString("en-GB")} of {total.toLocaleString("en-GB")} {label}
      </span>
      <div className="otr-row">
        <Button variant="outline" size="sm" onClick={() => onPage(page - 1)} disabled={page === 0}>
          <Icons.ChevronLeft size={14} aria-hidden="true" /> Previous
        </Button>
        <Button variant="outline" size="sm" onClick={() => onPage(page + 1)} disabled={to >= total}>
          Next <Icons.ChevronRight size={14} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function describeEnrolment(result) {
  const skipped = [
    result.suppressed && `${result.suppressed} on the do-not-contact list`,
    result.status && `${result.status} who already replied, bounced or are customers`,
    result.already && `${result.already} already in this follow up`,
    result.busy && `${result.busy} in another follow up right now`,
  ].filter(Boolean);
  const added = `Added ${result.added} ${result.added === 1 ? "prospect" : "prospects"}`;
  return skipped.length ? `${added}. Skipped ${skipped.join(", ")}.` : `${added}.`;
}

/** Choose a follow up and enrol the given prospects in it. */
export function EnrollDialog({ open, prospectIds, initialSequenceId = "", onClose, onDone }) {
  const [sequences, setSequences] = useState(null);
  const [sequenceId, setSequenceId] = useState(initialSequenceId);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    listSequences().then(
      (rows) => active && setSequences(rows),
      (loadError) => active && setError(loadError.message),
    );
    return () => {
      active = false;
    };
  }, [open]);

  const chosen = sequences?.find((sequence) => sequence.id === sequenceId);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const result = await enroll(sequenceId, prospectIds);
      onDone(describeEnrolment(result), result);
    } catch (enrolError) {
      setError(enrolError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Add ${prospectIds.length.toLocaleString("en-GB")} ${prospectIds.length === 1 ? "prospect" : "prospects"} to a follow up`}
      description="People who already replied, are customers, are on the do-not-contact list or are in another follow up are skipped."
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} busy={busy} disabled={!sequenceId}>
            Add to follow up
          </Button>
        </>
      }
    >
      {error && <Notice tone="error" className="otr-mb">{error}</Notice>}
      {sequences && sequences.length === 0 ? (
        <Notice tone="info">
          There are no follow ups yet. <Link className="otr-link" to={outreachPath("follow-up")}>Write one first.</Link>
        </Notice>
      ) : (
        <Field id="enroll-sequence" label="Follow up">
          <select id="enroll-sequence" value={sequenceId} onChange={(event) => setSequenceId(event.target.value)} className={inputClass} disabled={!sequences}>
            <option value="">{sequences ? "Choose a follow up…" : "Loading…"}</option>
            {sequences?.map((sequence) => (
              <option key={sequence.id} value={sequence.id}>
                {sequence.name} ({SEQUENCE_STATUS[sequence.status]?.label ?? sequence.status})
              </option>
            ))}
          </select>
        </Field>
      )}
      {chosen && chosen.status !== "active" && (
        <Notice tone="warn" className="otr-mt">
          This follow up is {chosen.status === "draft" ? "still a draft" : "paused"}. Prospects wait in it until it&rsquo;s activated.
        </Notice>
      )}
    </Dialog>
  );
}
