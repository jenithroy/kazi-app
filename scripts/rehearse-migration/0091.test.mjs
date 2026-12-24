// Rehearsal of 0091_outreach_autopilot.sql, its undo and the Worker's side of it, on a scratch Postgres with Gmail and the AI model played in
// memory. Nothing here touches the live database or the network. Run: node scripts/rehearse-migration/0091.test.mjs
//
// What it proves: existing rows are moved as described (quiz addresses, limits above 20, letters stopped for want of an address); a prospect goes
// from new to researched, drafted, approved, sent and followed up without a hand on it except the approval; the first N approvals are a person's;
// a draft with problems is never approved by rule; nothing is sent while the autopilot is off; 20 a day per mailbox holds with follow-ups in the
// count; several mailboxes share new prospects and a prospect keeps their mailbox; a reply stops the follow-ups; do-not-contact is obeyed;
// people without access can do none of it; it is safe to run twice, and the undo restores 0084's and 0086's functions.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { FIREBASE } from "./env.mjs";
import { IDS, SUBS, buildOutreachEnv } from "./outreach-env.mjs";
import { WORKER_ENV, installFakes } from "./outreach-fakes.mjs";
import { encryptSecret } from "../../worker/lib/outreach/crypto.js";
import { runOutreachCron } from "../../worker/lib/outreach/index.js";
import { runLettersCron } from "../../worker/lib/outreach/letters/index.js";
import { editOne, writeOne } from "../../worker/lib/outreach/letters/service.js";
import { startingAt } from "../../worker/lib/outreach/worker.js";
import { serviceClient } from "../../worker/lib/outreach/util.js";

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

const db = await buildOutreachEnv({ letters: true });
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
const FACT = [{ fact: "They roast coffee in a converted chapel", quote: "roasted in our converted chapel", url: "https://x.test/" }];
let n = 0;
const prospect = async (extra = {}) => {
  n++;
  const p = { email: `p${n}@brand${n}.test`, first_name: `Pat${n}`, company: `Brand ${n}`, website: `https://brand${n}.test`, ...extra };
  p.id = (await one("insert into outreach_prospects (email, first_name, company, website) values ($1,$2,$3,$4) returning id", [p.email, p.first_name, p.company, p.website])).id;
  return p;
};
const draft = async (p, extra = {}) => {
  await db.query("select outreach_letters_start(array[$1]::uuid[])", [p.id]);
  p.letter = (await one("update outreach_letters set status = 'drafted', facts = $2, email_subject = $3, email_body = $4, email_problems = $5 where prospect_id = $1 returning id",
    [p.id, JSON.stringify(FACT), `Hoodies for ${p.company}`, `Hi ${p.first_name}, about the chapel.\n\nSam`, extra.problems ?? []])).id;
  return p;
};
const stage = async (p) => (await one("select stage from outreach_pipeline where prospect_id = $1", [p.id])).stage;
const letter = (p) => one("select * from outreach_letters where prospect_id = $1", [p.id]);
const enrolment = (p) => one("select * from outreach_enrollments where prospect_id = $1", [p.id]);

group("What was there before");
const old1 = await prospect();
const old2 = await prospect();
await db.query("select 1 from (select set_config('request.jwt.claims', '{}', true)) x");
for (const [p, status, facts] of [[old1, "no_address", FACT], [old2, "no_address", []]]) {
  await db.query("insert into outreach_letters (prospect_id, slug, code, status, facts, landing_url) values ($1, $2, outreach_letter_code(), $3, $4, 'https://kazimanufacturing.com/quiz/?utm_source=letter')", [p.id, `old-${p.first_name.toLowerCase()}`, status, JSON.stringify(facts)]);
}
await db.query("update outreach_letter_settings set sender_name = 'Sam Rai'");
const fnDef = async (name) => (await one("select pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = $1", [name])).d;
const dueBefore = await fnDef("outreach_due_enrollments");
const addBefore = await fnDef("outreach_letters_add");
await db.exec(read("migrations/0091_outreach_autopilot.sql"));
const cfg = await one("select * from outreach_letter_settings");
ok("the QR code goes to the website's front page", cfg.qr_url === "https://kazimanufacturing.com/?utm_source=letter&utm_campaign=letters", cfg.qr_url);
ok("so does the landing address, with its {slug}", cfg.landing_url.startsWith("https://kazimanufacturing.com/?") && cfg.landing_url.includes("{slug}"), cfg.landing_url);
ok("and an unposted letter's", (await letter(old1)).landing_url === "https://kazimanufacturing.com/?utm_source=letter");
ok("the mailbox limit came down to 20", (await one("select daily_limit d from outreach_mailboxes")).d === 20);
ok("a letter stopped for want of an address can be written", (await letter(old1)).status === "researched" && (await letter(old2)).status === "no_address");
ok("the autopilot starts switched off", (await one("select enabled e from outreach_autopilot")).e === false);
await db.exec("update outreach_mailboxes set daily_limit = 30");
await db.exec(read("migrations/0091_outreach_autopilot.sql"));
ok("running it twice is safe and leaves a limit raised since alone", (await one("select daily_limit d from outreach_mailboxes")).d === 30);
await db.exec("update outreach_mailboxes set daily_limit = 20, warmup_enabled = false; delete from outreach_prospects");

group("Who may use it");
await refused("someone without Outreach can't approve", () => team("sita", "select outreach_email_review('{}', 'approve')"), "edit access");
await refused("or switch the autopilot", () => team("nabin", "select outreach_autopilot_set(true)"), "edit access");
await refused("nobody but the Worker runs the tick", () => team("dina", "select outreach_autopilot_tick()"), "permission denied");
await refused("or the internal enrol", () => team("dina", "select outreach_autopilot_enroll()"), "permission denied");
await refused("or writes the table directly", () => team("dina", "update outreach_autopilot set enabled = true"), "permission denied");

const net = installFakes(db);
const gmail = net.gmail;
// The AI model: every draft is good unless a test says otherwise. The prospects' sites answer with nothing (research is not tested here).
let ai = () => ({ subject: "Hoodies for your team", body: "Hi Pat,\n\nI read that you roast coffee in a converted chapel, which is a lovely use for one. I run a small garment factory in Kathmandu and we make custom hoodies with your own embroidery and neck labels, from 100 pieces a style.\n\nIf a small hoodie run would help, reply and I'll send a few examples.\n\nKind regards,\nSam" });
const asked = [];
const base = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(typeof input === "string" ? input : input.url ?? input);
  if (!url.includes("openrouter.ai")) return base(input, init);
  asked.push(init.body);
  const out = ai();
  if (out instanceof Error) return new Response(JSON.stringify({ error: { message: "rate limited" } }), { status: 429 });
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) }, finish_reason: "stop" }] }), { status: 200, headers: { "Content-Type": "application/json" } });
};
const ENV = { ...WORKER_ENV, OPENROUTER_API_KEY: "test-key" };
const creds = async (id) => db.query("insert into outreach_mailbox_credentials (mailbox_id, refresh_token, access_token, access_token_expires_at) values ($1,$2,$3, now() + interval '1 day')", [id, await encryptSecret(ENV, "r"), await encryptSecret(ENV, "ya29.x")]);
await creds(IDS.mailbox);
// The follow up's hours are London office hours; the tests run at any hour.
const anyHour = () => db.exec("update outreach_sequences set send_days = '{1,2,3,4,5,6,7}', send_from = '00:00', send_until = '23:59:59' where all_mailboxes; update outreach_mailboxes set next_send_at = now()");
const minute = async () => { await anyHour(); await runOutreachCron(ENV); };
const approve = (...ps) => team("dina", "select outreach_email_review($1::uuid[], 'approve') r", [ps.map((p) => p.letter)]).then((r) => r[0].r);
const review = (action, ...ps) => team("dina", "select outreach_email_review($1::uuid[], $2) r", [ps.map((p) => p.letter), action]).then((r) => r[0].r);
const toOf = (sent) => /^To: .*?([\w.]+@[\w.]+)>?\s*$/m.exec(sent.raw)?.[1];

group("Writing: an email without a printed letter");
const w = await prospect();
await db.query("select outreach_letters_start(null)");
await db.query("update outreach_letters set status = 'researched', facts = $2 where prospect_id = $1", [w.id, JSON.stringify(FACT)]);
ok("a researched prospect shows as researched", (await stage(w)) === "researched");
const client = serviceClient(ENV);
w.letter = (await letter(w)).id;
let row = await writeOne(ENV, client, w.letter);
ok("with no address it gets an email and no letter", row.status === "drafted" && row.body === null && row.email_subject === "Hoodies for your team", row);
ok("the email passes the house rules", row.email_problems.length === 0, row.email_problems);
ok("one model call for it", asked.length === 1, asked.length);
ok("it waits for approval", (await stage(w)) === "to_approve");
await refused("a printed letter with no address is refused", () => writeOne(ENV, client, w.letter, { only: "letter" }), "No postal address");
await db.query("update outreach_letters set status = 'researched', email_subject = null, email_body = null where id = $1", [w.letter]);
ai = () => new Error("busy");
const quick = { passes: 1, deadline: Date.now() + 5000 };
await refused("when no model answers, the run fails", () => writeOne(ENV, client, w.letter, quick));
ok("and the prospect stays researched, to be tried again", (await letter(w)).status === "researched");
ai = () => ({ subject: "Hoodies for your team", body: "Hi Pat,\n\nI read that you roast coffee in a converted chapel, which is a lovely use for one. I run a small garment factory in Kathmandu and we make custom hoodies with your own embroidery and neck labels, from 100 pieces a style.\n\nIf a small hoodie run would help, reply and I'll send a few examples.\n\nKind regards,\nSam" });
await writeOne(ENV, client, w.letter);

group("Approving, with the autopilot off");
ok("approving works", (await approve(w)) === 1 && (await stage(w)) === "sending");
const seq = (await one("select sequence_id s from outreach_autopilot")).s;
ok("it is in the autopilot's follow up of three emails", (await enrolment(w)).sequence_id === seq && (await one("select count(*)::int c from outreach_steps where sequence_id = $1", [seq])).c === 3);
await minute();
ok("nothing is sent while it is off", gmail.state.sent.length === 0);
await runLettersCron(ENV);
ok("and nothing is written", (await one("select last_run_summary s from outreach_letter_state")).s.reason === "auto_write is off");
await refused("an approved email can't be edited", () => editOne(client, w.letter, { email_subject: "Other" }), "Take it back");
await refused("or rewritten", () => writeOne(ENV, client, w.letter, { only: "email" }), "Take it back");
await refused("or changed behind the page's back", () => db.query("update outreach_letters set email_body = 'x' where id = $1", [w.letter]), "Take it back");
ok("taking it back pulls it out", (await review("reset", w)) === 1 && !(await enrolment(w)) && (await stage(w)) === "to_approve");
ok("then it can be edited", (await editOne(client, w.letter, { email_subject: "Hoodies for Brand" })).email_subject === "Hoodies for Brand");
const bad = await draft(await prospect(), { problems: ["contains a link"] });
ok("a draft with a problem can't be approved", (await approve(bad)) === 0 && (await stage(bad)) === "to_approve");
const skipped = await draft(await prospect());
ok("skipping one stops it", (await review("skip", skipped)) === 1 && (await stage(skipped)) === "stopped");

group("Switched on");
await db.exec("update outreach_mailboxes set status = 'paused'");
await refused("it needs a connected mailbox", () => team("dina", "select outreach_autopilot_set(true)"), "Connect a mailbox");
await db.exec("update outreach_mailboxes set status = 'active'");
await team("dina", "select outreach_autopilot_set(true, 2)");
const fresh = await prospect();
const noSite = await prospect({ website: null });
await db.query("select outreach_autopilot_tick()");
ok("a new prospect is picked up by itself", (await letter(fresh))?.status === "new" && (await stage(fresh)) === "new");
ok("one with no website is not", !(await letter(noSite)) && (await stage(noSite)) === "stopped");
ok("drafts wait: nobody has approved two yet", (await stage(w)) === "to_approve");
await approve(w);
const second = await draft(await prospect());
const third = await draft(await prospect());
await db.query("select outreach_autopilot_tick()");
ok("one approval is not enough either", (await stage(second)) === "to_approve");
await approve(second);
await db.query("select outreach_autopilot_tick()");
ok("after two, a clean draft is approved by rule", (await stage(third)) === "sending" && (await letter(third)).email_auto_approved === true);
ok("one with a problem never is", (await stage(bad)) === "to_approve");
ok("nor one that was skipped", (await stage(skipped)) === "stopped");
await team("dina", "select outreach_autopilot_set(null, null, true)");
const fourth = await draft(await prospect());
await db.query("select outreach_autopilot_tick()");
ok("with 'approve every email' on, nothing is", (await stage(fourth)) === "to_approve");
await minute();
ok("it sends", gmail.state.sent.length === 1 && (await one("select status s from outreach_prospects where id = $1", [w.id])).s === "contacted", gmail.state.sent.length);
ok("the drafted subject", /^Subject: Hoodies for Brand\s*$/m.test(gmail.state.sent[0].raw), gmail.state.sent[0].raw.slice(0, 300));
ok("with a way to unsubscribe", /^List-Unsubscribe:/m.test(gmail.state.sent[0].raw));
ok("a sent email can't be taken back", (await review("reset", w)) === 0 && (await letter(w)).email_review === "approved");
await db.query("update outreach_enrollments set next_send_at = now() + interval '20 minutes' where prospect_id = $1", [third.id]);
ok("nor one being sent this moment", (await review("reset", third)) === 0);
await db.query("update outreach_enrollments set next_send_at = now() where prospect_id = $1", [third.id]);
await db.query("insert into outreach_suppressions (value) values ($1)", [fourth.email]);
await approve(fourth);
ok("someone on the do-not-contact list is never put in", !(await enrolment(fourth)) && (await stage(fourth)) === "stopped");

group("Follow-ups and replies");
const wait = await one("select round(extract(epoch from (next_send_at - last_sent_at)) / 86400)::int d from outreach_enrollments where prospect_id = $1", [w.id]);
ok("the follow-up is 3 days later", wait.d === 3, wait);
await minute(); await minute();
const before = gmail.state.sent.length;
await db.query("update outreach_enrollments set next_send_at = now() - interval '1 minute' where prospect_id = $1", [w.id]);
await minute();
const follow = gmail.state.sent.at(-1);
ok("it goes out in the same thread", gmail.state.sent.length === before + 1 && toOf(follow) === w.email && follow.threadId === gmail.state.sent[0].threadId, toOf(follow));
const e2 = await enrolment(second);
gmail.deliver({ from: `Pat <${second.email}>`, threadId: e2.gmail_thread_id, text: "Yes, send me some examples." });
await minute();
ok("a reply stops the rest", (await enrolment(second)).status === "replied" && (await stage(second)) === "replied", (await enrolment(second)).status);

group("Several mailboxes and 20 a day");
const box2 = (await one("insert into outreach_mailboxes (email, from_name, status, gmail_history_id, warmup_enabled) values ('two@kazi.test', 'Sam Rai', 'active', '100', false) returning *")).id;
ok("a new mailbox starts with a limit of 20", (await one("select daily_limit d from outreach_mailboxes where id = $1", [box2])).d === 20);
await creds(box2);
await team("dina", "select outreach_autopilot_set(null, 0, false)");
const many = [];
for (let i = 0; i < 60; i++) many.push(await draft(await prospect()));
await db.query("select outreach_autopilot_tick()");
for (let i = 0; i < 45; i++) await minute();
const per = await rows("select mailbox_id, count(*)::int c from outreach_messages where direction = 'outbound' and occurred_at > now() - interval '1 day' group by 1");
ok("both mailboxes sent", per.length === 2, per);
ok("each stopped at 20, follow-ups and all", per.every((r) => r.c === 20), per);
const twice = await one("select count(*)::int c from (select prospect_id from outreach_messages where step_position = 1 and kind = 'sequence' group by 1 having count(*) > 1) x");
ok("nobody got the first email twice", twice.c === 0);
const from2 = await one("select e.* from outreach_enrollments e where mailbox_id = $1 and last_step_position = 1 limit 1", [box2]);
await db.exec("update outreach_messages set occurred_at = now() - interval '2 days'");
await db.query("update outreach_enrollments set next_send_at = now() + interval '9 days'");
await db.query("update outreach_enrollments set next_send_at = now() - interval '1 minute' where id = $1", [from2.id]);
await minute(); await minute();
const sentBy = await rows("select mailbox_id from outreach_messages where enrollment_id = $1", [from2.id]);
ok("a follow-up comes from the mailbox that wrote first", sentBy.length === 2 && sentBy.every((r) => r.mailbox_id === box2), sentBy);
await db.query("update outreach_mailboxes set status = 'disconnected' where id = $1", [IDS.mailbox]);
await db.query("update outreach_sequences set status = 'paused' where id = $1", [seq]);
await db.query("select outreach_autopilot_tick()");
const after = await one("select status, mailbox_id from outreach_sequences where id = $1", [seq]);
ok("losing one mailbox doesn't stop the others", after.status === "active" && after.mailbox_id === box2, after);
ok("mailboxes take turns to go first", JSON.stringify([0, 1, 2, 3].map((t) => startingAt(["a", "b", "c"], t).join(""))) === '["abc","bca","cab","abc"]' && startingAt([], 5).length === 0);

group("The page's numbers");
const counts = (await team("dina", "select outreach_pipeline_counts() c"))[0].c;
const total = (await one("select count(*)::int c from outreach_prospects")).c;
ok("every prospect is in exactly one stage", Object.values(counts).reduce((a, b) => a + b, 0) === total, [counts, total]);
ok("someone without Outreach sees none", (await team("sita", "select count(*)::int c from outreach_pipeline"))[0].c === 0);

group("Undo");
await db.exec(read("undo/0091_outreach_autopilot.undo.sql"));
ok("the two replaced functions are back as they were", (await fnDef("outreach_due_enrollments")) === dueBefore && (await fnDef("outreach_letters_add")) === addBefore);
ok("the autopilot's follow up is paused, its mail kept", (await one("select status s from outreach_sequences where id = $1", [seq])).s === "paused" && (await one("select count(*)::int c from outreach_messages")).c > 40);
await db.exec(read("migrations/0091_outreach_autopilot.sql"));
ok("and it can be applied again", (await one("select enabled e from outreach_autopilot")).e === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
