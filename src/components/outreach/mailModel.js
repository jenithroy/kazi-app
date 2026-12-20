/**
 * What the Mail screen knows about a conversation, as plain functions with no React (so they can be tested on their own): the folders and
 * which conversations are in them, the small chips on a row, how a time is written, the line about the next follow-up, the mailbox colours,
 * and how the screen's address (?folder=…&mailbox=…) turns into what to ask the database for and back.
 *
 * A conversation is one row of the database's `outreach_conversations` view (migration 0087): one enrolment of one prospect, with its emails
 * and any reply. The folder rules here are the view's `in_*` columns written again from the row's facts, so a row can be moved between folders
 * on the screen the moment something is done to it, before the database has been asked again. scripts/rehearse-migration/0087.test.mjs checks
 * that the two agree for every row it builds.
 */
import { checkWait, describeWait, nextWindowStart } from "../../../worker/lib/outreach/schedule.js";

export const PAGE_SIZE = 50;

/** The folders, in the order the sidebar shows them. `id` is what the address and the database call it. */
export const FOLDERS = [
  { id: "all", label: "All sent", help: "Every conversation where an email has gone out." },
  { id: "waiting", label: "No reply yet", help: "Emails nobody has answered. The follow-up emails go out by themselves if there is still no reply." },
  { id: "replied", label: "Replied", help: "Prospects who wrote back." },
  { id: "followed_up", label: "Followed up", help: "At least one follow-up email has been sent." },
  { id: "attention", label: "Needs attention", help: "Something is stopping an email from going out, such as a detail missing for a prospect." },
  { id: "bounced", label: "Bounced and opted out", help: "Addresses that bounced, people who asked us to stop, and people on the do-not-contact list." },
  { id: "auto", label: "Auto replies", help: "Out-of-office and other automatic replies. The follow-up emails carry on." },
];
export const DEFAULT_FOLDER = "all";
export const isFolder = (id) => FOLDERS.some((folder) => folder.id === id);
export const folderLabel = (id) => FOLDERS.find((folder) => folder.id === id)?.label ?? "Mail";

const positive = (value) => Number(value) > 0;
const FINISHED_OR_RUNNING = ["active", "paused", "error", "completed"];

/** The facts that decide the folders, from a row's raw columns. */
export function conversationFacts(row) {
  const status = row.status ?? "";
  const reason = row.suppression_reason ?? "";
  const replied = positive(row.replies) || status === "replied";
  const bounced = positive(row.bounce_messages) || status === "bounced" || reason === "bounced";
  const optedOut = status === "unsubscribed" || row.prospect_status === "unsubscribed" || reason === "unsubscribed" || reason === "complained";
  const suppressed = reason !== "";
  return { status, replied, bounced, optedOut, suppressed };
}

/** { all, waiting, replied, followed_up, attention, bounced, auto }: true for each folder the conversation is in. */
export function folderFlags(row) {
  const { status, replied, bounced, optedOut, suppressed } = conversationFacts(row);
  return {
    all: positive(row.emails_sent),
    waiting: positive(row.emails_sent) && !replied && !bounced && !optedOut && !suppressed && FINISHED_OR_RUNNING.includes(status),
    replied,
    followed_up: positive(row.followups_sent),
    attention: status === "error",
    bounced: bounced || optedOut || suppressed,
    auto: positive(row.auto_replies),
  };
}

export const foldersOf = (row) => FOLDERS.filter((folder) => folderFlags(row)[folder.id]).map((folder) => folder.id);

/** A reply nobody has dealt with: the row is shown bold, like an unread email. */
export const hasUnhandledReply = (row) => positive(row.unhandled_replies);

/** Statuses of an enrolment that can still send, and that a person can stop. */
export const IN_FLIGHT = ["active", "paused", "error"];
export const canStop = (row) => Boolean(row.enrollment_id) && IN_FLIGHT.includes(row.status);

// ── Names and chips ────────────────────────────────────────────────────────────────────────────────────

/** A prospect's website as an address that is safe to link to (http or https only), or null. "northbound.co.uk" becomes "https://northbound.co.uk". */
export function safeWebsiteUrl(value) {
  const text = String(value ?? "").trim();
  if (!text || /\s/.test(text) || text.startsWith("/")) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".") ? url.toString() : null;
  } catch {
    return null;
  }
}

export function recipientName(row) {
  return [row.prospect_first_name, row.prospect_last_name].filter(Boolean).join(" ") || row.prospect_email || "Unknown prospect";
}

/** The small labels on a row, most important first. `tone`: green, blue, amber, red, neutral (the Badge tones of ui.jsx). */
export function rowChips(row) {
  const { status, replied, bounced, optedOut, suppressed } = conversationFacts(row);
  const chips = [];
  if (replied) chips.push({ id: "replied", label: "Replied", tone: "green" });
  if (positive(row.followups_sent)) chips.push({ id: "followed-up", label: `Followed up ×${Number(row.followups_sent)}`, tone: "blue" });
  if (positive(row.auto_replies)) chips.push({ id: "auto", label: "Auto reply", tone: "neutral" });
  if (bounced) chips.push({ id: "bounced", label: "Bounced", tone: "red" });
  if (optedOut) chips.push({ id: "opted-out", label: "Opted out", tone: "amber" });
  else if (suppressed && !bounced) chips.push({ id: "do-not-contact", label: "Do not contact", tone: "amber" });
  if (status === "error") chips.push({ id: "attention", label: "Needs attention", tone: "red" });
  if (!replied && !bounced && !optedOut && !suppressed && positive(row.emails_sent)) {
    if (status === "active") chips.push({ id: "waiting", label: "Waiting", tone: "blue" });
    else if (status === "paused") chips.push({ id: "paused", label: "Paused", tone: "neutral" });
    else if (status === "completed") chips.push({ id: "no-reply", label: "No reply", tone: "neutral" });
    else if (status === "stopped") chips.push({ id: "stopped", label: "Stopped", tone: "neutral" });
  }
  return chips;
}

// ── Times ────────────────────────────────────────────────────────────────────────────────────────────────

const clock = (timeZone) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });
const dayMonth = (timeZone) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone });
const dayMonthYear = (timeZone) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone });
const weekdayDayMonth = (timeZone) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone });
const full = (timeZone) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });

const ymd = (date, timeZone) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(date);

/** How the list writes a time, like Gmail: today "14:05", this year "8 Jan", older "8 Jan 2025". `timeZone` is for tests; the screen uses the viewer's own. */
export function formatMailTime(iso, now = Date.now(), timeZone) {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "";
  const today = new Date(now);
  if (ymd(date, timeZone) === ymd(today, timeZone)) return clock(timeZone).format(date);
  const year = (value) => ymd(value, timeZone).slice(0, 4);
  return year(date) === year(today) ? dayMonth(timeZone).format(date) : dayMonthYear(timeZone).format(date);
}

/** The short time on a message header in a conversation: today "14:05", this year "14 Dec, 11:39", before that "14 Dec 2025, 11:39". */
export function formatMessageShort(iso, now = Date.now(), timeZone) {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "";
  const time = clock(timeZone).format(date);
  if (ymd(date, timeZone) === ymd(new Date(now), timeZone)) return time;
  const sameYear = ymd(date, timeZone).slice(0, 4) === ymd(new Date(now), timeZone).slice(0, 4);
  return `${(sameYear ? dayMonth(timeZone) : dayMonthYear(timeZone)).format(date)}, ${time}`;
}

/** "Thu 8 Jan 2026, 14:05": the full time on a message. */
export function formatMessageTime(iso, timeZone) {
  const date = new Date(iso);
  return !iso || Number.isNaN(date.getTime()) ? "" : full(timeZone).format(date).replace(/^(\w{3}),/, "$1");
}

/** "Thu 8 Jan". */
export function formatShortDate(iso, timeZone) {
  const date = new Date(iso);
  return !iso || Number.isNaN(date.getTime()) ? "" : weekdayDayMonth(timeZone).format(date).replace(",", "");
}

// ── The next follow-up ─────────────────────────────────────────────────────────────────────────────────

const sequenceWindow = (row) =>
  row.sequence_timezone && Array.isArray(row.sequence_send_days)
    ? { timezone: row.sequence_timezone, send_days: row.sequence_send_days, send_from: row.sequence_send_from ?? "09:00", send_until: row.sequence_send_until ?? "17:00" }
    : null;

/**
 * When the next follow-up will go out for a waiting conversation: the day chosen when the email before it was sent (next_send_at), moved
 * to the first moment inside the follow up's sending days and hours. Null when nothing is waiting. `due` is true when that moment has come.
 */
export function nextFollowUp(row, now = Date.now()) {
  if (!row.enrollment_id || row.status !== "active" || !positive(row.last_step_position) || !positive(row.followups_left) || !row.next_send_at) return null;
  const chosen = new Date(row.next_send_at);
  if (Number.isNaN(chosen.getTime())) return null;
  const window = sequenceWindow(row);
  const goesOut = (window && nextWindowStart(chosen, window)) || chosen;
  return { at: goesOut.toISOString(), due: goesOut.getTime() <= now };
}

/**
 * The line under a conversation's header: how far it has got and what happens next, in plain words.
 * Returns { text, note, tone } or null for a conversation with no enrolment (a reply from someone who was never in a follow up).
 * `tone`: neutral, good, warn, bad.
 */
export function progressLine(row, now = Date.now(), timeZone) {
  if (!row.enrollment_id) return null;
  const total = Number(row.steps_total) || 0;
  const sent = Number(row.last_step_position) || 0;
  const of = total ? `Email ${sent} of ${total} sent.` : `${sent} sent.`;
  switch (row.status) {
    case "replied":
      return { text: `${of} They replied, so no more follow-up emails will be sent.`, tone: "good" };
    case "bounced":
      return { text: `${of} The email bounced, so no more follow-up emails will be sent.`, tone: "bad" };
    case "unsubscribed":
      return { text: `${of} They asked us to stop, so no more follow-up emails will be sent.`, tone: "warn" };
    case "stopped":
      return { text: `${of} The follow-up emails were stopped.`, note: row.status_detail || undefined, tone: "neutral" };
    case "completed":
      return { text: `All ${total} emails were sent and there has been no reply.`, tone: "neutral" };
    case "error":
      return { text: `${sent ? of : "Nothing sent yet."} Needs attention.`, note: row.status_detail || undefined, tone: "bad" };
    case "paused":
      return { text: `${sent ? of : "Nothing sent yet."} Paused, so nothing more goes out until it is resumed.`, tone: "warn" };
    case "active": {
      if (!sent) return { text: "The first email is queued and goes out in the next sending window.", tone: "neutral" };
      if (!positive(row.followups_left)) return { text: of, tone: "neutral" };
      const next = nextFollowUp(row, now);
      const range = describeWait(row.next_wait_days ?? 0, row.next_wait_days_max);
      if (next && !next.due) {
        return { text: `${of} Next follow-up on ${formatShortDate(next.at, timeZone)}.`, note: `It waits ${range} after email ${sent}, and the day was picked when email ${sent} went out.`, tone: "neutral" };
      }
      if (next) return { text: `${of} The next follow-up is due and goes out in the next sending window.`, tone: "neutral" };
      return { text: `${of} Next follow-up in ${range}.`, tone: "neutral" };
    }
    default:
      return { text: of, tone: "neutral" };
  }
}

/** The short version for the follow up list and the prospect page: "next follow-up on Thu 8 Jan", "in 3 to 5 days", or null. */
export function nextFollowUpShort(row, now = Date.now(), timeZone) {
  const next = nextFollowUp(row, now);
  if (next) return next.due ? "next follow-up is due now" : `next follow-up on ${formatShortDate(next.at, timeZone)}`;
  if (row.enrollment_id && row.status === "active" && positive(row.followups_left) && !positive(row.last_step_position)) {
    return `first email queued, then a follow-up email ${describeWait(row.next_wait_days ?? 0, row.next_wait_days_max)} later`;
  }
  return null;
}

// ── Colours ───────────────────────────────────────────────────────────────────────────────────────────

const MAILBOX_HUES = [152, 232, 28, 300, 80, 190, 350, 262];

/** A colour for each mailbox, in the order given, so no two of the first eight look alike. Mailboxes it does not know (deleted ones) are grey. */
export function mailboxColors(mailboxes) {
  const colours = new Map();
  mailboxes.forEach((mailbox, index) => colours.set(mailbox.id, `oklch(0.66 0.13 ${MAILBOX_HUES[index % MAILBOX_HUES.length]})`));
  return colours;
}
export const NO_MAILBOX_COLOR = "oklch(0.7 0.01 160)";

// ── The screen's address ─────────────────────────────────────────────────────────────────────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (value) => UUID.test(String(value ?? ""));

/** What ?folder=…&mailbox=…&followup=…&q=…&from=…&to=…&page=…&c=…&mailboxes=… says. Anything that does not make sense is left out. */
export function readMailQuery(params) {
  const get = (key) => params.get(key) ?? "";
  const page = Number.parseInt(get("page"), 10);
  const mailboxes = get("mailboxes");
  return {
    folder: isFolder(get("folder")) ? get("folder") : DEFAULT_FOLDER,
    mailbox: isId(get("mailbox")) ? get("mailbox") : "",
    followup: isId(get("followup")) ? get("followup") : "",
    q: get("q").slice(0, 200),
    from: DAY.test(get("from")) ? get("from") : "",
    to: DAY.test(get("to")) ? get("to") : "",
    page: Number.isFinite(page) && page > 1 ? page - 1 : 0,
    open: isId(get("c")) ? get("c") : "",
    // "open" opens the mailbox settings; a mailbox's id opens them at that mailbox.
    mailboxes: mailboxes === "open" ? "open" : isId(mailboxes) ? mailboxes : "",
  };
}

/** The address for a query: only what differs from the defaults, so the plain screen is just /mail. `page` is 0-based here, 1-based in the address. */
export function writeMailQuery(query) {
  const params = new URLSearchParams();
  if (query.folder && query.folder !== DEFAULT_FOLDER) params.set("folder", query.folder);
  if (query.mailbox) params.set("mailbox", query.mailbox);
  if (query.followup) params.set("followup", query.followup);
  if (query.q) params.set("q", query.q);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.page > 0) params.set("page", String(query.page + 1));
  if (query.open) params.set("c", query.open);
  if (query.mailboxes) params.set("mailboxes", query.mailboxes);
  return params;
}

/** The two ends of a "from … to …" day range as the moments the database compares: the start of the first day, and the start of the day after the last. */
export function dateBounds({ from, to }) {
  const start = DAY.test(from ?? "") ? new Date(`${from}T00:00:00`) : null;
  const end = DAY.test(to ?? "") ? new Date(`${to}T00:00:00`) : null;
  if (end) end.setDate(end.getDate() + 1);
  return { from: start && !Number.isNaN(start.getTime()) ? start.toISOString() : null, to: end && !Number.isNaN(end.getTime()) ? end.toISOString() : null };
}

/** "1–50 of 312", like Gmail. */
export function pagerLabel(page, pageSize, total) {
  if (!total) return "0 of 0";
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return `${from.toLocaleString("en-GB")}–${to.toLocaleString("en-GB")} of ${total.toLocaleString("en-GB")}`;
}

export const lastPage = (pageSize, total) => Math.max(0, Math.ceil(total / pageSize) - 1);

// ── Messages of one conversation ─────────────────────────────────────────────────────────────────────

/**
 * Which messages belong to a row. The row's own (enrollment_id); and, for the prospect's latest enrolment, the messages that matched
 * no enrolment (the view puts them there); for a row with no enrolment, all of the prospect's unmatched messages.
 */
export function messageScope(row) {
  return {
    enrollmentId: row.enrollment_id ?? null,
    prospectId: row.prospect_id,
    withUnmatched: !row.enrollment_id || Boolean(row.latest_for_prospect),
  };
}

const KIND_LABEL = { sequence: (m) => (m.step_position > 1 ? `Follow-up ${m.step_position - 1}` : "First email"), reply: () => "Reply", auto_reply: () => "Automatic reply", bounce: () => "Bounce" };
export const messageLabel = (message) => (KIND_LABEL[message.kind] ?? (() => "Email"))(message);

/** Which messages start open in the thread: the newest, and any reply nobody has dealt with. The rest are folded to one line, like Gmail. */
export function openByDefault(messages) {
  const open = new Set();
  if (messages.length) open.add(messages[messages.length - 1].id);
  for (const message of messages) if (message.kind === "reply" && !message.handled_at) open.add(message.id);
  return open;
}

/** Re-exported for the follow up editor and the prospect page, which describe waits too. */
export { checkWait, describeWait };
