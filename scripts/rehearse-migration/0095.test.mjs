// Rehearsal of 0095_page_permissions.sql and its undo on a scratch Postgres. Nothing here touches the live database.
//   node 0095.test.mjs      (or: npm run test:0095)
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { as, snapshot } from "./env.mjs";
import { freshOrdersDb, MIGRATION_0071 } from "./orders-env.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => fs.readFileSync(REPO + p, "utf8").replace(/\r\n/g, "\n");
const M0083 = read("supabase/migrations/0083_order_archive.sql");
const M0094 = read("supabase/migrations/0094_leads.sql");
const M0049 = read("supabase/migrations/0049_marketing_tabs.sql");
const M0053 = read("supabase/migrations/0053_meta_leads.sql");
const M0064R = read("supabase/migrations/0064_reddit_leads.sql");
const M0064L = read("supabase/migrations/0064_overtime_and_payroll_run.sql");
const M0095 = read("supabase/migrations/0095_page_permissions.sql");
const U0095 = read("supabase/undo/0095_page_permissions.undo.sql");
const BOARD_0064 = M0064L.match(/create or replace function public\.work_hours_leaderboard[\s\S]*?grant execute on function public\.work_hours_leaderboard[^;]*;/)[0];
const META_POLICIES = M0053.match(/create policy "(require_known_issuer|meta_leads_(read|write|insert))" on meta_leads[\s\S]*?;/g);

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

const db = await freshOrdersDb();
await db.exec(MIGRATION_0071);
await db.exec(M0083);
// stand-ins for the other tab tables the new-super-admin trigger (0049) also fills
await db.exec(`
  create table public.finance_tabs (id text primary key, label text);
  create table public.messenger_tabs (id text primary key, label text);
  create table public.position_finance_tabs (position_id text, tab_id text, can_view boolean, can_edit boolean, primary key (position_id, tab_id));
  create table public.position_messenger_tabs (position_id text, tab_id text, can_view boolean, can_edit boolean, primary key (position_id, tab_id));
`);
await db.exec(M0049);
await db.exec(`
  create table public.meta_leads (id text primary key, full_name text, status text not null default 'new');
  alter table public.meta_leads enable row level security;
  grant select, insert, update on public.meta_leads to authenticated;
  insert into public.meta_leads (id, full_name) values ('m1', 'Meta Person');
`);
for (const p of META_POLICIES) await db.exec(p);
await db.exec(M0094);
await db.exec(`create table public.customers (id uuid primary key default gen_random_uuid())`);
await db.exec(M0064R);
// the leaderboard's own function, over stand-ins for the clock tables it reads
await db.exec(`
  create table public.clock_ins (person_id uuid, date date, clocked_in_at timestamptz, clocked_out_at timestamptz);
  create table public.attendance (person_id uuid, date date, hours numeric, status text);
  create table public.overtime_days (person_id uuid, date text, minutes integer);
  create function public.work_shift(p uuid, d date) returns table (s_start time, s_end time) language sql stable
    as $f$ select time '10:00', time '18:00' $f$;
  insert into public.clock_ins values ('00000000-0000-0000-0000-0000000000b1', '2026-12-01', '2026-12-01 10:00+05:45', '2026-12-01 12:00+05:45');
`);
await db.exec(BOARD_0064);

// one position for each case the backfill has to get right
const PEOPLE = {
  director: { sub: "uid-director" },
  seller: { sub: "uid-seller" },     // Sales view and edit
  looker: { sub: "uid-looker" },     // Sales view only, no Orders edit
  maker: { sub: "uid-maker" },       // Orders edit, no Sales
  marketer: { sub: "uid-marketer" }, // Marketing view and edit
  staff: { sub: "uid-staff" },       // none of them
};
await db.exec(`
  insert into sections (id, label, sort_order) values ('sales', 'Sales', 4), ('marketing', 'Marketing', 5) on conflict (id) do nothing;
  insert into positions (id, label, tier) values ('seller','Seller',1), ('looker','Looker',1), ('maker','Maker',1), ('marketer','Marketer',1);
  insert into position_permissions (position_id, section_id, can_view, can_edit) values
    ('seller','sales',true,true), ('looker','sales',true,false), ('maker','orders',true,true), ('marketer','marketing',true,true)
    on conflict (position_id, section_id) do update set can_view = excluded.can_view, can_edit = excluded.can_edit;
  insert into people (id, email, full_name, position_id, status, legacy_firebase_uid) values
    (gen_random_uuid(),'s@example.test','Seller','seller','Active','uid-seller'),
    (gen_random_uuid(),'l@example.test','Looker','looker','Active','uid-looker'),
    (gen_random_uuid(),'m@example.test','Maker','maker','Active','uid-maker'),
    (gen_random_uuid(),'k@example.test','Marketer','marketer','Active','uid-marketer');
  insert into public.leads (ref, key, email, summary) values ('WEB-001', gen_random_uuid(), 'buyer@example.test', 'Hoodie');
  insert into public.reddit_leads (reddit_id, subreddit, title, url, posted_at) values ('abc123', 'streetwear', 'Need a maker', 'https://www.reddit.com/r/streetwear/comments/abc123/', now());
`);

const before = await snapshot(db);

group("applying");
await db.exec(M0095);
ok("applies", true);
const again = await raises(db.exec(M0095));
ok("applies a second time", !again.raised, again.message);

const grant = async (position, section) => (await db.query(
  `select can_view v, can_edit e from position_permissions where position_id = $1 and section_id = $2`, [position, section])).rows[0];
const tab = async (position) => (await db.query(
  `select can_view v, can_edit e from position_marketing_tabs where position_id = $1 and tab_id = 'reddit_leads'`, [position])).rows[0];
const is = (row, v, e) => (row ? row.v === v && row.e === e : !v && !e);

group("who keeps what");
ok("the director has all three", is(await grant("director", "leads"), true, true) && is(await grant("director", "leaderboard"), true, true) && is(await tab("director"), true, true));
ok("Sales edit becomes Leads edit", is(await grant("seller", "leads"), true, true));
ok("Sales view becomes Leads view", is(await grant("looker", "leads"), true, false));
ok("Orders without Sales gets no Leads", is(await grant("maker", "leads"), false, false));
ok("Marketing becomes Reddit leads", is(await tab("marketer"), true, true));
ok("no Marketing, no Reddit leads", is(await tab("seller"), false, false));
for (const p of ["director", "nepal_admin", "staff", "seller", "maker"]) ok(`${p} keeps the leaderboard`, (await grant(p, "leaderboard"))?.v === true);

const count = (who, table) => as(db, PEOPLE[who], async () => (await db.query(`select count(*)::int n from public.${table}`)).rows[0].n);
const changed = (who, sql) => as(db, PEOPLE[who], async () => (await db.query(sql)).rows.length);
const SET_LEAD = `update public.leads set status = 'contacted' returning id`;
const SET_META = `update public.meta_leads set status = 'contacted' returning id`;
const SET_REDDIT = `update public.reddit_leads set notes = 'x' returning id`;
const board = (who) => as(db, PEOPLE[who], async () => (await db.query(`select * from public.work_hours_leaderboard('2026-12-01','2026-12-31')`)).rows.length);

group("the Leads switch is what the database asks");
ok("seller reads and marks", (await count("seller", "leads")) === 1 && (await changed("seller", SET_LEAD)) === 1);
ok("seller reads and marks Meta's leads", (await count("seller", "meta_leads")) === 1 && (await changed("seller", SET_META)) === 1);
ok("view only reads but cannot mark", (await count("looker", "leads")) === 1 && (await changed("looker", SET_LEAD)) === 0 && (await changed("looker", SET_META)) === 0);
ok("Orders alone reads nothing now", (await count("maker", "leads")) === 0);
await db.exec(`update position_permissions set can_view = false, can_edit = false where position_id = 'seller' and section_id = 'leads'`);
ok("switching Leads off shuts the table though Sales stays on", (await count("seller", "leads")) === 0 && (await count("seller", "meta_leads")) === 0);
await db.exec(M0095);
ok("running the migration again does not switch it back on", is(await grant("seller", "leads"), false, false));

group("the Reddit switch is what the database asks");
ok("marketer reads and notes", (await count("marketer", "reddit_leads")) === 1 && (await changed("marketer", SET_REDDIT)) === 1);
ok("and reads the settings", (await count("marketer", "reddit_lead_settings")) === 1);
ok("someone without Marketing reads none", (await count("seller", "reddit_leads")) === 0);
await db.exec(`update position_marketing_tabs set can_view = false, can_edit = false where position_id = 'marketer' and tab_id = 'reddit_leads'`);
ok("switching Reddit off shuts it though Marketing stays on", (await count("marketer", "reddit_leads")) === 0 && (await count("marketer", "reddit_lead_settings")) === 0 && (await changed("marketer", SET_REDDIT)) === 0);

group("the Leaderboard switch is what the database asks");
ok("staff see the board", (await board("staff")) === 1);
await db.exec(`update position_permissions set can_view = false where position_id = 'staff' and section_id = 'leaderboard'`);
ok("switched off, it returns nothing", (await board("staff")) === 0);

group("a position made later");
await db.exec(`insert into positions (id, label, tier) values ('boss', 'Boss', 4)`);
ok("a new super admin gets all three", (await grant("boss", "leads"))?.e === true && (await grant("boss", "leaderboard"))?.v === true && (await tab("boss"))?.e === true);
// the scratch tables have no cascade, so what the new position was given is cleared by hand
await db.exec(`delete from position_permissions where position_id = 'boss'; delete from position_marketing_tabs where position_id = 'boss'; delete from positions where id = 'boss'`);

group("undo");
const undone = await raises(db.exec(U0095));
ok("the undo applies", !undone.raised, undone.message);
const after = await snapshot(db);
for (const part of ["tables", "functions", "policies", "triggers", "data"]) {
  const a = JSON.stringify(JSON.parse(before)[part]), b = JSON.stringify(JSON.parse(after)[part]);
  ok(`${part} are as before`, a === b, `${a.slice(0, 300)} / ${b.slice(0, 300)}`);
}
ok("Orders alone reads the leads again", (await count("maker", "leads")) === 1);
const back = await raises(db.exec(M0095));
ok("and the migration applies again", !back.raised, back.message);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
