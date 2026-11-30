// Rehearsal of 0079_bank_payment_reasons.sql and its undo on a scratch Postgres. Nothing here touches the live database.
//
// What it proves: an expense or journal entry linked to a bank line must carry the bank's amount and go through Nabil Bank; a line
// takes one reason only; deleting the record frees the line; a line cannot change under its record; records with no link behave as
// before; the migration is safe to run twice and the undo lifts the rules without losing anything.
// Not covered: row level security (the migration changes no policy) and two sessions answering at the same instant.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { buildEnv } from "./env.mjs";

const REPO = fileURLToPath(new URL("../../supabase/", import.meta.url));
const read = (p) => fs.readFileSync(REPO + p, "utf8").replace(/\r\n/g, "\n");
const BASELINE = read("migrations/0000_baseline.sql");
const MIGRATION = read("migrations/0079_bank_payment_reasons.sql");
const UNDO = read("undo/0079_bank_payment_reasons.undo.sql");

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${detail}` : ""); }
};
const group = (t) => console.log("\n" + t);

const db = await buildEnv();
const rows = async (sql, args) => (await db.query(sql, args)).rows;
for (const t of ["bank_transactions", "expenses", "journal_entries"]) {
  await db.exec(BASELINE.match(new RegExp(`^create table if not exists ${t} \\(\\n[\\s\\S]*?^\\);`, "m"))[0]);
}
// what 0029, 0047 and 0048 added, and the views as they stand before this migration
await db.exec(`
  alter table bank_transactions add primary key (id);
  alter table bank_transactions add column region text;
  alter table expenses add column region text, add column payment_type text, add column bank_name text;
  alter table journal_entries add column region text, add column party_name text;
`);
const view = (file, name) => read(file).match(new RegExp(`create or replace view ${name} as[\\s\\S]*?;`))[0];
await db.exec(view("migrations/0029_region_uk_nepal.sql", "fs_bank_transactions"));
await db.exec(view("migrations/0047_expense_payment_method.sql", "fs_finance_expenses"));
await db.exec(view("migrations/0048_journal_advance_party_name.sql", "fs_journal_entries"));

const line = async (type, amount) => (await rows(`insert into bank_transactions (type, amount, balance, txn_at) values ($1, $2, 100000, now()) returning id`, [type, amount]))[0].id;
const old = await line("Debit", 700);

group("Applying");
await db.exec(MIGRATION);
await db.exec(MIGRATION);
ok("applies, and applies a second time", true);
ok("the line that was there is untouched", (await rows(`select purpose, amount::text a from bank_transactions where id = $1`, [old]))[0].a === "700.00");

const refused = async (name, sql, args, words) => {
  try { await db.query(sql, args); ok(name, false, "was accepted"); }
  catch (e) { ok(name, !words || e.message.includes(words), e.message); }
};
const expense = (extra = {}) => {
  const r = { expense_date: "2026-11-30", category: "Transport", amount_npr: 1500, note: "taxi", status: "Paid", payment_type: "Bank", bank_name: "Nabil Bank", ...extra };
  const k = Object.keys(r);
  return [`insert into expenses (${k.join()}) values (${k.map((_, i) => "$" + (i + 1)).join()}) returning id`, k.map((x) => r[x])];
};
const entry = (extra = {}) => {
  const r = { entry_date: "2026-11-30", debit_account: "Cash", credit_account: "Nabil Bank", amount_npr: 5000, description: "petty cash", ...extra };
  const k = Object.keys(r);
  return [`insert into journal_entries (${k.join()}) values (${k.map((_, i) => "$" + (i + 1)).join()}) returning id`, k.map((x) => r[x])];
};

group("An expense for a bank payment");
const a = await line("Debit", 1500);
const inn = await line("Credit", 1500);
await refused("another amount is refused", ...expense({ bank_txn_id: a, amount_npr: 1400 }), "amount comes from the bank");
await refused("paid in cash is refused", ...expense({ bank_txn_id: a, payment_type: "CASH" }), "paid from Nabil Bank");
await refused("unpaid is refused", ...expense({ bank_txn_id: a, status: null }), "paid from Nabil Bank");
await refused("money coming in is refused", ...expense({ bank_txn_id: inn }), "only money that went out");
await refused("a line that does not exist is refused", ...expense({ bank_txn_id: "00000000-0000-0000-0000-000000000009" }), "no longer there");
const e = (await db.query(...expense({ bank_txn_id: a }))).rows[0].id;
ok("the bank's amount, paid from the bank, is saved", Boolean(e));
await refused("a second expense on the line is refused", ...expense({ bank_txn_id: a }), "already has a reason");
await refused("a journal entry on the same line is refused", ...entry({ bank_txn_id: a, amount_npr: 1500 }), "already has a reason");
await refused("and so is a purpose", `update bank_transactions set purpose = 'salary', purpose_note = 'x' where id = $1`, [a], "already has a reason");
await refused("its amount cannot be edited away", `update expenses set amount_npr = 10 where id = $1`, [e], "amount comes from the bank");
await refused("nor marked unpaid", `update expenses set status = null where id = $1`, [e], "paid from Nabil Bank");
await db.query(`update expenses set category = 'Utilities', note = 'new words' where id = $1`, [e]);
ok("category and note can still be corrected", true);
await refused("the bank line's amount is held", `update bank_transactions set amount = 9 where id = $1`, [a], "linked to this bank line");
await db.query(`update bank_transactions set description = 'words' where id = $1`, [a]);
ok("the bank line's words can still be corrected", true);
await db.query(`delete from expenses where id = $1`, [e]);
await db.query(`update bank_transactions set purpose = 'bill', purpose_note = 'fabric bill' where id = $1`, [a]);
ok("deleting the expense frees the line for another answer", true);

group("Cash taken out");
const c = await line("Debit", 5000);
await refused("not out of Nabil Bank is refused", ...entry({ bank_txn_id: c, credit_account: "Cash", debit_account: "Nabil Bank" }), "through Nabil Bank");
await db.query(...entry({ bank_txn_id: c }));
ok("Cash from Nabil Bank is saved", true);
await refused("an expense on the same line is refused", ...expense({ bank_txn_id: c, amount_npr: 5000 }), "already has a reason");

group("A purpose on the line");
const s = await line("Debit", 42000);
await refused("without a reason it is refused", `update bank_transactions set purpose = 'salary', purpose_note = '  ' where id = $1`, [s], "say why");
await refused("an unknown purpose is refused", `update bank_transactions set purpose = 'fun', purpose_note = 'x' where id = $1`, [s]);
await refused("money coming in is refused", `update bank_transactions set purpose = 'salary', purpose_note = 'x' where id = $1`, [inn], "only money that went out");
await db.query(`update bank_transactions set purpose = 'salary', purpose_note = ' October pay ', explained_by = 'Deepa' where id = $1`, [s]);
let r = (await rows(`select * from fs_bank_transactions where id = $1`, [String(s)]))[0];
ok("saved, trimmed, timed, and read through the view", r.purpose === "salary" && r.purposeNote === "October pay" && r.explainedBy === "Deepa" && Boolean(r.explainedAt), JSON.stringify(r));
await refused("a record cannot be linked on top of it", ...expense({ bank_txn_id: s, amount_npr: 42000 }), "already has a reason");
await db.query(`update bank_transactions set purpose = null where id = $1`, [s]);
r = (await rows(`select * from fs_bank_transactions where id = $1`, [String(s)]))[0];
ok("clearing it clears who and when", r.purposeNote === null && r.explainedBy === null && r.explainedAt === null);

group("Everything else as before");
await db.query(...expense({ status: null, payment_type: "CASH", bank_name: null }));
await db.query(...expense({ status: null, payment_type: "CASH", bank_name: null }));
await db.query(...entry({ debit_account: "Rent Expense", credit_account: "Cash" }));
ok("records with no bank line are free of the rules", true);
await db.query(`delete from bank_transactions where id = $1`, [c]);
ok("deleting a bank line keeps its record, unlinked", (await rows(`select bank_txn_id from journal_entries where description = 'petty cash' and debit_account = 'Cash'`))[0].bank_txn_id === null);
const opts = await rows(`select relname from pg_class where relname in ('fs_bank_transactions','fs_finance_expenses','fs_journal_entries') and 'security_invoker=on' = any(reloptions)`);
ok("all three views still run as the reader", opts.length === 3);

group("Undo");
await db.exec(UNDO);
await db.exec(UNDO);
ok("undo runs twice", true);
await db.query(...expense({ bank_txn_id: s, amount_npr: 1 }));
ok("the rules are lifted and the columns stay", true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
