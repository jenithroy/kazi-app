// Rehearsal of 0096_cold_calls.sql and its undo on a scratch Postgres. Nothing here touches the live database.
//   node 0096.test.mjs      (or: npm run test:0096)
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { as, FIREBASE, snapshot } from "./env.mjs";
import { addProspect, buildOutreachEnv, SUBS } from "./outreach-env.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => fs.readFileSync(REPO + p, "utf8").replace(/\r\n/g, "\n");
const M0096 = read("supabase/migrations/0096_cold_calls.sql");
const U0096 = read("supabase/undo/0096_cold_calls.undo.sql");

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${detail}` : ""); }
};
const group = (t) => console.log("\n" + t);
async function raises(promise) {
  try { await promise; return { raised: false, message: "" }; }
  catch (e) { return { raised: true, message: String(e.message) }; }
}

const db = await buildOutreachEnv({ through: "0091", letters: true });
const phoned = await addProspect(db, 1);
const silent = await addProspect(db, 2);
await db.query(`update outreach_prospects set phone = '+1 416 555 0101' where id = $1`, [phoned.id]);

const before = await snapshot(db);

group("applying");
await db.exec(M0096);
ok("applies", true);
const again = await raises(db.exec(M0096));
ok("applies a second time", !again.raised, again.message);

const grant = async (position) => (await db.query(
  `select can_view v, can_edit e from position_permissions where position_id = $1 and section_id = 'cold_calls'`, [position])).rows[0];
group("who starts with the page");
ok("the director may see and edit it", (await grant("director"))?.v === true && (await grant("director"))?.e === true);
ok("staff do not get it", !(await grant("staff"))?.v);

// the person hired to phone: the Cold Calls switch and nothing of Outreach
await db.exec(`
  insert into positions (id, label, tier) values ('caller','Cold Caller',1), ('watcher','Watcher',1);
  insert into position_permissions (position_id, section_id, can_view, can_edit) values
    ('caller','cold_calls',true,true), ('watcher','cold_calls',true,false)
    on conflict (position_id, section_id) do update set can_view = excluded.can_view, can_edit = excluded.can_edit;
  insert into people (id, email, full_name, position_id, status, legacy_firebase_uid) values
    ('00000000-0000-0000-0000-0000000000e1','cara@example.test','Cara Caller','caller','Active','uid-caller'),
    ('00000000-0000-0000-0000-0000000000e2','wim@example.test','Wim Watcher','watcher','Active','uid-watcher');
`);
const CARA = { sub: "uid-caller" }, WIM = { sub: "uid-watcher" }, STAFF = { sub: SUBS.sita }, DINA = { sub: SUBS.dina };
const rows = (who, sql, args) => as(db, who, async () => (await db.query(sql, args)).rows);
const call = (who, id, outcome, extra = "") => as(db, who, async () => {
  await db.query(`insert into outreach_calls (prospect_id, outcome${extra ? ", called_by" : ""}) values ($1, $2${extra ? `, '${extra}'` : ""})`, [id, outcome]);
  return (await db.query(`select outcome, called_by from outreach_calls where prospect_id = $1`, [id])).rows;
});

group("what the caller can see");
const seen = await rows(CARA, `select id, phone from outreach_prospects`);
ok("only brands with a phone number", seen.length === 1 && seen[0].id === phoned.id, JSON.stringify(seen));
ok("no emails sent to brands", (await rows(CARA, `select id from outreach_messages`)).length === 0);
ok("no mailboxes", (await rows(CARA, `select id from outreach_mailboxes`)).length === 0);
ok("a view-only role sees them too", (await rows(WIM, `select id from outreach_prospects`)).length === 1);
ok("someone without the page sees nothing", (await rows(STAFF, `select id from outreach_prospects`)).length === 0);
ok("Outreach still sees every brand", (await rows(DINA, `select id from outreach_prospects`)).length === 2);

group("what the caller can do");
const made = await call(CARA, phoned.id, "no_answer");
ok("logs a call under their own name", made.length === 1 && made[0].called_by === "00000000-0000-0000-0000-0000000000e1", JSON.stringify(made));
ok("cannot log it as somebody else", (await raises(call(CARA, phoned.id, "contacted", "00000000-0000-0000-0000-0000000000d1"))).raised);
ok("cannot make up a status", (await raises(call(CARA, phoned.id, "maybe"))).raised);
ok("cannot log a brand with no phone", (await raises(call(CARA, silent.id, "contacted"))).raised);
ok("view-only cannot log", (await raises(call(WIM, phoned.id, "contacted"))).raised);
ok("without the page cannot log", (await raises(call(STAFF, phoned.id, "contacted"))).raised);
ok("cannot change the brand itself", (await rows(CARA, `update outreach_prospects set company = 'x' returning id`)).length === 0);
await db.query(`insert into outreach_calls (prospect_id, outcome) values ($1, 'call_back')`, [phoned.id]);
ok("cannot rewrite history", (await raises(rows(CARA, `update outreach_calls set note = 'x' returning id`))).raised);
ok("cannot erase history", (await raises(rows(CARA, `delete from outreach_calls returning id`))).raised);

group("'not interested' stops the emails");
const state = async () => ({
  prospect: (await db.query(`select status from outreach_prospects where id = $1`, [phoned.id])).rows[0].status,
  enrollment: (await db.query(`select status from outreach_enrollments where prospect_id = $1`, [phoned.id])).rows[0].status,
  listed: (await db.query(`select count(*)::int n from outreach_suppressions`)).rows[0].n,
});
const calm = await state();
ok("other answers change nothing", calm.prospect === "contacted" && calm.enrollment === "active" && calm.listed === 0, JSON.stringify(calm));
// as the caller again, but kept: the check below reads tables a caller cannot
await db.exec("set session authorization authenticator");
await db.exec("begin");
await db.exec("set local role authenticated");
await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ ...FIREBASE, sub: CARA.sub, role: "authenticated" })]);
await db.query(`insert into outreach_calls (prospect_id, outcome) values ($1, 'not_interested')`, [phoned.id]);
await db.query(`insert into outreach_calls (prospect_id, outcome) values ($1, 'not_interested')`, [phoned.id]); // twice is fine
await db.exec("commit");
await db.exec("set session authorization postgres");
const after = await state();
ok("the brand is marked and its emails stop", after.prospect === "not_interested" && after.enrollment === "stopped" && after.listed === 1, JSON.stringify(after));

group("undo");
await db.query(`delete from outreach_calls`);
await db.exec(`delete from position_permissions where position_id in ('caller','watcher'); delete from people where position_id in ('caller','watcher'); delete from positions where id in ('caller','watcher')`);
await db.exec(U0096);
ok("puts the database back as it was", (await snapshot(db)) === before);
const twice = await raises(db.exec(U0096));
ok("can be run twice", !twice.raised, twice.message);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
