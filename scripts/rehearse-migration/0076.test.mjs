// Rehearsal of 0076_change_log.sql and its undo on a scratch Postgres. Nothing here touches the live database.
//
// What it proves: every table gets the recorder; inserts, updates (before and after) and deletes are kept with who did it and how; secrets,
// message text and huge values are left out; bookkeeping-only updates are skipped; only the top tier reads the history and nobody changes it;
// a fault in the recorder never refuses a save; the migration is safe to run twice; and the undo stops the recording but keeps the history.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { buildEnv, as, FIREBASE } from "./env.mjs";

const REPO = fileURLToPath(new URL("../../supabase/", import.meta.url));
const read = (p) => fs.readFileSync(REPO + p, "utf8").replace(/\r\n/g, "\n");
const MIGRATION = read("migrations/0076_change_log.sql");
const UNDO = read("undo/0076_change_log.undo.sql");

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${detail}` : ""); }
};
const group = (t) => console.log("\n" + t);

const DIRECTOR = { sub: "uid-director" }, ADMIN = { sub: "uid-admin" }, STAFF = { sub: "uid-staff" }, INACTIVE = { sub: "uid-gone" };
const SERVICE = { sub: "service", role: "service_role", iss: "supabase", aud: "authenticated" }, ANON = { sub: "anon", role: "anon", claimRole: "anon" };
const WRONG_ISSUER = { sub: "uid-director", iss: "https://evil.example/", aud: "x" };

const db = await buildEnv();
// stand-ins for the kinds of table that matter: money with a child, a message table, one with a secret, a two-column key, no key at all
await db.exec(`
  create table invoices (id uuid primary key default gen_random_uuid(), invoice_no text, client_name text, total_npr numeric(14,2), sales_return_amt numeric(14,2) default 0, note text, updated_at timestamptz default now());
  create table line_items (id uuid primary key default gen_random_uuid(), invoice_id uuid references invoices(id) on delete cascade, description text, qty numeric);
  create table chat_messages (id uuid primary key default gen_random_uuid(), thread_id uuid, sender_id uuid, body text, kind text, created_at timestamptz default now());
  create table push_tokens (id uuid primary key default gen_random_uuid(), person_id uuid, token text, platform text);
  create table activity_events (id uuid primary key default gen_random_uuid(), action text);
  create table ig_bot_threads (convo text primary key, value_reasons jsonb);
  create table ig_bot_seen_mids (mid text primary key);
  create table meta_ads (id text primary key, name text, creative_thumbnail_url text, last_synced_at timestamptz);
  create table loose_notes (words text);
  grant select, insert, update, delete on invoices, line_items, chat_messages, push_tokens, loose_notes to authenticated, service_role, anon;
`);

const rows = async (sql, p) => (await db.query(sql, p)).rows;
const log = (where = "true") => rows(`select * from change_log where ${where} order by id`);
// like as(), but committed, so the history can be read afterwards
async function commit(who, sql) {
  const role = who.role || "authenticated";
  await db.exec("set session authorization authenticator");
  await db.exec("begin");
  try {
    await db.exec(`set local role ${role}`);
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ ...(who.iss === undefined ? FIREBASE : { iss: who.iss, aud: who.aud }), sub: who.sub, role: who.claimRole || role })]);
    await db.exec(sql);
    await db.exec("commit");
  } catch (e) { await db.exec("rollback"); throw e; }
  finally { await db.exec("set session authorization postgres"); }
}
const errorOf = async (p) => { try { await p; return ""; } catch (e) { return String(e.message); } };

group("applying");
await db.exec(MIGRATION);
await db.exec(MIGRATION);
ok("runs twice", true);
const covered = (await rows(`select c.relname t from pg_trigger g join pg_class c on c.oid=g.tgrelid where g.tgname='zz_change_log' order by 1`)).map((r) => r.t);
for (const t of ["invoices", "line_items", "chat_messages", "push_tokens", "loose_notes", "people", "position_permissions"]) ok(`covers ${t}`, covered.includes(t));
ok("does not record the activity log, the bot's id lists or itself", !covered.includes("activity_events") && !covered.includes("ig_bot_seen_mids") && !covered.includes("change_log"));

group("what is written down");
const ID = "11111111-1111-1111-1111-111111111111";
await commit(DIRECTOR, `insert into invoices (id, invoice_no, client_name, total_npr, note) values ('${ID}', 'INV-001', 'Acme', 1000, null)`);
let r = (await log("table_name='invoices'")).at(-1);
ok("an insert keeps the whole row", r.op === "insert" && r.new_values.total_npr === 1000 && r.old_values === null);
ok("with who, how, the key and a name for it", r.person_name === "Dina Director" && r.via === "app" && r.row_key === ID && r.label === "INV-001", JSON.stringify(r));
await commit(ADMIN, `update invoices set sales_return_amt = 5000, updated_at = now() where id = '${ID}'`);
r = (await log("table_name='invoices'")).at(-1);
ok("an update keeps before and after", r.op === "update" && Number(r.old_values.sales_return_amt) === 0 && Number(r.new_values.sales_return_amt) === 5000);
ok("only the columns that changed", JSON.stringify(r.changed) === '["sales_return_amt","updated_at"]' && !("client_name" in r.new_values), JSON.stringify(r.changed));
ok("the person who changed it", r.person_name === "Nabin Admin");
let before = (await log()).length;
await commit(ADMIN, `update invoices set updated_at = now() + interval '1 minute' where id = '${ID}'`);
await commit(ADMIN, `update invoices set note = note where id = '${ID}'`);
ok("nothing for a bookkeeping-only or empty update", (await log()).length === before);
await commit(DIRECTOR, `insert into line_items (invoice_id, description, qty) values ('${ID}', 'Hoodie', 10)`);
await commit(DIRECTOR, `delete from invoices where id = '${ID}'`);
r = (await log("table_name='invoices' and op='delete'")).at(-1);
ok("a delete keeps what was deleted", r?.old_values.client_name === "Acme" && r.new_values === null);
r = (await log("table_name='line_items' and op='delete'")).at(-1);
ok("and the rows deleted along with it", r?.old_values.description === "Hoodie" && r.label === "Hoodie");

await commit(SERVICE, `insert into invoices (invoice_no) values ('INV-002')`);
r = (await log("label='INV-002'")).at(-1);
ok("the server's writes say so", r.via === "server" && r.person_id === null);
await db.exec(`insert into invoices (invoice_no) values ('INV-003')`);
r = (await log("label='INV-003'")).at(-1);
ok("so does the SQL editor", r.via === "database" && r.person_id === null);
await db.exec(`update position_permissions set can_edit = true where position_id = 'staff' and section_id = 'tasks'`);
await db.exec(`insert into position_permissions values ('staff','tasks',true,false) on conflict (position_id, section_id) do update set can_edit = false`);
r = (await log("table_name='position_permissions'")).at(-1);
ok("a two-column key is written whole", r?.row_key === "staff / tasks", r?.row_key);
await db.exec(`insert into loose_notes values ('hi')`);
ok("a table with no key still records", (await log("table_name='loose_notes'")).length === 1);
await db.exec(`truncate loose_notes`);
ok("emptying a table is recorded", (await log("table_name='loose_notes' and op='truncate'")).length === 1);

group("what is left out");
await commit(STAFF, `insert into chat_messages (id, body, kind) values ('${ID}', 'meet me at five', 'text')`);
await commit(STAFF, `update chat_messages set body = 'meet me at six' where id = '${ID}'`);
await commit(STAFF, `delete from chat_messages where id = '${ID}'`);
const chat = await log("table_name='chat_messages'");
ok("message events are recorded", chat.length === 3 && chat[1].changed.includes("body"));
ok("message text never is", !JSON.stringify(chat).includes("meet me") && chat[0].new_values.body === "[private]" && chat[0].new_values.kind === "text");
await commit(STAFF, `insert into push_tokens (token, platform) values ('ExponentPushToken[abc]', 'android')`);
r = (await log("table_name='push_tokens'")).at(-1);
ok("a token is hidden", r.new_values.token === "[hidden]" && r.new_values.platform === "android");
await db.exec(`insert into invoices (invoice_no, note) values ('INV-BIG', repeat('x', 30000)), ('INV-PIC', 'data:image/png;base64,AAAA')`);
const big = await log("label in ('INV-BIG','INV-PIC')");
ok("huge values and pictures are summarised", big.every((x) => x.new_values.note.startsWith("[large value:")) && JSON.stringify(big).length < 3000);

await db.exec(`insert into ig_bot_threads values ('c1', '["said they want 500 hoodies"]')`);
r = (await log("table_name='ig_bot_threads'")).at(-1);
ok("reasons taken from a chat are private", r.new_values.value_reasons === "[private]" && !JSON.stringify(r).includes("hoodies"));
await db.exec(`insert into meta_ads values ('a1', 'Ad', 'https://x.test/1', now())`);
before = (await log()).length;
await db.exec(`update meta_ads set creative_thumbnail_url = 'https://x.test/2', last_synced_at = now() + interval '1 minute'`);
ok("a refreshed thumbnail alone is not noted", (await log()).length === before);
await db.exec(`update meta_ads set name = 'Renamed', creative_thumbnail_url = 'https://x.test/3'`);
ok("a real change to an ad is", (await log()).length === before + 1);

group("who may read and change it");
const count = (who) => as(db, who, async () => (await db.query("select count(*)::int n from change_log")).rows[0].n);
const total = (await log()).length;
ok("the top tier reads everything", (await count(DIRECTOR)) === total);
for (const [name, who] of [["an admin", ADMIN], ["staff", STAFF], ["an inactive person", INACTIVE], ["a wrong issuer", WRONG_ISSUER]]) ok(`${name} sees nothing`, (await count(who)) === 0);
ok("an anonymous visitor is refused", /permission denied/.test(await errorOf(count(ANON))));
ok("the facets follow the same rule", (await as(db, STAFF, async () => (await db.query("select * from change_log_facets")).rows.length)) === 0
  && (await as(db, DIRECTOR, async () => (await db.query("select * from change_log_facets")).rows.length)) > 0);
for (const who of [DIRECTOR, SERVICE]) {
  const name = who.role || "the top tier";
  for (const [verb, sql] of [["add", "insert into change_log (table_name, op) values ('x','insert')"], ["edit", "update change_log set label='x'"], ["delete", "delete from change_log"]]) {
    ok(`${name} cannot ${verb} history`, /permission denied/.test(await errorOf(as(db, who, () => db.exec(sql)))));
  }
}
ok("not even the owner can edit it by mistake", /cannot be edited/.test(await errorOf(db.exec("delete from change_log"))));
ok("the app cannot call the helpers", /permission denied/.test(await errorOf(as(db, DIRECTOR, () => db.exec("select change_log_attach()")))));

group("a broken recorder never refuses a save");
await db.exec(`create or replace function public.change_log_clean(p_table text, p_row jsonb) returns jsonb language plpgsql as $$ begin raise exception 'boom'; end $$`);
await commit(DIRECTOR, `insert into invoices (invoice_no) values ('INV-SAFE')`);
ok("the save goes through", (await rows("select 1 from invoices where invoice_no='INV-SAFE'")).length === 1);
r = (await log()).at(-1);
ok("and the gap is noted", /Not captured: boom/.test(r.note || ""), r.note);

group("a new table");
await db.exec(MIGRATION);
await db.exec(`create table later_thing (id int primary key)`);
const attached = (await rows("select change_log_attach() t")).map((x) => x.t);
await db.exec(`insert into later_thing values (1)`);
ok("is covered after change_log_attach()", attached.includes("later_thing") && (await log("table_name='later_thing'")).length === 1);

group("undo");
const kept = (await log()).length;
await db.exec(UNDO);
await db.exec(UNDO);
await db.exec(`insert into invoices (invoice_no) values ('INV-AFTER')`);
ok("stops the recording, keeps the history", (await log()).length === kept);
ok("no recorder left behind", (await rows("select 1 from pg_trigger where tgname like 'zz_change_log%'")).length === 0);
await db.exec(MIGRATION);
ok("can be applied again afterwards", (await rows("select 1 from pg_trigger where tgname='zz_change_log'")).length > 0);

const fresh = await buildEnv();
await fresh.exec(MIGRATION);
await fresh.exec(UNDO);
ok("an unused history is removed entirely", (await fresh.query("select to_regclass('public.change_log') t")).rows[0].t === null);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
