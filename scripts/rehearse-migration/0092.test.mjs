// Rehearsal of 0092_outreach_accounts.sql (each connected account has its own brands), its undo and the Worker's side of it, on a scratch
// Postgres with Gmail played in memory. Nothing here touches the live database, the network or a model.
// Run: node scripts/rehearse-migration/0092.test.mjs
//
// What it proves: brands already emailed stay with the account that wrote; the rest are dealt out over the connected accounts; a new brand
// goes to the account with the fewest waiting, unless one is named; every first email leaves from its brand's account; a brand can move only
// before its first email; drafts are signed with the account's name; the page can count and filter by account; the undo restores 0091.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { FIREBASE } from "./env.mjs";
import { IDS, SUBS, buildOutreachEnv } from "./outreach-env.mjs";
import { WORKER_ENV, installFakes, tokenFor } from "./outreach-fakes.mjs";
import { encryptSecret } from "../../worker/lib/outreach/crypto.js";
import { AuthError } from "../../worker/lib/metaAuth.js";
import { handleOutreachApi, runOutreachCron } from "../../worker/lib/outreach/index.js";

const SUPA = fileURLToPath(new URL("../../supabase/", import.meta.url));
const read = (p) => fs.readFileSync(SUPA + p, "utf8").replace(/\r\n/g, "\n");
const crash = (e) => { console.log("\nCRASH:", String(e?.message ?? e).slice(0, 600), e?.where ?? "", String(e?.stack ?? "").split("\n").slice(1, 4).join("\n")); process.exit(1); };
process.on("uncaughtException", crash);
process.on("unhandledRejection", crash);
let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail !== "" ? `-> ${JSON.stringify(detail).slice(0, 500)}` : ""); }
};
const group = (t) => console.log("\n" + t);

const db = await buildOutreachEnv({ letters: true, through: "0091" });
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const one = async (sql, args) => (await rows(sql, args))[0];
async function team(who, sql, args) {
  await db.exec("set session authorization authenticator");
  await db.exec("begin");
  try {
    await db.exec("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ ...FIREBASE, sub: SUBS[who], role: "authenticated" })]);
    const out = (await db.query(sql, args)).rows;
    await db.exec("commit");
    return out;
  } catch (error) {
    await db.exec("rollback");
    throw error;
  } finally {
    await db.exec("set session authorization postgres");
  }
}
const refused = async (name, run, words) => {
  try { await run(); ok(name, false, "was accepted"); } catch (e) { ok(name, !words || e.message.includes(words), e.message); }
};

const SAM = IDS.mailbox;
const box = async (email, name, status) =>
  (await one("insert into outreach_mailboxes (email, from_name, status, gmail_history_id, warmup_enabled) values ($1,$2,$3,'100',false) returning id", [email, name, status])).id;
const ZED = await box("zed@kazi.test", "Zed Quill", "active");
const GONE = await box("gone@kazi.test", "Gone Person", "disconnected");

const FACT = [{ fact: "They roast coffee in a converted chapel", quote: "roasted in our converted chapel", url: "https://x.test/" }];
let n = 0;
const prospect = async (mailbox) => {
  n++;
  const p = { email: `p${n}@brand${n}.test`, first_name: `Pat${n}`, company: `Brand ${n}`, website: `https://brand${n}.test` };
  p.id = (mailbox
    ? await one("insert into outreach_prospects (email, first_name, company, website, mailbox_id) values ($1,$2,$3,$4,$5) returning id", [p.email, p.first_name, p.company, p.website, mailbox])
    : await one("insert into outreach_prospects (email, first_name, company, website) values ($1,$2,$3,$4) returning id", [p.email, p.first_name, p.company, p.website])).id;
  return p;
};
const approvedDraft = async (p) => {
  await db.query("select outreach_letters_start(array[$1]::uuid[])", [p.id]);
  p.letter = (await one("update outreach_letters set status = 'drafted', facts = $2, email_subject = 'Hoodies', email_body = $3, email_problems = '{}' where prospect_id = $1 returning id",
    [p.id, JSON.stringify(FACT), `Hi ${p.first_name},\n\nAbout the chapel.\n\nSam`])).id;
  await team("dina", "select outreach_email_review($1::uuid[], 'approve')", [[p.letter]]);
  return p;
};
const owner = async (p) => (await one("select mailbox_id m from outreach_prospects where id = $1", [p.id])).m;
const enrolment = (p) => one("select * from outreach_enrollments where prospect_id = $1", [p.id]);

await db.query("update outreach_letter_settings set sender_name = 'Sam Rai', sender_company = 'Kazi Manufacturing'");
await team("dina", "select outreach_autopilot_set(true, 20, true)");
const autopilot = (await one("select sequence_id s from outreach_autopilot")).s;

group("What was there before");
const emailed = await prospect();
const thread = (await one("insert into outreach_enrollments (sequence_id, prospect_id, mailbox_id, status, last_step_position, gmail_thread_id, next_send_at) values ($1,$2,$3,'active',1,'t-1', now() + interval '9 days') returning id", [autopilot, emailed.id, ZED])).id;
await db.query("insert into outreach_messages (mailbox_id, prospect_id, enrollment_id, direction, kind, gmail_message_id) values ($1,$2,$3,'outbound','sequence','m-1')", [ZED, emailed.id, thread]);
await db.query("update outreach_prospects set status = 'contacted' where id = $1", [emailed.id]);
const queued = await approvedDraft(await prospect());
await db.query("select outreach_autopilot_tick()");
ok("an approved draft was queued with no account yet", (await enrolment(queued)).mailbox_id === null);
const waiting = [];
for (let i = 0; i < 4; i++) waiting.push(await prospect());
// Everything drafted before this is signed with the name in Settings (Sam), except where someone signed by hand.
const drafted = async (sign) => {
  const p = await prospect();
  await db.query("select outreach_letters_start(array[$1]::uuid[])", [p.id]);
  await db.query("update outreach_letters set status = 'drafted', facts = $2, email_subject = 'Hoodies', email_body = $3, email_problems = '{}' where prospect_id = $1",
    [p.id, JSON.stringify(FACT), `Hi ${p.first_name},\n\nSam, about the chapel.\n\n${sign}\n`]);
  return p;
};
const unread = [];
for (let i = 0; i < 4; i++) unread.push(await drafted("Sam"));
const handSigned = await drafted("Sammy");
const approved = [queued, await approvedDraft(await prospect()), await approvedDraft(await prospect())];

await db.query("update outreach_mailboxes set created_at = now() - interval '1 year' where id = $1", [ZED]);
await db.exec(read("migrations/0092_outreach_accounts.sql"));

ok("a brand already emailed stays with the account that wrote", (await owner(emailed)) === ZED);
const together = await rows("select distinct mailbox_id m from outreach_prospects where id <> $1", [emailed.id]);
ok("the rest stay together, on the account of the name they are drafted under", together.length === 1 && together[0].m === SAM, together);
ok("the queued email is on that account", (await enrolment(queued)).mailbox_id === SAM);
const draftOf = (p) => one("select email_body b, email_review r from outreach_letters where prospect_id = $1", [p.id]);
ok("no draft is changed", (await Promise.all(unread.map(async (p) => (await draftOf(p)).b === `Hi ${p.first_name},\n\nSam, about the chapel.\n\nSam\n`))).every(Boolean));
ok("approved ones are still approved", (await Promise.all(approved.map(async (p) => (await draftOf(p)).r === "approved"))).every(Boolean));

group("New brands");
await db.query("delete from outreach_prospects");
const a = await prospect(SAM), b = await prospect(SAM), c = await prospect(SAM);
ok("an account named at import is kept", (await owner(a)) === SAM && (await owner(c)) === SAM);
ok("an unnamed one goes to the account with the fewest waiting", (await owner(await prospect())) === ZED);
await db.query("insert into outreach_prospects (email) values ('m1@x.test'), ('m2@x.test'), ('m3@x.test'), ('m4@x.test')");
const spread = await rows("select mailbox_id m, count(*)::int c from outreach_prospects group by 1 order by 2");
ok("a batch is spread evenly", spread.length === 2 && spread.every((r) => r.c === 4), spread);
const byHand = (await team("dina", "insert into outreach_prospects (email) values ('hand@x.test') returning mailbox_id"))[0].mailbox_id;
ok("one added by a person on the page gets an account too", [SAM, ZED].includes(byHand), byHand);
await db.query("delete from outreach_prospects where email like '%@x.test'");

group("Sending");
const net = installFakes(db);
const ENV = { ...WORKER_ENV };
for (const id of [SAM, ZED]) await db.query("insert into outreach_mailbox_credentials (mailbox_id, refresh_token, access_token, access_token_expires_at) values ($1,$2,$3, now() + interval '1 day')", [id, await encryptSecret(ENV, "r"), await encryptSecret(ENV, "ya29.x")]);
await db.query("delete from outreach_prospects");
const theirs = [];
for (const mailbox of [SAM, SAM, ZED, ZED, ZED]) theirs.push(await approvedDraft(await prospect(mailbox)));
await db.query("select outreach_autopilot_tick()");
ok("each is queued on its own account", (await Promise.all(theirs.map(async (p) => (await enrolment(p)).mailbox_id === (await owner(p))))).every(Boolean));
const due = async (id) => (await one("select outreach_due_enrollments($1, 20) d", [id])).d.map((row) => row.prospect.id).sort();
ok("an account is offered only its own brands", JSON.stringify(await due(SAM)) === JSON.stringify(theirs.slice(0, 2).map((p) => p.id).sort()) && (await due(ZED)).length === 3);
for (let i = 0; i < 6; i++) {
  await db.exec("update outreach_sequences set send_days = '{1,2,3,4,5,6,7}', send_from = '00:00', send_until = '23:59:59'; update outreach_mailboxes set next_send_at = now()");
  await runOutreachCron(ENV);
}
const sent = await rows("select prospect_id, mailbox_id from outreach_messages where direction = 'outbound'");
const wrong = [];
for (const m of sent) if (m.mailbox_id !== (await one("select mailbox_id m from outreach_prospects where id = $1", [m.prospect_id])).m) wrong.push(m);
ok("all five went out, each from its brand's account", sent.length === 5 && wrong.length === 0, { sent: sent.length, wrong });
ok("Gmail was asked five times", net.gmail.state.sent.length === 5, net.gmail.state.sent.length);

group("Moving a brand");
const mover = await approvedDraft(await prospect(SAM));
await db.query("select outreach_autopilot_tick()");
await team("dina", "update outreach_prospects set mailbox_id = $2 where id = $1", [mover.id, ZED]);
ok("its queued email moves with it", (await owner(mover)) === ZED && (await enrolment(mover)).mailbox_id === ZED);
await refused("one already emailed stays where it is", () => team("dina", "update outreach_prospects set mailbox_id = $2 where id = $1", [theirs[0].id, ZED]), "already been emailed");
await db.query("update outreach_prospects set company = 'Renamed' where id = $1", [theirs[0].id]);
ok("but it can still be edited", (await one("select company c from outreach_prospects where id = $1", [theirs[0].id])).c === "Renamed");
const viewOnly = await team("nabin", "update outreach_prospects set mailbox_id = $2 where id = $1 returning id", [mover.id, SAM]);
ok("someone who can only view can't move one", viewOnly.length === 0 && (await owner(mover)) === ZED);
// While it sends, the Worker holds an email half an hour ahead; one that went out but couldn't be recorded says so.
const going = await approvedDraft(await prospect(SAM));
await db.query("select outreach_autopilot_tick()");
const moveGoing = () => team("dina", "update outreach_prospects set mailbox_id = $2 where id = $1", [going.id, ZED]);
await db.query("update outreach_enrollments set next_send_at = now() + interval '30 minutes' where prospect_id = $1", [going.id]);
await refused("one being sent right now stays where it is", moveGoing, "being sent");
await db.query("update outreach_enrollments set next_send_at = now(), status = 'error', status_detail = 'This email was sent but could not be recorded' where prospect_id = $1", [going.id]);
await refused("nor does one that went out and couldn't be recorded", moveGoing, "already been emailed");
await db.query("delete from outreach_prospects where id = $1", [going.id]);

group("The page");
const shown = await rows("select prospect_id, mailbox_id from outreach_pipeline");
ok("every row says its account", shown.length === 6 && shown.every((r) => [SAM, ZED].includes(r.mailbox_id)), shown);
const counted = await team("dina", "select * from outreach_pipeline_counts_by_mailbox()");
ok("counts by account add up", counted.reduce((sum, r) => sum + Number(r.n), 0) === 6 && counted.every((r) => r.mailbox_id && r.stage), counted);
ok("someone without Outreach counts nothing", (await team("sita", "select * from outreach_pipeline_counts_by_mailbox()")).length === 0);

group("Drafts are signed by the account");
async function api(action, body) {
  const request = new Request("https://app.test/api/outreach", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenFor(SUBS.dina)}` }, body: JSON.stringify({ action, ...body }) });
  try {
    const response = await handleOutreachApi(request, ENV);
    return { status: response.status, ...(await response.json()) };
  } catch (error) {
    if (error instanceof AuthError) return { status: error.status, error: error.message };
    throw error;
  }
}
const researched = async (mailbox) => {
  const p = await prospect(mailbox);
  await db.query("select outreach_letters_start(array[$1]::uuid[])", [p.id]);
  p.letter = (await one("update outreach_letters set status = 'researched', facts = $2 where prospect_id = $1 returning id", [p.id, JSON.stringify(FACT)])).id;
  return p;
};
for (const [mailbox, name, not] of [[ZED, "Zed", "Sam"], [SAM, "Sam", "Zed"]]) {
  const p = await researched(mailbox);
  const step = await api("local_next", { id: p.letter, only: "email" });
  const asked = `${step.job?.ask?.system ?? ""}\n${step.job?.ask?.user ?? ""}`;
  ok(`${name}'s brand is drafted as ${name}`, asked.includes(name) && !asked.includes(not), step.job?.ask ?? step);
  const text = JSON.stringify({ subject: "Hoodies for your team", body: `Hi ${p.first_name},\n\nI read that you roast coffee in a converted chapel. I run a small garment factory in Kathmandu and we make custom hoodies with your own embroidery, from 100 pieces a style.\n\nIf a small run would help, reply and I'll send examples.\n\nKind regards,\n${name}` });
  const job = step.job;
  const saved = await api("local_save", { id: job.id, kind: job.kind, only: job.only, version: job.version, try: job.try, text });
  ok(`and passes the rules signed ${name}`, saved.letter?.email_problems?.length === 0, saved.letter?.email_problems ?? saved);
}
const edited = await researched(ZED);
await db.query("update outreach_letters set status = 'drafted', email_subject = 's', email_body = 'b' where id = $1", [edited.letter]);
const change = await api("letter_edit", { id: edited.letter, email_body: `Hi ${edited.first_name},\n\nI read that you roast coffee in a converted chapel. We make custom hoodies with your own embroidery, from 100 pieces a style, at a small factory in Kathmandu.\n\nReply if a small run would help.\n\nKind regards,\nZed`, email_subject: "Hoodies for your team" });
ok("an edit by hand is checked against the account's name too", change.status === 200 && !(change.letter?.email_problems ?? ["?"]).some((x) => /sign/i.test(x)), change);

group("Running twice, and the undo");
const before = JSON.stringify(await rows("select id, mailbox_id from outreach_prospects order by id"));
await db.exec(read("migrations/0092_outreach_accounts.sql"));
ok("running it again moves nobody", JSON.stringify(await rows("select id, mailbox_id from outreach_prospects order by id")) === before);
await db.exec(read("undo/0092_outreach_accounts.undo.sql"));
const columns = (await rows("select column_name c from information_schema.columns where table_name = 'outreach_pipeline'")).map((r) => r.c);
ok("the undo restores 0091's view", columns.includes("prospect_id") && !columns.includes("mailbox_id"), columns);
ok("and removes the rules", (await rows("select 1 from pg_trigger where tgname in ('outreach_prospects_assign','outreach_prospects_move','outreach_enrollments_own_account')")).length === 0);
ok("the view is still the team's to read", (await team("dina", "select count(*)::int c from outreach_pipeline"))[0].c > 0);
await db.exec(read("migrations/0092_outreach_accounts.sql"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
