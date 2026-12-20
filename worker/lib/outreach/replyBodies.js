// The text of the replies the mail pass has saved. Gmail's snippet (all the pass stores at first) is the first ~200 characters; what the people
// at the company asked for is usually further down. So, for replies matched to a prospect, this fetches the message (format=full), cuts the
// history it quotes, keeps what is left (4000 characters at most) in outreach_messages.body, and lets the rules read all of it
// (outreach_message_set_body keeps the rules' analysis unless the AI pass has already written its own).
//
// Careful with the request budget (50 outgoing requests a run on the free plan): at most MAX_PER_PASS messages a run, only as many as the run still has
// room for, and the ones that do not fit this time are simply picked up by a later run (they are the replies whose body is still null).
//
// A reply that cannot be read does not hold anything up. Every reply has a count of the times its text was tried (outreach_messages.body_attempts,
// raised BEFORE the try, in the database, so a message that makes the run crash counts too); after MAX_BODY_ATTEMPTS it is left alone for good. (A
// count kept in memory started again whenever the Worker did, so one message that crashed it was tried again every minute, ahead of every send.)
import { analyseReply } from "./analyse.js";
import { isOptOut, senderAuthenticated } from "./classify.js";
import { GoogleError, TOO_LARGE, gmail, headerValues } from "./google.js";
import { replyTextOf, sanitise } from "./replyText.js";
import { check, errorMessage, requestsLeft } from "./util.js";

export const MAX_BODIES_PER_PASS = 5;
export const MAX_BODY_ATTEMPTS = 3;
// A message Gmail answers with more than this (a very large part comes back inline) is not read: its snippet is all there will be.
export const MAX_FULL_BYTES = 1_048_576;
// What a run spends: looking for replies that wait is two requests (which are waiting, then counting the try on the ones about to be read), a reply's
// text is two more (the message, then saving it). REQUESTS_TO_KEEP is what is left for what comes after: the mail pass's cursor, the send, the
// request emails. (It used to be 32, which no run with two mailboxes ever had left.) BODIES_MIN_LEFT: the least a run needs to start on one reply.
const REQUESTS_FOR_LOOK = 2;
const REQUESTS_PER_BODY = 2;
const REQUESTS_TO_KEEP = 8;
export const BODIES_MIN_LEFT = REQUESTS_FOR_LOOK + REQUESTS_PER_BODY + REQUESTS_TO_KEEP;
const LOOKBACK_DAYS = 14;
// Set when a run could not get to every reply that was waiting (no room, or more than a run's share): the next run looks at once.
let backlog = false;

/**
 * @param {boolean} fresh  replies were saved in this very run: look at once. Otherwise look when an earlier run left some waiting (this isolate
 *                         remembers), and in any case every third minute, which picks up what a run in another isolate left; the minutes in
 *                         between cost nothing.
 */
export async function fillReplyBodies(env, db, mailbox, token, summary, fresh = false) {
  try {
    if (!fresh && !backlog && new Date().getUTCMinutes() % 3 !== 0) return;
    if (requestsLeft() < BODIES_MIN_LEFT) {
      backlog = true;
      return;
    }
    const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();
    const { data: waiting } = check(
      await db
        .from("outreach_messages")
        .select("id, gmail_message_id, snippet, analysis_source")
        .eq("mailbox_id", mailbox.id)
        .eq("direction", "inbound")
        .eq("kind", "reply")
        .is("body", null)
        .lt("body_attempts", MAX_BODY_ATTEMPTS)
        .not("prospect_id", "is", null)
        .not("gmail_message_id", "is", null)
        .gte("occurred_at", since)
        .order("occurred_at", { ascending: false })
        .limit(MAX_BODIES_PER_PASS),
    );
    // only as many as this run can still afford to read: each one that is counted as tried is one that is really tried
    const affordable = Math.max(0, Math.floor((requestsLeft() - 1 - REQUESTS_TO_KEEP) / REQUESTS_PER_BODY));
    const rows = (waiting ?? []).slice(0, affordable);
    backlog = (waiting?.length ?? 0) > rows.length || (waiting?.length ?? 0) >= MAX_BODIES_PER_PASS;
    if (!rows.length) return;
    // one try counted for each, before any of them is read
    check(await db.rpc("outreach_message_body_tries", { p: { ids: rows.map((row) => row.id) } }));
    for (const row of rows) {
      if (requestsLeft() < REQUESTS_PER_BODY + REQUESTS_TO_KEEP) {
        backlog = true;
        return;
      }
      try {
        await fillOne(env, db, token, row, summary);
        summary.bodies = (summary.bodies ?? 0) + 1;
      } catch (error) {
        console.error("Outreach: couldn't read a reply's text:", errorMessage(error));
      }
    }
  } catch (error) {
    // Reading the text is a bonus: whatever goes wrong here must never stop the mail pass or the send after it.
    console.error("Outreach: reading reply text failed:", errorMessage(error));
  }
}

async function fillOne(env, db, token, row, summary) {
  const snippet = sanitise(row.snippet ?? "");
  let text = snippet;
  // Whether Gmail vouched for the sender (see classify.js senderAuthenticated). The mail pass only reads a reply Gmail vouched for, so a row that has a
  // reading already was; for the rest, the message itself says (when it can be fetched at all).
  let vouched = Boolean(row.analysis_source);
  // Someone asking to be taken off the list gets nothing more stored about them.
  if (!isOptOut(snippet)) {
    try {
      const message = await gmail(env, token, `/messages/${row.gmail_message_id}?format=full`, {}, { maxBytes: MAX_FULL_BYTES });
      text = replyTextOf(message).text || snippet;
      vouched = senderAuthenticated(headerValues(message, "authentication-results")[0]);
    } catch (error) {
      // Gone from the mailbox since, or too big to be worth reading: the snippet is all there will ever be, so stop asking.
      if (!(error instanceof GoogleError && (error.status === 404 || error.reason === TOO_LARGE))) throw error;
    }
  }
  // The same words can ask to be taken off the list further down than the snippet reaches: that opts the person out like one in the snippet does.
  const optOut = isOptOut(text);
  const p = { message_id: row.id, body: text, unsubscribe: optOut, authenticated: vouched };
  // What a reply asks for is only read from one the sender of which Gmail vouched for: the rest keep their text and no reading.
  if (vouched) Object.assign(p, analyseReply(text, { optOut }));
  if (optOut) summary.bodyOptOuts = (summary.bodyOptOuts ?? 0) + 1;
  check(await db.rpc("outreach_message_set_body", { p }));
}
