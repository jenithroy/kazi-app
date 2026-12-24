// One pass of the outreach worker over every connected mailbox. Runs every minute from the
// Worker's cron trigger (worker/index.js scheduled(), OUTREACH_CRON) and on demand from the
// Outreach page ("Run now", POST /api/outreach with action run_worker).
//
// For each mailbox:
//   1. Read the mail that arrived since the last pass (Gmail history) and record replies,
//      out-of-office replies and bounces against the prospects they belong to. A reply or
//      bounce ends that prospect's sequence before anything else goes out.
//   2. If the mailbox is active, under its 24-hour limit and past its pause after the last
//      send, send the next email that's due inside its sequence's sending hours. One per
//      pass, so emails go out a few minutes apart like someone working through a list.
import { classifyInbound, decodeSnippet, failedRecipient, FREE_MAIL_DOMAINS, isOptOut, MAX_ADDRESS_CHARS, MAX_SUBJECT_CHARS, parseAddress, senderAuthenticated, } from "./classify.js";
import { composeEmail } from "./template.js";
import { analyseReply } from "./analyse.js";
import { fillReplyBodies } from "./replyBodies.js";
import { sanitise, storable } from "./replyText.js";
import { effectiveDailyLimit, isWithinWindow, randomGapSeconds } from "./schedule.js";
import { AddressError, buildMessage, toBase64Url } from "./mime.js";
import { decryptSecret, encryptSecret, unsubscribeToken } from "./crypto.js";
import { domainAcceptsMail, gmail, GoogleError, headerValues, messageHeaders, refreshAccessToken } from "./google.js";
import { check, errorMessage, requestsLeft, startBudget } from "./util.js";
const LEASE_SECONDS = 150;
const MAX_INBOUND_PER_PASS = 150;
const DUE_BATCH = 25;
const DOMAIN_CHECK_DAYS = 30;
const SLOW_DOWN_MINUTES = 15;
const RESERVE_MINUTES = 30;
// What the free plan's 50 outgoing requests a run have to cover when there are several mailboxes. Reading one mailbox costs its Google access (1, or 3
// with a fresh token), the history (1), the cursor (1) and perhaps a notice (1); a message in it costs two more (fetching it, recording it).
const REQUESTS_PER_MAILBOX = 10;
const REQUESTS_PER_INBOUND = 2;
// Kept back while a mailbox is read: its cursor, its notice and closing the run (a run that can't be closed holds up the next two).
const REQUESTS_TO_CLOSE = 4;
// Prospects in these states never get another cold email.
const FINISHED_PROSPECT = new Map([
    ["replied", "replied"],
    ["interested", "interested"],
    ["meeting", "meeting booked"],
    ["customer", "customer"],
    ["not_interested", "not interested"],
    ["bounced", "bounced"],
    ["unsubscribed", "unsubscribed"],
]);
const INBOUND_HEADERS = ["From", "To", "Subject", "Auto-Submitted", "X-Autoreply", "X-Autorespond", "Precedence", "X-Failed-Recipients", "Content-Type", "Authentication-Results"]
    .map((name) => `metadataHeaders=${name}`)
    .join("&");
// A message that cannot be recorded is skipped (see recordInboundSafely) up to this many times in one pass; more than that is the pass's own trouble, not a message's.
const MAX_SKIPPED_PER_PASS = 5;
// A header is a stranger's text: the ones read here are cut to this many characters (a subject, an address: fewer) before anything looks at them.
const MAX_HEADER_CHARS = 1000;
export class MailboxAuthError extends Error {
}
const nowIso = () => new Date().toISOString();
/**
 * The mailboxes, starting with a different one each minute. A run has a limited number of outgoing requests, and reading every mailbox can use
 * up what a send needs: always starting with the same one would leave the last ones never sending.
 */
export const startingAt = (list, turn) => (list.length ? [...list.slice(turn % list.length), ...list.slice(0, turn % list.length)] : []);
export async function runWorker(env, db) {
    const { data: claimed } = check(await db.rpc("outreach_claim_worker", { p_seconds: LEASE_SECONDS }));
    if (!claimed)
        return { skipped: "Another run is still in progress." };
    startBudget(env);
    const summary = { mailboxes: 0, sent: 0, replies: 0, autoReplies: 0, bounces: 0, optOuts: 0, errors: [] };
    let fatal = null;
    try {
        const { data: mailboxes } = check(await db.from("outreach_mailboxes").select("*").in("status", ["active", "paused"]).order("created_at"));
        for (const mailbox of startingAt(mailboxes ?? [], Math.floor(Date.now() / 60_000))) {
            // A busy minute can use up the run's requests before every mailbox has been read. The ones left over go first in the next minutes.
            if (summary.mailboxes && requestsLeft() < REQUESTS_PER_MAILBOX)
                break;
            summary.mailboxes++;
            let notice = null;
            try {
                notice = await processMailbox(env, db, mailbox, summary);
            }
            catch (error) {
                notice = errorMessage(error);
                summary.errors.push(`${mailbox.email}: ${notice}`);
                if (error instanceof MailboxAuthError) {
                    await db.from("outreach_mailboxes").update({ status: "error", last_error: notice }).eq("id", mailbox.id);
                    continue;
                }
            }
            if ((mailbox.last_error ?? null) !== notice) {
                await db.from("outreach_mailboxes").update({ last_error: notice }).eq("id", mailbox.id);
            }
        }
    }
    catch (error) {
        fatal = errorMessage(error);
    }
    finally {
        await db.rpc("outreach_finish_worker", { p_summary: summary, p_error: fatal });
    }
    return summary;
}
/** Returns a notice to show on the mailbox (e.g. Gmail's limit was reached), or null. */
async function processMailbox(env, db, mailbox, summary) {
    const token = await mailboxAccessToken(env, db, mailbox);
    const repliesBefore = summary.replies;
    await syncMailbox(env, db, mailbox, token, summary);
    // The text of the replies just saved (and of any an earlier run had no room for), for the people who look at requests. Never stops the rest.
    await fillReplyBodies(env, db, mailbox, token, summary, summary.replies > repliesBefore);
    return mailbox.status === "active" ? await sendNext(env, db, mailbox, token, summary) : null;
}
// ---------------------------------------------------------------------------------------
// Google access
// ---------------------------------------------------------------------------------------
export async function mailboxAccessToken(env, db, mailbox) {
    const { data: credential } = check(await db.from("outreach_mailbox_credentials").select("*").eq("mailbox_id", mailbox.id).maybeSingle());
    if (!credential)
        throw new MailboxAuthError("No Google access is stored for this mailbox. Reconnect it.");
    if (credential.access_token &&
        credential.access_token_expires_at &&
        Date.parse(credential.access_token_expires_at) - Date.now() > 120_000) {
        return decryptSecret(env, credential.access_token);
    }
    let fresh;
    try {
        fresh = await refreshAccessToken(env, await decryptSecret(env, credential.refresh_token));
    }
    catch (error) {
        if (error instanceof GoogleError && error.reason === "invalid_grant") {
            throw new MailboxAuthError("Google no longer accepts this mailbox's access (its password changed, or access was removed in the Google account). Reconnect it.");
        }
        throw error;
    }
    check(await db
        .from("outreach_mailbox_credentials")
        .update({
        access_token: await encryptSecret(env, fresh.access_token),
        access_token_expires_at: new Date(Date.now() + fresh.expires_in * 1000).toISOString(),
        updated_at: nowIso(),
    })
        .eq("mailbox_id", mailbox.id));
    return fresh.access_token;
}
// ---------------------------------------------------------------------------------------
// Reading replies and bounces
// ---------------------------------------------------------------------------------------
async function syncMailbox(env, db, mailbox, token, summary) {
    if (!mailbox.gmail_history_id) {
        const profile = await gmail(env, token, "/profile");
        check(await db
            .from("outreach_mailboxes")
            .update({ gmail_history_id: String(profile.historyId), last_synced_at: nowIso() })
            .eq("id", mailbox.id));
        return;
    }
    const inbound = [];
    let cursor = mailbox.gmail_history_id;
    let pageToken;
    let full = false;
    while (!full) {
        const params = new URLSearchParams({ startHistoryId: mailbox.gmail_history_id, historyTypes: "messageAdded", maxResults: "100" });
        if (pageToken)
            params.set("pageToken", pageToken);
        let page;
        try {
            page = await gmail(env, token, `/history?${params}`);
        }
        catch (error) {
            // History only goes back about a week; after a long gap, fall back to the threads.
            if (error instanceof GoogleError && error.status === 404)
                return resyncFromThreads(env, db, mailbox, token, summary);
            throw error;
        }
        for (const record of page.history ?? []) {
            const ids = (record.messagesAdded ?? [])
                .map((added) => added.message)
                .filter((message) => !message.labelIds?.includes("SENT") && !message.labelIds?.includes("DRAFT"))
                .map((message) => message.id);
            // A share each (10 on the free plan), so one mailbox's backlog doesn't take the minute from the others, and never more than the run has room for.
            const share = Math.max(10, Math.min(MAX_INBOUND_PER_PASS, requestsLeft() - 40));
            const room = Math.floor((requestsLeft() - REQUESTS_TO_CLOSE) / REQUESTS_PER_INBOUND);
            if (inbound.length && inbound.length + ids.length > Math.min(share, room)) {
                full = true; // the rest waits for the next pass, which starts after `cursor`
                break;
            }
            inbound.push(...ids);
            cursor = String(record.id);
        }
        if (full)
            break;
        if (!page.nextPageToken) {
            cursor = String(page.historyId ?? cursor);
            break;
        }
        pageToken = page.nextPageToken;
    }
    const guard = { skipped: 0 };
    const messages = await fetchMessages(env, token, inbound, guard);
    for (const message of messages)
        await recordInboundSafely(db, mailbox, message, summary, guard);
    check(await db.from("outreach_mailboxes").update({ gmail_history_id: cursor, last_synced_at: nowIso() }).eq("id", mailbox.id));
}
/**
 * Whether trouble with one message is the message's own (so the pass can leave it behind and go on) rather than the pass's (no more outgoing requests,
 * Gmail or the database not answering, a mailbox that needs reconnecting, a function missing from the database: nothing is skipped for any of those,
 * because the same thing would be skipped for every message after it, and the pass tries again from the same place next minute).
 */
function failedForGood(error) {
    if (error instanceof MailboxAuthError)
        return false;
    if (error instanceof GoogleError)
        return error.status >= 400 && error.status < 500 && ![401, 403, 408, 429].includes(error.status);
    const code = String(error?.code ?? "");
    if (code)
        return /^2[23]/.test(code); // Postgres: a data exception or an integrity violation, the database refused this message's data
    return !/too many subrequests|fetch failed|network|time ?out|timed out|unavailable|temporar/i.test(errorMessage(error));
}
/**
 * Writes a message that cannot be dealt with into the run's summary, and says so (true) when the pass should leave it behind. At most
 * MAX_SKIPPED_PER_PASS messages in one pass: more than that, and something is wrong with the pass, not with the mail.
 */
function skipMessage(error, mailbox, id, summary, guard) {
    if (!failedForGood(error) || ++guard.skipped > MAX_SKIPPED_PER_PASS)
        return false;
    const reason = errorMessage(error);
    console.error("Outreach: skipped a message that couldn't be dealt with:", id, reason);
    summary.skipped = (summary.skipped ?? 0) + 1;
    if (summary.errors.length < 10)
        summary.errors.push(`${mailbox.email}: skipped a message (${id ?? "?"}) it couldn't read: ${reason}`);
    return true;
}
/**
 * recordInbound, but a message that cannot be recorded does not hold up the mailbox: it is written down in the run's summary and the pass goes on
 * to the next message, and the history cursor moves past it. (One mail the database refused would otherwise be fetched and refused again every
 * minute for ever, and no reply and no send behind it would ever get through.)
 */
async function recordInboundSafely(db, mailbox, message, summary, guard) {
    try {
        await recordInbound(db, mailbox, message, summary);
    }
    catch (error) {
        if (!skipMessage(error, mailbox, message?.id, summary, guard))
            throw error;
    }
}
async function fetchMessages(env, token, ids, guard) {
    const unique = [...new Set(ids)];
    const results = [];
    for (let i = 0; i < unique.length; i += 10) {
        const batch = await Promise.all(unique.slice(i, i + 10).map((id) => gmail(env, token, `/messages/${id}?format=metadata&${INBOUND_HEADERS}`).catch((error) => {
            if (error instanceof GoogleError && error.status === 404)
                return null; // deleted since
            if (error instanceof GoogleError && failedForGood(error) && ++guard.skipped <= MAX_SKIPPED_PER_PASS) {
                console.error("Outreach: skipped a message Gmail refused to give:", id, error.message);
                return null;
            }
            throw error;
        })));
        results.push(...batch.filter(Boolean));
    }
    return results;
}
async function resyncFromThreads(env, db, mailbox, token, summary) {
    const profile = await gmail(env, token, "/profile");
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const { data: threads } = check(await db
        .from("outreach_enrollments")
        .select("gmail_thread_id")
        .eq("mailbox_id", mailbox.id)
        .not("gmail_thread_id", "is", null)
        .gte("last_sent_at", since)
        .limit(200));
    const guard = { skipped: 0 };
    for (const { gmail_thread_id } of threads ?? []) {
        // Out of room: leave the cursor where it is, so the next run goes through the threads again (messages already recorded are skipped).
        if (requestsLeft() < 40)
            return;
        let thread;
        try {
            thread = await gmail(env, token, `/threads/${gmail_thread_id}?format=metadata&${INBOUND_HEADERS}`);
        }
        catch (error) {
            if (error instanceof GoogleError && error.status === 404)
                continue;
            throw error;
        }
        for (const message of (thread.messages ?? [])) {
            if (message.labelIds?.includes("SENT") || message.labelIds?.includes("DRAFT"))
                continue;
            await recordInboundSafely(db, mailbox, message, summary, guard);
        }
    }
    check(await db
        .from("outreach_mailboxes")
        .update({ gmail_history_id: String(profile.historyId), last_synced_at: nowIso() })
        .eq("id", mailbox.id));
}
/** The headers this pass reads, each cut to a length no real mail reaches, BEFORE anything looks at them (the address and subject limits are classify.js's). */
function boundedHeaders(headers) {
    const bounded = {};
    for (const [name, value] of Object.entries(headers))
        bounded[name] = String(value ?? "").slice(0, MAX_HEADER_CHARS);
    for (const name of ["from", "to"])
        if (name in bounded)
            bounded[name] = bounded[name].slice(0, MAX_ADDRESS_CHARS);
    if ("subject" in bounded)
        bounded.subject = bounded.subject.slice(0, MAX_SUBJECT_CHARS);
    return bounded;
}
/** A date the database will take, from Gmail's internalDate (milliseconds since 1970 as text), or null. */
function occurredAt(internalDate) {
    const date = new Date(Number(internalDate));
    return internalDate && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}
async function recordInbound(db, mailbox, message, summary) {
    const headers = boundedHeaders(messageHeaders(message));
    const from = parseAddress(headers.from);
    if (!from.email || from.email === mailbox.email)
        return;
    const subject = storable(headers.subject ?? "");
    const kind = classifyInbound({ from: headers.from, subject, headers });
    if (kind === "delay")
        return;
    const snippet = storable(decodeSnippet(message.snippet));
    // Whether Gmail vouched for the sender (the first Authentication-Results header, the one Gmail itself added). Anyone can type any From address,
    // so a reply that nobody vouched for is saved and shown like any other, but carries no reading of what it asks for: it cannot raise a
    // request or say where a sample is posted. (And outreach_record_inbound lets it opt out only the address it came from.)
    const authenticated = kind !== "reply" || senderAuthenticated(headerValues(message, "authentication-results")[0]);
    // A "Re:" subject is our own subject coming back, so only a fresh one can carry an opt-out
    // (e.g. "unsubscribe", which the List-Unsubscribe mailto link sends).
    const ownSubject = /^\s*(re|aw|sv|antw|odp)\s*:/i.test(subject) ? "" : subject;
    const optOut = kind === "reply" && isOptOut(`${ownSubject}\n${snippet}`);
    // What the rules make of a reply (worker/lib/outreach/analyse.js): kept on the message; the AI pass may replace it later.
    const reading = kind === "reply" && authenticated ? analyseReply(sanitise(snippet), { optOut }) : null;
    const { data: outcome } = check(await db.rpc("outreach_record_inbound", {
        p: {
            mailbox_id: mailbox.id,
            kind,
            gmail_message_id: message.id,
            gmail_thread_id: message.threadId,
            from_email: from.email,
            to_email: parseAddress(headers.to).email || null,
            subject,
            snippet,
            occurred_at: occurredAt(message.internalDate),
            failed_recipient: kind === "bounce" ? failedRecipient({ headers, snippet, exclude: [mailbox.email] }) : null,
            unsubscribe: optOut,
            authenticated,
            intent: reading?.intent ?? null,
            wants: reading?.wants ?? null,
            analysis: reading?.analysis ?? null,
            // outreach_record_inbound compares this list with the prospect's domain. (The website version sent it under a name the
            // database never read, so a reply from one Gmail prospect stopped every other Gmail prospect's sequence.)
            free_mail_domains: FREE_MAIL_DOMAINS,
        },
    }));
    if (!authenticated && (outcome === "reply" || outcome === "unsubscribe"))
        summary.unverified = (summary.unverified ?? 0) + 1;
    if (outcome === "reply")
        summary.replies++;
    if (outcome === "unsubscribe") {
        summary.replies++;
        summary.optOuts++;
    }
    if (outcome === "auto_reply")
        summary.autoReplies++;
    if (outcome === "bounce")
        summary.bounces++;
}
// ---------------------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------------------
async function sendNext(env, db, mailbox, token, summary) {
    const now = new Date();
    if (Date.parse(mailbox.next_send_at) > now.getTime())
        return mailbox.last_error;
    // No room to send safely in this run. That is ordinary with several mailboxes, and this one goes first in a minute or so: nothing to tell anyone.
    if (requestsLeft() < 30)
        return mailbox.last_error;
    const { count, error } = await db
        .from("outreach_messages")
        .select("id", { count: "exact", head: true })
        .eq("mailbox_id", mailbox.id)
        .eq("direction", "outbound")
        .gte("occurred_at", new Date(now.getTime() - 86_400_000).toISOString());
    if (error)
        throw new Error(errorMessage(error));
    if ((count ?? 0) >= effectiveDailyLimit(mailbox, now.getTime()))
        return null;
    const { data: due } = check(await db.rpc("outreach_due_enrollments", { p_mailbox_id: mailbox.id, p_limit: DUE_BATCH }));
    for (const item of (due ?? [])) {
        if (!isWithinWindow(now, item))
            continue;
        const outcome = await sendStep(env, db, mailbox, token, item);
        if (outcome.status === "sent") {
            summary.sent++;
            return null;
        }
        if (outcome.status === "stop")
            return outcome.notice;
    }
    return null;
}
async function sendStep(env, db, mailbox, token, item) {
    const prospect = item.prospect;
    const setEnrollment = async (status, detail, extra = {}) => {
        check(await db.from("outreach_enrollments").update({ status, status_detail: detail, ...extra }).eq("id", item.enrollment_id));
    };
    if (!item.step_position) {
        await setEnrollment("completed", "Sent every email — no reply");
        return { status: "skipped" };
    }
    const finished = FINISHED_PROSPECT.get(prospect.status);
    if (finished) {
        await setEnrollment("stopped", `The prospect is marked “${finished}”`);
        return { status: "skipped" };
    }
    const { data: suppressed } = check(await db.rpc("outreach_is_suppressed", { p_email: prospect.email }));
    if (suppressed) {
        await setEnrollment("stopped", "On the do-not-contact list");
        return { status: "skipped" };
    }
    if (item.last_step_position === 0) {
        const domain = prospect.email.split("@")[1];
        if ((await checkDomain(env, db, domain)) === false) {
            await setEnrollment("bounced", `${domain} can't receive email (it has no mail server)`);
            await db.from("outreach_prospects").update({ status: "bounced" }).eq("id", prospect.id).neq("status", "customer");
            return { status: "skipped" };
        }
    }
    const links = item.unsubscribe_link ? await unsubscribeLinks(env, prospect.id) : null;
    const email = composeEmail({
        subjectTemplate: item.step_subject,
        bodyTemplate: item.step_body,
        threadSubject: item.thread_subject,
        inThread: Boolean(item.gmail_thread_id) && item.thread_mailbox_id === mailbox.id,
        prospect,
        sender: { name: mailbox.from_name, email: mailbox.email },
        signature: mailbox.signature,
        unsubscribeUrl: links?.page ?? null,
        seed: `${item.enrollment_id}:${item.step_position}`,
    });
    if (email.missing.length) {
        const list = email.missing.map((key) => `{{${key}}}`).join(", ");
        await setEnrollment("error", `Nothing to fill in for ${list}. Add it to the prospect, or give it a fallback like {{${email.missing[0]}|there}}, then retry.`);
        return { status: "skipped" };
    }
    if (!email.subject) {
        await setEnrollment("error", "This email has no subject. Add one in the follow up, then retry.");
        return { status: "skipped" };
    }
    const references = email.isReply ? (item.rfc_message_ids ?? []) : [];
    let raw;
    try {
        raw = buildMessage({
            from: { name: mailbox.from_name, email: mailbox.email },
            to: { name: [prospect.first_name, prospect.last_name].filter(Boolean).join(" "), email: prospect.email },
            subject: email.subject,
            body: email.body,
            inReplyTo: references.at(-1) ?? null,
            references,
            headers: links
                ? {
                    "List-Unsubscribe": `<${links.oneClick}>, <mailto:${mailbox.email}?subject=unsubscribe>`,
                    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
                }
                : {},
        });
    }
    catch (error) {
        // An address that cannot safely go in a header (the prospects table lets "x>,<evil@example.com" in): this one email fails, with the reason on it, and
        // the next one due goes out as usual. (A send that threw here would be the first one due again next minute, and the mailbox would never send anything else.)
        if (!(error instanceof AddressError))
            throw error;
        await setEnrollment("error", `${error.message} Correct the prospect's email address, then retry.`);
        return { status: "skipped" };
    }
    // Hold the enrolment while sending, so a crash between sending and recording can't make
    // the next pass send the same email straight away.
    check(await db
        .from("outreach_enrollments")
        .update({ next_send_at: new Date(Date.now() + RESERVE_MINUTES * 60_000).toISOString() })
        .eq("id", item.enrollment_id));
    let sent;
    try {
        sent = await sendRaw(env, token, raw, email.isReply ? item.gmail_thread_id : null);
    }
    catch (error) {
        if (!(error instanceof GoogleError))
            throw error;
        if (/dailyLimitExceeded|quotaExceeded/i.test(error.reason) || /sending limit/i.test(error.message)) {
            await holdMailbox(db, mailbox, 6 * 60);
            await db.from("outreach_enrollments").update({ next_send_at: nowIso() }).eq("id", item.enrollment_id);
            return { status: "stop", notice: "Gmail's daily sending limit for this account was reached. Sending resumes by itself in a few hours." };
        }
        if (error.status === 429 || error.status >= 500 || /rateLimitExceeded/i.test(error.reason)) {
            await holdMailbox(db, mailbox, SLOW_DOWN_MINUTES);
            await db.from("outreach_enrollments").update({ next_send_at: nowIso() }).eq("id", item.enrollment_id);
            return { status: "stop", notice: `Gmail asked to slow down (${error.message}). Trying again in ${SLOW_DOWN_MINUTES} minutes.` };
        }
        if (error.status === 401 || error.status === 403) {
            await db.from("outreach_enrollments").update({ next_send_at: nowIso() }).eq("id", item.enrollment_id);
            throw new MailboxAuthError(`Gmail refused to send from this mailbox (${error.message}). Reconnect it.`);
        }
        await setEnrollment("error", `Gmail rejected this email: ${error.message}`, { next_send_at: nowIso() });
        return { status: "skipped" };
    }
    let rfcMessageId = null;
    try {
        const meta = await gmail(env, token, `/messages/${sent.id}?format=metadata&metadataHeaders=Message-ID`);
        rfcMessageId = messageHeaders(meta)["message-id"] ?? null;
    }
    catch {
        // Follow-ups still thread in this mailbox through Gmail's threadId; only the
        // In-Reply-To header for the prospect's mail client is lost.
    }
    const record = {
        enrollment_id: item.enrollment_id,
        mailbox_id: mailbox.id,
        step_position: item.step_position,
        gmail_message_id: sent.id,
        gmail_thread_id: sent.threadId,
        rfc_message_id: rfcMessageId,
        subject: email.subject,
        body: email.body,
        to_email: prospect.email,
        from_email: mailbox.email,
        new_thread: !email.isReply,
        next_gap_seconds: randomGapSeconds(mailbox),
    };
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        const { error } = await db.rpc("outreach_record_send", { p: record });
        if (!error)
            return { status: "sent" };
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
    await db
        .from("outreach_enrollments")
        .update({ status: "error", status_detail: "This email was sent but couldn't be recorded. Check the mailbox's Sent folder before retrying." })
        .eq("id", item.enrollment_id);
    throw new Error(`Sent ${sent.id} but couldn't record it: ${errorMessage(lastError)}`);
}
export async function sendRaw(env, token, raw, threadId) {
    return gmail(env, token, "/messages/send", {
        method: "POST",
        body: JSON.stringify(threadId ? { raw: toBase64Url(raw), threadId } : { raw: toBase64Url(raw) }),
    });
}
async function holdMailbox(db, mailbox, minutes) {
    await db
        .from("outreach_mailboxes")
        .update({ next_send_at: new Date(Date.now() + minutes * 60_000).toISOString() })
        .eq("id", mailbox.id);
}
async function checkDomain(env, db, domain) {
    const { data: cached } = check(await db.from("outreach_domain_checks").select("accepts_mail, checked_at").eq("domain", domain).maybeSingle());
    if (cached && Date.now() - Date.parse(cached.checked_at) < DOMAIN_CHECK_DAYS * 86_400_000)
        return cached.accepts_mail;
    const accepts = await domainAcceptsMail(env, domain);
    if (accepts !== null) {
        await db.from("outreach_domain_checks").upsert({ domain, accepts_mail: accepts, checked_at: nowIso() });
    }
    return accepts;
}
// The public address of the unsubscribe route (worker/index.js, /api/outreach/unsubscribe). Set
// OUTREACH_PUBLIC_URL if the dashboard is reached on another address than kazimfg.com.np.
export async function unsubscribeLinks(env, prospectId) {
    const token = await unsubscribeToken(env, prospectId);
    const site = (env.OUTREACH_PUBLIC_URL || "https://kazimfg.com.np").replace(/\/+$/, "");
    const link = `${site}/api/outreach/unsubscribe?t=${token}`;
    return { page: link, oneClick: link };
}
