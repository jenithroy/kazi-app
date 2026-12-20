/**
 * Quote and sample requests, server side (migration 0088_outreach_requests.sql, OUTREACH.md "Quote and sample requests").
 *
 *   quote_send            POST /api/outreach { action: "quote_send", request_id, quotation_id, subject, body, pdf_base64 }
 *                         Emails the quotation PDF to the person who asked, in their thread, from the mailbox it came in on. `quotation_id` is the
 *                         quotation the PDF was made from; it must still be the one the request is linked to. One click, one email:
 *                         nothing here is automatic. The caller needs Edit on the Outreach tab (handleOutreachApi checked) AND Edit on Billing
 *                         (checked here with the caller's own session). The recipient is never read from the request: it is the address the
 *                         database copied from the prospect when the request was made.
 *   runRequestEmails      the Worker's every-minute pass, after the mail pass: the four emails a sample request sends by itself (the address
 *                         request, asking again, the polite no, "it's on its way"), each from a fixed template (requestEmails.js), after the
 *                         team's click, in the same thread from the same mailbox. They go from an active mailbox only (a paused one keeps them
 *                         queued), and asking again waits while the mailbox is at its daily limit.
 *
 * Every send is guarded in the database before Gmail is called (a flag and a time in one update), so a double click, a retry or two overlapping
 * runs never send twice; what happened is recorded (outreach_messages, kinds quote and sample) and tells the team (mobile_notifications).
 */
import { AuthError } from "../metaAuth.js";
import { GoogleError, gmail, messageHeaders } from "./google.js";
import { buildMessage, buildMessageWithAttachments, safeFilename } from "./mime.js";
import { requestEmailBody, requestEmailSubject } from "./requestEmails.js";
import { HttpError, check, countedFetch, errorMessage, requestsLeft, serviceClient } from "./util.js";
import { effectiveDailyLimit } from "./schedule.js";
import { MailboxAuthError, mailboxAccessToken, sendRaw } from "./worker.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_PDF_BYTES = 400 * 1024;
const PDF_TOO_LARGE = "The quotation PDF is too large to email (limit 400 KB).";
const BASE64_END = /^[A-Za-z0-9+/]*={0,2}$/;       // what the first and last few hundred characters of base64 look like (the padding is only ever at the very end)
const BASE64_LOOK = 256;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Whether Gmail definitely turned a send down. Only a 4xx answer says so (an address it will not take, a rate limit, a login it refuses). A 5xx, a
 * timeout or no answer at all does not: Gmail may have taken the email and failed to say so. On those nothing is released or tried again by itself;
 * a person looks in the mailbox's Sent folder first.
 */
const definitelyRefused = (error) => error instanceof GoogleError && error.status >= 400 && error.status < 500 && error.status !== 408;

// ─── who may ──────────────────────────────────────────────────────────────────────────────

/** Whether the caller may edit Billing, asked of the database with the caller's own session (the same app_can_edit the Billing page's rules use). */
async function callerCanEditBilling(env, token) {
  let res;
  try {
    res = await countedFetch(`${env.SUPABASE_URL}/rest/v1/rpc/app_can_edit`, {
      method: "POST",
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ section: "billing" }),
    });
  } catch {
    throw new AuthError(503, "Could not verify your permissions. Try again.");
  }
  if (res.status === 401) throw new AuthError(401, "Your session has expired. Sign in again.");
  if (!res.ok) throw new AuthError(503, "Could not verify your permissions. Try again.");
  return (await res.json()) === true;
}

// ─── the PDF ──────────────────────────────────────────────────────────────────────────────

/**
 * The PDF as it came: base64 text. Checked without being decoded, and without reading all of it (it is hundreds of kilobytes of text and the Worker's
 * CPU time is short): how long it is, that the length fits base64, and that both ends look like base64 and the start is a PDF's. The middle goes on to
 * Gmail as it came. Returns its size in bytes.
 */
function checkPdf(base64) {
  if (typeof base64 !== "string" || base64.length < 16) throw new HttpError(400, "The quotation's PDF didn't come with the request. Make it again and try once more.");
  // anything over the limit is refused before a single byte of it is looked at
  if (base64.length > Math.ceil((MAX_PDF_BYTES * 4) / 3) + 4) throw new HttpError(413, PDF_TOO_LARGE);
  if (base64.length % 4 !== 0 || !BASE64_END.test(base64.slice(0, BASE64_LOOK)) || !BASE64_END.test(base64.slice(-BASE64_LOOK))) {
    throw new HttpError(400, "The quotation's PDF didn't arrive intact. Make it again and try once more.");
  }
  const bytes = (base64.length / 4) * 3 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
  if (bytes > MAX_PDF_BYTES) throw new HttpError(413, PDF_TOO_LARGE);
  if (!atob(base64.slice(0, 8)).startsWith("%PDF-")) throw new HttpError(400, "That isn't a PDF. Make the quotation's PDF again and try once more.");
  return bytes;
}

// ─── quote_send ───────────────────────────────────────────────────────────────────────────

const text = (value) => String(value ?? "").replace(/\r\n?/g, "\n");

async function quoteSend(env, who, body) {
  const requestId = String(body.request_id ?? "");
  if (!UUID.test(requestId)) throw new HttpError(400, "Which request? The request's id is missing.");
  const subject = text(body.subject).replace(/\s+/g, " ").trim();
  if (!subject || subject.length > 200) throw new HttpError(400, "The email needs a subject of up to 200 characters.");
  const message = text(body.body).trim();
  if (!message || message.length > 8000) throw new HttpError(400, "The email needs some text, up to 8000 characters.");
  // Which quotation the PDF was made from. A page opened before this was asked for does not say, and without it there is no telling whether the PDF is
  // of the quotation the request points at now.
  const quotationId = String(body.quotation_id ?? "");
  if (!UUID.test(quotationId)) throw new HttpError(400, "This page is out of date: it didn't say which quotation the PDF is of, so nothing was sent. Refresh the page and try again.");

  if (!who.token) throw new AuthError(401, "Sign in to send a quote.");
  if (!(await callerCanEditBilling(env, who.token))) {
    throw new HttpError(403, "Your role can't send quotes. Ask an admin for Edit on Billing.");
  }
  checkPdf(body.pdf_base64);

  const db = serviceClient(env);
  const { data: context } = check(await db.rpc("outreach_request_send_context", { p_request: requestId, p_kind: "quote" }));
  if (!context?.ok) throw new HttpError(context?.status ?? 409, context?.message ?? "This request can't be sent.");
  const mailbox = context.mailbox;
  // The PDF is of the quotation the person was looking at. If the request points at another one now (a colleague linked it, or it was linked from
  // another tab), sending it would put the wrong quotation in front of the client.
  if (String(context.quotation?.id ?? "").toLowerCase() !== quotationId.toLowerCase()) {
    throw new HttpError(409, `The quotation linked to this request has changed since you opened this email${context.quotation?.number ? ` (it is now ${context.quotation.number})` : ""}, so the PDF is not the one that was meant. Nothing was sent. Close the email, check the quotation and send it again.`);
  }

  let token;
  try {
    token = await mailboxAccessToken(env, db, { id: mailbox.id });
  } catch (error) {
    if (error instanceof MailboxAuthError) throw new HttpError(409, `${mailbox.email} needs reconnecting before it can send. Open Outreach › Mailboxes and connect it again.`);
    throw error;
  }

  // Threaded the way a person's reply would be: In-Reply-To the prospect's own message when Gmail can tell us its Message-ID, else our last one
  const ours = context.rfc_message_ids ?? [];
  let theirs = null;
  if (context.reply_gmail_message_id) {
    try {
      const meta = await gmail(env, token, `/messages/${context.reply_gmail_message_id}?format=metadata&metadataHeaders=Message-ID`);
      theirs = messageHeaders(meta)["message-id"] ?? null;
    } catch {
      /* the reply's id is a nicety: the Gmail thread id still keeps it in the conversation */
    }
  }
  const references = theirs ? [...ours, theirs] : ours;
  const raw = buildMessageWithAttachments({
    from: { name: mailbox.from_name, email: mailbox.email },
    to: { name: context.request.contact_name ?? "", email: context.request.contact_email },
    subject,
    body: message,
    inReplyTo: references.at(-1) ?? null,
    references,
    attachments: [{ filename: safeFilename(`${context.quotation.number || "Quotation"}.pdf`, "Quotation.pdf"), contentType: "application/pdf", base64: body.pdf_base64 }],
  });

  // From here on it is real. One guarded update says "mine" before anything leaves; a second press (or a retry) finds it taken.
  const { data: taken } = check(await db.rpc("outreach_request_begin_send", { p_request: requestId, p_kind: "quote", p_person: who.personId }));
  if (!taken?.ok) throw new HttpError(taken?.status ?? 409, taken?.message ?? "This request can't be sent.");

  let sent;
  try {
    sent = await sendRaw(env, token, raw, context.request.gmail_thread_id || null);
  } catch (error) {
    if (definitelyRefused(error)) {
      // Gmail answered with a refusal, and did not send it: the request goes back to being prepared
      const reason = `Gmail didn't accept the email (${error.message}).`;
      await db.rpc("outreach_request_release_send", { p_request: requestId, p_error: reason });
      if (error.status === 401 || error.status === 403) {
        throw new HttpError(502, `Gmail refused to send from ${mailbox.email} (${error.message}). Nothing was sent. Reconnect the mailbox in Outreach › Mailboxes.`);
      }
      throw new HttpError(502, `${reason} Nothing was sent. Try again in a minute.`);
    }
    // No clear answer: nothing came back, or Gmail failed on its own side (5xx). The email may have gone out, so the request stays marked as being
    // sent and nobody can send it twice by mistake; a person looks in the Sent folder first.
    console.error("Outreach quote_send: no clear answer from Gmail:", errorMessage(error));
    const answer = error instanceof GoogleError ? `Gmail answered with an error of its own (${error.message}), which doesn't say whether it kept the email` : "The answer from Gmail never came";
    throw new HttpError(502, `${answer}, so the email may or may not have been sent. Look in ${mailbox.email}'s Sent folder before you send it again. This request stays locked, so it can't be sent twice; after two minutes it can be released.`);
  }

  const record = {
    request_id: requestId,
    person_id: who.personId,
    from_email: mailbox.email,
    to_email: context.request.contact_email,
    subject,
    body: message,
    gmail_message_id: sent.id,
    gmail_thread_id: sent.threadId,
  };
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await db.rpc("outreach_request_finish_send", { p: record });
    if (!error) return { ok: true, to: record.to_email, quotation: context.quotation.number ?? null, message_id: data?.message_id ?? null };
    lastError = error;
    await sleep(400 * (attempt + 1));
  }
  console.error("Outreach quote_send: sent but not recorded:", errorMessage(lastError));
  return {
    ok: true,
    recorded: false,
    to: record.to_email,
    warning: `The email was sent, but it couldn't be written down here (${errorMessage(lastError)}). Look in ${mailbox.email}'s Sent folder. The request stays locked so it can't be sent twice.`,
  };
}

// No prototype: the action name comes from the request, and with a plain object "constructor" would find Object and hand back `env`.
export const REQUEST_ACTIONS = Object.assign(Object.create(null), {
  quote_send: quoteSend,
});

// ─── the emails a sample request sends by itself ──────────────────────────────────────────

/** A run needs at least this many outgoing requests left to look at all (the look, then each email takes about six). It was 25, which a run with two mailboxes never had left. */
export const REQUEST_EMAILS_NEED = 15;
const EMAILS_PER_RUN = 3;             // sent, or tried, at most in one run
const EMAILS_LOOKED_AT = 9;           // asked for, so that emails that have to wait (a paused mailbox, one at its daily limit) don't use up the places of the ones that can go
const PER_EMAIL = 12;
const WAITS = "waits";

/** Whether the mailbox has already sent as many emails in the last 24 hours as it may today: the same count and the same allowance the follow-up sender goes by. */
async function atDailyLimit(db, mailboxId) {
  const { data: box } = check(await db.from("outreach_mailboxes").select("daily_limit, warmup_enabled, warmup_start, warmup_increment, warmup_started_at").eq("id", mailboxId).maybeSingle());
  if (!box) return false;
  const now = Date.now();
  const { count, error } = await db
    .from("outreach_messages")
    .select("id", { count: "exact", head: true })
    .eq("mailbox_id", mailboxId)
    .eq("direction", "outbound")
    .gte("occurred_at", new Date(now - 86_400_000).toISOString());
  if (error) throw new Error(errorMessage(error));
  return (count ?? 0) >= effectiveDailyLimit(box, now);
}

/** Sends one email, or leaves it where it is (returns WAITS) when the mailbox is not one to send from right now. */
async function sendRequestEmail(env, db, item, result) {
  const fail = async (outcome, reason) => {
    result.failed++;
    check(await db.rpc("outreach_request_email_failed", { p_request: item.request_id, p_email: item.email, p_outcome: outcome, p_reason: reason }));
  };
  const mailbox = item.mailbox;
  // A mailbox that is not there, or that needs reconnecting, will not mend by waiting: a person is told, in plain words.
  if (!mailbox || !["active", "paused"].includes(mailbox.status)) {
    return fail("unusable", mailbox ? `${mailbox.email} needs reconnecting before it can send. Open Outreach › Mailboxes and connect it again.` : "There is no mailbox to send it from.");
  }
  // These emails go from a mailbox that is active, like every other email the Worker sends. One that is paused keeps them queued (nothing fails: they go
  // when it is switched on again), and asking again, which nobody pressed a button for this time, also waits while the mailbox is at its daily limit.
  if (mailbox.status !== "active") return WAITS;
  if (item.email === "address_reask" && (await atDailyLimit(db, mailbox.id))) return WAITS;
  const { data: claimed } = check(await db.rpc("outreach_request_claim_email", { p_request: item.request_id, p_email: item.email }));
  if (!claimed) return undefined; // taken by another run, or no longer wanted

  let token;
  try {
    token = await mailboxAccessToken(env, db, { id: mailbox.id });
  } catch (error) {
    return fail(error instanceof MailboxAuthError ? "unusable" : "refused", errorMessage(error));
  }

  const subject = requestEmailSubject(item.thread?.subject);
  const body = requestEmailBody(item.email, { contactName: item.contact_name, senderName: mailbox.from_name, signature: mailbox.signature, trackingNote: item.tracking_note });
  const references = item.thread?.rfc_message_ids ?? [];
  let raw;
  try {
    raw = buildMessage({
      from: { name: mailbox.from_name, email: mailbox.email },
      to: { name: item.contact_name ?? "", email: item.to_email },
      subject,
      body,
      inReplyTo: references.at(-1) ?? null,
      references,
    });
  } catch (error) {
    // an address the mail format cannot carry safely (AddressError): this email can never be sent, so a person is told instead of it being retried
    return fail("unusable", errorMessage(error));
  }
  let sent;
  try {
    sent = await sendRaw(env, token, raw, item.thread?.gmail_thread_id || null);
  } catch (error) {
    // Only a clear refusal (a 4xx) means it was not sent, and only then is it tried again. Anything else (a 5xx, no answer) may have gone: the claim stays,
    // so it is not sent a second time, and after half an hour the request says to look in the Sent folder.
    if (!definitelyRefused(error)) {
      console.error("Outreach request email: no clear answer from Gmail:", errorMessage(error));
      const answer = error instanceof GoogleError ? `Gmail answered with an error of its own (${error.message})` : "The answer from Gmail never came";
      return fail("unknown", `${answer}, so the email to ${item.to_email} may or may not have gone out. Check ${mailbox.email}'s Sent folder before sending it again.`);
    }
    if ((error.status === 401 || error.status === 403) && !/rateLimit|quota|dailyLimit/i.test(`${error.reason} ${error.message}`)) {
      return fail("unusable", `Gmail refused to send from ${mailbox.email} (${error.message}). Reconnect it in Outreach › Mailboxes.`);
    }
    return fail("refused", `Gmail didn't accept it (${error.message})`);
  }
  const record = { request_id: item.request_id, email: item.email, from_email: mailbox.email, to_email: item.to_email, subject, body, gmail_message_id: sent.id, gmail_thread_id: sent.threadId };
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { error } = await db.rpc("outreach_request_email_sent", { p: record });
    if (!error) {
      result.sent++;
      return undefined;
    }
    lastError = error;
    await sleep(400 * (attempt + 1));
  }
  // Sent, and not written down. The claim stays, so it can't go twice; the database flags it for a person after half an hour.
  throw new Error(`Sent ${sent.id} for request ${item.request_id} but couldn't record it: ${errorMessage(lastError)}`);
}

/**
 * One look at the requests that need an email, then the emails that are due, at most three. Safe to call every minute: it sends nothing unless a
 * person's click queued it, and never twice. An email that has to wait (its mailbox is paused, or at its daily limit) stays queued and the run moves on
 * to the next. `result.skipped` says why nothing was looked at.
 */
export async function runRequestEmails(env, db = serviceClient(env)) {
  const result = { sent: 0, failed: 0, waiting: 0, errors: [] };
  if (requestsLeft() < REQUEST_EMAILS_NEED) return { ...result, skipped: "Not enough outgoing requests left in this run; next minute." };
  let due;
  try {
    due = check(await db.rpc("outreach_requests_tick", { p_limit: EMAILS_LOOKED_AT })).data?.emails ?? [];
  } catch (error) {
    return { ...result, errors: [errorMessage(error)] };
  }
  let tried = 0;
  for (const item of due) {
    if (tried >= EMAILS_PER_RUN || requestsLeft() < PER_EMAIL) {
      result.waiting++;
      continue;
    }
    try {
      if ((await sendRequestEmail(env, db, item, result)) === WAITS) result.waiting++;
      else tried++;
    } catch (error) {
      tried++;
      result.errors.push(errorMessage(error));
      console.error("Outreach request email:", errorMessage(error));
    }
  }
  return result;
}
