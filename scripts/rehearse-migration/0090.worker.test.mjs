// The Worker's side of 0090, run against the REAL SQL of 0084, 0087, 0088 and 0090 (a scratch Postgres in memory) with Gmail played in memory
// (outreach-fakes.mjs): who Gmail vouches for (a reply nobody vouched for is kept and shown but raises nothing and steers no address), a bounce that
// is forged, a message the database refuses (left behind) next to trouble of the pass itself (not left behind), the count of tries at reading a reply's
// text, a message too big to read, hostile mail through a whole pass, an address that cannot go in a header, and the request budget.
// Nothing here touches the live database or the network. Run: node scripts/rehearse-migration/0090.worker.test.mjs
import { FIREBASE } from "./env.mjs";
import { IDS, SUBS, addProspect, buildOutreachEnv } from "./outreach-env.mjs";
import { AUTH_PASS, WORKER_ENV, installFakes } from "./outreach-fakes.mjs";
import { encryptSecret } from "../../worker/lib/outreach/crypto.js";
import { REQUEST_EMAILS_RUN_AT, runOutreachCron, shouldRunRequestEmails } from "../../worker/lib/outreach/index.js";
import { REQUEST_EMAILS_NEED } from "../../worker/lib/outreach/requests.js";
import { BODIES_MIN_LEFT, MAX_BODY_ATTEMPTS, fillReplyBodies } from "../../worker/lib/outreach/replyBodies.js";
import { serviceClient, startBudget } from "../../worker/lib/outreach/util.js";

const crash = (e) => { console.log("\nCRASH:", String(e?.message ?? e).slice(0, 600), e?.stack ? `\n${String(e.stack).split("\n").slice(1, 4).join("\n")}` : ""); process.exit(1); };
process.on("uncaughtException", crash);
process.on("unhandledRejection", crash);

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${String(detail).slice(0, 700)}` : ""); }
};
const group = (t) => console.log("\n" + t);

const db = await buildOutreachEnv();
const net = installFakes(db);
const gmail = net.gmail;
const ENV = WORKER_ENV;
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const one = async (sql, args) => (await rows(sql, args))[0];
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
const log = []; // the summary of every pass (the database keeps the last one only)
const summary = async () => (await one("select last_run_summary s, last_error e from outreach_worker_state")).s;
const cron = async () => { await runOutreachCron(ENV); log.push(await summary()); };
const total = (key, from = 0) => log.slice(from).reduce((n, s) => n + (s?.[key] ?? 0), 0);
const settle = async () => { for (let i = 0; i < 6; i++) { await cron(); if ((await one("select count(*)::int c from outreach_messages where kind = 'reply' and body is null and prospect_id is not null and body_attempts < 3")).c === 0) return; } };
const reply = (p, text, extra = {}) => gmail.deliver({ from: `${p.first_name} ${p.last_name} <${p.email}>`, threadId: p.thread, text, ...extra });
const message = (id) => one("select * from outreach_messages where gmail_message_id = $1", [id]);
const suppressed = (email) => one("select * from outreach_suppressions where value = $1", [email]);
const requestOf = (p, kind) => one("select * from outreach_requests where kind = $1 and contact_email = $2 order by created_at desc limit 1", [kind, p.email]);
const statusOf = async (table, id) => (await one(`select status from ${table} where id = $1`, [id])).status;
const cursor = async () => (await one("select gmail_history_id h from outreach_mailboxes where id = $1", [IDS.mailbox])).h;
const fullReads = (id) => gmail.state.requests.filter((r) => r.path === `/messages/${id}` && /format=full/.test(r.search)).length;
const metaReads = (id) => gmail.state.requests.filter((r) => r.path === `/messages/${id}` && /format=metadata/.test(r.search)).length;
const sentTo = (p) => db.query(
  `insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, sequence_id, step_position, direction, kind, from_email, to_email, subject, gmail_message_id, gmail_thread_id, occurred_at)
   values ($1, $2, $3, $4, 1, 'outbound', 'sequence', 'sam@kazi.test', $5, 'Hoodies', $6, $7, now() - interval '1 day')`, [IDS.mailbox, p.id, p.enrollment, IDS.sequence, p.email, `out-${p.id}`, p.thread]);
const b64url = (text) => Buffer.from(text).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("Who Gmail vouches for");
const p1 = await addProspect(db, 1), p2 = await addProspect(db, 2), p3 = await addProspect(db, 3), p4 = await addProspect(db, 4);
const ASK = "Yes please send prices for 200 hoodies with our embroidered logo";
const m1 = reply(p1, ASK);
const m2 = reply(p2, ASK, { auth: false });
const m3 = reply(p3, ASK, { auth: "mx.google.com; dkim=pass header.i=@evil.test; spf=pass smtp.mailfrom=a@evil.test; dmarc=fail (p=NONE sp=NONE dis=NONE) header.from=northbound3.test" });
const m4 = reply(p4, ASK, { auth: "mx.google.com; dkim=none; spf=none; dmarc=none" });
gmail.state.messages.get(m4).payload.headers.push({ name: "Authentication-Results", value: "mx.google.com; dkim=pass header.i=@northbound4.test; spf=pass smtp.mailfrom=anna4@northbound4.test; dmarc=pass header.from=northbound4.test" });
await settle();
let row = await message(m1);
ok("a reply Gmail vouched for is read as before: interested, wants prices, a request raised", row.intent === "interested" && row.wants.join() === "quote" && row.analysis && (await requestOf(p1, "quote"))?.status === "new");
for (const [label, id, p] of [["with no Authentication-Results at all", m2, p2], ["with DKIM and SPF passing for another domain and DMARC failing for the From address", m3, p3], ["where only a header further down (the sender's own) says pass", m4, p4]]) {
  row = await message(id);
  ok(`a reply ${label}: saved, matched to its prospect, as a reply`, row && row.kind === "reply" && row.prospect_id === p.id && row.direction === "inbound");
  ok("…with no reading of what it asks for (no intent, no wants, no analysis), before and after its text was read", row.intent === null && row.wants === null && row.analysis === null && row.analysed_at === null && row.analysis_source === null, JSON.stringify([row.intent, row.wants, row.analysis_source]));
  ok("…its text is read and kept, so it can be read in Mail", typeof row.body === "string" && row.body.startsWith("Yes please send prices"), JSON.stringify(row.body));
  ok("…no request is raised for it", !(await requestOf(p, "quote")) && !(await requestOf(p, "sample")));
  ok("…it still ends the follow ups, like any reply, and shows in the Replied folder", (await statusOf("outreach_enrollments", p.enrollment)) === "replied" && (await one("select in_replied from outreach_conversations where prospect_id = $1", [p.id])).in_replied === true);
}
ok("the run counts the replies nobody vouched for", total("unverified") === 3, JSON.stringify(log.map((s) => s.unverified)));

// a sample request: an address in a reply nobody vouched for does not become where the sample is posted
const ps = await addProspect(db, 5);
reply(ps, "Could we try a sample hoodie first please?");
await settle();
let rs = await requestOf(ps, "sample");
await team("dina", "outreach_request_decide", rs.id, true);
await cron();
rs = await requestOf(ps, "sample");
ok("(a sample request, accepted, and the email asking for the address has gone)", rs.status === "awaiting_address" && rs.address_requests_sent === 1, rs.status);
const ADDRESS_TEXT = "Sure! Here it is:\nAnna Kowalski\nUnit 4, Mill Lane\nManchester\nM4 5BA\nUnited Kingdom\n\nCheers";
reply(ps, ADDRESS_TEXT, { auth: false });
await settle();
rs = await requestOf(ps, "sample");
ok("an address in a reply nobody vouched for is not taken: the request is still waiting for one, with no address on it", rs.status !== "address_received" && rs.delivery === null && rs.delivery_message_id === null, JSON.stringify([rs.status, rs.delivery]));
reply(ps, ADDRESS_TEXT);
await settle();
rs = await requestOf(ps, "sample");
ok("the same words from a sender Gmail vouches for are", rs.status === "address_received" && rs.delivery?.postal_code === "M4 5BA", JSON.stringify([rs.status, rs.delivery]));

// opting out
const o1 = await addProspect(db, 6), o2 = await addProspect(db, 7), o3 = await addProspect(db, 8), o4 = await addProspect(db, 9);
gmail.deliver({ from: "Mallory <mallory@evil.test>", threadId: o1.thread, text: "Please unsubscribe me from all your emails", auth: false });
gmail.deliver({ from: "Colleague <colleague@northbound7.test>", threadId: o2.thread, text: "Please unsubscribe us from all your emails" });
gmail.deliver({ from: `Anna Kowalski <${o3.email}>`, threadId: o3.thread, text: "Please unsubscribe me from all your emails", auth: false });
gmail.deliver({ from: `Anna Kowalski <${o4.email}>`, threadId: o4.thread, text: "Hello, what lovely hoodies" });
await settle();
ok("a stranger writing in a prospect's thread, nobody vouching for them, cannot put the prospect on the do-not-contact list", !(await suppressed(o1.email)) && (await statusOf("outreach_prospects", o1.id)) === "replied");
ok("a colleague Gmail vouches for can (as before)", !!(await suppressed(o2.email)) && (await statusOf("outreach_prospects", o2.id)) === "unsubscribed");
ok("the prospect's own address can opt itself out even when nobody vouches for it (a person who asks to stop is stopped)", !!(await suppressed(o3.email)) && (await statusOf("outreach_prospects", o3.id)) === "unsubscribed");
ok("a plain reply opts nobody out", !(await suppressed(o4.email)));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("Opt-out words found further down the reply than its snippet (200 characters)");
const FAR = "Hello Sam, thank you for your email and for thinking of us. ".repeat(6) + "\n\nHonestly, please take me off your list and do not contact us again.";
const f1 = await addProspect(db, 71), f2 = await addProspect(db, 72), f3 = await addProspect(db, 73);
const idF1 = reply(f1, FAR);
const idF2 = gmail.deliver({ from: "Mallory <mallory@evil.test>", threadId: f2.thread, text: FAR, auth: false });
const idF3 = reply(f3, FAR, { auth: false });
await settle();
ok("(the words are past the snippet: nothing was suppressed when the reply came in)", !/take me off/.test((await message(idF1)).snippet));
ok("the prospect who wrote them is put on the do-not-contact list once the text is read, reason unsubscribed, and their status says so", (await suppressed(f1.email))?.reason === "unsubscribed" && /^Asked by email: Hello Sam/.test((await suppressed(f1.email)).note) && (await statusOf("outreach_prospects", f1.id)) === "unsubscribed");
ok("…the reply is read as a no, and no request is raised for it", (await message(idF1)).intent === "not_interested" && !(await requestOf(f1, "quote")) && !(await requestOf(f1, "sample")));
ok("the same words from a stranger nobody vouched for, in a prospect's thread, do not suppress the prospect", !(await suppressed(f2.email)) && (await statusOf("outreach_prospects", f2.id)) === "replied");
ok("from the prospect's own address, nobody vouching, they do", !!(await suppressed(f3.email)));
ok("the run counts them", total("bodyOptOuts") >= 3, JSON.stringify(log.map((s) => s.bodyOptOuts)));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("A bounce must be for an address this mailbox emailed");
const b1 = await addProspect(db, 11), b2 = await addProspect(db, 12);
await sentTo(b2);
const dsn = (email, from = "Mail Delivery Subsystem <mailer-daemon@googlemail.com>") => gmail.deliver({ from, threadId: `dsn-${email}`, subject: "Delivery Status Notification (Failure)", text: `Address not found. Your message wasn't delivered to ${email} because the address couldn't be found.`, headers: { "X-Failed-Recipients": email } });
dsn(b1.email, "Mail Delivery Subsystem <mailer-daemon@evil.test>");
dsn(b2.email);
const logAt = log.length;
await cron();
ok("mail that looks like a bounce for an address nobody emailed from this mailbox changes nothing (the message is kept)", (await statusOf("outreach_enrollments", b1.enrollment)) === "active" && !(await suppressed(b1.email)) && (await statusOf("outreach_prospects", b1.id)) === "contacted" && (await one("select count(*)::int c from outreach_messages where kind = 'bounce' and prospect_id = $1", [b1.id])).c === 1);
ok("a real bounce for an address it emailed yesterday bounces and suppresses, as before", (await statusOf("outreach_enrollments", b2.enrollment)) === "bounced" && (await suppressed(b2.email))?.reason === "bounced" && (await statusOf("outreach_prospects", b2.id)) === "bounced");
ok("the run counts only the real bounce", total("bounces", logAt) === 1, JSON.stringify(log.slice(logAt)));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("A message the database refuses is left behind; trouble of the pass itself is not");
const q = [];
for (let i = 21; i <= 23; i++) q.push(await addProspect(db, i));
const [idA, idB, idC] = q.map((p) => reply(p, "Yes please send prices"));
net.dbFail.push({ rpc: "outreach_record_inbound", status: 400, code: "22P05", message: "unsupported Unicode escape sequence \\u0000 cannot be converted to text" });
await cron();
ok("the first message the database refused (data exception 22P05) is skipped; the two after it are recorded", !(await message(idA)) && !!(await message(idB)) && !!(await message(idC)));
ok("the cursor moved past all three, so the skipped one is not fetched again", (await cursor()) === String(gmail.state.historyId), `${await cursor()} vs ${gmail.state.historyId}`);
let s = await summary();
ok("the run says so: one skipped, in its errors", s.skipped === 1 && s.errors.some((e) => /skipped a message/.test(e) && /22P05|unsupported Unicode/.test(e)), JSON.stringify(s));
await cron();
ok("…and the next pass leaves it alone", metaReads(idA) === 1 && !(await message(idA)));
ok("the mailbox goes on: its next send is not held up", (await one("select status from outreach_mailboxes where id = $1", [IDS.mailbox])).status === "active");

const t1 = await addProspect(db, 24);
const idT = reply(t1, "Yes please send prices");
const before = await cursor();
net.dbFail.push({ rpc: "outreach_record_inbound", status: 500, code: "08006", message: "connection failure" });
await cron();
ok("trouble that is not the message's (the database is down, 08006) skips nothing: not recorded, the cursor stays", !(await message(idT)) && (await cursor()) === before);
ok("…the mailbox says why", /connection failure/.test((await one("select last_error e from outreach_mailboxes where id = $1", [IDS.mailbox])).e ?? ""));
await cron();
ok("…and the next pass records it, and the cursor moves", !!(await message(idT)) && (await cursor()) === String(gmail.state.historyId));

const t2 = await addProspect(db, 25);
const idT2 = reply(t2, "Yes please send prices");
const before2 = await cursor();
net.dbFail.push({ rpc: "outreach_record_inbound", status: 500, message: "Too many subrequests" });
await cron();
ok("a pass that ran out of outgoing requests skips nothing either", !(await message(idT2)) && (await cursor()) === before2);
await cron();
ok("…it is recorded next time", !!(await message(idT2)));

const six = [];
for (let i = 26; i <= 31; i++) six.push(await addProspect(db, i));
const sixIds = six.map((p) => reply(p, "Yes please send prices"));
const before6 = await cursor();
for (let i = 0; i < 6; i++) net.dbFail.push({ rpc: "outreach_record_inbound", status: 400, code: "22021", message: "invalid byte sequence" });
await cron();
ok("six refused in one pass is more than any one message's fault: the pass stops, nothing is skipped for good", (await cursor()) === before6 && (await rows("select 1 from outreach_messages where gmail_message_id = any($1)", [sixIds])).length === 0);
await cron();
ok("…and the next pass records all six", (await rows("select 1 from outreach_messages where gmail_message_id = any($1)", [sixIds])).length === 6);

const odd = await addProspect(db, 32);
const idOdd = reply(odd, "Yes please send prices");
net.dbFail.push({ rpc: "outreach_record_inbound", status: 404, code: "42883", message: "function public.outreach_record_inbound(jsonb) does not exist" });
const beforeOdd = await cursor();
await cron();
ok("a function missing from the database (42883) is the pass's trouble, not the message's: nothing skipped", !(await message(idOdd)) && (await cursor()) === beforeOdd);
await cron();

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("A reply whose text cannot be read is tried three times, counted in the database, then left alone");
const w = await addProspect(db, 41);
const idW = reply(w, "Yes please send prices");
gmail.state.failGet.set(idW, 500);
await cron();
let wr = await message(idW);
ok("the first pass saves the reply and tries its text once: the count is 1, no text yet", wr.body === null && wr.body_attempts === 1 && fullReads(idW) === 1, JSON.stringify([wr.body, wr.body_attempts, fullReads(idW)]));
const mailboxRow = () => one("select * from outreach_mailboxes where id = $1", [IDS.mailbox]);
const readBodies = async (limit = "45") => { startBudget({ OUTREACH_SUBREQUEST_LIMIT: limit }); const out = {}; await fillReplyBodies(ENV, serviceClient(ENV), await mailboxRow(), "ya29.fake-access-token", out, true); return out; };
await readBodies();
await readBodies();
wr = await message(idW);
ok("two more tries: the count is 3", wr.body_attempts === 3 && fullReads(idW) === 3, JSON.stringify([wr.body_attempts, fullReads(idW)]));
for (let i = 0; i < 3; i++) await readBodies();
await cron();
wr = await message(idW);
ok("after that it is never asked for again (not by the passes, not by the extra looks), however many times they run", fullReads(idW) === 3 && wr.body_attempts === MAX_BODY_ATTEMPTS && wr.body === null, JSON.stringify([fullReads(idW), wr.body_attempts]));
ok("…and the request raised from its first words is untouched", !!(await requestOf(w, "quote")));

const crashing = await addProspect(db, 43);
const idCrash = reply(crashing, "Yes please send prices");
{
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init) => { if (String(input.url ?? input).includes(`/messages/${idCrash}?format=full`)) throw new TypeError("fetch failed"); return real(input, init); };
  try { await cron(); } finally { globalThis.fetch = real; }
}
const cr = await message(idCrash);
ok("a try is counted BEFORE the text is asked for: one that dies on the way (no answer at all from Gmail) still counts", cr && cr.body === null && cr.body_attempts === 1, JSON.stringify([cr?.body, cr?.body_attempts]));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("A message too big to read, and hostile mail through a whole pass");
const big = await addProspect(db, 51);
const idBig = reply(big, "Yes please send a quote for 150 hoodies. ".repeat(60_000));
await cron();
const bigRow = await message(idBig);
ok("a reply whose Gmail answer is over 1 MB: saved from its snippet, its text is the snippet, and it is never asked for again", bigRow.body === bigRow.snippet && fullReads(idBig) === 1 && bigRow.body.startsWith("Yes please send a quote for 150 hoodies"), JSON.stringify([bigRow.body?.slice(0, 60), fullReads(idBig)]));
ok("…the rules still read its snippet: a request was raised", (await requestOf(big, "quote"))?.status === "new");
await cron();
await cron();
ok("…later passes do not fetch it either", fullReads(idBig) === 1);

const hostile = await addProspect(db, 52);
const idH = gmail.deliver({ from: `Anna <${hostile.email}>`, threadId: hostile.thread, text: "x", subject: "-".repeat(40_000) + " unsubscribe" });
const msgH = gmail.state.messages.get(idH);
msgH.payload.mimeType = "multipart/alternative";
msgH.payload.parts = [{ mimeType: "text/html", headers: [{ name: "Content-Type", value: 'text/html; charset="UTF-8"' }], body: { size: 0, data: b64url("<".repeat(196_000)) } }];
msgH.payload.body = { size: 0 };
msgH.snippet = "Yes please send prices";
const hostile2 = await addProspect(db, 53);
const idH2 = reply(hostile2, " ".repeat(196_000) + "ok", { subject: "Re: prices" });
gmail.state.messages.get(idH2).snippet = "Yes please send prices";
const hostile3 = await addProspect(db, 54);
const idH3 = gmail.deliver({ from: "@".repeat(4_000), threadId: hostile3.thread, text: "Yes please send prices", subject: "x" });
const t0 = performance.now();
await settle();
const took = performance.now() - t0;
const hr = await message(idH);
ok("a 40,000-character subject, HTML of 196,000 '<': the pass is done in a few seconds in all", took < 6000, `${took.toFixed(0)} ms`);
ok("…the subject is stored cut to 300 characters, the reply is saved, its text (all '<': a less-than sign that opens no tag is text) is cut to 4,000", hr && hr.subject.length === 300 && typeof hr.body === "string" && hr.body.length <= 4000 && hr.body.startsWith("<<<<"), JSON.stringify([hr?.subject?.length, hr?.body?.length]));
ok("…the subject's last words, past the cut, opted nobody out", !(await suppressed(hostile.email)));
ok("196,000 spaces: saved; only the first 30,000 characters of a part are read, which are all spaces, so its text is its snippet", (await message(idH2)).body === "Yes please send prices", JSON.stringify((await message(idH2)).body));
ok("a From header of 4,000 '@' is no address: the message is ignored, not an error", !(await message(idH3)) && (await summary()).errors.length === 0, JSON.stringify(await summary()));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("An address that cannot go in a header fails its own send and nothing else");
const SEQ = "33333333-0000-0000-0000-0000000000a1";
await db.exec(`
  insert into outreach_sequences (id, name, status, mailbox_id, timezone, send_days, send_from, send_until)
    values ('${SEQ}', 'Hoodies, live', 'active', '${IDS.mailbox}', 'UTC', '{1,2,3,4,5,6,7}', '00:00', '23:59:59');
  insert into outreach_steps (sequence_id, position, wait_days, subject, body) values ('${SEQ}', 1, 0, 'Hello {{first_name|there}}', 'Hi {{first_name|there}}, we make hoodies.');
`);
const live = async (id, email, first, minutesAgo) => {
  const pid = `66666666-0000-0000-0000-${id}`;
  await db.query("insert into outreach_prospects (id, email, first_name, status) values ($1, $2, $3, 'new')", [pid, email, first]);
  const eid = (await one("insert into outreach_enrollments (sequence_id, prospect_id, mailbox_id, status, next_send_at) values ($1, $2, $3, 'active', now() - make_interval(mins => $4)) returning id", [SEQ, pid, IDS.mailbox, minutesAgo])).id;
  return { pid, eid };
};
const evil = await live("000000000001", "x>,<evil@example.com", "Eve", 10);
const fine = await live("000000000002", "dana@northbound-live.test", "Dana", 5);
await db.query("update outreach_mailboxes set next_send_at = now() - interval '1 minute' where id = $1", [IDS.mailbox]);
const sentBefore = gmail.state.sent.length;
await cron();
const ev = await one("select status, status_detail from outreach_enrollments where id = $1", [evil.eid]);
ok("the prospect whose address would add a recipient: that enrolment is in error, in plain words, with what to do", ev.status === "error" && /can't be used as an email address/.test(ev.status_detail) && /nothing was sent to it/.test(ev.status_detail) && /Correct the prospect's email address, then retry/.test(ev.status_detail), JSON.stringify(ev));
ok("…nothing went to either address in it", !gmail.state.sent.some((m) => /evil@example\.com|x>,/.test(m.raw)));
ok("…and the next email due, in the same pass, was sent", gmail.state.sent.length === sentBefore + 1 && /^To: Dana/m.test(gmail.state.sent.at(-1).raw.replace(/\r\n/g, "\n")) && (await statusOf("outreach_enrollments", fine.eid)) === "completed", `${gmail.state.sent.length - sentBefore} sent`);
ok("…the mailbox is fine, with no error held against it", (await one("select status, last_error from outreach_mailboxes where id = $1", [IDS.mailbox])).last_error === null);

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("The request budget with room for less");
ok("the emails a sample request sends are looked at from 15 requests left (they used to need 25)", REQUEST_EMAILS_RUN_AT === 15 && shouldRunRequestEmails(15) && shouldRunRequestEmails(40) && !shouldRunRequestEmails(14) && !shouldRunRequestEmails(0));
ok("…and requests.js's own allowance is the same 15, so a run with 15 left really sends", REQUEST_EMAILS_NEED === 15 && shouldRunRequestEmails(REQUEST_EMAILS_NEED));
ok("replies' text is read from 12 requests left (it used to need 36)", BODIES_MIN_LEFT === 12, String(BODIES_MIN_LEFT));
await db.exec("update outreach_messages set body = coalesce(snippet, '') where body is null and kind = 'reply'");
const r = [];
for (let i = 61; i <= 63; i++) {
  const p = await addProspect(db, i);
  const id = gmail.deliver({ from: `Anna <${p.email}>`, threadId: p.thread, text: `Yes please send prices for ${100 + i} hoodies. Thanks, Anna` });
  await db.query("insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, direction, kind, from_email, snippet, gmail_message_id, gmail_thread_id, analysis_source) values ($1, $2, $3, 'inbound', 'reply', $4, 'Yes please send prices', $5, $6, 'rules')", [IDS.mailbox, p.id, p.enrollment, p.email, id, p.thread]);
  r.push(id);
}
const bodyOf = async (id) => one("select body, body_attempts from outreach_messages where gmail_message_id = $1", [id]);
net.reset();
await readBodies(String(BODIES_MIN_LEFT - 1));
ok("with 11 requests left it does not start: not one request, nothing counted", net.log.length === 0 && (await Promise.all(r.map(bodyOf))).every((x) => x.body === null && x.body_attempts === 0));
net.reset();
await readBodies(String(BODIES_MIN_LEFT));
ok("with 12 left it reads one reply and no more (looking 2 requests, a reply 2): 4 requests, one try counted, the others untouched", net.log.length === 4 && (await Promise.all(r.map(bodyOf))).filter((x) => x.body !== null).length === 1 && (await Promise.all(r.map(bodyOf))).map((x) => x.body_attempts).sort().join() === "0,0,1", `${net.log.length} requests: ${JSON.stringify(await Promise.all(r.map(bodyOf)))}`);
net.reset();
await readBodies("45");
ok("with room for them all it reads the rest, two requests each and two to look", net.log.length === 2 + 2 * 2 && (await Promise.all(r.map(bodyOf))).every((x) => x.body !== null && x.body_attempts <= 1), `${net.log.length} requests`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
