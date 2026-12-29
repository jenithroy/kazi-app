// Rehearsal of 0093_outreach_share_and_replies.sql (waiting brands are shared between the accounts, and an automatic reply shows on the page)
// and its undo, on a scratch Postgres in memory. Nothing here touches the live database, the network or a model.
// Run: node scripts/rehearse-migration/0093.test.mjs
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { FIREBASE } from "./env.mjs";
import { IDS, SUBS, buildOutreachEnv } from "./outreach-env.mjs";

const SUPA = fileURLToPath(new URL("../../supabase/", import.meta.url));
const read = (p) => fs.readFileSync(SUPA + p, "utf8").replace(/\r\n/g, "\n");
let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail !== "" ? `-> ${JSON.stringify(detail).slice(0, 500)}` : ""); }
};
const group = (t) => console.log("\n" + t);

const db = await buildOutreachEnv({ letters: true, through: "0091" });
await db.exec(read("migrations/0092_outreach_accounts.sql"));
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const one = async (sql, args) => (await rows(sql, args))[0];
async function team(who, sql, args) {
  await db.exec("set session authorization authenticator");
  await db.exec("begin");
  try {
    await db.exec("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ ...FIREBASE, sub: SUBS[who], role: "authenticated" })]);
    return (await db.query(sql, args)).rows;
  } finally {
    await db.exec("rollback");
    await db.exec("set session authorization postgres");
  }
}

const SAM = IDS.mailbox;
const box = async (email, status = "active") =>
  (await one("insert into outreach_mailboxes (email, from_name, status) values ($1,'Zed Quill',$2) returning id", [email, status])).id;
let n = 0;
const prospect = async (mailbox = null) =>
  (await one("insert into outreach_prospects (email, company, website, mailbox_id) values ($1,$2,$3,$4) returning id", [`p${++n}@b${n}.test`, `Brand ${n}`, `https://b${n}.test`, mailbox])).id;
const waitingBy = async () =>
  Object.fromEntries((await rows("select mailbox_id m, count(*)::int c from outreach_pipeline where stage = 'new' group by 1")).map((r) => [r.m, r.c]));
const owner = async (id) => (await one("select mailbox_id m from outreach_prospects where id = $1", [id])).m;
const stage = async (id) => (await one("select stage from outreach_pipeline where prospect_id = $1", [id])).stage;

// Two accounts hold everything, as after an import; one brand already has a draft and one has been emailed.
const ZED = await box("zed@kazi.test");
const waiting = [];
for (let i = 0; i < 12; i++) waiting.push(await prospect(i % 2 ? ZED : SAM));
const drafted = await prospect(SAM);
await db.query("select outreach_letters_start(array[$1]::uuid[])", [drafted]);
await db.query("update outreach_letters set status = 'drafted', email_subject = 's', email_body = 'b' where prospect_id = $1", [drafted]);
const emailed = await prospect(SAM);
const sequence = (await one("insert into outreach_sequences (name, status, mailbox_id) values ('t','active',$1) returning id", [SAM])).id;
const enrolment = (await one("insert into outreach_enrollments (sequence_id, prospect_id, mailbox_id, status, last_step_position, last_sent_at, next_send_at) values ($1,$2,$3,'active',1, now() - interval '1 day', now() + interval '2 days') returning id", [sequence, emailed, SAM])).id;
await db.query("insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, direction, kind, gmail_message_id) values ($1,$2,$3,'outbound','sequence','m-1')", [SAM, emailed, enrolment]);
await db.query("update outreach_prospects set status = 'contacted' where id = $1", [emailed]);
const late = [await box("three@kazi.test"), await box("four@kazi.test")];
ok("before 0093 a new account gets nothing", late.every((id) => !(id in {})) && (await rows("select 1 from outreach_prospects where mailbox_id = any($1)", [late])).length === 0);

await db.exec(read("migrations/0093_outreach_share_and_replies.sql"));

group("Sharing the waiting brands");
let split = await waitingBy();
ok("the migration deals them evenly over the four accounts", Object.keys(split).length === 4 && Object.values(split).every((c) => c === 3), split);
ok("a drafted brand stays where it was", (await owner(drafted)) === SAM);
ok("an emailed one too", (await owner(emailed)) === SAM);

const five = await box("five@kazi.test");
const six = await box("six@kazi.test");
split = await waitingBy();
ok("connecting another account shares them again", Object.keys(split).length === 6 && Object.values(split).every((c) => c === 2), split);

await db.query("update outreach_mailboxes set status = 'disconnected' where id = $1", [five]);
split = await waitingBy();
ok("a disconnected account's brands go to the others", !(five in split) && Object.values(split).reduce((a, b) => a + b, 0) === 12 && Math.max(...Object.values(split)) - Math.min(...Object.values(split)) <= 1, split);
await db.query("update outreach_mailboxes set status = 'active' where id = $1", [five]);
ok("and come back when it is reconnected", (await waitingBy())[five] === 2);

const held = (await rows("select prospect_id p from outreach_pipeline where stage = 'new' and mailbox_id = $1", [six])).map((r) => r.p).sort();
await db.query("update outreach_mailboxes set status = 'paused' where id = $1", [six]);
await box("seven@kazi.test");
ok("a paused account keeps its own", JSON.stringify((await rows("select prospect_id p from outreach_pipeline where stage = 'new' and mailbox_id = $1", [six])).map((r) => r.p).sort()) === JSON.stringify(held));
await db.query("update outreach_mailboxes set last_error = 'x' where id = $1", [ZED]);
const before = JSON.stringify(await rows("select id, mailbox_id from outreach_prospects order by id"));
await db.query("update outreach_mailboxes set status = 'active' where id = $1", [ZED]);
ok("an account that was active already moves nothing", JSON.stringify(await rows("select id, mailbox_id from outreach_prospects order by id")) === before);

group("Automatic replies");
ok("an emailed brand is Sending", (await stage(emailed)) === "sending");
await db.query("insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, direction, kind, gmail_message_id, occurred_at) values ($1,$2,$3,'inbound','auto_reply','a-1', now() - interval '1 day' + interval '5 seconds')", [SAM, emailed, enrolment]);
ok("an automatic reply shows it under Replied", (await stage(emailed)) === "replied");
ok("its follow up carries on", (await one("select status s from outreach_enrollments where id = $1", [enrolment])).s === "active");
ok("the team sees the same", (await team("dina", "select stage from outreach_pipeline where prospect_id = $1", [emailed]))[0]?.stage === "replied");
ok("someone without Outreach sees nothing", (await team("sita", "select * from outreach_pipeline")).length === 0);
await db.query("update outreach_enrollments set last_step_position = 2, last_sent_at = now() where id = $1", [enrolment]);
ok("after the next follow-up it is Sending again", (await stage(emailed)) === "sending");

group("Running twice, and the undo");
await db.exec(read("migrations/0093_outreach_share_and_replies.sql"));
ok("it runs a second time", true);
await db.exec(read("undo/0093_outreach_share_and_replies.undo.sql"));
ok("the undo removes the rule", (await rows("select 1 from pg_trigger where tgname = 'outreach_mailboxes_share'")).length === 0);
await db.query("update outreach_enrollments set last_sent_at = now() - interval '2 days' where id = $1", [enrolment]);
ok("and puts 0092's page back", (await stage(emailed)) === "sending");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
