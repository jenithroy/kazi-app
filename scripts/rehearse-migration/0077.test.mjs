// Rehearsal of 0077_library_ids.sql and its undo on a scratch Postgres. Nothing here touches the live database.
//
// What it proves: fabrics, samples and tech packs get an ID that none of them can share (capitals and outer spaces ignored), an empty ID
// is no ID, a writer is held to it even where row-level security hides the row that has it, the views gain only "code" and keep security
// invoker, no existing row changes, the migration is safe to run twice, and the undo stops the checks without losing anything.
// Not covered: two connections saving one ID at the same moment (PGlite has one connection; the advisory lock is what handles it).
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { makeScratch } from "./scratch.mjs";

const REPO = fileURLToPath(new URL("../../supabase/", import.meta.url));
const read = (p) => fs.readFileSync(REPO + p, "utf8").replace(/\r\n/g, "\n");
const BASELINE = read("migrations/0000_baseline.sql");
const M0011 = read("migrations/0011_gaps_and_embellishment.sql");
const M0029 = read("migrations/0029_region_uk_nepal.sql");
const M0063 = read("migrations/0063_techpack_sheet_and_order_link.sql");
const MIGRATION = read("migrations/0077_library_ids.sql");
const UNDO = read("undo/0077_library_ids.undo.sql");

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${detail}` : ""); }
};
const group = (t) => console.log("\n" + t);
const find = (sql, re) => { const m = sql.match(re); if (!m) throw new Error("not found: " + re); return m[0]; };

const db = await makeScratch();
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const error = async (sql, args) => { try { await db.query(sql, args); return null; } catch (e) { return e; } };
const refused = async (name, sql, re) => {
  const e = await error(sql);
  ok(name, e && e.code === "23505" && re.test(e.message), e ? `${e.code} ${e.message}` : "no error was raised");
};

// The three tables and views as the migrations before this one leave them.
for (const t of ["customers", "fabrics", "patterns"]) await db.exec(find(BASELINE, new RegExp(`^create table if not exists ${t} \\(\\n[\\s\\S]*?^\\);`, "m")));
await db.exec(find(M0011, /^create table if not exists samples \(\n[\s\S]*?^\);/m));
await db.exec(`alter table customers add primary key (id);
  alter table fabrics add column region text; alter table samples add column region text;
  alter table patterns add column region text, add column callouts jsonb, add column wastage_pct numeric;`);
await db.exec(find(M0063, /^alter table public\.patterns\n  add column[\s\S]*?;/m));
for (const v of ["fs_fabrics", "fs_samples"]) await db.exec(find(M0029, new RegExp(`create or replace view ${v} as[\\s\\S]*?security_invoker = on\\);`)));
await db.exec(find(M0063, /create or replace view public\.fs_patterns as[\s\S]*?security_invoker = on\);/));
await db.exec(`insert into fabrics (name) values ('Old rib'), ('Old terry'); insert into samples (name) values ('Old hoodie'); insert into patterns (name) values ('Old jacket');`);

const TABLES = ["fabrics", "samples", "patterns"];
const columns = async (v) => (await rows(`select column_name c from information_schema.columns where table_name = $1 order by ordinal_position`, [v])).map((r) => r.c);
const data = async () => JSON.stringify(await Promise.all(TABLES.map((t) => rows(`select to_jsonb(x) - 'code' as r from ${t} x order by id`))));
const before = { data: await data(), views: await Promise.all(TABLES.map((t) => columns("fs_" + t))) };

group("Applying");
await db.exec(MIGRATION);
ok("applies", true);
await db.exec(MIGRATION);
ok("applies a second time", true);
ok("no existing row changed", (await data()) === before.data);
for (const [i, t] of TABLES.entries()) {
  const now = await columns("fs_" + t);
  ok(`fs_${t} gains only "code", at the end`, now.join() === [...before.views[i], "code"].join(), now.join());
  const [o] = await rows(`select reloptions::text o from pg_class where relname = $1`, ["fs_" + t]);
  ok(`fs_${t} keeps security invoker`, /security_invoker=on/.test(o.o), o.o);
}

group("One ID, one holder");
await db.exec(`insert into fabrics (name, code) values ('Rib', '  FB-01  ')`);
ok("outer spaces are trimmed", (await rows(`select code from fabrics where name = 'Rib'`))[0].code === "FB-01");
await db.exec(`insert into fabrics (name, code) values ('Blank A', ''), ('Blank B', '   '), ('Blank C', null)`);
ok("an empty ID is no ID, any number of times", (await rows(`select count(*)::int n from fabrics where code is null`))[0].n === 5);
await refused("a second fabric", `insert into fabrics (name, code) values ('Terry', 'fb-01')`, /already used by the fabric "Rib"/);
await refused("a sample", `insert into samples (name, code) values ('Hoodie', 'FB-01')`, /already used by the fabric "Rib"/);
await refused("a tech pack", `insert into patterns (name, code) values ('Jacket', ' Fb-01 ')`, /already used by the fabric "Rib"/);
await db.exec(`insert into samples (name, code) values ('Hoodie', 'SM-01'); insert into patterns (name, code) values ('Jacket', 'TP-01')`);
await refused("a fabric taking a sample's", `insert into fabrics (name, code) values ('X', 'sm-01')`, /sample "Hoodie"/);
await refused("a fabric taking a tech pack's", `insert into fabrics (name, code) values ('X', 'tp-01')`, /tech pack "Jacket"/);
await refused("changing a row to a taken ID", `update samples set code = 'TP-01' where name = 'Hoodie'`, /tech pack "Jacket"/);
ok("saving a row again with its own ID", !(await error(`update fabrics set code = 'FB-01', name = 'Rib' where name = 'Rib'`)));
ok("changing only the capitals of its own ID", !(await error(`update fabrics set code = 'fb-01' where name = 'Rib'`)));
await db.exec(`update fabrics set code = null where name = 'Rib'`);
ok("a cleared ID is free again", !(await error(`update samples set code = 'FB-01' where name = 'Hoodie'`)));
await db.exec(`delete from patterns where name = 'Jacket'`);
ok("a deleted row's ID is free again", !(await error(`insert into fabrics (name, code) values ('Y', 'TP-01')`)));

group("Row-level security cannot hide a holder");
await db.exec(`alter table samples enable row level security;
  create policy w on samples for insert to authenticated with check (true);
  alter table fabrics enable row level security;
  create policy w on fabrics for insert to authenticated with check (true);`);
await db.exec("set role authenticated");
await refused("a writer who cannot read samples", `insert into fabrics (name, code) values ('Z', 'FB-01')`, /sample "Hoodie"/);
ok("and can still save a free ID", !(await error(`insert into fabrics (name, code) values ('Z', 'FB-02')`)));
const direct = await error(`select public.library_code_guard()`);
ok("nobody calls the guard directly", direct && direct.code === "42501", direct?.message);
await db.exec("reset role");

group("Undo");
await db.exec(UNDO);
ok("undo applies", true);
ok("what was typed is kept", (await rows(`select code from samples where name = 'Hoodie'`))[0].code === "FB-01");
ok("IDs are no longer checked", !(await error(`insert into fabrics (name, code) values ('Dup', 'FB-01')`)));
await db.exec(`delete from fabrics where name = 'Dup'`);
await db.exec(MIGRATION);
await refused("running it again turns the check back on", `insert into fabrics (name, code) values ('Dup', 'FB-01')`, /sample/);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
