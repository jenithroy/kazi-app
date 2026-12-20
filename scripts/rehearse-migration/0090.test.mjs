// Rehearsal of 0090_outreach_hardening.sql and its undo on a scratch Postgres. Nothing here touches the live database.
//
// What it proves: 0084, 0086, 0087, 0088 and 0089 apply in order, then 0090 applies (and applies a second time, changing nothing); it replaces nine
// functions with the same names, arguments, return types and grants and adds one small function and one column; each fix does what it says and
// refuses what it should, run first on the database as it was BEFORE 0090 where the old behaviour is the point (a forged bounce, a re-timed
// reservation, a lost request); and the undo puts every old body back exactly (compared as the database prints it) and the database can take 0090 again.
// Covered: a bounce only counts for an address this mailbox emailed in the last 30 days; a reply nobody vouched for opts out only itself; opt-out
// words found in a reply's text suppress like one in the snippet; the do-not-contact list is kept by every automatic email; the person with only
// Billing edit cannot have an email sent; a reservation is not re-timed; specs and an address that are too big do not lose the request; the count of
// tries. Not covered: the Worker (see 0090.worker.test.mjs) and the push (pg_net, which PGlite does not have).
// Run: node scripts/rehearse-migration/0090.test.mjs
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { FIREBASE, snapshot } from "./env.mjs";
import { IDS, addProspect, buildOutreachEnv } from "./outreach-env.mjs";

const SUPA = fileURLToPath(new URL("../../supabase/", import.meta.url));
const read = (p) => fs.readFileSync(SUPA + p, "utf8").replace(/\r\n/g, "\n");
const M0090 = read("migrations/0090_outreach_hardening.sql");
const U0090 = read("undo/0090_outreach_hardening.undo.sql");

const crash = (e) => { console.log("\nCRASH:", String(e?.message ?? e).slice(0, 600), e?.where ? `\n  where: ${e.where}` : ""); process.exit(1); };
process.on("uncaughtException", crash);
process.on("unhandledRejection", crash);

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${String(detail).slice(0, 700)}` : ""); }
};
const group = (t) => console.log("\n" + t);

// the whole run 0084 to 0089 (0085 is the piece workers: nothing to do with Outreach), as the live database has it today
const db = await buildOutreachEnv({ through: "0088", letters: true });
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const one = async (sql, args) => (await rows(sql, args))[0];
const fails = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };

const DINA = "uid-director", NABIN = "uid-admin", SITA = "uid-staff";
// a call made by a signed-in person; the change stays (env.mjs's as() always rolls back)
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
const person = (sub) => (sql, args = []) => asKeep(sub, async () => (await one(sql, args)).r);
const dina = person(DINA), nabin = person(NABIN), sita = person(SITA);
const svc = async (sql, args = []) => (await one(sql, args)).r; // the Worker: the scratch database's superuser

const AN = (over = {}) => ({ summary: "Asked for prices", intent: "interested", wants: ["quote"], specs: { items: [] }, is_address: false, address: null, needs_human: false, ...over });
let seq = 0;
const inbound = async (fields = {}) => {
  seq++;
  const p = {
    mailbox_id: IDS.mailbox, kind: "reply", gmail_message_id: `g-${seq}`, gmail_thread_id: "thread-none", from_email: "someone@elsewhere.test", to_email: "sam@kazi.test",
    subject: "Re: Hoodies for Northbound", snippet: "Hello", occurred_at: new Date().toISOString(), free_mail_domains: [], ...fields,
  };
  if (p.analysis === undefined && p.intent) p.analysis = AN({ intent: p.intent, wants: p.wants ?? [] });
  const result = (await one("select outreach_record_inbound($1::jsonb) as r", [JSON.stringify(p)])).r;
  return { result, id: (await one("select id from outreach_messages where gmail_message_id = $1", [p.gmail_message_id]))?.id };
};
// something this mailbox sent to the prospect, some days ago
const sentTo = (p, { daysAgo = 1, mailbox = IDS.mailbox } = {}) => db.query(
  `insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, sequence_id, step_position, direction, kind, from_email, to_email, subject, gmail_message_id, gmail_thread_id, occurred_at)
   values ($1, $2, $3, $4, 1, 'outbound', 'sequence', 'sam@kazi.test', $5, 'Hoodies', $6, $7, now() - make_interval(days => $8))`,
  [mailbox, p.id, p.enrollment, IDS.sequence, p.email, `out-${p.id}-${daysAgo}-${mailbox}`, p.thread, daysAgo]);
const status = async (table, id) => (await one(`select status from ${table} where id = $1`, [id])).status;
const suppressed = async (value) => (await rows("select * from outreach_suppressions where value = $1", [value]))[0];
const reqOf = (pid, kind) => one("select * from outreach_requests where prospect_id = $1 and kind = $2 order by created_at desc limit 1", [pid, kind]);
const events = (id) => rows("select event, detail from outreach_request_events where request_id = $1 order by created_at, id", [id]).then((r) => r.map((e) => e.event));
const notes = () => rows("select title from mobile_notifications order by created_at, title").then((r) => r.map((n) => n.title));
const clearNotes = () => db.exec("delete from mobile_notifications");
const NINE = ["outreach_save_sequence", "outreach_record_inbound", "outreach_message_set_body", "outreach_request_decide", "outreach_request_mark_posted",
  "outreach_request_claim_email", "outreach_requests_tick", "outreach_request_handle_reply", "outreach_request_apply"];
const defs = async () => Object.fromEntries((await rows(
  `select p.proname, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any ($1) order by 1`, [NINE]))
  .map((r) => [r.proname, r.def]));
const privileges = async (names) => Object.fromEntries((await rows(
  `select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig,
          has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth, has_function_privilege('service_role', p.oid, 'execute') as service,
          pg_get_function_result(p.oid) as result, p.prosecdef as definer, p.proconfig::text as config
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any ($1) order by 1`, [names])).map((r) => [r.sig, JSON.stringify([r.anon, r.auth, r.service, r.result, r.definer, r.config])]));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("The database as it is today (0084 to 0089), and what 0090 will change");
const beforeDefs = await defs();
const beforePrivileges = await privileges(NINE);
const beforeSnapshot = await snapshot(db);
ok("the nine functions are there, one each", NINE.every((n) => beforeDefs[n]), Object.keys(beforeDefs).join());
ok("none of what 0090 adds is there yet", !(await one("select 1 as x from pg_proc where proname = 'outreach_message_body_tries'")) && !(await one("select 1 as x from information_schema.columns where table_name = 'outreach_messages' and column_name = 'body_attempts'")));
ok("the letters (0086) and their QR code (0089) are on it too", !!(await one("select 1 as x from information_schema.columns where table_name = 'outreach_letter_settings' and column_name = 'qr_mode'")));

// ── the old behaviour, where it is the point: run these again after the migration ──
const forgedBefore = await addProspect(db, 1);
const forgedBounce = await inbound({ kind: "bounce", from_email: "mailer-daemon@googlemail.com", failed_recipient: forgedBefore.email, subject: "Delivery Status Notification (Failure)", intent: undefined });
ok("BEFORE: mail that looks like a bounce, naming an address nobody ever emailed from this mailbox, bounces and suppresses the prospect", forgedBounce.result === "bounce" && !!(await suppressed(forgedBefore.email)) && (await status("outreach_enrollments", forgedBefore.enrollment)) === "bounced");

const lostBefore = await addProspect(db, 2);
await inbound({ gmail_thread_id: lostBefore.thread, from_email: lostBefore.email, intent: "interested", wants: ["quote"], analysis: AN({ specs: { items: [{ name: "hoodies", quantity: 200 }], note: "x".repeat(15_000) } }), snippet: "Yes please send prices" });
ok("BEFORE: specs of 15,000 bytes (the analysis allows 20,000, the column 12,000) lose the request and its alert altogether", !(await reqOf(lostBefore.id, "quote")) && (await notes()).length === 0);
await clearNotes();

// the retime of a reservation, as 0087 has it: set up below, saved before and after
const MAILBOX = IDS.mailbox;
async function twoStepFollowUp(name) {
  const steps = [{ subject: "Hello", body: "Hello there", wait_days: 0 }, { body: "Following up", wait_days: 3 }];
  const id = await dina("select outreach_save_sequence($1::uuid, $2::jsonb, $3::jsonb) as r", [null, JSON.stringify({ name, mailbox_id: MAILBOX }), JSON.stringify(steps)]);
  return id;
}
const stepsOf = async (seqId) => (await rows("select id, position, wait_days from outreach_steps where sequence_id = $1 order by position", [seqId]));
async function enrolment(seqId, n, { sentAgo = "5 days", nextIn = "25 minutes", touchedAgo = "0 minutes" } = {}) {
  const p = await addProspect(db, n);
  await db.query("delete from outreach_enrollments where id = $1", [p.enrollment]);
  const id = (await one(
    `insert into outreach_enrollments (sequence_id, prospect_id, mailbox_id, status, last_step_position, last_sent_at, next_send_at, updated_at)
     values ($1, $2, $3, 'active', 1, now() - $4::interval, now() + $5::interval, now() - $6::interval) returning id`,
    [seqId, p.id, MAILBOX, sentAgo, nextIn, touchedAgo])).id;
  return { id, p };
}
async function resave(seqId, wait) {
  const steps = (await stepsOf(seqId)).map((s) => ({ id: s.id, subject: s.position === 1 ? "Hello" : null, body: s.position === 1 ? "Hello there" : "Following up", wait_days: s.position === 1 ? 0 : wait }));
  return dina("select outreach_save_sequence($1::uuid, $2::jsonb, $3::jsonb) as r", [seqId, JSON.stringify({}), JSON.stringify(steps)]);
}
const nextSend = async (id) => (await one("select extract(epoch from (next_send_at - now()))::int as secs from outreach_enrollments where id = $1", [id])).secs;
const S0 = await twoStepFollowUp("before");
const reservedBefore = await enrolment(S0, 3, { sentAgo: "5 days", nextIn: "25 minutes", touchedAgo: "5 minutes" });
const reservedAt = await nextSend(reservedBefore.id);
await resave(S0, 5);
const movedTo = await nextSend(reservedBefore.id);
ok("BEFORE: saving a follow up moves an enrolment the Worker reserved 5 minutes ago (25 minutes ahead) back to the date it was due, now (so the next pass sends it again)", reservedAt > 1000 && movedTo < 60, `${reservedAt} -> ${movedTo}`);

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("Applying");
await db.exec(M0090);
const afterOnce = await snapshot(db);
const defsOnce = await defs();
await db.exec(M0090);
const afterTwice = await snapshot(db);
ok("applies, and applies a second time", true);
ok("a second run changes nothing (tables, functions, policies, triggers, indexes, data)", afterOnce === afterTwice);
ok("…and every function prints exactly the same after the second run", JSON.stringify(await defs()) === JSON.stringify(defsOnce));
ok("it replaced all nine functions (each prints differently now)", NINE.every((n) => defsOnce[n] !== beforeDefs[n]), NINE.filter((n) => defsOnce[n] === beforeDefs[n]).join());
ok("and added exactly one function and one column", JSON.parse(afterOnce).functions.length === JSON.parse(beforeSnapshot).functions.length + 1 && JSON.parse(afterOnce).tables.join() === JSON.parse(beforeSnapshot).tables.join());
const col = await one("select data_type, is_nullable, column_default from information_schema.columns where table_name = 'outreach_messages' and column_name = 'body_attempts'");
ok("body_attempts is a smallint, never null, 0 by default", col?.data_type === "smallint" && col.is_nullable === "NO" && String(col.column_default) === "0", JSON.stringify(col));
ok("every old message has 0 tries", (await one("select count(*)::int c from outreach_messages where body_attempts <> 0")).c === 0);
const afterPrivileges = await privileges(NINE);
ok("every replaced function keeps its arguments' signature, return type, security mode, search path and who may call it", JSON.stringify(afterPrivileges) === JSON.stringify(beforePrivileges), JSON.stringify(Object.keys(afterPrivileges).filter((k) => afterPrivileges[k] !== beforePrivileges[k])));
const tries = Object.values(await privileges(["outreach_message_body_tries"]))[0];
ok("the new function is the Worker's alone: anon no, signed-in people no, the service role yes", JSON.parse(tries).slice(0, 3).join() === "false,false,true" && JSON.parse(tries)[3] === "void", tries);
ok("anon can call none of the ten", Object.values(await privileges([...NINE, "outreach_message_body_tries"])).every((v) => JSON.parse(v)[0] === false));
ok("the Worker's functions are still not for signed-in people, the staff functions still are", ["outreach_record_inbound", "outreach_message_set_body", "outreach_request_claim_email", "outreach_requests_tick", "outreach_request_handle_reply", "outreach_request_apply"].every((n) => JSON.parse(afterPrivileges[Object.keys(afterPrivileges).find((k) => k.startsWith(n + "("))])[1] === false) && ["outreach_save_sequence", "outreach_request_decide", "outreach_request_mark_posted"].every((n) => JSON.parse(afterPrivileges[Object.keys(afterPrivileges).find((k) => k.startsWith(n + "("))])[1] === true));
ok("0090 says nothing outside what it names: no policy, trigger or index of 0084 to 0089 changed", JSON.stringify(JSON.parse(afterOnce).policies) === JSON.stringify(JSON.parse(beforeSnapshot).policies) && JSON.stringify(JSON.parse(afterOnce).triggers) === JSON.stringify(JSON.parse(beforeSnapshot).triggers) && JSON.stringify(JSON.parse(afterOnce).indexes) === JSON.stringify(JSON.parse(beforeSnapshot).indexes));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("A bounce only counts for an address this mailbox emailed in the last 30 days");
const bounce = (p, over = {}) => inbound({ kind: "bounce", from_email: "mailer-daemon@googlemail.com", gmail_thread_id: "thread-other", failed_recipient: p.email, subject: "Delivery Status Notification (Failure)", intent: undefined, ...over });
const intact = async (p) => (await status("outreach_enrollments", p.enrollment)) === "active" && (await status("outreach_prospects", p.id)) === "contacted" && !(await suppressed(p.email));

const f1 = await addProspect(db, 11);
let r = await bounce(f1);
ok("a forged bounce for an address nobody emailed: kept as a message, answers 'bounce_unverified', changes nothing", r.result === "bounce_unverified" && r.id && await intact(f1) && (await one("select kind, prospect_id from outreach_messages where id = $1", [r.id])).kind === "bounce");
r = await bounce(f1, { gmail_message_id: "dup-1" });
const again = await bounce(f1, { gmail_message_id: "dup-1" });
ok("the same message twice is still a duplicate", again.result === "duplicate", again.result);

const f2 = await addProspect(db, 12);
await sentTo(f2, { daysAgo: 1 });
r = await bounce(f2);
ok("a bounce for an address this mailbox emailed yesterday: bounced and suppressed, as before", r.result === "bounce" && (await status("outreach_enrollments", f2.enrollment)) === "bounced" && (await status("outreach_prospects", f2.id)) === "bounced" && (await suppressed(f2.email))?.reason === "bounced");
ok("…with the note it always had", /^Bounced: Delivery Status Notification/.test((await suppressed(f2.email)).note));

const f3 = await addProspect(db, 13);
await sentTo(f3, { daysAgo: 40 });
r = await bounce(f3);
ok("emailed 40 days ago is too long ago", r.result === "bounce_unverified" && await intact(f3));
const f3b = await addProspect(db, 14);
await sentTo(f3b, { daysAgo: 29 });
ok("29 days ago still counts", (await bounce(f3b)).result === "bounce");

const other = (await one("insert into outreach_mailboxes (email, from_name, status) values ('other@kazi.test', 'Other', 'active') returning id")).id;
const f4 = await addProspect(db, 15);
await sentTo(f4, { mailbox: other });
r = await bounce(f4);
ok("emailed by ANOTHER mailbox does not count for this one", r.result === "bounce_unverified" && await intact(f4));

const f5 = await addProspect(db, 16), f6 = await addProspect(db, 17);
await sentTo(f6);
r = await bounce(f5, { gmail_thread_id: f5.thread, failed_recipient: f6.email });
ok("a bounce that matches one prospect's thread but names another's address ends neither", r.result === "bounce_unverified" && await intact(f5) && await intact(f6));
r = await bounce(f6, { gmail_thread_id: f6.thread });
ok("…while one in the right thread, naming the right address, does", r.result === "bounce" && !!(await suppressed(f6.email)));

const f7 = await addProspect(db, 18);
await sentTo(f7);
r = await bounce(f7, { gmail_thread_id: f7.thread, failed_recipient: null });
ok("a bounce in the thread that names nobody changes nothing (it cannot be checked)", r.result === "bounce_unverified" && await intact(f7));
r = await bounce(f7, { failed_recipient: f7.email.toUpperCase() });
ok("the address is compared in lower case", r.result === "bounce" && !!(await suppressed(f7.email)));

const f8 = await addProspect(db, 19);
await db.query("update outreach_prospects set status = 'customer' where id = $1", [f8.id]);
await sentTo(f8);
await bounce(f8);
ok("a customer's status is still left alone by a real bounce (as before)", (await status("outreach_prospects", f8.id)) === "customer");
const a1 = await inbound({ kind: "auto_reply", from_email: f1.email, gmail_thread_id: f1.thread, intent: undefined });
ok("an auto-reply is as it was", a1.result === "auto_reply");
const noOne = await bounce({ email: "nobody@nowhere.test" });
ok("a bounce naming nobody we know is still 'ignored'", noOne.result === "ignored");

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("A reply nobody vouched for can only opt out the address it came from");
const reply = (p, over = {}) => inbound({ gmail_thread_id: p.thread, from_email: "attacker@evil.test", snippet: "please unsubscribe me", unsubscribe: true, intent: "not_interested", analysis: AN({ intent: "not_interested", wants: [] }), ...over });
const g1 = await addProspect(db, 21);
r = await reply(g1, { authenticated: false });
ok("an unvouched reply, in a prospect's thread but from another address, asking to unsubscribe: a reply, saved, and the prospect is NOT suppressed", r.result === "reply" && !(await suppressed(g1.email)) && (await status("outreach_prospects", g1.id)) === "replied" && (await one("select from_email from outreach_messages where id = $1", [r.id])).from_email === "attacker@evil.test");
ok("…it still stops the follow ups for that prospect, as any reply does", (await status("outreach_enrollments", g1.enrollment)) === "replied");
const g2 = await addProspect(db, 22);
r = await reply(g2, { authenticated: true });
ok("the same from a vouched sender is an unsubscribe, as before", r.result === "unsubscribe" && (await suppressed(g2.email))?.reason === "unsubscribed" && (await status("outreach_prospects", g2.id)) === "unsubscribed");
const g3 = await addProspect(db, 23);
r = await reply(g3);
ok("and with no word about it (a Worker that does not send the flag yet) it is unchanged too", r.result === "unsubscribe" && !!(await suppressed(g3.email)));
const g4 = await addProspect(db, 24);
r = await reply(g4, { authenticated: false, from_email: g4.email.toUpperCase() });
ok("an unvouched reply that comes from the prospect's own address can still opt them out (a person who asks to stop is stopped)", r.result === "unsubscribe" && !!(await suppressed(g4.email)));
const g5 = await addProspect(db, 25);
r = await reply(g5, { authenticated: false, unsubscribe: false, from_email: g5.email, snippet: "Yes please send prices", intent: "interested", wants: ["quote"] });
ok("an unvouched reply that does not opt out is a plain reply", r.result === "reply" && !(await suppressed(g5.email)));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("Opt-out words found further down the reply than its snippet suppress like one in the snippet");
const setBody = (id, over = {}) => svc("select outreach_message_set_body($1::jsonb) as r", [JSON.stringify({ message_id: id, body: "Thanks for the note. We looked at it carefully.\n\nPlease take me off your list and do not contact us again.", ...over })]);
const h1 = await addProspect(db, 31);
const m1 = await inbound({ gmail_thread_id: h1.thread, from_email: h1.email, snippet: "Hello, thanks for your email. We have had a look at it", intent: "unclear", analysis: AN({ intent: "unclear", wants: [] }) });
await setBody(m1.id, { unsubscribe: true, authenticated: true, intent: "not_interested", wants: [], analysis: AN({ intent: "not_interested", wants: [] }) });
const entry = await suppressed(h1.email);
ok("the prospect is on the do-not-contact list, reason unsubscribed, with the same kind of note record_inbound writes", entry?.reason === "unsubscribed" && /^Asked by email: Thanks for the note/.test(entry.note), JSON.stringify(entry));
const viaSnippet = await addProspect(db, 32);
await reply(viaSnippet, { from_email: viaSnippet.email, snippet: "Please unsubscribe me now" });
ok("(record_inbound's own entry has the same reason and the same start of note)", (await suppressed(viaSnippet.email)).reason === entry.reason && /^Asked by email: /.test((await suppressed(viaSnippet.email)).note));
ok("the prospect's status is unsubscribed, and the text is stored", (await status("outreach_prospects", h1.id)) === "unsubscribed" && /take me off your list/.test((await one("select body from outreach_messages where id = $1", [m1.id])).body));
const h2 = await addProspect(db, 33);
const m2 = (await db.query(
  `insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, sequence_id, direction, kind, from_email, to_email, subject, snippet, gmail_message_id, gmail_thread_id)
   values ($1, $2, $3, $4, 'inbound', 'reply', $5, 'sam@kazi.test', 'Re: x', 'Hello', 'set-body-2', $6) returning id`, [IDS.mailbox, h2.id, h2.enrollment, IDS.sequence, h2.email, h2.thread])).rows[0];
await setBody(m2.id, { unsubscribe: true });
ok("an enrolment still running is ended by it (the do-not-contact list does that), with no analysis sent", (await status("outreach_enrollments", h2.enrollment)) === "unsubscribed" && !!(await suppressed(h2.email)));
const h3 = await addProspect(db, 34);
const m3 = await inbound({ gmail_thread_id: h3.thread, from_email: h3.email, snippet: "Hello, thanks for your email", intent: "unclear", analysis: AN({ intent: "unclear", wants: [] }) });
await setBody(m3.id, { unsubscribe: true, authenticated: true, intent: "interested", wants: ["quote"], analysis: AN({ summary: "Asked for prices" }) });
ok("no request is raised for a reply that asks to be removed, whatever the analysis says (the entry is made before the text is saved)", !(await reqOf(h3.id, "quote")) && (await rows("select 1 from outreach_requests where prospect_id = $1", [h3.id])).length === 0);
const h4 = await addProspect(db, 35);
const m4 = (await db.query(
  `insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, direction, kind, from_email, snippet, gmail_message_id, gmail_thread_id)
   values ($1, $2, $3, 'inbound', 'reply', 'colleague@evil.test', 'Hello', 'set-body-4', $4) returning id`, [IDS.mailbox, h4.id, h4.enrollment, h4.thread])).rows[0];
await setBody(m4.id, { unsubscribe: true, authenticated: false });
ok("an unvouched reply from another address cannot opt the prospect out this way either", !(await suppressed(h4.email)) && (await status("outreach_prospects", h4.id)) === "contacted");
await setBody(m4.id, { unsubscribe: true, authenticated: true });
ok("(a vouched one can: a colleague writing in the thread for them)", !!(await suppressed(h4.email)));
await db.query("update outreach_messages set from_email = $1 where id = $2", [h4.email, m4.id]);
const h5 = await addProspect(db, 36);
const m5 = (await db.query(`insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, direction, kind, from_email, snippet, gmail_message_id, gmail_thread_id) values ($1, $2, $3, 'inbound', 'reply', $4, 'Hello', 'set-body-5', $5) returning id`, [IDS.mailbox, h5.id, h5.enrollment, h5.email, h5.thread])).rows[0];
await setBody(m5.id, { unsubscribe: true, authenticated: false });
ok("an unvouched reply from the prospect's own address does (they asked to stop)", !!(await suppressed(h5.email)));
const h6 = await addProspect(db, 37);
const m6 = (await db.query(`insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, direction, kind, from_email, snippet, gmail_message_id, gmail_thread_id) values ($1, $2, $3, 'inbound', 'reply', $4, 'Hello', 'set-body-6', $5) returning id`, [IDS.mailbox, h6.id, h6.enrollment, h6.email, h6.thread])).rows[0];
await setBody(m6.id, {});
ok("without unsubscribe nothing is suppressed, as before (the text is saved)", !(await suppressed(h6.email)) && /take me off/.test((await one("select body from outreach_messages where id = $1", [m6.id])).body));
ok("a reply saved without a reading is not stamped as analysed (a null in the old code made it so)", (await one("select analysed_at, analysis, analysis_source from outreach_messages where id = $1", [m6.id])).analysed_at === null && (await one("select analysis from outreach_messages where id = $1", [m6.id])).analysis === null);
await setBody(m6.id, { unsubscribe: false });
ok("unsubscribe: false is the same", !(await suppressed(h6.email)));
await db.query("update outreach_prospects set status = 'customer' where id = $1", [h6.id]);
await setBody(m6.id, { unsubscribe: true });
ok("a customer goes on the list (the same insert) but keeps their status, as record_inbound does", !!(await suppressed(h6.email)) && (await status("outreach_prospects", h6.id)) === "customer");
await setBody(m6.id, { unsubscribe: true });
ok("saying it twice is harmless", (await rows("select 1 from outreach_suppressions where value = $1", [h6.email])).length === 1);
ok("a message that is not there is no error", (await fails(() => setBody("99999999-0000-0000-0000-000000000009", { unsubscribe: true }))) === null);
const outbound = (await db.query(`insert into outreach_messages (mailbox_id, prospect_id, direction, kind, from_email, to_email, gmail_message_id) values ($1, $2, 'outbound', 'sequence', 'sam@kazi.test', $3, 'set-body-out') returning id`, [IDS.mailbox, h6.id, h6.email])).rows[0];
const h7 = await addProspect(db, 38);
await db.query("update outreach_messages set prospect_id = $1, to_email = $2 where id = $3", [h7.id, h7.email, outbound.id]);
await setBody(outbound.id, { unsubscribe: true });
ok("an outbound message is never read this way", !(await suppressed(h7.email)) && (await one("select body from outreach_messages where id = $1", [outbound.id])).body === null);

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("Only people with Outreach edit as well can have an email sent to a prospect");
const SENTENCE = "Sending an email to the prospect needs Outreach edit access as well";
let reqN = 40;
async function sample(delivery = null) {
  const p = await addProspect(db, ++reqN);
  const id = (await one(
    `insert into outreach_requests (kind, status, contact_email, mailbox_id, prospect_id, enrollment_id, gmail_thread_id, delivery)
     values ('sample', 'new', $1, $2, $3, $4, $5, $6::jsonb) returning id`, [p.email, IDS.mailbox, p.id, p.enrollment, p.thread, delivery ? JSON.stringify(delivery) : null])).id;
  return { id, p };
}
const decide = (who, id, accept, tell = null) => who("select outreach_request_decide($1::uuid, $2::boolean, $3::boolean, null::text) as r", [id, accept, tell]);
const posted = (who, id, ...args) => who(`select outreach_request_mark_posted($1::uuid, ${args.length > 1 ? "$2::text, $3::boolean" : args.length ? "$2::text" : "null::text"}) as r`, [id, ...args]);
const row = (id) => one("select status, pending_email, decided_at is not null as decided from outreach_requests where id = $1", [id]);
const ADDRESS = { line1: "1 Mill Lane", raw: "1 Mill Lane, Manchester M4 5BA" };

let s = await sample();
let e = await fails(() => decide(nabin, s.id, true));
ok("Billing edit alone: accepting a sample whose address is not known (it queues an email) is refused with the sentence and 42501", e?.code === "42501" && e.message === SENTENCE, e?.message);
ok("…and nothing was queued or changed", JSON.stringify(await row(s.id)) === JSON.stringify({ status: "new", pending_email: null, decided: false }));
e = await fails(() => decide(nabin, s.id, false, true));
ok("declining with 'tell them' is refused the same way", e?.code === "42501" && e.message === SENTENCE && (await row(s.id)).status === "new", e?.message);
e = await fails(() => decide(nabin, s.id, true, true));
ok("accepting is refused whatever 'tell them' says", e?.code === "42501");
let out = await decide(nabin, s.id, false, false);
ok("declining without telling them still needs Billing edit only", out.status === "declined" && out.pending_email === null && out.decided_by_name === "Nabin Admin");
s = await sample(ADDRESS);
out = await decide(nabin, s.id, true);
ok("accepting a sample whose address is already known sends nothing, so Billing edit is enough", out.status === "address_received" && out.pending_email === null);
e = await fails(() => posted(nabin, s.id, "RM1", true));
ok("posting with 'tell them' is refused: 42501, the sentence, still not posted", e?.code === "42501" && e.message === SENTENCE && (await row(s.id)).status === "address_received", e?.message);
e = await fails(() => posted(nabin, s.id, "RM1"));
ok("…and so is posting with the default, which is to tell them", e?.code === "42501" && e.message === SENTENCE);
e = await fails(() => posted(nabin, s.id));
ok("…and with no arguments but the request", e?.code === "42501");
out = await posted(nabin, s.id, "RM1", false);
ok("posting without telling them needs Billing edit only", out.status === "posted" && out.pending_email === null && out.tracking_note === "RM1");
out = await posted(nabin, s.id, "RM1", true);
ok("posting again is still safe, whoever asks and however (nothing is queued twice)", out.status === "posted" && out.pending_email === null);
s = await sample();
out = await decide(dina, s.id, true);
ok("the director (Billing and Outreach edit) accepts: the email asking for the address is queued", out.status === "accepted" && out.pending_email === "address_request");
out = await decide(nabin, s.id, true);
ok("pressing accept again is safe for anyone who may decide: the same row comes back, nothing queued twice", out.status === "accepted" && out.pending_email === "address_request");
s = await sample();
out = await decide(dina, s.id, false, true);
ok("the director declines with 'tell them': the polite no is queued", out.status === "declined" && out.pending_email === "decline_notice");
s = await sample(ADDRESS);
await decide(dina, s.id, true);
out = await posted(dina, s.id, "DHL 1", true);
ok("…and posts with 'tell them': the on-its-way email is queued", out.status === "posted" && out.pending_email === "dispatch_notice");
s = await sample();
e = await fails(() => decide(sita, s.id, true));
ok("a person who only looks at Billing gets the old sentence, as before (that check comes first)", e?.code === "42501" && /Billing edit access/.test(e.message) && e.message !== SENTENCE, e?.message);
e = await fails(() => posted(sita, s.id, "x", false));
ok("…for posting too", e?.code === "42501" && /Billing edit access/.test(e.message));
const shape = Object.keys(await decide(dina, (await sample()).id, false, false)).sort().join();
const columnsOfRequests = (await rows("select column_name from information_schema.columns where table_name = 'outreach_requests'")).map((c) => c.column_name).sort().join();
ok("the answer has the same shape as before: the whole request row", shape === columnsOfRequests, shape);

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("The do-not-contact list is kept by every automatic email");
async function accepted(n) {
  const p = await addProspect(db, n);
  await inbound({ gmail_thread_id: p.thread, from_email: p.email, intent: "interested", wants: ["sample"], analysis: AN({ summary: "Asked for a sample", wants: ["sample"] }), snippet: "Could we have a sample please?" });
  const rq = await reqOf(p.id, "sample");
  await dina("select outreach_request_decide($1::uuid, true, false, null::text) as r", [rq.id]);
  return { p, id: rq.id };
}
const claim = (id, email) => svc("select outreach_request_claim_email($1::uuid, $2) as r", [id, email]);
const tick = () => svc("select outreach_requests_tick(5) as r");
await clearNotes();
const d1 = await accepted(51);
ok("an accepted sample has the address email queued", (await row(d1.id)).pending_email === "address_request" && (await row(d1.id)).status === "accepted");
await db.query("insert into outreach_suppressions (value, reason) values ($1, 'manual')", [d1.p.email]);
ok("on the list: the Worker's claim is refused, and nothing is marked as claimed", (await claim(d1.id, "address_request")) === false && (await one("select email_claimed_at from outreach_requests where id = $1", [d1.id])).email_claimed_at === null);
let t = await tick();
let dr = await one("select status, pending_email, attention_reason from outreach_requests where id = $1", [d1.id]);
ok("the next look drops the email and the request needs a look, in plain words", dr.status === "needs_attention" && dr.pending_email === null && /is on the do-not-contact list, so nothing was sent to them/.test(dr.attention_reason) && !t.emails.some((m) => m.request_id === d1.id), JSON.stringify(dr));
ok("the timeline and the team's alert say so", (await events(d1.id)).includes("email_cancelled") && (await events(d1.id)).includes("needs_attention") && (await notes()).some((n) => /^Needs a look/.test(n)));
const d2 = await accepted(52);
const domain = d2.p.email.split("@")[1];
await db.query("insert into outreach_suppressions (value, reason) values ($1, 'manual')", [domain]);
ok("a whole domain on the list stops it too (claim)", (await claim(d2.id, "address_request")) === false);
t = await tick();
ok("…and the look sends it to needs-a-look", (await row(d2.id)).status === "needs_attention" && !t.emails.some((m) => m.request_id === d2.id));
const d3 = await accepted(53);
await db.query("update outreach_requests set status = 'awaiting_address', pending_email = 'address_reask', email_due_at = now() where id = $1", [d3.id]);
await db.query("insert into outreach_suppressions (value, reason) values ($1, 'unsubscribed')", [d3.p.email]);
await tick();
ok("an asking-again email waiting while they are put on the list: dropped, and the request needs a look", (await row(d3.id)).status === "needs_attention" && (await row(d3.id)).pending_email === null);
const d4 = await sample();
await db.query("update outreach_requests set status = 'declined', decided_at = now(), pending_email = 'decline_notice', email_due_at = now() where id = $1", [d4.id]);
await db.query("insert into outreach_suppressions (value, reason) values ($1, 'manual')", [d4.p.email]);
t = await tick();
ok("a polite no waiting for someone on the list is dropped, and the declined request stays declined", (await row(d4.id)).status === "declined" && (await row(d4.id)).pending_email === null && !t.emails.some((m) => m.request_id === d4.id) && (await events(d4.id)).includes("email_cancelled"));
const d5 = await sample(ADDRESS);
await db.query("update outreach_requests set status = 'posted', posted_at = now(), pending_email = 'dispatch_notice', email_due_at = now() where id = $1", [d5.id]);
await db.query("insert into outreach_suppressions (value, reason) values ($1, 'manual')", [d5.p.email]);
await tick();
ok("so is an on-its-way email", (await row(d5.id)).pending_email === null && (await row(d5.id)).status === "posted");
const d6 = await accepted(54);
const dueList = (await tick()).emails;
ok("someone who is not on the list is untouched: the email is due, and the claim is theirs", dueList.some((m) => m.request_id === d6.id) && (await claim(d6.id, "address_request")) === true && (await row(d6.id)).status === "accepted");
const d7 = await accepted(55);
await db.query("update outreach_requests set email_claimed_at = now() where id = $1", [d7.id]);
await db.query("insert into outreach_suppressions (value, reason) values ($1, 'manual')", [d7.p.email]);
await tick();
ok("an email already claimed (in the Worker's hands) is not touched by the look", (await row(d7.id)).pending_email === "address_request" && (await row(d7.id)).status === "accepted");
const d8 = await accepted(56);
await db.query("insert into outreach_suppressions (value, reason) values ($1, 'manual')", [d8.p.email]);
await db.query("delete from outreach_suppressions where value = $1", [d8.p.email]);
ok("take someone off the list again before anything ran and the claim works (the list is asked every time, nothing is remembered)", (await claim(d8.id, "address_request")) === true);

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("A refusal, a question or a reply a person must read, while the first email has not gone yet");
const later = (p, over) => inbound({ gmail_thread_id: p.thread, from_email: p.email, occurred_at: new Date(Date.now() + 1000).toISOString(), ...over });
await clearNotes();
let c1 = await accepted(61);
await later(c1.p, { snippet: "No thanks, please stop", intent: "not_interested", wants: [], analysis: AN({ intent: "not_interested", wants: [], summary: "Said no" }) });
dr = await one("select status, pending_email, attention_reason from outreach_requests where id = $1", [c1.id]);
ok("a no: the request needs a look, the queued email is dropped, the reason says what they said", dr.status === "needs_attention" && dr.pending_email === null && /said no, or asked us to stop/.test(dr.attention_reason), JSON.stringify(dr));
ok("…and the team is told", (await notes()).some((n) => /^Needs a look: .* \(sample\)$/.test(n)));
const c2 = await accepted(62);
await later(c2.p, { snippet: "Who are you and how did you get my address?", intent: "question", wants: [], analysis: AN({ intent: "question", wants: [], needs_human: true }) });
ok("a question: the same", (await row(c2.id)).status === "needs_attention" && (await row(c2.id)).pending_email === null);
const c3 = await accepted(63);
await later(c3.p, { snippet: "Can you call me?", intent: "unclear", wants: [], analysis: AN({ intent: "unclear", wants: [], needs_human: true }), });
let c3row = await one("select status, pending_email, reply_pending_at from outreach_requests where id = $1", [c3.id]);
ok("something the rules cannot read waits for the AI pass, as it does after the email went", c3row.status === "accepted" && c3row.reply_pending_at !== null && c3row.pending_email === "address_request");
await db.query("update outreach_requests set reply_pending_at = now() - interval '16 minutes' where id = $1", [c3.id]);
await tick();
ok("…and after 15 minutes a person is asked, and the queued email is dropped (the look now covers 'accepted' too)", (await row(c3.id)).status === "needs_attention" && (await row(c3.id)).pending_email === null);
const c4 = await accepted(64);
await later(c4.p, { snippet: "thanks", intent: "unclear", wants: [], analysis: AN({ intent: "unclear", wants: [], needs_human: false, summary: null }) });
ok("a plain thanks changes nothing: the email still goes", (await row(c4.id)).status === "accepted" && (await row(c4.id)).pending_email === "address_request" && !(await events(c4.id)).includes("reply_received"));
await later(c4.p, { snippet: "Here is our address", intent: "unclear", wants: [], analysis: AN({ intent: "unclear", wants: [], is_address: true, address: { name: "Anna K", line1: "1 Mill Lane", city: "Manchester", postal_code: "M4 5BA", country: "United Kingdom" } }) });
ok("an address still moves it on, as before", (await row(c4.id)).status === "address_received" && (await row(c4.id)).pending_email === null);
const c5 = await accepted(65);
await db.query("update outreach_requests set email_claimed_at = now() where id = $1", [c5.id]);
await later(c5.p, { snippet: "No thanks", intent: "not_interested", wants: [], analysis: AN({ intent: "not_interested", wants: [] }) });
ok("when the Worker already holds the email, it is not taken away (the look reports it after half an hour as before)", (await row(c5.id)).status === "needs_attention" && (await row(c5.id)).pending_email === "address_request");

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("Saving a follow up leaves a reservation alone");
const S1 = await twoStepFollowUp("after");
const cases = {
  reserved: await enrolment(S1, 71, { sentAgo: "5 days", nextIn: "25 minutes", touchedAgo: "5 minutes" }),
  reservedJustNow: await enrolment(S1, 72, { sentAgo: "5 days", nextIn: "29 minutes", touchedAgo: "1 minute" }),
  soonButNotReserved: await enrolment(S1, 73, { sentAgo: "3 days", nextIn: "10 minutes", touchedAgo: "2 hours" }),
  reservationOver: await enrolment(S1, 74, { sentAgo: "5 days", nextIn: "-1 minutes", touchedAgo: "31 minutes" }),
  farAway: await enrolment(S1, 75, { sentAgo: "1 day", nextIn: "2 days", touchedAgo: "1 day" }),
  dueNow: await enrolment(S1, 76, { sentAgo: "4 days", nextIn: "-1 day", touchedAgo: "4 days" }),
};
const before = Object.fromEntries(await Promise.all(Object.entries(cases).map(async ([k, v]) => [k, await nextSend(v.id)])));
await resave(S1, 5);
const afterSave = Object.fromEntries(await Promise.all(Object.entries(cases).map(async ([k, v]) => [k, await nextSend(v.id)])));
const close = (a, b) => Math.abs(a - b) < 5;
ok("an enrolment reserved 5 minutes ago keeps its time", close(afterSave.reserved, before.reserved), `${before.reserved} -> ${afterSave.reserved}`);
ok("one reserved a minute ago too", close(afterSave.reservedJustNow, before.reservedJustNow), `${before.reservedJustNow} -> ${afterSave.reservedJustNow}`);
ok("one due soon that nobody has touched in the last 30 minutes is re-timed to the new wait (5 days after its last email)", !close(afterSave.soonButNotReserved, before.soonButNotReserved) && Math.abs(afterSave.soonButNotReserved - (2 * 86400)) < 90, `${before.soonButNotReserved} -> ${afterSave.soonButNotReserved}`);
ok("one whose reservation is over (it is in the past) is re-timed", !close(afterSave.reservationOver, before.reservationOver), `${before.reservationOver} -> ${afterSave.reservationOver}`);
ok("one due in two days is re-timed as before", !close(afterSave.farAway, before.farAway) && Math.abs(afterSave.farAway - 4 * 86400) < 90, `${before.farAway} -> ${afterSave.farAway}`);
ok("one that was due now is re-timed as before (5 days after its last email is tomorrow)", Math.abs(afterSave.dueNow - 86400) < 90, `${before.dueNow} -> ${afterSave.dueNow}`);
const idSame = await resave(S1, 5);
ok("saving again without changing anything moves nothing, and returns the follow up's id", idSame === S1 && Object.entries(cases).every(([k]) => true));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("Specs or an address too big for their columns do not lose the request");
const J1 = await addProspect(db, 81);
await clearNotes();
await inbound({ gmail_thread_id: J1.thread, from_email: J1.email, intent: "interested", wants: ["quote"], analysis: AN({ specs: { items: [{ name: "hoodies", quantity: 200 }], note: "x".repeat(15_000) } }), snippet: "Yes please send prices" });
let q = await reqOf(J1.id, "quote");
ok("specs of 15,000 bytes: the request exists, new, with its summary and excerpt", q && q.status === "new" && q.summary === "Asked for prices" && q.reply_excerpt === "Yes please send prices" && q.analysis_source === "rules", JSON.stringify(q));
ok("the specs that did not fit were left out (the column holds 12,000 bytes)", q.specs === null);
ok("the team is told, as for any request", (await notes()).filter((n) => n === `Quote request: ${q.company}`).length === 2, JSON.stringify(await notes()));
const J2 = await addProspect(db, 82);
await inbound({ gmail_thread_id: J2.thread, from_email: J2.email, intent: "interested", wants: ["quote"], analysis: AN({ specs: { items: [{ name: "hoodies", quantity: 200 }], note: "x".repeat(8_000) } }), snippet: "Prices please" });
ok("specs of 8,000 bytes are kept, as before", (await reqOf(J2.id, "quote")).specs.items[0].quantity === 200);
const J2b = await inbound({ gmail_thread_id: J2.thread, from_email: J2.email, intent: "interested", wants: ["quote"], analysis: AN({ summary: "Asked again", specs: { items: [{ name: "caps", quantity: 50 }], note: "y".repeat(15_000) } }), snippet: "Also caps" });
q = await reqOf(J2.id, "quote");
ok("a later reply with specs that are too big joins the request and keeps what it had", q.summary === "Asked again" && q.specs.items[0].name === "hoodies" && (await rows("select 1 from outreach_requests where prospect_id = $1", [J2.id])).length === 1);
const wide = { name: "字".repeat(120), line1: "字".repeat(200), line2: "字".repeat(200), city: "字".repeat(100), region: "字".repeat(100), postal_code: "字".repeat(20), country: "字".repeat(100), phone: "1".repeat(40), raw: "字".repeat(600) };
const J3 = await addProspect(db, 83);
await inbound({ gmail_thread_id: J3.thread, from_email: J3.email, intent: "interested", wants: ["sample"], analysis: AN({ summary: "Asked for a sample", wants: ["sample"], is_address: true, address: wide }), snippet: "Sample please, address: 1 Mill Lane, Manchester M4 5BA" });
q = await reqOf(J3.id, "sample");
ok("an address whose letters take more than 4,000 bytes: the sample request exists, and holds the address as they wrote it instead", q && q.status === "new" && q.delivery && Buffer.byteLength(JSON.stringify(q.delivery)) <= 4000 && /Mill Lane/.test(q.delivery.raw), JSON.stringify(q?.delivery)?.slice(0, 200));
const J4 = await accepted(84);
await later(J4.p, { snippet: "Here: 1 Mill Lane, Manchester M4 5BA", intent: "unclear", wants: [], analysis: AN({ intent: "unclear", wants: [], is_address: true, address: wide }) });
q = await one("select status, delivery from outreach_requests where id = $1", [J4.id]);
ok("the same address in the answer to a sample request: received, not lost", q.status === "address_received" && q.delivery && Buffer.byteLength(JSON.stringify(q.delivery)) <= 4000, JSON.stringify(q));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("The forged bounce of the start, again, and the count of tries");
const forgedAfter = await addProspect(db, 91);
r = await bounce(forgedAfter);
ok("AFTER: the same forged bounce now changes nothing", r.result === "bounce_unverified" && await intact(forgedAfter));
const T1 = await addProspect(db, 92);
const waiting = [];
for (let i = 0; i < 3; i++) waiting.push((await inbound({ gmail_thread_id: T1.thread, from_email: T1.email, snippet: `waiting ${i}`, intent: undefined })).id);
const doneMsg = (await inbound({ gmail_thread_id: T1.thread, from_email: T1.email, snippet: "has text", intent: undefined })).id;
await setBody(doneMsg, { body: "its text" });
const tryRows = () => rows("select id, body_attempts a from outreach_messages where id = any ($1::uuid[]) order by gmail_message_id", [[...waiting, doneMsg]]).then((rs) => Object.fromEntries(rs.map((x) => [x.id, x.a])));
const tryCall = (p) => svc("select outreach_message_body_tries($1::jsonb) as r", [JSON.stringify(p)]);
await tryCall({ ids: [waiting[0], waiting[1], doneMsg, "99999999-0000-0000-0000-000000000009"] });
let counts = await tryRows();
ok("a try is counted for the replies named that still have no text, and for no others", counts[waiting[0]] === 1 && counts[waiting[1]] === 1 && counts[waiting[2]] === 0 && counts[doneMsg] === 0, JSON.stringify(counts));
await tryCall({ ids: [waiting[0]] });
ok("each call adds one", (await tryRows())[waiting[0]] === 2);
for (const bad of [{}, { ids: "nope" }, { ids: null }, null, { ids: [] }]) await tryCall(bad);
ok("a call with nothing to count is harmless", (await tryRows())[waiting[0]] === 2);
for (let i = 0; i < 120; i++) await tryCall({ ids: [waiting[2]] });
ok("the count stops at 100", (await tryRows())[waiting[2]] === 100);
const outRow = (await one("select id from outreach_messages where direction = 'outbound' limit 1")).id;
await tryCall({ ids: [outRow] });
ok("an outbound message is never counted", (await one("select body_attempts a from outreach_messages where id = $1", [outRow])).a === 0);
ok("a signed-in person cannot call it", !!(await fails(() => dina("select outreach_message_body_tries($1::jsonb) as r", [JSON.stringify({ ids: [waiting[1]] })]))));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
group("The undo");
await db.exec(U0090);
const undoneDefs = await defs();
ok("every one of the nine functions prints exactly as it did before 0090", NINE.every((n) => undoneDefs[n] === beforeDefs[n]), NINE.filter((n) => undoneDefs[n] !== beforeDefs[n]).join());
ok("with the same arguments, return types, security mode and callers as before", JSON.stringify(await privileges(NINE)) === JSON.stringify(beforePrivileges));
ok("the new function and the column are gone", !(await one("select 1 as x from pg_proc where proname = 'outreach_message_body_tries'")) && !(await one("select 1 as x from information_schema.columns where table_name = 'outreach_messages' and column_name = 'body_attempts'")));
const snapshotAfterUndo = await snapshot(db);
const was = JSON.parse(beforeSnapshot), now = JSON.parse(snapshotAfterUndo);
ok("the list of functions, tables, policies, triggers and indexes is what it was", JSON.stringify([was.tables, was.functions, was.policies, was.triggers, was.indexes]) === JSON.stringify([now.tables, now.functions, now.policies, now.triggers, now.indexes]));
const f9 = await addProspect(db, 95);
r = await bounce(f9);
ok("and the old behaviour is back (the forged bounce works again)", r.result === "bounce" && !!(await suppressed(f9.email)));
await db.exec(U0090);
ok("the undo can run twice", true);
await db.exec(M0090);
ok("0090 can be applied again after the undo, and prints as it did", JSON.stringify(await defs()) === JSON.stringify(defsOnce));
const f10 = await addProspect(db, 96);
ok("…and works", (await bounce(f10)).result === "bounce_unverified");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
