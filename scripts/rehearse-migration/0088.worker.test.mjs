// The Worker's side of quote and sample requests, run against the REAL SQL of 0084, 0087, 0088 and 0090 (a scratch Postgres in memory) with Gmail played in
// memory (outreach-fakes.mjs): the mail pass reading replies, their text and what the rules make of it; the request it raises; the quote email
// with its PDF (every refusal, a Gmail failure, a double click, a caller without the right); the four fixed emails of a sample request;
// the request budget. Nothing here touches the live database or the network. Run: node 0088.worker.test.mjs
import { FIREBASE } from "./env.mjs";
import { IDS, SUBS, addProspect, buildOutreachEnv } from "./outreach-env.mjs";
import { WORKER_ENV, installFakes, tokenFor } from "./outreach-fakes.mjs";
import { AuthError } from "../../worker/lib/metaAuth.js";
import { encryptSecret } from "../../worker/lib/outreach/crypto.js";
import { handleOutreachApi, runOutreachCron } from "../../worker/lib/outreach/index.js";
import { REQUEST_EMAILS_NEED, runRequestEmails } from "../../worker/lib/outreach/requests.js";
import { fillReplyBodies } from "../../worker/lib/outreach/replyBodies.js";
import { requestEmailBody } from "../../worker/lib/outreach/requestEmails.js";
import { requestsLeft, startBudget } from "../../worker/lib/outreach/util.js";

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${String(detail).slice(0, 700)}` : ""); }
};
const group = (t) => console.log("\n" + t);

const db = await buildOutreachEnv();
const net = installFakes(db);
const gmail = net.gmail;
// the replies of Gmail's requests that read a whole message (format=full), counted from a point: what one pass asked for
const fullReads = () => gmail.state.requests.filter((r) => /format=full/.test(r.search)).length;
const ENV = WORKER_ENV;
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const one = async (sql, args) => (await rows(sql, args))[0];

// the mailbox's Google access: a token that is still good, so nothing needs refreshing
await db.query("insert into outreach_mailbox_credentials (mailbox_id, refresh_token, access_token, access_token_expires_at) values ($1, $2, $3, now() + interval '1 hour')", [
  IDS.mailbox, await encryptSecret(ENV, "refresh-token"), await encryptSecret(ENV, "ya29.fake-access-token"),
]);

async function asKeep(sub, fn) {
  const claims = { ...FIREBASE, sub, role: "authenticated" };
  await db.exec("set session authorization authenticator");
  await db.exec("begin");
  try {
    await db.exec("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    const out = await fn();
    await db.exec("commit");
    return out;
  } catch (error) {
    await db.exec("rollback");
    throw error;
  } finally {
    await db.exec("set session authorization postgres");
  }
}
const team = (who, fn, ...args) => asKeep(SUBS[who], async () => (await one(`select ${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) r`, args.map((a) => (typeof a === "object" && a !== null ? JSON.stringify(a) : a)))).r);

async function api(action, body, who = "dina") {
  const request = new Request("https://app.test/api/outreach", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(who ? { Authorization: `Bearer ${tokenFor(SUBS[who])}` } : {}) },
    body: JSON.stringify({ action, ...body }),
  });
  try {
    const response = await handleOutreachApi(request, ENV);
    return { status: response.status, body: await response.json() };
  } catch (error) {
    if (error instanceof AuthError) return { status: error.status, body: { error: error.message } };
    throw error;
  }
}
const cron = () => runOutreachCron(ENV);
// the text of replies can lag a pass or two when a pass is busy (it only ever spends what the pass has left): run passes until nothing is waiting
const settle = async () => { for (let i = 0; i < 6; i++) { await cron(); if ((await one("select count(*)::int c from outreach_messages where kind = 'reply' and body is null and prospect_id is not null")).c === 0) return; } };
const request = async (kind, prospect) => one("select * from outreach_requests where kind = $1 and contact_email = $2 order by created_at desc limit 1", [kind, prospect.email]);
const notes = () => rows("select p.full_name who, n.* from mobile_notifications n join people p on p.id = n.recipient_id order by n.created_at, p.full_name");
const reply = (p, text, extra = {}) => gmail.deliver({ from: `${p.first_name} ${p.last_name} <${p.email}>`, threadId: p.thread, text, ...extra });
const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const pdfOf = (size) => b64(Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(size - 9, 1)]));      // a PDF of exactly `size` bytes

// what Gmail was sent, read back: headers, the text and the attachment
function readSent(entry) {
  const raw = entry.raw;
  const at = raw.indexOf("\r\n\r\n");
  const headers = {};
  for (const line of raw.slice(0, at).replace(/\r\n[ \t]+/g, " ").split("\r\n")) { const i = line.indexOf(":"); headers[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim(); }
  const body = raw.slice(at + 4);
  const qp = (t) => Buffer.from(t.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8");
  const boundary = /boundary="([^"]+)"/.exec(headers["content-type"])?.[1];
  if (!boundary) return { headers, text: qp(body).replace(/\r\n/g, "\n"), attachments: [] };
  const sections = body.split(`--${boundary}`).slice(1, -1).map((s) => s.replace(/^\r\n/, "").replace(/\r\n$/, ""));
  const parsed = sections.map((s) => { const i = s.indexOf("\r\n\r\n"); return { head: s.slice(0, i), body: s.slice(i + 4) }; });
  return {
    headers,
    text: qp(parsed[0].body).replace(/\r\n/g, "\n"),
    attachments: parsed.slice(1).map((p) => ({ head: p.head, bytes: Buffer.from(p.body.replace(/\r\n/g, ""), "base64") })),
  };
}
const decodeWords = (value) => value.replace(/=\?UTF-8\?B\?([^?]+)\?=(?:\s+(?==\?UTF-8))?/g, (m, w) => Buffer.from(w, "base64").toString("utf8"));

const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n%\u00e2\u00e3\n1 0 obj\n<< /Type /Catalog >>\nendobj\n"), Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 31) % 251)), Buffer.from("\n%%EOF\n")]);

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
group("The mail pass reads a reply: its text, what the rules make of it, the request it raises");
const p1 = await addProspect(db, 1);
const longReply = "Hi Sam,\n\nYes please send prices for 200 hoodies with our embroidered logo, we need them by March.\n\nThanks,\nAnna\n\n-- \nAnna Kowalski\nDirector, Northbound Apparel\n0161 496 0000\n\nOn Tue, 3 Nov 2026 at 10:02, Sam Rai <sam@kazi.test> wrote:\n> Hello Anna, would a small hoodie run help Northbound?\n> Sam";
const m1 = reply(p1, longReply);
net.reset();
await cron();
let msg = await one("select * from outreach_messages where gmail_message_id = $1", [m1]);
ok("the reply is saved as a reply, matched to the prospect and its thread", msg && msg.kind === "reply" && msg.direction === "inbound" && msg.prospect_id === p1.id && msg.gmail_thread_id === p1.thread);
ok("the rules' reading is kept on it: interested, wants prices, analysis from the rules", msg.intent === "interested" && msg.wants.join() === "quote" && msg.analysis_source === "rules" && msg.analysis.is_address === false && msg.analysed_at, JSON.stringify([msg.intent, msg.wants, msg.analysis_source]));
ok("its text was read from Gmail: the quoted history and the signature are cut", msg.body === "Hi Sam,\n\nYes please send prices for 200 hoodies with our embroidered logo, we need them by March.\n\nThanks,\nAnna", JSON.stringify(msg.body));
ok("…and the rules read all of it: the quantity, the logo, the date are in the analysis", msg.analysis.specs.items[0].quantity === 200 && /embroidery/.test(msg.analysis.specs.logo_or_embroidery) && /March/.test(msg.analysis.specs.deadline) && /Asked for prices: 200 hoodies/.test(msg.analysis.summary), JSON.stringify(msg.analysis));
let req = await request("quote", p1);
ok("a quote request exists, new, with the summary and the specs", req && req.status === "new" && /Asked for prices: 200 hoodies/.test(req.summary) && req.specs.items[0].quantity === 200 && req.reply_excerpt.startsWith("Hi Sam"), JSON.stringify(req));
let n = await notes();
ok("the people who may edit Billing are told, with the summary, a link and the right kind", n.map((x) => x.who).join() === "Dina Director,Nabin Admin" && n[0].title === "Quote request: Northbound 1" && n[0].event_type === "request.quote.new" && n[0].deep_link === `/requests/${req.id}` && /Asked for prices/.test(n[0].body), JSON.stringify(n.map((x) => [x.who, x.title, x.event_type, x.body])));
ok("the pass stayed inside the free plan's 50 requests", net.log.length <= 45, `${net.log.length} requests`);
ok("the reply was marked as a reply in the prospect's record, as before", (await one("select status from outreach_prospects where id = $1", [p1.id])).status === "replied" && (await one("select status from outreach_enrollments where id = $1", [p1.enrollment])).status === "replied");

group("A new interested reply in the same thread joins the request; nothing new is announced");
const m1b = reply(p1, "Also, what is your minimum order?");
await cron();
req = await request("quote", p1);
ok("still one request, its excerpt now the latest reply", (await rows("select 1 from outreach_requests where contact_email = $1", [p1.email])).length === 1 && /minimum order/.test(req.reply_excerpt));
ok("no second alert", (await notes()).length === 2);

group("Replies that are not interested make no request; an opt-out keeps no text");
const p2 = await addProspect(db, 2), p3 = await addProspect(db, 3), p4 = await addProspect(db, 4), p5 = await addProspect(db, 5);
const mNo = reply(p2, "Not interested, thanks");
const mQ = reply(p3, "Which company is this and how did you get my email?");
const mOptOut = reply(p4, "Please unsubscribe me from your emails. I will report you if this continues.");
const mAway = reply(p5, "I am out of the office until Monday 14th with limited access to email.");
await settle();
ok("none of them raised a request", (await rows("select 1 from outreach_requests where contact_email in ($1, $2, $3, $4)", [p2.email, p3.email, p4.email, p5.email])).length === 0);
ok("each is read for what it is", (await rows("select intent from outreach_messages where gmail_message_id in ($1, $2, $3, $4) order by gmail_message_id", [mNo, mQ, mOptOut, mAway])).map((r) => r.intent).sort().join() === "not_interested,not_interested,question,unclear");
const optOutRow = await one("select body, snippet from outreach_messages where gmail_message_id = $1", [mOptOut]);
ok("someone who asked to be removed has nothing more stored than the snippet", optOutRow.body === optOutRow.snippet, JSON.stringify(optOutRow));
ok("the opt-out still put them on the do-not-contact list", (await one("select count(*)::int c from outreach_suppressions where value = $1", [p4.email])).c === 1);

group("Reading the text of replies, five at most a pass; the rest on a later pass");
const crowd = [];
for (let i = 10; i < 18; i++) {
  const p = await addProspect(db, i);
  crowd.push({ p, id: reply(p, `Hello, yes please send prices for ${100 + i} hoodies. Thanks, Anna`) });
}
net.reset();
const fullBefore1 = fullReads();
await cron();
const filled = async () => (await rows("select count(*)::int c from outreach_messages where gmail_message_id = any($1) and body is not null", [crowd.map((c) => c.id)]))[0].c;
ok("eight replies came in: all eight saved and eight requests raised", (await rows("select 1 from outreach_messages where gmail_message_id = any($1)", [crowd.map((c) => c.id)])).length === 8 && (await rows("select 1 from outreach_requests where contact_email like 'anna1_@northbound1_.test'")).length === 8);
const got1 = await filled();
ok("the first pass read the mail and raised the requests; text was fetched for no more than five, and the pass stayed inside 45 requests", got1 <= 5 && net.log.length <= 45 && fullReads() - fullBefore1 <= 5, `${got1} bodies, ${net.log.length} requests`);
net.reset();
const fullBefore2 = fullReads();
await cron();
const got2 = await filled();
ok("the next pass picks up what is waiting, five at the most", got2 > got1 && got2 - got1 <= 5 && fullReads() - fullBefore2 <= 5, `${got1} -> ${got2}`);
await cron();
await cron();
ok("and in a pass or two more, all eight have their text", (await filled()) === 8, `${await filled()}`);
ok("their text now reaches the requests", (await one("select reply_excerpt from outreach_requests where contact_email = $1", [crowd[7].p.email])).reply_excerpt.startsWith("Hello, yes please send prices for 117 hoodies"));
net.reset();
const idle = {};
startBudget(ENV);
await fillReplyBodies(ENV, (await import("../../worker/lib/outreach/util.js")).serviceClient(ENV), await one("select * from outreach_mailboxes where id = $1", [IDS.mailbox]), "ya29.fake-access-token", idle, false);
ok("with nothing waiting, looking costs at most one request", net.log.length <= 1, `${net.log.length}`);

group("Odd mail: HTML only, another character set, a message deleted, one that keeps failing");
const pH = await addProspect(db, 20), pL = await addProspect(db, 21), pD = await addProspect(db, 22), pF = await addProspect(db, 23);
const mHtml = gmail.deliver({ from: `Anna <${pH.email}>`, threadId: pH.thread, text: "", html: '<div dir="ltr">Yes please send a quote for 300 caps &amp; beanies, &pound;5 each?</div><div class="gmail_quote"><div>On Tue, Sam wrote:</div><blockquote>old</blockquote></div>' });
const mLatin = gmail.deliver({ from: `Anna <${pL.email}>`, threadId: pL.thread, text: "ok caf\u00e9 \u00a3 prices please", charset: "ISO-8859-1" });
const mGone = reply(pD, "Yes please send prices");
const mBroken = reply(pF, "Yes please send prices");
gmail.state.failGet.set(mGone, 404);
gmail.state.failGet.set(mBroken, 500);
await settle();
let h = await one("select body, intent from outreach_messages where gmail_message_id = $1", [mHtml]);
ok("an HTML-only reply is read as text, the quoted block cut", /Yes please send a quote for 300 caps & beanies, £5 each\?/.test(h.body) && !/old/.test(h.body) && h.intent === "interested", JSON.stringify(h));
const l = await one("select body from outreach_messages where gmail_message_id = $1", [mLatin]);
ok("a reply in ISO-8859-1 is read with its own accents", l.body === "ok café £ prices please", JSON.stringify(l));
const gone = await one("select body, snippet from outreach_messages where gmail_message_id = $1", [mGone]);
ok("a message that is gone from Gmail keeps its snippet as its text, and is not asked for again", gone.body === gone.snippet, JSON.stringify(gone));
const broken = await one("select body from outreach_messages where gmail_message_id = $1", [mBroken]);
ok("one Gmail cannot give right now keeps no text yet, and the pass carries on", broken.body === null && (await one("select count(*)::int c from outreach_requests where contact_email = $1", [pF.email])).c === 1);

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
group("quote_send: the quotation by email, in the thread, from the mailbox, with the PDF");
const pq = await addProspect(db, 30);
reply(pq, "Yes please send a quote for 150 hoodies");
await cron();
const rq = await request("quote", pq);
const OTHER_QUOTATION = "55555555-0000-0000-0000-000000000002";
await db.exec(`insert into quotations (id, quotation_no, client_name, status) values ('${OTHER_QUOTATION}', 'QT-042', 'Somebody Else Ltd', 'Draft')`);
// `quotation_id` is the quotation the page made the PDF from (the page reads it fresh, then says which one it was)
const sendBody = (over = {}) => ({ request_id: rq.id, quotation_id: IDS.quotation, subject: "Re: Hoodies for Northbound", body: "Hello Anna,\n\nThanks for your reply. Please find our quotation QT-041 attached. It is valid for 30 days.\n\nKind regards,\nSam", pdf_base64: b64(PDF), ...over });
let r = await api("quote_send", sendBody());
ok("no quotation linked yet: a plain sentence, nothing sent", r.status === 409 && /Link or prepare a quotation/.test(r.body.error) && gmail.state.sent.length === 0, JSON.stringify(r));
r = await api("quote_send", sendBody({ pdf_base64: pdfOf(400 * 1024) }));
ok("a PDF of exactly 400 KB is not turned away for its size (it gets as far as the request, which has no quotation yet)", r.status === 409 && /Link or prepare a quotation/.test(r.body.error), JSON.stringify(r));
await team("dina", "outreach_request_link_quotation", rq.id, IDS.quotation);
ok("a caller without Billing edit is refused (staff look, they do not send)", (await api("quote_send", sendBody(), "sita")).status === 403);
ok("a caller without the Outreach tab is refused before anything is read", (await api("quote_send", sendBody(), "nabin")).status === 403);
ok("a caller who is not signed in is refused", (await api("quote_send", sendBody(), null)).status === 401);
r = await api("quote_send", sendBody({ pdf_base64: b64("hello, this is not a pdf at all") }));
ok("not a PDF: refused, and the request is not taken", r.status === 400 && /isn't a PDF/.test(r.body.error) && (await one("select sending_at from outreach_requests where id = $1", [rq.id])).sending_at === null);
r = await api("quote_send", sendBody({ pdf_base64: pdfOf(400 * 1024 + 1) }));
ok("one byte over 400 KB: refused with the sentence, and the request is not taken", r.status === 413 && r.body.error === "The quotation PDF is too large to email (limit 400 KB)." && await (async () => (await one("select sending_at from outreach_requests where id = $1", [rq.id])).sending_at === null)(), JSON.stringify(r));
r = await api("quote_send", sendBody({ pdf_base64: pdfOf(5 * 1024 * 1024) }));
ok("5 MB (the old limit): refused the same way, on its length alone", r.status === 413 && /limit 400 KB/.test(r.body.error), JSON.stringify(r));
ok("damaged base64: refused", (await api("quote_send", sendBody({ pdf_base64: "JVBERi0x!!!!not-base64====" }))).status === 400);
const goodPdf = b64(PDF);
ok("damage at the start or the end of it is seen (the two ends are looked at), and so is a length that cannot be base64", (await api("quote_send", sendBody({ pdf_base64: `!!!!${goodPdf.slice(4)}` }))).status === 400 && (await api("quote_send", sendBody({ pdf_base64: `${goodPdf.slice(0, -4)}!!!!` }))).status === 400 && (await api("quote_send", sendBody({ pdf_base64: `${goodPdf}A` }))).status === 400 && (await api("quote_send", sendBody({ pdf_base64: goodPdf.slice(0, -1) }))).status === 400);
ok("no PDF at all: refused", (await api("quote_send", sendBody({ pdf_base64: undefined }))).status === 400);
ok("no subject, no text, no request id: refused", (await api("quote_send", sendBody({ subject: "  " }))).status === 400 && (await api("quote_send", sendBody({ body: "" }))).status === 400 && (await api("quote_send", sendBody({ request_id: "nope" }))).status === 400);
const notTaken = async () => (await one("select sending_at, status from outreach_requests where id = $1", [rq.id])).sending_at === null;
r = await api("quote_send", sendBody({ quotation_id: undefined }));
ok("a page that does not say which quotation its PDF is of (one opened before this was asked for): a plain sentence telling it to refresh, nothing sent, nothing taken", r.status === 400 && /out of date/.test(r.body.error) && /Refresh the page/.test(r.body.error) && /nothing was sent/.test(r.body.error) && gmail.state.sent.length === 0 && await notTaken(), JSON.stringify(r));
ok("a quotation id that is not an id is the same", (await api("quote_send", sendBody({ quotation_id: "QT-041" }))).status === 400 && (await api("quote_send", sendBody({ quotation_id: "" }))).status === 400 && (await api("quote_send", sendBody({ quotation_id: { id: IDS.quotation } }))).status === 400);
r = await api("quote_send", sendBody({ quotation_id: OTHER_QUOTATION }));
ok("a PDF of some other quotation than the one the request is linked to: 409 in a plain sentence that names the one it is linked to, nothing sent, nothing taken", r.status === 409 && /has changed since you opened this email/.test(r.body.error) && /it is now QT-041/.test(r.body.error) && /Nothing was sent/.test(r.body.error) && /check the quotation and send it again/.test(r.body.error) && gmail.state.sent.length === 0 && await notTaken(), JSON.stringify(r));
await team("dina", "outreach_request_link_quotation", rq.id, OTHER_QUOTATION);
r = await api("quote_send", sendBody());
ok("a colleague linked another quotation after the email was opened: the PDF the page holds (of QT-041) is refused, and the sentence says QT-042 is the one now", r.status === 409 && /it is now QT-042/.test(r.body.error) && gmail.state.sent.length === 0 && await notTaken() && (await one("select quotation_number from outreach_requests where id = $1", [rq.id])).quotation_number === "QT-042", JSON.stringify(r));
await team("dina", "outreach_request_link_quotation", rq.id, IDS.quotation);
ok("nothing of that was sent", gmail.state.sent.length === 0);

await db.exec(`update outreach_mailboxes set status = 'error' where id = '${IDS.mailbox}'`);
r = await api("quote_send", sendBody());
ok("a mailbox that needs reconnecting: refused in plain words", r.status === 409 && /needs reconnecting/.test(r.body.error) && gmail.state.sent.length === 0, JSON.stringify(r));
await db.exec(`update outreach_mailboxes set status = 'active' where id = '${IDS.mailbox}'`);

gmail.state.failSend.push({ status: 400, message: "Invalid To header", reason: "invalidArgument" });
r = await api("quote_send", sendBody());
let st = await one("select status, sending_at, send_error from outreach_requests where id = $1", [rq.id]);
ok("Gmail turns it down (400): nothing sent, the request goes back to preparing with the reason, nothing is recorded as sent", r.status === 502 && /Nothing was sent/.test(r.body.error) && st.status === "preparing" && st.sending_at === null && /Invalid To header/.test(st.send_error) && (await one("select count(*)::int c from outreach_messages where kind = 'quote'")).c === 0, JSON.stringify([r, st]));
gmail.state.failSend.push({ status: 429, message: "User-rate limit exceeded", reason: "rateLimitExceeded" });
r = await api("quote_send", sendBody());
st = await one("select status, sending_at, send_error from outreach_requests where id = $1", [rq.id]);
ok("Gmail says slow down (429, a refusal too): released the same way, and it can be sent again", r.status === 502 && /Nothing was sent/.test(r.body.error) && st.sending_at === null && /rate limit/i.test(st.send_error), JSON.stringify([r, st]));

gmail.state.failSend.push({ status: 503, message: "Backend Error" });
r = await api("quote_send", sendBody());
st = await one("select status, sending_at, send_error from outreach_requests where id = $1", [rq.id]);
ok("Gmail fails on its own side (503): it may have taken the email, so the request is NOT released, and the sentence says to look in the Sent folder before sending again", r.status === 502 && /may or may not have been sent/.test(r.body.error) && /Sent folder before you send it again/.test(r.body.error) && /Backend Error/.test(r.body.error) && !/Nothing was sent/.test(r.body.error) && st.status === "preparing" && st.sending_at !== null && (await one("select count(*)::int c from outreach_messages where kind = 'quote'")).c === 0, JSON.stringify([r, st]));
r = await api("quote_send", sendBody());
ok("…and a retry is refused, not sent twice", r.status === 409 && /being sent right now/.test(r.body.error) && gmail.state.sent.length === 0, JSON.stringify(r));
await db.exec(`update outreach_requests set sending_at = now() - interval '5 minutes' where id = '${rq.id}'`);
await team("dina", "outreach_request_unlock_send", rq.id);
gmail.state.failSend.push({ status: 500, message: "Internal error" });
r = await api("quote_send", sendBody());
st = await one("select sending_at from outreach_requests where id = $1", [rq.id]);
ok("500 is the same as 503: held, not released", r.status === 502 && /may or may not have been sent/.test(r.body.error) && st.sending_at !== null, JSON.stringify([r, st]));
await db.exec(`update outreach_requests set sending_at = now() - interval '5 minutes' where id = '${rq.id}'`);
await team("dina", "outreach_request_unlock_send", rq.id);

gmail.state.failSend.push({ network: true });
r = await api("quote_send", sendBody());
st = await one("select status, sending_at from outreach_requests where id = $1", [rq.id]);
ok("no answer from Gmail at all: it may have gone, so the request stays locked, and says to look in the Sent folder", r.status === 502 && /may or may not have been sent/.test(r.body.error) && st.sending_at !== null, JSON.stringify([r, st]));
r = await api("quote_send", sendBody());
ok("…and a retry is refused, not sent twice", r.status === 409 && /being sent right now/.test(r.body.error) && gmail.state.sent.length === 0, JSON.stringify(r));
await db.exec(`update outreach_requests set sending_at = now() - interval '5 minutes' where id = '${rq.id}'`);
await team("dina", "outreach_request_unlock_send", rq.id);

net.reset();
r = await api("quote_send", sendBody({ to: "attacker@evil.test", to_email: "attacker@evil.test", recipient: "attacker@evil.test", from: "boss@kazi.test" }));
ok("sent", r.status === 200 && r.body.ok === true && r.body.to === pq.email && r.body.quotation === "QT-041", JSON.stringify(r));
const sent = gmail.state.sent[0];
const mail = readSent(sent);
ok("to the address the database holds for them, whatever the caller typed; from the mailbox", mail.headers.to === `Anna Kowalski <${pq.email}>` && mail.headers.from === "Sam Rai <sam@kazi.test>" && !/evil|boss/.test(sent.raw), JSON.stringify(mail.headers));
ok("in their thread: Gmail's thread id, In-Reply-To their message, References ours then theirs", sent.body.threadId === pq.thread && /^<reply-\d+@northbound\.test>$/.test(mail.headers["in-reply-to"]) && mail.headers.references === `<first-30@kazi.test> ${mail.headers["in-reply-to"]}`, JSON.stringify([sent.body.threadId, mail.headers["in-reply-to"], mail.headers.references]));
ok("the subject and text are what the person saw", decodeWords(mail.headers.subject) === "Re: Hoodies for Northbound" && mail.text === sendBody().body);
ok("the PDF is attached, under the quotation's number, byte for byte", mail.attachments.length === 1 && mail.attachments[0].bytes.equals(PDF) && /name="QT-041\.pdf"/.test(mail.attachments[0].head) && /application\/pdf/.test(mail.attachments[0].head));
st = await one("select status, sent_by_name, sent_message_id, sending_at, quotation_number from outreach_requests where id = $1", [rq.id]);
ok("the request is sent, by whom, and not left locked", st.status === "sent" && st.sent_by_name === "Dina Director" && st.sent_message_id && st.sending_at === null && st.quotation_number === "QT-041");
const rec = await one("select kind, direction, to_email, subject, body, gmail_message_id from outreach_messages where id = $1", [st.sent_message_id]);
ok("the email is recorded (kind quote, its text, no file), and the quotation is marked Sent", rec.kind === "quote" && rec.direction === "outbound" && rec.to_email === pq.email && rec.gmail_message_id === sent.id && rec.body === sendBody().body && (await one("select status from quotations where id = $1", [IDS.quotation])).status === "Sent");
ok("the team is told who sent what to whom", (await notes()).some((x) => x.title === `Quote sent to Northbound 30 by Dina Director` && x.event_type === "request.quote.sent"));
ok("it took about 9 outgoing requests, well inside 50", net.log.length <= 14, `${net.log.length}: ${net.log.map((l) => l.host.split(".")[0] + l.path.replace("/rest/v1", "").slice(0, 30)).join(" | ")}`);
const before = gmail.state.sent.length;
r = await api("quote_send", sendBody());
ok("pressing it again: refused, 'already sent', nothing goes twice", r.status === 409 && /already sent/.test(r.body.error) && gmail.state.sent.length === before, JSON.stringify(r));

group("quote_send: two presses at once");
const pq2 = await addProspect(db, 31);
reply(pq2, "Yes please send a quote for 150 hoodies");
await cron();
const rq2 = await request("quote", pq2);
await team("dina", "outreach_request_link_quotation", rq2.id, IDS.quotation);
const sentBefore = gmail.state.sent.length;
const [x, y] = await Promise.all([api("quote_send", sendBody({ request_id: rq2.id })), api("quote_send", sendBody({ request_id: rq2.id }))]);
ok("one goes, the other is told it is already being sent", [x.status, y.status].sort().join() === "200,409" && gmail.state.sent.length === sentBefore + 1 && /being sent|already/.test([x, y].find((z) => z.status === 409).body.error), JSON.stringify([x, y]));

group("quote_send: sent, but writing it down failed");
const pq3 = await addProspect(db, 32);
reply(pq3, "Yes please send a quote for 150 hoodies");
await cron();
const rq3 = await request("quote", pq3);
await team("dina", "outreach_request_link_quotation", rq3.id, IDS.quotation);
for (let i = 0; i < 3; i++) net.dbFail.push({ rpc: "outreach_request_finish_send", status: 500, message: "the database is having a moment" });
r = await api("quote_send", sendBody({ request_id: rq3.id }));
st = await one("select status, sending_at from outreach_requests where id = $1", [rq3.id]);
ok("the answer says it was sent, and warns; the request stays locked so it can't go twice", r.status === 200 && r.body.recorded === false && /was sent/.test(r.body.warning) && st.sending_at !== null && st.status !== "sent", JSON.stringify([r, st]));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
group("A sample request, start to finish: the four fixed emails");
const ps = await addProspect(db, 40);
const mS = reply(ps, "Hi, could we try a sample hoodie first please?");
await cron();
let rs = await request("sample", ps);
ok("a sample request, new, told to the team as a sample", rs && rs.status === "new" && (await notes()).some((x) => x.title === "Sample request: Northbound 40" && x.deep_link === `/requests/${rs.id}`));
const sentSoFar = gmail.state.sent.length;
await cron();
ok("nothing goes to them before the team decides", gmail.state.sent.length === sentSoFar);
await team("dina", "outreach_request_decide", rs.id, true, false, "A real brand");
net.reset();
await cron();
rs = await request("sample", ps);
const first = gmail.state.sent.at(-1);
let mail1 = readSent(first);
ok("accepted: within the minute the address request goes out, once", gmail.state.sent.length === sentSoFar + 1 && rs.status === "awaiting_address" && rs.address_requests_sent === 1 && rs.pending_email === null);
ok("it is the fixed text, word for word, from the mailbox, to them, in their thread", mail1.text === requestEmailBody("address_request", { contactName: "Anna Kowalski", senderName: "Sam Rai", signature: "Sam Rai\nKazi Manufacturing" }) && first.body.threadId === ps.thread && mail1.headers.to.includes(ps.email) && decodeWords(mail1.headers.subject) === "Re: Hoodies for Northbound" && mail1.headers["in-reply-to"] === "<first-40@kazi.test>", mail1.text);
ok("…and says what the spec says", mail1.text.startsWith("Hello Anna,\n\nHappy to send you a sample. Where should we post it? Please reply with the delivery address (name, street, town, postcode, country) and a phone number for the courier if you have one.\n\nKind regards,\nSam\n\nSam Rai\nKazi Manufacturing"), mail1.text);
const outbound = await one("select kind, direction, body from outreach_messages where gmail_message_id = $1", [first.id]);
ok("recorded as an outbound message of kind sample", outbound.kind === "sample" && outbound.direction === "outbound" && outbound.body === mail1.text);
ok("one pass, a handful of requests (the pass's own plus about six for the email)", net.log.length <= 30, `${net.log.length}`);

reply(ps, "Thanks!");
await cron();
rs = await request("sample", ps);
ok("they say thanks and no address: asking again is queued, an hour after the first", rs.pending_email === "address_reask" && Date.parse(rs.email_due_at) > Date.now() + 50 * 60_000);
const afterThanks = gmail.state.sent.length;
await cron();
ok("nothing goes before the hour", gmail.state.sent.length === afterThanks);
await db.query("update outreach_requests set email_due_at = now() - interval '1 minute' where id = $1", [rs.id]);
await cron();
const second = gmail.state.sent.at(-1);
ok("then it asks once more, in the fixed words", gmail.state.sent.length === afterThanks + 1 && readSent(second).text === requestEmailBody("address_reask", { contactName: "Anna Kowalski", senderName: "Sam Rai", signature: "Sam Rai\nKazi Manufacturing" }) && readSent(second).text.includes("Thanks! To post the sample we just need the delivery address (street, town, postcode, country)."), readSent(second).text);
rs = await request("sample", ps);
ok("two emails asked so far, nothing pending", rs.address_requests_sent === 2 && rs.pending_email === null);

reply(ps, "Sorry! Here it is:\nAnna Kowalski\nUnit 4, Mill Lane\nManchester\nM4 5BA\nUnited Kingdom\nTel 0161 496 0000\n\nCheers, Anna");
await cron();
rs = await request("sample", ps);
ok("they send an address: received, kept as they wrote it, with what the rules could pick out", rs.status === "address_received" && rs.delivery.postal_code === "M4 5BA" && rs.delivery.country === "United Kingdom" && rs.delivery.name === "Anna Kowalski" && /Unit 4, Mill Lane/.test(rs.delivery.raw) && rs.delivery.phone === "0161 496 0000", JSON.stringify(rs.delivery));
ok("the team is told once, with the address", (await notes()).filter((x) => x.event_type === "request.sample.address" && x.deep_link === `/requests/${rs.id}`).length === 2);
const beforePost = gmail.state.sent.length;
const nabinTells = await team("nabin", "outreach_request_mark_posted", rs.id, "Royal Mail 48, RM123456789GB", true).then(() => null, (error) => error);
ok("a person with Billing edit but no Outreach edit cannot have the on-its-way email queued (0090): 42501, still not posted", nabinTells?.code === "42501" && /Outreach edit access as well/.test(nabinTells.message) && (await request("sample", ps)).status === "address_received", nabinTells?.message);
await team("dina", "outreach_request_mark_posted", rs.id, "Royal Mail 48, RM123456789GB", true);
await cron();
const last = gmail.state.sent.at(-1);
rs = await request("sample", ps);
ok("posted with 'email them': the on-its-way email goes, with the team's tracking note, in the fixed words", gmail.state.sent.length === beforePost + 1 && readSent(last).text === requestEmailBody("dispatch_notice", { contactName: "Anna Kowalski", senderName: "Sam Rai", signature: "Sam Rai\nKazi Manufacturing", trackingNote: "Royal Mail 48, RM123456789GB" }) && /Your sample is on its way\. Royal Mail 48, RM123456789GB/.test(readSent(last).text) && rs.pending_email === null && rs.status === "posted");
await cron();
ok("and never again", gmail.state.sent.length === beforePost + 1);
ok("the whole story is in its timeline", (await rows("select event from outreach_request_events where request_id = $1 order by created_at, id", [rs.id])).map((e) => e.event).join() === "created,accepted,address_email_sent,reply_received,address_reask_sent,address_received,posted,dispatch_email_sent");

group("A sample request: a refusal reply, a question, a decline with 'tell them', a disconnected mailbox, overlapping runs");
const pr = await addProspect(db, 41);
reply(pr, "Please send us a sample");
await cron();
let rr = await request("sample", pr);
await team("dina", "outreach_request_decide", rr.id, true);
await cron();
reply(pr, "Actually we've changed our minds, no thanks");
const nBefore = (await notes()).length;
await cron();
rr = await request("sample", pr);
ok("a no after the address was asked for: it needs a look, the team is told, nothing more is sent to them", rr.status === "needs_attention" && /said no/.test(rr.attention_reason) && (await notes()).length === nBefore + 2 && (await notes()).at(-1).title === "Needs a look: Northbound 41 (sample)" && rr.pending_email === null);
const pu = await addProspect(db, 42);
reply(pu, "Can we have a sample please?");
await cron();
let ru = await request("sample", pu);
await team("dina", "outreach_request_decide", ru.id, false, true, "Out of range");
const beforeDecline = gmail.state.sent.length;
await cron();
const decline = gmail.state.sent.at(-1);
ok("declined with 'tell them': the polite no goes out, offering a quote", gmail.state.sent.length === beforeDecline + 1 && /We aren't able to send a sample at the moment, but we would be glad to put together a quote/.test(readSent(decline).text) && (await request("sample", pu)).status === "declined");
const pm = await addProspect(db, 43);
reply(pm, "Can we have a sample please?");
await cron();
const rm = await request("sample", pm);
await team("dina", "outreach_request_decide", rm.id, true);
await db.exec(`update outreach_mailboxes set status = 'error', last_error = 'Google no longer accepts it' where id = '${IDS.mailbox}'`);
const beforeDead = gmail.state.sent.length;
startBudget(ENV);
await runRequestEmails(ENV);
const rm2 = await request("sample", pm);
ok("a mailbox that is not connected: the request needs a look, in plain words, and nothing was attempted", rm2.status === "needs_attention" && /needs reconnecting/.test(rm2.attention_reason) && gmail.state.sent.length === beforeDead && !gmail.state.requests.some((q) => q.path === "/messages/send" && gmail.state.sent.length > beforeDead));
await db.exec(`update outreach_mailboxes set status = 'active', last_error = null where id = '${IDS.mailbox}'`);
const po = await addProspect(db, 44);
reply(po, "Can we have a sample please?");
await cron();
const ro = await request("sample", po);
await team("dina", "outreach_request_decide", ro.id, true);
const beforeRace = gmail.state.sent.length;
startBudget(ENV);
await Promise.all([runRequestEmails(ENV), runRequestEmails(ENV)]);
ok("two runs at the same moment: one email", gmail.state.sent.length === beforeRace + 1 && (await request("sample", po)).address_requests_sent === 1, `${gmail.state.sent.length - beforeRace}`);
const pg = await addProspect(db, 45);
reply(pg, "Can we have a sample please?");
await cron();
const rg = await request("sample", pg);
await team("dina", "outreach_request_decide", rg.id, true);
const beforeFail = gmail.state.sent.length;
gmail.state.failSend.push({ status: 400, message: "Invalid To header", reason: "invalidArgument" });
startBudget(ENV);
await runRequestEmails(ENV);
let sg = await request("sample", pg);
ok("Gmail turns it down (400): nothing is recorded as sent, and it will be tried again in a few minutes", gmail.state.sent.length === beforeFail && sg.status === "accepted" && sg.pending_email === "address_request" && sg.email_attempts === 1 && !sg.email_claimed_at && Date.parse(sg.email_due_at) > Date.now() + 4 * 60_000 && /Invalid To header/.test(sg.email_error), JSON.stringify([sg.status, sg.email_attempts, sg.email_error]));
await db.query("update outreach_requests set email_due_at = now() where id = $1", [rg.id]);
startBudget(ENV);
await runRequestEmails(ENV);
sg = await request("sample", pg);
ok("…and it goes the next time", gmail.state.sent.length === beforeFail + 1 && sg.status === "awaiting_address" && sg.address_requests_sent === 1 && sg.email_attempts === 0);
const pn = await addProspect(db, 46);
reply(pn, "Can we have a sample please?");
await cron();
const rn = await request("sample", pn);
await team("dina", "outreach_request_decide", rn.id, true);
gmail.state.failSend.push({ network: true });
startBudget(ENV);
await runRequestEmails(ENV);
const rn2 = await request("sample", pn);
ok("no answer from Gmail: it may have gone, so it is held (not sent again), and a person is told after half an hour", rn2.email_claimed_at && rn2.status === "accepted" && (await (async () => { const b = gmail.state.sent.length; startBudget(ENV); await runRequestEmails(ENV); return gmail.state.sent.length === b; })()));

group("A fixed email and Gmail failing on its own side (5xx): it may have gone, so it is held and not tried again by itself");
const pk = await addProspect(db, 56);
reply(pk, "Can we have a sample please?");
await cron();
const rk = await request("sample", pk);
await team("dina", "outreach_request_decide", rk.id, true);
const beforeHeld = gmail.state.sent.length;
gmail.state.failSend.push({ status: 503, message: "Backend Error" });
startBudget(ENV);
const heldRun = await runRequestEmails(ENV);
let sk = await request("sample", pk);
ok("503: nothing is recorded as sent, the claim stays (so it can't go twice), no attempt is counted and it is not marked refused", gmail.state.sent.length === beforeHeld && sk.status === "accepted" && sk.pending_email === "address_request" && sk.email_claimed_at && sk.email_attempts === 0 && !sk.email_error && heldRun.failed === 1, JSON.stringify([sk.status, sk.email_attempts, sk.email_claimed_at, sk.email_error]));
const heldEvents = await rows("select event, detail from outreach_request_events where request_id = $1 order by created_at, id", [rk.id]);
ok("the timeline says, in plain words, that it may or may not have gone out and to look in the Sent folder before sending again; nothing says it failed", heldEvents.some((e) => e.event === "email_unknown" && /may or may not have gone out/.test(e.detail) && /Sent folder before sending it again/.test(e.detail) && /Backend Error/.test(e.detail)) && !heldEvents.some((e) => e.event === "email_failed"), JSON.stringify(heldEvents.slice(-2)));
startBudget(ENV);
await runRequestEmails(ENV);
ok("a later run does not send it again", gmail.state.sent.length === beforeHeld);
await db.query("update outreach_requests set email_claimed_at = now() - interval '31 minutes' where id = $1", [rk.id]);
startBudget(ENV);
await runRequestEmails(ENV);
sk = await request("sample", pk);
ok("half an hour on, the request needs a look, and its reason says to check the Sent folder", sk.status === "needs_attention" && /Sent folder/.test(sk.attention_reason) && sk.pending_email === null && gmail.state.sent.length === beforeHeld, JSON.stringify([sk.status, sk.attention_reason]));

group("Fixed emails and the mailbox: a paused one keeps them queued, and the run moves on to the next");
const pw = await addProspect(db, 57);
reply(pw, "Can we have a sample please?");
await cron();
const rw = await request("sample", pw);
await team("dina", "outreach_request_decide", rw.id, true);
await db.exec(`update outreach_mailboxes set status = 'paused' where id = '${IDS.mailbox}'`);
const beforePaused = gmail.state.sent.length;
startBudget(ENV);
const pausedRun = await runRequestEmails(ENV);
let sw = await request("sample", pw);
ok("a paused mailbox sends none of these emails: nothing goes, nothing is claimed or marked failed, and the run says it is waiting", gmail.state.sent.length === beforePaused && sw.status === "accepted" && sw.pending_email === "address_request" && !sw.email_claimed_at && sw.email_attempts === 0 && !sw.email_error && pausedRun.failed === 0 && pausedRun.waiting >= 1 && pausedRun.errors.length === 0, JSON.stringify([sw.status, sw.email_attempts, pausedRun]));
await db.exec(`update outreach_mailboxes set status = 'active' where id = '${IDS.mailbox}'`);
startBudget(ENV);
await runRequestEmails(ENV);
sw = await request("sample", pw);
ok("switched on again, the email goes by itself", gmail.state.sent.length === beforePaused + 1 && sw.status === "awaiting_address" && sw.address_requests_sent === 1);

// more waiting emails than a run may send, all behind a paused mailbox, and one on another mailbox that is active
const MAILBOX2 = "22222222-0000-0000-0000-000000000002";
await db.exec(`insert into outreach_mailboxes (id, email, from_name, signature, status, gmail_history_id) values ('${MAILBOX2}', 'ana@kazi.test', 'Ana Gurung', 'Ana Gurung', 'active', '100')`);
await db.query("insert into outreach_mailbox_credentials (mailbox_id, refresh_token, access_token, access_token_expires_at) values ($1, $2, $3, now() + interval '1 hour')", [
  MAILBOX2, await encryptSecret(ENV, "refresh-token-2"), await encryptSecret(ENV, "ya29.fake-access-token-2"),
]);
gmail.state.owners.set("ya29.fake-access-token-2", "ana@kazi.test"); // it has its own inbox: which mailbox a run starts with must not matter here
const stuck = [];
for (let i = 58; i < 62; i++) {
  const p = await addProspect(db, i);
  reply(p, "Can we have a sample please?");
  stuck.push(p);
}
const pfree = await addProspect(db, 62);
reply(pfree, "Can we have a sample please?");
await cron();
for (const p of [...stuck, pfree]) await team("dina", "outreach_request_decide", (await request("sample", p)).id, true);
const rfree = await request("sample", pfree);
await db.query("update outreach_requests set mailbox_id = $1 where id = $2", [MAILBOX2, rfree.id]);
await db.exec(`update outreach_mailboxes set status = 'paused' where id = '${IDS.mailbox}'`);
const beforeMove = gmail.state.sent.length;
startBudget(ENV);
const moveRun = await runRequestEmails(ENV);
const stillQueued = (await Promise.all(stuck.map((p) => request("sample", p)))).every((r) => r.pending_email === "address_request" && !r.email_claimed_at && r.email_attempts === 0);
ok("four emails wait behind a paused mailbox, and the one on the other, active mailbox still goes in the same run", gmail.state.sent.length === beforeMove + 1 && (await request("sample", pfree)).status === "awaiting_address" && stillQueued && moveRun.waiting === 4 && moveRun.failed === 0, JSON.stringify([gmail.state.sent.length - beforeMove, moveRun]));
await db.exec(`update outreach_mailboxes set status = 'active' where id = '${IDS.mailbox}'`);
for (let i = 0; i < 3; i++) { startBudget(ENV); await runRequestEmails(ENV); }
ok("the paused mailbox switched on again, all four go (three at most a run)", gmail.state.sent.length === beforeMove + 5 && (await Promise.all(stuck.map((p) => request("sample", p)))).every((r) => r.status === "awaiting_address"), `${gmail.state.sent.length - beforeMove} sent`);

group("Asking for the address again waits while the mailbox is at its daily limit; the other fixed emails do not");
const pl = await addProspect(db, 63);
reply(pl, "Can we have a sample please?");
await cron();
let rl = await request("sample", pl);
await team("dina", "outreach_request_decide", rl.id, true);
startBudget(ENV);
await runRequestEmails(ENV);
reply(pl, "Thanks!");
await cron();
rl = await request("sample", pl);
ok("they thank us without an address: asking again is queued", rl.pending_email === "address_reask", JSON.stringify([rl.status, rl.pending_email]));
const plb = await addProspect(db, 64);
reply(plb, "Can we have a sample please?");
await cron();
const rlb = await request("sample", plb);
await team("dina", "outreach_request_decide", rlb.id, true);
const sentToday = (await one("select count(*)::int c from outreach_messages where mailbox_id = $1 and direction = 'outbound' and occurred_at > now() - interval '24 hours'", [IDS.mailbox])).c;
const mailboxLimits = await one("select daily_limit, warmup_enabled from outreach_mailboxes where id = $1", [IDS.mailbox]);
await db.query("update outreach_mailboxes set daily_limit = $2, warmup_enabled = false where id = $1", [IDS.mailbox, sentToday]);      // as many as it may send today, and it has sent that many
await db.query("update outreach_requests set email_due_at = now() - interval '1 minute' where id = $1", [rl.id]);      // asking again is due now (nothing has run in between)
const beforeLimit = gmail.state.sent.length;
startBudget(ENV);
const limitRun = await runRequestEmails(ENV);
rl = await request("sample", pl);
ok("at its daily limit: asking again stays queued (not claimed, not failed), while the first email to another person goes", gmail.state.sent.length === beforeLimit + 1 && (await request("sample", plb)).status === "awaiting_address" && rl.pending_email === "address_reask" && !rl.email_claimed_at && rl.email_attempts === 0 && !rl.email_error && limitRun.waiting === 1 && limitRun.failed === 0, JSON.stringify([gmail.state.sent.length - beforeLimit, rl.pending_email, limitRun]));
await db.query("update outreach_mailboxes set daily_limit = $2 where id = $1", [IDS.mailbox, sentToday + 2]);
startBudget(ENV);
await runRequestEmails(ENV);
ok("with room again, asking again goes", gmail.state.sent.length === beforeLimit + 2 && (await request("sample", pl)).address_requests_sent === 2);
await db.query("update outreach_mailboxes set daily_limit = $2, warmup_enabled = $3 where id = $1", [IDS.mailbox, mailboxLimits.daily_limit, mailboxLimits.warmup_enabled]);

group("The request budget: the emails wait for a run that has room");
const pb = await addProspect(db, 47);
reply(pb, "Can we have a sample please?");
await cron();
const rbud = await request("sample", pb);
await team("dina", "outreach_request_decide", rbud.id, true);
const beforeBudget = gmail.state.sent.length;
startBudget({ OUTREACH_SUBREQUEST_LIMIT: String(REQUEST_EMAILS_NEED - 1) });
const skipped = await runRequestEmails(ENV);
ok("a run with fewer than the needed requests left sends nothing and says why", skipped.skipped && gmail.state.sent.length === beforeBudget && requestsLeft() === REQUEST_EMAILS_NEED - 1, JSON.stringify(skipped));
ok("…and the email is still queued for the next run", (await request("sample", pb)).pending_email === "address_request");
const crowded = [];
for (let i = 50; i < 55; i++) {
  const p = await addProspect(db, i);
  reply(p, "Can we have a sample please?");
  crowded.push(p);
}
await cron();
for (const p of crowded) await team("dina", "outreach_request_decide", (await request("sample", p)).id, true);
const beforeCrowd = gmail.state.sent.length;
net.reset();
startBudget(ENV);
const crowdRun = await runRequestEmails(ENV);
ok("six waiting: at most three go in one run, the rest next minute, all within the request budget", gmail.state.sent.length === beforeCrowd + 3 && net.log.length <= 45, `${gmail.state.sent.length - beforeCrowd} sent, ${net.log.length} requests, ${JSON.stringify(crowdRun)}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
