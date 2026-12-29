// What the Outreach page says about a brand: the stages in order, and one plain line for where a brand stands. No drawing here.

import { firstName } from "../../../worker/lib/outreach/letters/rules.js";

export const STAGES = [
  { id: "new", label: "New", empty: "No new brands. Import a list and the autopilot gets an email drafted for each one." },
  { id: "researched", label: "Researched", empty: "Nothing here. Brands pass through on their way to a draft." },
  { id: "to_approve", label: "To approve", empty: "Nothing to approve right now." },
  { id: "sending", label: "Sending", empty: "No emails on their way. Approved emails wait here for their turn." },
  { id: "replied", label: "Replied", empty: "No replies waiting for an answer." },
  { id: "interested", label: "Interested", empty: "Nobody here yet. Mark a reply as interested and it moves here." },
  { id: "stopped", label: "Stopped", empty: "Nobody has stopped." },
];
export const STAGE = Object.fromEntries(STAGES.map((stage) => [stage.id, stage]));

/** Where a person lands: what needs them first. */
export const landingStage = (counts) => ["replied", "to_approve", "sending", "researched", "new"].find((id) => counts[id]) ?? "new";

const DAY = 86_400_000;
const dayText = (iso) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));

const OUTCOME = { interested: "Interested", meeting: "Meeting booked", customer: "Customer" };

// What is wrong with an account that can't send, in a word or two.
const HELD = { paused: "paused", disconnected: "disconnected", error: "waiting to be reconnected" };
const MARK = { paused: "paused", disconnected: "disconnected", error: "needs reconnecting" };

/** The stage counts of one account, or of all of them (`account` ""), from rows of { mailbox_id, stage, n }. */
export function stageCounts(rows, account = "") {
  const counts = {};
  for (const row of rows) if (!account || row.mailbox_id === account) counts[row.stage] = (counts[row.stage] ?? 0) + Number(row.n);
  return counts;
}

/** The accounts the dropdown offers: the connected ones, and any other that still has brands. */
export function accountList(mailboxes, rows) {
  const used = new Set(rows.map((row) => row.mailbox_id));
  return mailboxes
    .filter((mailbox) => mailbox.status !== "disconnected" || used.has(mailbox.id))
    .map((mailbox) => ({ ...mailbox, label: MARK[mailbox.status] ? `${mailbox.email} (${MARK[mailbox.status]})` : mailbox.email }));
}

/** The draft with another sender's first name on its last line, when that line is the old name alone. Otherwise the draft as it was. */
export function resign(body, from, to) {
  const was = firstName(from), now = firstName(to);
  const lines = String(body ?? "").trimEnd().split("\n");
  if (!was || !now || lines[lines.length - 1].trim().toLowerCase() !== was.toLowerCase()) return body;
  lines[lines.length - 1] = now;
  return lines.join("\n");
}

/** One line for a row of the pipeline view. `live` is whether the autopilot is on, `account` the mailbox the brand belongs to. */
export function lineFor(row, { live, now, account }) {
  if (row.stage === "interested") return OUTCOME[row.prospect_status] ?? "Interested";
  if (row.stage === "replied") {
    if (row.prospect_status === "replied") return "Replied. Read it and answer in Gmail.";
    // Only a machine answered, so the follow up carries on.
    if (row.enrollment_status !== "active") return "Automatic reply. Open it to read.";
    return `Automatic reply. Follow-up still set for ${dayText(row.next_send_at)}`;
  }
  if (row.stage === "stopped") {
    if (row.prospect_status === "not_interested") return "Not interested";
    if (row.prospect_status === "bounced") return "The address bounced";
    if (row.prospect_status === "unsubscribed") return "Asked not to be contacted";
    if (row.enrollment_status === "completed") return "Every email sent, no reply";
    if (row.enrollment_detail) return row.enrollment_detail;
    if (row.email_review === "skipped") return "Skipped";
    if (!row.website?.trim()) return "No website, so there is nothing to research";
    return row.letter_detail || "Stopped";
  }
  if (row.stage === "sending") {
    if (row.enrollment_status === "error") return row.enrollment_detail || "Needs attention";
    if (row.enrollment_status === "paused") return "Paused";
    if (!row.last_step_position && HELD[account?.status]) return `Approved. ${account.email} is ${HELD[account.status]}, so it waits`;
    if (!row.last_step_position) return live ? "Approved, waiting for its turn" : "Approved. Turn the autopilot on to send it.";
    const sent = `Email ${row.last_step_position} sent`;
    const due = Date.parse(row.next_send_at ?? "");
    if (!Number.isFinite(due)) return sent;
    return due - now < DAY / 2 ? `${sent}, follow-up due next` : `${sent}, follow-up on ${dayText(row.next_send_at)}`;
  }
  if (row.stage === "to_approve") {
    if (!row.email_body) return "No email drafted yet";
    if (row.email_problems?.length) return `Needs an edit: ${row.email_problems[0]}`;
    return row.email_subject;
  }
  if (row.stage === "researched") return "Website read, email next";
  return row.letter_id ? "Waiting for its website to be read" : "Waiting to start";
}

/** Whether a brand's email can be approved with one press. */
export const canApprove = (row) => row.stage === "to_approve" && Boolean(row.email_body?.trim() && row.email_subject?.trim()) && !row.email_problems?.length;

/**
 * The daily arithmetic, for the strip at the top: what every connected mailbox may send in 24 hours at its full limit, and how many new brands
 * that is once each gets `emailsPerBrand` emails.
 */
export function capacity(mailboxes, emailsPerBrand = 3) {
  const perDay = mailboxes.filter((mailbox) => mailbox.status === "active").reduce((sum, mailbox) => sum + mailbox.daily_limit, 0);
  return { perDay, brandsPerDay: Math.floor(perDay / emailsPerBrand) };
}
