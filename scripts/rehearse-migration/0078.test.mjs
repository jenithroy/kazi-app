// Rehearsal of 0078_bank_transaction_notifications.sql and its undo on a scratch Postgres. Nothing here touches the live database.
//
// What it proves: a new bank line notifies exactly the active people who can open Finance > Bank (position rules and personal
// overrides), not the person who typed it, not for old lines, edits or deletions; a failing notification never stops the bank line
// being saved; the migration is safe to run twice and the undo restores the original.
// Not covered: the push itself (mobile_notifications_push calls pg_net, which PGlite does not have).
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { buildEnv, as, snapshot } from "./env.mjs";

const REPO = fileURLToPath(new URL("../../supabase/", import.meta.url));
const read = (p) => fs.readFileSync(REPO + p, "utf8").replace(/\r\n/g, "\n");
const BASELINE = read("migrations/0000_baseline.sql");
const MIGRATION = read("migrations/0078_bank_transaction_notifications.sql");
const UNDO = read("undo/0078_bank_transaction_notifications.undo.sql");

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${detail}` : ""); }
};
const group = (t) => console.log("\n" + t);

const db = await buildEnv();
const rows = async (sql, args) => (await db.query(sql, args)).rows;
for (const t of ["finance_tabs", "position_finance_tabs", "bank_transactions"]) {
  await db.exec(BASELINE.match(new RegExp(`^create table if not exists ${t} \\(\\n[\\s\\S]*?^\\);`, "m"))[0]);
}
// The columns the live table has (0100 in the phone app's repo), with text standing in for citext.
await db.exec(`
  create table mobile_notifications (
    id uuid primary key default gen_random_uuid(), recipient_email text not null, recipient_id uuid references people(id),
    type text not null default 'info', event_type text not null default '', section text not null default 'dashboard',
    title text not null default 'Update', body text not null default '', deep_link text,
    actor_name text not null default 'Someone', read boolean not null default false, created_at timestamptz not null default now());
  insert into sections (id, label, sort_order) values ('finance','Finance',3);
  insert into position_permissions (position_id, section_id, can_view, can_edit)
    values ('director','finance',true,true), ('nepal_admin','finance',true,true), ('staff','finance',false,false)
    on conflict (position_id, section_id) do update set can_view = excluded.can_view;
  insert into finance_tabs (id, label) values ('bank','Bank');
  insert into position_finance_tabs (position_id, tab_id, can_view, can_edit)
    values ('director','bank',true,true), ('nepal_admin','bank',true,true), ('staff','bank',true,false);
  grant select, insert, update, delete on bank_transactions to authenticated, service_role;
`);

const before = await snapshot(db);
group("Applying");
await db.exec(MIGRATION);
await db.exec(MIGRATION);
ok("applies, and applies a second time", true);

const add = (extra = "") => `insert into bank_transactions (type, amount, remarks, txn_at ${extra ? ", " + extra.split("=")[0] : ""}) `;
const notes = () => rows(`select p.full_name who, n.title, n.body, n.deep_link, n.section, n.type, n.actor_name from mobile_notifications n join people p on p.id = n.recipient_id order by 1`);
const clear = () => db.exec("delete from mobile_notifications");
const names = async () => (await notes()).map((n) => n.who).join(",");

group("Who hears of it");
await db.exec(`insert into bank_transactions (type, amount, remarks, txn_at) values ('Debit', 2010, 'MPAY test', now())`);
let got = await notes();
ok("director and admin, not staff without Finance, not inactive", (await names()) === "Dina Director,Nabin Admin", await names());
ok("money out wording", got[0].title === "Money out −रु 2,010", got[0].title);
ok("remarks, link, section, type, actor", got[0].body === "MPAY test" && got[0].deep_link === "/finance?tab=bank" && got[0].section === "finance" && got[0].type === "info" && got[0].actor_name === "Bank", JSON.stringify(got[0]));
await clear();
await db.exec(`insert into bank_transactions (type, amount, remarks, description, txn_at) values ('Credit', 125000.5, '  ', '', now())`);
got = await notes();
ok("money in, with paisa", got[0].title === "Money in +रु 125,000.50", got[0].title);
ok("no remarks", got[0].body === "Bank transaction", got[0].body);
await clear();

await db.exec(`insert into person_permission_overrides (person_id, section_id, can_view) values ('00000000-0000-0000-0000-0000000000a1','finance',false)`);
await db.exec(`insert into bank_transactions (type, amount, txn_at) values ('Credit', 1, now())`);
ok("a personal 'no' is respected", (await names()) === "Dina Director", await names());
await clear();
await db.exec(`delete from person_permission_overrides; insert into person_permission_overrides (person_id, section_id, can_view) values ('00000000-0000-0000-0000-0000000000b1','finance',true)`);
await db.exec(`insert into bank_transactions (type, amount, txn_at) values ('Credit', 1, now())`);
ok("a personal 'yes' is respected", (await names()) === "Dina Director,Nabin Admin,Sita Staff", await names());
await clear();
await db.exec(`delete from person_permission_overrides; update position_finance_tabs set can_view = false where position_id = 'nepal_admin'`);
await db.exec(`insert into bank_transactions (type, amount, txn_at) values ('Credit', 1, now())`);
ok("Finance without the Bank tab hears nothing", (await names()) === "Dina Director", await names());
await clear();
await db.exec(`update position_finance_tabs set can_view = true where position_id = 'nepal_admin'`);

await as(db, { sub: "uid-director" }, async () => {
  await db.query(`insert into bank_transactions (type, amount, txn_at) values ('Debit', 5, now())`);
  await db.exec("reset role");
  ok("the person who typed it is left out", (await names()) === "Nabin Admin", await names());
  ok("and is named as the actor", (await notes())[0].actor_name === "Dina Director");
});

group("Quiet");
await db.exec(`insert into bank_transactions (type, amount, txn_at) values ('Debit', 9, now() - interval '25 hours')`);
ok("an old line (an import) is silent", (await notes()).length === 0);
await db.exec(`insert into bank_transactions (type, amount) values ('Debit', 9)`);
ok("a line with no bank time counts from when it was saved", (await notes()).length === 2);
await clear();
await db.exec(`update bank_transactions set amount = amount + 1; delete from bank_transactions`);
ok("edits and deletions are silent", (await notes()).length === 0);

group("Never in the way");
await db.exec("alter table mobile_notifications rename to mn_away");
await db.exec(`insert into bank_transactions (type, amount, txn_at) values ('Credit', 77, now())`);
ok("the bank line is saved even when the notification fails", (await rows(`select count(*)::int n from bank_transactions where amount = 77`))[0].n === 1);
await db.exec("alter table mn_away rename to mobile_notifications; delete from bank_transactions");

group("Undo");
await db.exec(UNDO);
await db.exec(UNDO);
ok("undo runs twice", true);
ok("no person, section or permission changed, and the schema is as before", (await snapshot(db)) === before);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
