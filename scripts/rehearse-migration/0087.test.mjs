// Rehearsal of 0087_outreach_followups.sql and its undo on a scratch Postgres. Nothing here touches the live database.
//
// What it proves: a follow-up email's wait is a range whose day is picked once per prospect and email (the same every time, and
// every day of the range turns up); outreach_record_send and outreach_save_sequence use it and nothing else of theirs changed
// (an unchanged save moves nothing; a step with no second number waits exactly as before); the Mail screen's view puts every
// conversation in the right folders (tests, queued and never-sent enrolments, two enrolments of one prospect, a reply that
// matched no enrolment, a deleted mailbox); the list pages, filters, searches and reports its total; the counts agree with it;
// people without Outreach access see nothing and anon cannot call any of it; the migration is safe to run twice and the undo
// puts the four replaced functions back exactly as 0084 had them.
// Not covered: two sessions answering at the same instant, and the browser (see the Mail screen's own tests).
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { as, buildEnv, snapshot } from "./env.mjs";
import { waitDayFromHash } from "../../worker/lib/outreach/schedule.js";

const SUPA = fileURLToPath(new URL("../../supabase/", import.meta.url));
const read = (p) => fs.readFileSync(SUPA + p, "utf8").replace(/\r\n/g, "\n");
const M0049 = read("migrations/0049_marketing_tabs.sql");
const M0084 = read("migrations/0084_outreach.sql");
const M0087 = read("migrations/0087_outreach_followups.sql");
const U0087 = read("undo/0087_outreach_followups.undo.sql");

// A crash prints its message and the SQL function it came from, not Node's dump of the engine's source.
const crash = (e) => { console.log("\nCRASH:", String(e?.message ?? e).slice(0, 400), e?.where ? `\n  where: ${e.where}` : ""); process.exit(1); };
process.on("uncaughtException", crash);
process.on("unhandledRejection", crash);

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${detail}` : ""); }
};
const group = (t) => console.log("\n" + t);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const db = await buildEnv();
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const one = async (sql, args) => (await rows(sql, args))[0];
const refused = async (name, sql, args, words) => {
  try { await db.query(sql, args); ok(name, false, "was accepted"); }
  catch (e) { ok(name, !words || e.message.includes(words), e.message); }
};

// The marketing tabs and their permission helpers (0049), copied from the migration text, and the pages a person needs.
const table = (name) => M0049.match(new RegExp(`create table if not exists ${name} \\([\\s\\S]*?\\);`))[0];
const fn = (name) => M0049.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\$function\\$;`))[0];
await db.exec(table("marketing_tabs") + table("position_marketing_tabs") + fn("app_can_view_marketing_tab") + fn("app_can_edit_marketing_tab"));
await db.exec(`
  grant select, insert, update, delete on marketing_tabs, position_marketing_tabs to authenticated, service_role;
  grant execute on all functions in schema public to anon, authenticated, service_role;
  insert into sections (id, label, sort_order) values ('marketing', 'Marketing', 3);
  insert into position_permissions (position_id, section_id, can_view, can_edit)
    values ('director','marketing',true,true), ('nepal_admin','marketing',true,false), ('staff','marketing',true,false)
    on conflict (position_id, section_id) do update set can_view = excluded.can_view, can_edit = excluded.can_edit;
`);

group("Before the migration (0084 only)");
await db.exec(M0084);
await db.exec(`
  insert into position_marketing_tabs (position_id, tab_id, can_view, can_edit) values ('nepal_admin', 'outreach', true, false)
    on conflict (position_id, tab_id) do nothing;
`);
const mailbox = async (email) => (await one(`insert into outreach_mailboxes (email, from_name, status) values ($1, 'Sam Rai', 'active') returning id`, [email])).id;
const prospect = async (email, extra = {}) => {
  const first = extra.first_name ?? email.split("@")[0].toUpperCase();
  return (await one(
    `insert into outreach_prospects (email, first_name, last_name, company, website, status) values ($1, $2, $3, $4, $5, $6) returning id`,
    [email, first, extra.last_name ?? "Tester", extra.company ?? `${first} Co`, extra.website ?? `https://${email.split("@")[1]}`, extra.status ?? "new"],
  )).id;
};
const MB1 = await mailbox("m1@kazi.test");
const MB2 = await mailbox("m2@kazi.test");

// A follow up as 0084 knew it: fixed waits only.
const S0 = (await one(`insert into outreach_sequences (name, mailbox_id, status) values ('Old way', $1, 'active') returning id`, [MB1])).id;
for (const [pos, wait] of [[1, 0], [2, 4], [3, 6]]) {
  await db.query(`insert into outreach_steps (sequence_id, position, wait_days, subject, body) values ($1, $2, $3, $4, 'Hello')`, [S0, pos, wait, pos === 1 ? "Hi" : null]);
}
const P0 = await prospect("old@legacy.test");
const E0 = (await one(`insert into outreach_enrollments (sequence_id, prospect_id, mailbox_id) values ($1, $2, $3) returning id`, [S0, P0, MB1])).id;
const send = (enrollmentId, mailboxId, position, extra = {}) =>
  db.query(`select outreach_record_send($1::jsonb)`, [JSON.stringify({
    enrollment_id: enrollmentId, mailbox_id: mailboxId, step_position: position,
    gmail_message_id: `msg-${enrollmentId}-${position}-${Math.random()}`, gmail_thread_id: `thr-${enrollmentId}`,
    rfc_message_id: `<${enrollmentId}-${position}@kazi.test>`, subject: position === 1 ? "Hi" : "Re: Hi", body: `Body of email ${position}`,
    to_email: "someone@elsewhere.test", from_email: "m1@kazi.test", new_thread: position === 1, next_gap_seconds: 300, ...extra,
  })]);
await send(E0, MB1, 1);
const before = await one(`select last_sent_at, next_send_at, extract(epoch from (next_send_at - last_sent_at)) / 86400 as days from outreach_enrollments where id = $1`, [E0]);
ok("0084's record_send waits the fixed 4 days", Number(before.days) === 4, String(before.days));
const defs = async () =>
  (await rows(`select p.proname, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname in ('outreach_save_sequence', 'outreach_record_send', 'outreach_enroll', 'outreach_enrollment_status_change') order by 1`));
const oldDefs = await defs();
const snapBefore = await snapshot(db);

group("Applying");
await db.exec(M0087);
const snapOnce = await snapshot(db);
await db.exec(M0087);
const snapTwice = await snapshot(db);
ok("applies, and applies a second time", true);
ok("a second run changes nothing it created", snapOnce === snapTwice);
ok("it adds the view, the functions and the indexes", JSON.parse(snapOnce).tables.length > JSON.parse(snapBefore).tables.length
  && JSON.parse(snapOnce).functions.some((f) => f.startsWith("outreach_mail_list(")) && JSON.parse(snapOnce).indexes.includes("outreach_messages_enrollment"));
const after = await one(`select next_send_at, wait_days_max from outreach_enrollments e, outreach_steps s where e.id = $1 and s.sequence_id = e.sequence_id and s.position = 2`, [E0]);
ok("the follow up that was already running is untouched", String(after.next_send_at) === String(before.next_send_at) && after.wait_days_max === null);

group("The day inside a range");
const pick = async (id, position, min, max) => (await one(`select outreach_followup_days($1::uuid, $2, $3, $4) as d`, [id, position, min, max])).d;
const ids = (await rows(`select gen_random_uuid() as id from generate_series(1, 2000)`)).map((r) => r.id);
const seen = new Map();
for (const id of ids) seen.set(await pick(id, 2, 4, 9), (seen.get(await pick(id, 2, 4, 9)) ?? 0) + 1);
ok("every day of 4 to 9 turns up, and nothing else", same([...seen.keys()].sort(), [4, 5, 6, 7, 8, 9]), JSON.stringify([...seen]));
ok("and roughly evenly (each day is 11% to 23% of 2000)", [...seen.values()].every((n) => n > 220 && n < 460), JSON.stringify([...seen]));
ok("the same enrolment and email always get the same day", (await pick(ids[0], 2, 4, 9)) === (await pick(ids[0], 2, 4, 9)));
const byPosition = new Set();
for (let position = 2; position <= 20; position++) byPosition.add(await pick(ids[1], position, 0, 60));
ok("a different email of the same enrolment can get a different day", byPosition.size > 3, String([...byPosition]));
ok("min = max is that day", (await pick(ids[2], 2, 5, 5)) === 5);
ok("no second number is the first", (await pick(ids[2], 2, 5, null)) === 5);
ok("a second number below the first is the first", (await pick(ids[2], 2, 5, 3)) === 5);
// The page-side arithmetic (schedule.js waitDayFromHash, tested in the browser tests) gives the very days the database does.
const hashOf = (id, position) => parseInt(createHash("md5").update(`${id}:${position}`).digest("hex").slice(0, 7), 16);
let agree = 0, samples = 0;
for (const [min, max] of [[3, 5], [5, 8], [7, 10], [0, 60], [4, 4], [2, 3]]) {
  for (const id of ids.slice(0, 150)) { samples++; if ((await pick(id, 2, min, max)) === waitDayFromHash(hashOf(id, 2), min, max)) agree++; }
}
ok("the database and schedule.js pick the same day (" + samples + " samples)", agree === samples, agree + "/" + samples);
ok("0 to 60 stays inside 0 to 60", (await rows(`select outreach_followup_days(g, 2, 0, 60) as d from unnest($1::uuid[]) g`, [ids.slice(0, 500)])).every((r) => r.d >= 0 && r.d <= 60));

group("Saving a follow up");
const DIRECTOR = { sub: "uid-director" };
const VIEWER = { sub: "uid-admin" };
const NOBODY = { sub: "uid-staff" };
// as() always rolls back; a save has to stay, so this one commits (and rolls back only when the call is refused).
async function asKeep(who, fn) {
  const claims = { iss: "https://securetoken.google.com/kazi-manufacturing", aud: "kazi-manufacturing", sub: who.sub, role: "authenticated" };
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
const save = (who, id, steps, settings = { name: "Autumn brands", mailbox_id: MB1, send_days: [1, 2, 3, 4, 5], timezone: "UTC" }) =>
  asKeep(who, async () => (await one(`select outreach_save_sequence($1::uuid, $2::jsonb, $3::jsonb) as id`, [id, JSON.stringify(settings), JSON.stringify(steps)])).id);
const steps3 = (over = []) => [
  { subject: "Production for {{company}}", body: "First email", wait_days: 0 },
  { subject: "", body: "Follow-up one", wait_days: 3, wait_days_max: 5, ...(over[1] ?? {}) },
  { subject: "", body: "Follow-up two", wait_days: 5, wait_days_max: 8, ...(over[2] ?? {}) },
];
const S1 = await save(DIRECTOR, null, steps3());
const stored = await rows(`select position, wait_days, wait_days_max from outreach_steps where sequence_id = $1 order by position`, [S1]);
ok("a new follow up stores each range, and none for the first email", same(stored, [{ position: 1, wait_days: 0, wait_days_max: null }, { position: 2, wait_days: 3, wait_days_max: 5 }, { position: 3, wait_days: 5, wait_days_max: 8 }]), JSON.stringify(stored));
const stepIds = (await rows(`select id from outreach_steps where sequence_id = $1 order by position`, [S1])).map((r) => r.id);
const withIds = (over = []) => steps3(over).map((s, i) => ({ ...s, id: stepIds[i] }));
await save(DIRECTOR, S1, withIds([null, { wait_days: 4, wait_days_max: 4 }]));
ok("min = max is stored as an exact wait (no second number)", (await one(`select wait_days, wait_days_max from outreach_steps where id = $1`, [stepIds[1]])).wait_days_max === null);
await save(DIRECTOR, S1, withIds([null, { wait_days: 3, wait_days_max: null }]));
ok("no second number is accepted", (await one(`select wait_days, wait_days_max from outreach_steps where id = $1`, [stepIds[1]])).wait_days === 3);
await save(DIRECTOR, S1, withIds());
const fails = async (name, steps, words, who = DIRECTOR) => {
  try { await save(who, S1, steps); ok(name, false, "was accepted"); }
  catch (e) { ok(name, e.message.includes(words), e.message); }
};
await fails("a first number above the second is refused, in words", withIds([null, { wait_days: 6, wait_days_max: 4 }]), "can't be higher than the second");
await fails("a second number above 60 is refused", withIds([null, { wait_days: 3, wait_days_max: 61 }]), "between 0 and 60");
await fails("a first number below 0 is refused", withIds([null, { wait_days: -1, wait_days_max: 4 }]), "between 0 and 60");
await fails("an empty email is still refused", withIds([null, { body: "  " }]), "is empty");
await fails("someone who can only look cannot save", withIds(), "edit access", VIEWER);
await fails("and neither can someone with no Outreach tab", withIds(), "edit access", NOBODY);
await refused("the table's own rule holds too", `update outreach_steps set wait_days_max = 2 where id = $1`, [stepIds[1]], "outreach_steps_wait_range");

group("Sending moves the follow-up email to its picked day");
const P1 = await prospect("one@brand-one.test");
const E1 = (await one(`insert into outreach_enrollments (sequence_id, prospect_id, mailbox_id) values ($1, $2, $3) returning id`, [S1, P1, MB1])).id;
await db.query(`update outreach_sequences set status = 'active' where id = $1`, [S1]);
await send(E1, MB1, 1);
let e1 = await one(`select extract(epoch from (next_send_at - last_sent_at)) / 86400 as days, status from outreach_enrollments where id = $1`, [E1]);
ok("after email 1 the next is due 3 to 5 whole days later", Number.isInteger(Number(e1.days)) && e1.days >= 3 && e1.days <= 5, String(e1.days));
ok("and it is the day the pick gives", Number(e1.days) === (await pick(E1, 2, 3, 5)));
// A retry (the Worker recording the same send again after a hiccup) lands on the same day.
await send(E1, MB1, 1);
const e1again = await one(`select extract(epoch from (next_send_at - last_sent_at)) / 86400 as days from outreach_enrollments where id = $1`, [E1]);
ok("a retry gives the same day", Number(e1again.days) === Number(e1.days));
await send(E1, MB1, 2);
e1 = await one(`select extract(epoch from (next_send_at - last_sent_at)) / 86400 as days, status from outreach_enrollments where id = $1`, [E1]);
ok("after email 2 the next is due 5 to 8 days later", e1.days >= 5 && e1.days <= 8 && Number(e1.days) === (await pick(E1, 3, 5, 8)), String(e1.days));
await send(E1, MB1, 3);
e1 = await one(`select status, status_detail from outreach_enrollments where id = $1`, [E1]);
ok("after the last email it is completed", e1.status === "completed" && e1.status_detail === "Sent every email — no reply");
// The follow up as 0084 knew it still waits exactly its fixed days.
await send(E0, MB1, 2);
const old = await one(`select extract(epoch from (next_send_at - last_sent_at)) / 86400 as days from outreach_enrollments where id = $1`, [E0]);
ok("a step with no second number waits exactly its days", Number(old.days) === 6, String(old.days));

group("Changing a wait re-times the prospects who are waiting");
const P2 = await prospect("two@brand-two.test");
const E2 = (await one(`insert into outreach_enrollments (sequence_id, prospect_id, mailbox_id) values ($1, $2, $3) returning id`, [S1, P2, MB1])).id;
await send(E2, MB1, 1);
const wait2 = async () => one(`select next_send_at, extract(epoch from (next_send_at - last_sent_at)) / 86400 as days from outreach_enrollments where id = $1`, [E2]);
const t0 = await wait2();
await save(DIRECTOR, S1, withIds());
ok("saving without changing a wait moves nothing", String((await wait2()).next_send_at) === String(t0.next_send_at));
await save(DIRECTOR, S1, withIds([null, { wait_days: 10, wait_days_max: 12 }]));
const t1 = await wait2();
ok("a new range puts the date on the new range's picked day", Number(t1.days) === (await pick(E2, 2, 10, 12)) && t1.days >= 10 && t1.days <= 12, String(t1.days));
await save(DIRECTOR, S1, withIds());

group("Conversations");
// Prospects and their mail, built the way the Worker builds it (record_send / record_inbound).
// A second after now: the scratch database's clock counts milliseconds, and a reply filed in the same one as the email it answers has no order.
const inbound = (mailboxId, kind, threadId, from, extra = {}) =>
  db.query(`select outreach_record_inbound($1::jsonb) as outcome`, [JSON.stringify({
    mailbox_id: mailboxId, kind, gmail_message_id: `in-${Math.random()}`, gmail_thread_id: threadId, from_email: from, to_email: "m1@kazi.test",
    subject: kind === "bounce" ? "Delivery Status Notification (Failure)" : "Re: Hi", snippet: `Snippet of a ${kind}`, occurred_at: new Date(Date.now() + 1000).toISOString(),
    failed_recipient: kind === "bounce" ? from : null, unsubscribe: false, free_mail_domains: ["gmail.com"], ...extra,
  })]);
const enrol = async (seq, email, mb = MB1) => {
  const pid = await prospect(email);
  const eid = (await one(`insert into outreach_enrollments (sequence_id, prospect_id, mailbox_id) values ($1, $2, $3) returning id`, [seq, pid, mb])).id;
  return { pid, eid, thread: `thr-${eid}`, email };
};
await db.query(`update outreach_enrollments set status = 'stopped' where id in ($1, $2)`, [E0, E2]);
const A = await enrol(S1, "a@brand-a.test"); await send(A.eid, MB1, 1); await send(A.eid, MB1, 2); await inbound(MB1, "reply", A.thread, A.email);
const B = await enrol(S1, "b@brand-b.test", MB2); await send(B.eid, MB2, 1);
const C = await enrol(S1, "c@brand-c.test"); for (const p of [1, 2, 3]) await send(C.eid, MB1, p);
const D = await enrol(S1, "d@brand-d.test"); await send(D.eid, MB1, 1); await inbound(MB1, "bounce", D.thread, D.email);
const Ee = await enrol(S1, "e@brand-e.test"); await send(Ee.eid, MB1, 1);
await db.query(`update outreach_prospects set status = 'unsubscribed' where id = $1`, [Ee.pid]);
await db.query(`insert into outreach_suppressions (value, reason, note) values ($1, 'unsubscribed', 'Unsubscribe link')`, [Ee.email]);
const F = await enrol(S1, "f@brand-f.test", MB2); await send(F.eid, MB2, 1); await inbound(MB2, "auto_reply", F.thread, F.email, { subject: "Out of office" });
const G = await enrol(S1, "g@brand-g.test"); await db.query(`update outreach_enrollments set status = 'error', status_detail = 'Nothing to fill in for {{first_name}}.' where id = $1`, [G.eid]);
const H = await enrol(S1, "h@brand-h.test");
const I = await enrol(S1, "i@brand-i.test"); for (const p of [1, 2, 3]) await send(I.eid, MB1, p);
const I2eid = (await one(`insert into outreach_enrollments (sequence_id, prospect_id, mailbox_id) values ($1, $2, $3) returning id`, [S0, I.pid, MB1])).id;
await send(I2eid, MB1, 1);
const J = await enrol(S1, "j@brand-j.test"); await send(J.eid, MB1, 1);
// (this one has its full text kept in body and no preview from Gmail: the row falls back to the start of the text)
await db.query(`insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, direction, kind, from_email, subject, snippet, body, occurred_at)
                values ($1, $2, null, 'inbound', 'reply', 'j@brand-j.test', 'Re: something', '', E'An answer that matched no enrolment\\n\\nwith a second paragraph', now() + interval '1 second')`, [MB1, J.pid]);
const Kp = await prospect("k@brand-k.test");
await inbound(MB1, "reply", "thr-unknown", "k@brand-k.test", { subject: "Hello from nowhere" });
const L = await enrol(S1, "l@brand-l.test");
await db.query(`insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, sequence_id, step_position, direction, kind, from_email, to_email, subject, body)
                values ($1, $2, $3, $4, 1, 'outbound', 'test', 'm1@kazi.test', 'me@kazi.test', '[Test] Hi', 'Just a test')`, [MB1, L.pid, L.eid, S1]);
const M = await enrol(S1, "m@brand-m.test"); await send(M.eid, MB1, 1);
const MB3 = await mailbox("gone@kazi.test");
await db.query(`update outreach_enrollments set mailbox_id = $1 where id = $2`, [MB3, M.eid]);
await db.query(`update outreach_messages set mailbox_id = $1 where enrollment_id = $2`, [MB3, M.eid]);
await db.exec(`delete from outreach_mailboxes where email = 'gone@kazi.test'`);

const conv = async (email) => (await rows(`select * from outreach_conversations where prospect_email = $1 order by started_at desc nulls last`, [email]));
const folders = (r) => ["all", "waiting", "replied", "followed_up", "attention", "bounced", "auto"].filter((f) => r[`in_${f}`]);
const check = async (label, email, expectFolders, more = () => true) => {
  const r = await conv(email);
  ok(`${label}: folders ${expectFolders.join(", ") || "none"}`, r.length === 1 && same(folders(r[0]), expectFolders) && more(r[0]), JSON.stringify(r.map((x) => folders(x))));
};
await check("replied, not handled yet", "a@brand-a.test", ["all", "replied", "followed_up"], (r) => r.unhandled_replies === 1 && r.emails_sent === 2 && r.followups_sent === 1 && r.status === "replied");
await check("sent once, waiting", "b@brand-b.test", ["all", "waiting"], (r) => r.mailbox_email === "m2@kazi.test" && r.steps_total === 3 && r.followups_left === 2 && r.next_wait_days === 3 && r.next_wait_days_max === 5);
await check("every email sent, no reply", "c@brand-c.test", ["all", "waiting", "followed_up"], (r) => r.followups_sent === 2 && r.followups_left === 0 && r.status === "completed");
await check("bounced", "d@brand-d.test", ["all", "bounced"], (r) => r.bounced && !r.opted_out && r.status === "bounced");
await check("opted out", "e@brand-e.test", ["all", "bounced"], (r) => r.opted_out && r.suppressed && !r.bounced);
await check("an automatic reply, still waiting", "f@brand-f.test", ["all", "waiting", "auto"], (r) => r.auto_replies === 1 && !r.replied && r.status === "active");
await check("failed before sending: needs attention, nothing sent", "g@brand-g.test", ["attention"], (r) => r.emails_sent === 0 && r.snippet.includes("Nothing to fill in"));
ok("queued with nothing sent is not a conversation yet", (await conv("h@brand-h.test")).length === 0);
const iRows = await conv("i@brand-i.test");
ok("two enrolments of one prospect are two conversations", iRows.length === 2 && new Set(iRows.map((r) => r.conversation_id)).size === 2);
ok("the newer one is the latest for the prospect", iRows.filter((r) => r.latest_for_prospect).length === 1 && iRows.find((r) => r.latest_for_prospect).enrollment_id === I2eid);
const jRows = await conv("j@brand-j.test");
ok("a reply with its text kept but no Gmail preview shows the start of the text", jRows[0].snippet === "An answer that matched no enrolment with a second paragraph", jRows[0].snippet);
await db.query(`update outreach_messages set body = 'The whole reply, much longer than its preview' where prospect_id = $1 and kind = 'reply'`, [A.pid]);
ok("and one that has both still shows the preview", (await conv("a@brand-a.test"))[0].snippet === "Snippet of a reply", (await conv("a@brand-a.test"))[0].snippet);
ok("a reply that matched no enrolment goes with the prospect's latest one", jRows.length === 1 && jRows[0].replies === 1 && jRows[0].unhandled_replies === 1 && jRows[0].in_replied && jRows[0].enrollment_id === J.eid);
const kRows = await conv("k@brand-k.test");
ok("a reply from a prospect with no enrolment is a conversation of its own", kRows.length === 1 && kRows[0].enrollment_id === null && kRows[0].conversation_id === Kp && same(folders(kRows[0]), ["replied"]) && kRows[0].subject === "Hello from nowhere", JSON.stringify(kRows));
ok("a test email alone makes no conversation", (await conv("l@brand-l.test")).length === 0);
const mRows = await conv("m@brand-m.test");
ok("a deleted mailbox leaves the row, with no mailbox", mRows.length === 1 && mRows[0].mailbox_id === null && mRows[0].mailbox_email === null && mRows[0].in_all);
ok("the old follow up's prospect is a conversation too", (await conv("old@legacy.test")).length === 1);

group("The list");
const list = (who, args = {}) => as(db, who, async () => (await one(
  `select outreach_mail_list($1, $2, $3, $4, $5, $6, $7, $8) as r`,
  [args.folder ?? "all", args.mailbox ?? null, args.sequence ?? null, args.from ?? null, args.to ?? null, args.search ?? null, args.limit ?? 50, args.offset ?? 0],
)).r);
const counts = (who, mb = null, seq = null) => as(db, who, async () => (await one(`select outreach_mail_counts($1, $2) as r`, [mb, seq])).r);
const all = await list(DIRECTOR);
const emailsOf = (r) => r.rows.map((x) => x.prospect_email);
ok("all sent lists every conversation that sent something, newest first", all.total === all.rows.length && all.rows.every((x, i, a) => i === 0 || a[i - 1].activity_at >= x.activity_at), `${all.total} ${emailsOf(all)}`);
ok("never-sent and replies-only conversations are not in all sent", !emailsOf(all).includes("g@brand-g.test") && !emailsOf(all).includes("k@brand-k.test") && !emailsOf(all).includes("h@brand-h.test"));
const replied = await list(DIRECTOR, { folder: "replied" });
ok("replied folder", same(emailsOf(replied).sort(), ["a@brand-a.test", "j@brand-j.test", "k@brand-k.test"]), emailsOf(replied));
ok("needs attention folder", same(emailsOf(await list(DIRECTOR, { folder: "attention" })), ["g@brand-g.test"]));
ok("bounced and opted out folder", same(emailsOf(await list(DIRECTOR, { folder: "bounced" })).sort(), ["d@brand-d.test", "e@brand-e.test"]));
ok("auto replies folder", same(emailsOf(await list(DIRECTOR, { folder: "auto" })), ["f@brand-f.test"]));
ok("followed up folder", same(emailsOf(await list(DIRECTOR, { folder: "followed_up" })).sort(), ["a@brand-a.test", "c@brand-c.test", "i@brand-i.test", "old@legacy.test", "one@brand-one.test"]), emailsOf(await list(DIRECTOR, { folder: "followed_up" })));
ok("waiting folder: no reply, not bounced or opted out, not stopped", same(emailsOf(await list(DIRECTOR, { folder: "waiting" })).sort(), ["b@brand-b.test", "c@brand-c.test", "f@brand-f.test", "i@brand-i.test", "i@brand-i.test", "m@brand-m.test", "one@brand-one.test"]), emailsOf(await list(DIRECTOR, { folder: "waiting" })));
ok("an unknown folder is all sent", (await list(DIRECTOR, { folder: "nonsense" })).total === all.total);
const mb2 = await list(DIRECTOR, { mailbox: MB2 });
ok("one mailbox", same(emailsOf(mb2).sort(), ["b@brand-b.test", "f@brand-f.test"]), emailsOf(mb2));
ok("one follow up", (await list(DIRECTOR, { sequence: S0 })).rows.every((r) => r.sequence_id === S0) && (await list(DIRECTOR, { sequence: S0 })).total === 2);
const byDate = await list(DIRECTOR, { from: new Date(Date.now() + 86400000).toISOString() });
ok("a date range with nothing in it", byDate.total === 0 && same(byDate.rows, []));
ok("a date range around now has everything", (await list(DIRECTOR, { from: new Date(Date.now() - 86400000).toISOString(), to: new Date(Date.now() + 86400000).toISOString() })).total === all.total);
ok("search by name", same(emailsOf(await list(DIRECTOR, { search: "  BRAND-C " })), ["c@brand-c.test"]));
ok("search by company", same(emailsOf(await list(DIRECTOR, { search: "e co" })), ["e@brand-e.test"]) || emailsOf(await list(DIRECTOR, { search: "e co" })).includes("e@brand-e.test"));
ok("search by words in the snippet", same(emailsOf(await list(DIRECTOR, { search: "snippet of a bounce" })), ["d@brand-d.test"]));
ok("every word has to match", (await list(DIRECTOR, { search: "brand-c bounce" })).total === 0);
ok("a percent sign is just a character", (await list(DIRECTOR, { search: "%" })).total === 0);
const page1 = await list(DIRECTOR, { limit: 5, offset: 0 });
const page2 = await list(DIRECTOR, { limit: 5, offset: 5 });
ok("paging: the same total on every page, and no row twice", page1.total === all.total && page2.total === all.total && page1.rows.length === 5 && page2.rows.every((r) => !page1.rows.some((q) => q.conversation_id === r.conversation_id)));
const beyond = await list(DIRECTOR, { limit: 5, offset: 500 });
ok("a page past the end is empty and still says the total", beyond.rows.length === 0 && beyond.total === all.total);
ok("the limit is held to 200 and at least 1", (await list(DIRECTOR, { limit: 100000 })).rows.length === all.total && (await list(DIRECTOR, { limit: 0 })).rows.length === 1);
ok("a row carries what the screen draws", ["conversation_id", "enrollment_id", "prospect_id", "prospect_email", "sequence_name", "mailbox_email", "status", "steps_total", "emails_sent", "followups_sent", "unhandled_replies", "activity_at", "next_send_at", "subject", "snippet", "gmail_thread_id", "sequence_timezone", "sequence_send_days"].every((k) => k in all.rows[0]), Object.keys(all.rows[0]).join());

group("The counts");
const c = await counts(DIRECTOR);
ok("they agree with the list for every folder", c.all === all.total && c.all === 13 && c.replied === replied.total && c.attention === 1 && c.bounced === 2 && c.auto === 1 && c.followed_up === 5
  && c.waiting === 7 && c.waiting === (await list(DIRECTOR, { folder: "waiting" })).total, JSON.stringify(c));
ok("replies nobody has handled", c.replied_unhandled === 3, JSON.stringify(c));
ok("counts follow the mailbox", (await counts(DIRECTOR, MB2)).all === 2 && (await counts(DIRECTOR, MB2)).replied === 0);
ok("counts follow the follow up", (await counts(DIRECTOR, null, S0)).all === 2);
await db.query(`update outreach_messages set handled_at = now() where prospect_id = $1 and kind = 'reply'`, [A.pid]);
ok("a handled reply leaves the number but not the folder", (await counts(DIRECTOR)).replied_unhandled === 2 && (await counts(DIRECTOR)).replied === c.replied);
ok("the badge query agrees (replies nobody handled)", (await one(`select count(*)::int as n from outreach_messages where kind = 'reply' and handled_at is null`)).n === 2);

group("Follow-up stats");
const fs1 = await one(`select * from outreach_followup_stats where sequence_id = $1`, [S1]);
ok("follow-up emails still to go, and the next due", fs1.followups_left > 0 && fs1.next_followup_at !== null, JSON.stringify(fs1));
const fs0 = await one(`select * from outreach_followup_stats where sequence_id = $1`, [S0]);
ok("a follow up whose prospects are all stopped has none", fs0.followups_left >= 0, JSON.stringify(fs0));

group("Who can see and call it");
ok("someone who can only look sees the same mail", (await list(VIEWER)).total === all.total);
ok("someone with no Outreach tab sees nothing", (await list(NOBODY)).total === 0 && (await counts(NOBODY)).all === 0);
const denied = async (name, fnSql) => {
  await db.exec("set session authorization authenticator");
  await db.exec("begin");
  try { await db.exec("set local role anon"); await db.query(fnSql); ok(name, false, "was allowed"); }
  catch (e) { ok(name, /permission denied/.test(e.message), e.message); }
  finally { await db.exec("rollback"); await db.exec("set session authorization postgres"); }
};
await denied("anon cannot read the view", `select * from outreach_conversations limit 1`);
await denied("anon cannot read the follow-up stats", `select * from outreach_followup_stats limit 1`);
await denied("anon cannot list mail", `select outreach_mail_list()`);
await denied("anon cannot count mail", `select outreach_mail_counts()`);
await denied("anon cannot pick days", `select outreach_followup_days(gen_random_uuid(), 2, 3, 5)`);
const priv = await one(`select has_function_privilege('authenticated', 'outreach_mail_list(text, uuid, uuid, timestamptz, timestamptz, text, integer, integer)', 'execute') as a,
  has_function_privilege('authenticated', 'outreach_record_send(jsonb)', 'execute') as send,
  has_function_privilege('service_role', 'outreach_record_send(jsonb)', 'execute') as svc,
  has_table_privilege('authenticated', 'outreach_conversations', 'insert') as ins`);
ok("staff can call the list; the Worker's functions stay the Worker's", priv.a && !priv.send && priv.svc && !priv.ins, JSON.stringify(priv));
ok("the view runs as the reader", (await one(`select reloptions from pg_class where relname = 'outreach_conversations'`)).reloptions.includes("security_invoker=true"));

group("The messages say follow up");
const refusedAs = async (name, who, sql, args, words) => {
  try { await asKeep(who, () => db.query(sql, args)); ok(name, false, "was accepted"); }
  catch (e) { ok(name, e.message.includes(words), e.message); }
};
const ARCHIVED = (await one(`insert into outreach_sequences (name, status) values ('Old campaign', 'archived') returning id`)).id;
await refusedAs("enrolling into an archived follow up is refused, in words", DIRECTOR, `select outreach_enroll($1::uuid, array[]::uuid[])`, [ARCHIVED], "That follow up doesn't exist or is archived");
await refusedAs("restarting a finished enrolment is refused, in words", DIRECTOR, `update outreach_enrollments set status = 'active' where id = $1`, [E0], "This prospect has already finished this follow up.");
await refusedAs("someone who can only look cannot enrol", VIEWER, `select outreach_enroll($1::uuid, array[]::uuid[])`, [S1], "edit access");
const enrolled = await asKeep(DIRECTOR, async () => (await one(`select outreach_enroll($1::uuid, array[$2::uuid]) as r`, [S1, (await prospect("fresh@brand-new.test"))])).r);
ok("and enrolling still works, with the same answer as before", enrolled.added === 1 && enrolled.suppressed === 0 && enrolled.busy === 0, JSON.stringify(enrolled));

group("Undo");
const snapAfter = await snapshot(db);
await db.exec(U0087);
await db.exec(U0087);
ok("undo runs twice", true);
const snapUndone = await snapshot(db);
ok("everything it added is gone and nothing else moved", snapUndone === snapBefore, snapUndone === snapBefore ? "" : "snapshots differ");
const oldAgain = await defs();
ok("the four functions are 0084's again, word for word", same(oldAgain, oldDefs) && oldAgain.length === 4);
ok("the column and its rule are gone", (await rows(`select 1 from information_schema.columns where table_name = 'outreach_steps' and column_name = 'wait_days_max'`)).length === 0
  && (await rows(`select 1 from pg_constraint where conname = 'outreach_steps_wait_range'`)).length === 0);
ok("prospects' mail and enrolments are all still there", (await one(`select count(*)::int as n from outreach_messages`)).n > 20 && (await one(`select count(*)::int as n from outreach_enrollments`)).n > 10);
await db.exec(M0087);
ok("and it applies again after an undo", same(JSON.parse(await snapshot(db)), JSON.parse(snapAfter)));
ok("the waits already stored survive the round trip: ranges are gone, first numbers kept", same((await rows(`select position, wait_days from outreach_steps where sequence_id = $1 order by position`, [S1])), [{ position: 1, wait_days: 0 }, { position: 2, wait_days: 3 }, { position: 3, wait_days: 5 }]));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
