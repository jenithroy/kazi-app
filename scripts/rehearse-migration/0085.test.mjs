// Rehearsal of 0085_piece_workers.sql and its undo on a scratch Postgres. Nothing here touches the live database.
//   node 0085.test.mjs      (or: npm run test:0085)
//
// What it proves: the three tables, three views and their triggers are added and nothing else is touched; it is safe to run twice;
// who may look at and change workers and piece work (every kind of identity); the database stamps who did it; a worker's name is
// unique; the pieces counted for a step can never pass the order; every change to piece work (handed over, pieces, price, taken
// off, order deleted) is written to the log by the database with who did it; the log cannot be written or changed from the app,
// or by anyone; the change history (0076) records the two tables people write to; the schema-map generator reads the views; and
// the undo removes it all.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { as, FIREBASE, snapshot } from "./env.mjs";
import { freshOrdersDb } from "./orders-env.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => fs.readFileSync(REPO + p, "utf8").replace(/\r\n/g, "\n");
const MIGRATION = read("supabase/migrations/0085_piece_workers.sql");
const UNDO = read("supabase/undo/0085_piece_workers.undo.sql");
const M0076 = read("supabase/migrations/0076_change_log.sql");
const GENERATOR = read("scripts/gen-schema-map.cjs");

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${detail}` : ""); }
};
const group = (t) => console.log("\n" + t);
const errorOf = async (p) => { try { await p; return ""; } catch (e) { return String(e.message); } };
const refuses = async (name, p, re) => {
  const msg = await errorOf(p);
  ok(name, msg !== "" && re.test(msg), msg || "no error was raised");
};

// --- who ------------------------------------------------------------------------------------------------------------------------------
const DIRECTOR = { sub: "uid-director" };   // tier 4: every page
const ORDERS_VIEWER = { sub: "uid-admin" }; // may only read Orders (from the harness)
const STAFF = { sub: "uid-staff" };         // the dashboard only
const PRODUCTION = { sub: "uid-prod" };     // edits Production (and reads Orders, as the Production page needs)
const HR_VIEW = { sub: "uid-hr-view" };     // may only open Employees
const HR_EDIT = { sub: "uid-hr-edit" };     // may edit Employees
const GONE = { sub: "uid-gone" };           // inactive
const STRANGER = { sub: "uid-nobody" };
const WRONG_ISSUER = { sub: "uid-director", iss: "https://evil.example/", aud: "x" };
const SERVICE = { sub: "service", role: "service_role", iss: "supabase", aud: "authenticated" };
const ANON = { sub: "anon", role: "anon", claimRole: "anon" };

const P_PROD = "00000000-0000-0000-0000-0000000000f1", P_DIRECTOR = "00000000-0000-0000-0000-0000000000d1";
const ORD1 = "00000000-0000-0000-0000-0000000000e1";   // ORD-001, 120 pieces, at Cutting
const ORD2 = "00000000-0000-0000-0000-0000000000e2";   // ORD-002, 300 pieces
const ORD3 = "00000000-0000-0000-0000-0000000000e3";   // ORD-003, 50 pieces, delivered

const db = await freshOrdersDb();
await db.exec(M0076);                                  // the change history, so its recording of the new tables can be shown
await db.exec(`
  insert into sections (id, label, sort_order) values ('production', 'Production', 4), ('employees', 'Employees', 5);
  insert into positions (id, label, tier) values ('prod_editor', 'Production lead', 1), ('hr_viewer', 'HR reader', 1), ('hr_editor', 'HR editor', 2);
  insert into position_permissions (position_id, section_id, can_view, can_edit) values
    ('prod_editor', 'production', true, true), ('prod_editor', 'orders', true, true),
    ('hr_viewer', 'employees', true, false), ('hr_editor', 'employees', true, true)
    on conflict (position_id, section_id) do nothing;
  insert into people (id, email, full_name, position_id, status, legacy_firebase_uid) values
    ('${P_PROD}', 'pema@example.test', 'Pema Production', 'prod_editor', 'Active', 'uid-prod'),
    ('00000000-0000-0000-0000-0000000000f2', 'hari@example.test', 'Hari Reader', 'hr_viewer', 'Active', 'uid-hr-view'),
    ('00000000-0000-0000-0000-0000000000f3', 'hema@example.test', 'Hema Editor', 'hr_editor', 'Active', 'uid-hr-edit');
`);

/** Like as(), but the work is committed, so the rows (and the log) are there for the next step. */
async function act(who, fn) {
  const role = who.role || "authenticated";
  const claims = { ...(who.iss === undefined ? FIREBASE : { iss: who.iss, aud: who.aud }), sub: who.sub, role: who.claimRole || role };
  await db.exec("set session authorization authenticator");
  await db.exec("begin");
  try {
    await db.exec(`set local role ${role}`);
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    const out = await fn();
    await db.exec("commit");
    return out;
  } catch (e) { await db.exec("rollback"); throw e; }
  finally { await db.exec("set session authorization postgres"); }
}
const q = async (who, sql, p = []) => (await act(who, () => db.query(sql, p))).rows;
const one = async (who, sql, p = []) => (await q(who, sql, p))[0];
const n = async (who, sql, p = []) => Number((await one(who, sql, p)).n);
const asRoot = async (sql, p = []) => (await db.query(sql, p)).rows;

const addWorker = (who, name, extra = {}) =>
  q(who, `insert into workers (full_name, phone, stages, notes, status) values ($1, $2, $3, $4, $5) returning id::text as id, *`,
    [name, extra.phone ?? null, extra.stages ?? [], extra.notes ?? null, extra.status ?? "Active"]).then((r) => r[0]);
const assign = (who, orderId, stage, workerId, rate, done = 0) =>
  q(who, `insert into order_piece_work (order_id, stage, worker_id, rate_per_piece, pieces_done) values ($1, $2, $3, $4, $5) returning id::text as id, *`,
    [orderId, stage, workerId, rate, done]).then((r) => r[0]);
const logOf = (where = "true", p = []) => asRoot(`select * from order_piece_log where ${where} order by id`, p);

// ==================================================================================================================================
group("A. Applying the migration");
const S0 = await snapshot(db);
await db.exec(MIGRATION);
const S1 = await snapshot(db);
await db.exec(MIGRATION);
const S2 = await snapshot(db);
ok("applying it a second time changes nothing (idempotent)", S1 === S2);

const before = JSON.parse(S0), after = JSON.parse(S1);
const added = (k) => after[k].filter((x) => !before[k].includes(x));
const removed = (k) => before[k].filter((x) => !after[k].includes(x));
ok("adds exactly three tables and three views",
  JSON.stringify(added("tables").sort()) === JSON.stringify(["fs_order_piece_log", "fs_order_piece_work", "fs_workers", "order_piece_log", "order_piece_work", "workers"]), JSON.stringify(added("tables")));
ok("adds exactly the helper and trigger functions it names",
  JSON.stringify(added("functions").sort()) === JSON.stringify([
    "order_piece_log_frozen()", "order_piece_work_guard()", "order_piece_work_log()", "piece_work_can_edit()", "piece_work_can_view()",
    "workers_can_edit()", "workers_can_view()", "workers_stamp()"].sort()), JSON.stringify(added("functions")));
ok("removes nothing and changes no existing policy, trigger, function, table or index", ["tables", "functions", "policies", "triggers", "indexes"].every((k) => removed(k).length === 0), JSON.stringify(["tables", "functions", "policies", "triggers", "indexes"].map((k) => removed(k))));
ok("people, positions, sections and permissions are byte-identical", JSON.stringify(before.data) === JSON.stringify(after.data));
{
  const opts = async (v) => JSON.stringify((await asRoot(`select reloptions from pg_class where oid = 'public.${v}'::regclass`))[0].reloptions);
  ok("all three views are security_invoker, so the policies decide what a caller reads",
    (await opts("fs_workers")) === '["security_invoker=on"]' && (await opts("fs_order_piece_work")) === '["security_invoker=on"]' && (await opts("fs_order_piece_log")) === '["security_invoker=on"]');
}

// ==================================================================================================================================
group("B. Who may look at workers");
const cutter = await addWorker(DIRECTOR, "  Ram Bahadur  ", { phone: " 9800000001 ", stages: ["Cutting"] });
ok("a director adds a worker; the name and phone are trimmed", cutter.full_name === "Ram Bahadur" && cutter.phone === "9800000001" && cutter.status === "Active");
const stitcher = await addWorker(PRODUCTION, "Sita Rai", { stages: ["Stitching", "Finishing & Pressing"] });
ok("a production editor adds one too", stitcher.full_name === "Sita Rai" && JSON.stringify(stitcher.stages) === JSON.stringify(["Stitching", "Finishing & Pressing"]));
const finisher = await addWorker(HR_EDIT, "Gita Magar", { notes: "  also presses  " });
ok("so does somebody who may edit Employees; blank notes become null, kept notes are trimmed", finisher.notes === "also presses" && (await addWorker(HR_EDIT, "Maya Tamang", { notes: "   " })).notes === null);

const seen = async (who) => n(who, `select count(*)::int as n from workers`);
ok("a director, a production editor, an Employees reader and an Orders reader can all read the workers",
  (await seen(DIRECTOR)) === 4 && (await seen(PRODUCTION)) === 4 && (await seen(HR_VIEW)) === 4 && (await seen(ORDERS_VIEWER)) === 4);
ok("staff with only the dashboard, an inactive person, a stranger and a visitor read none",
  (await seen(STAFF)) === 0 && (await seen(GONE)) === 0 && (await seen(STRANGER)) === 0 && (await seen(ANON).catch(() => 0)) === 0);
ok("a token from the wrong issuer reads none", (await seen(WRONG_ISSUER)) === 0);
ok("the server's own key reads them all", (await seen(SERVICE)) === 4);
ok("the view fs_workers follows the same rule", (await n(HR_VIEW, `select count(*)::int as n from fs_workers`)) === 4 && (await n(STAFF, `select count(*)::int as n from fs_workers`)) === 0);

group("B2. Who may change them");
await refuses("an Employees reader cannot add a worker", q(HR_VIEW, `insert into workers (full_name) values ('Nope One')`), /row-level security/i);
await refuses("an Orders reader cannot add a worker", q(ORDERS_VIEWER, `insert into workers (full_name) values ('Nope Two')`), /row-level security/i);
await refuses("staff cannot add a worker", q(STAFF, `insert into workers (full_name) values ('Nope Three')`), /row-level security/i);
await refuses("a wrong-issuer token cannot add a worker", q(WRONG_ISSUER, `insert into workers (full_name) values ('Nope Four')`), /row-level security/i);
await refuses("a visitor cannot add a worker", q(ANON, `insert into workers (full_name) values ('Nope Five')`), /permission denied/i);
ok("an Employees reader's update changes nothing (the row is not theirs to change)",
  (await q(HR_VIEW, `update workers set phone = '1' where id = $1 returning id`, [cutter.id])).length === 0 && (await asRoot(`select phone from workers where id = $1`, [cutter.id]))[0].phone === "9800000001");
ok("an Employees reader's delete removes nothing", (await q(HR_VIEW, `delete from workers where id = $1 returning id`, [finisher.id])).length === 0);
ok("an Employees editor changes a worker", (await q(HR_EDIT, `update workers set phone = '9800000009' where id = $1 returning id`, [cutter.id])).length === 1);

group("B3. What a worker is");
await refuses("the same name again is refused", addWorker(DIRECTOR, "Ram Bahadur"), /workers_full_name_key|duplicate key/i);
await refuses("…in other capitals and with stray spaces too", addWorker(DIRECTOR, "  ram BAHADUR "), /workers_full_name_key|duplicate key/i);
await refuses("a blank name is refused", addWorker(DIRECTOR, "   "), /check constraint|violates/i);
await refuses("a step that is not Cutting, Stitching or Finishing & Pressing is refused", addWorker(DIRECTOR, "Wrong Step", { stages: ["Packing"] }), /check constraint|violates/i);
await refuses("a status that is not Active or Inactive is refused", addWorker(DIRECTOR, "Wrong Status", { status: "Retired" }), /check constraint|violates/i);
{
  const w = await one(DIRECTOR, `select * from workers where id = $1`, [cutter.id]);
  ok("the database stamped who added them (the director) by name and by id", w.created_by === P_DIRECTOR && w.created_by_name === "Dina Director", JSON.stringify([w.created_by, w.created_by_name]));
  ok("…and who last changed them (the Employees editor)", w.updated_by_name === "Hema Editor", w.updated_by_name);
  const forged = await one(PRODUCTION, `insert into workers (full_name, created_by, created_by_name, created_at) values ('Forged Stamp', $1, 'Somebody Else', '2001-01-01') returning *`, [P_DIRECTOR]);
  ok("a stamp sent by the app is ignored: the database writes the real one", forged.created_by === P_PROD && forged.created_by_name === "Pema Production" && forged.created_at.getFullYear() > 2020, JSON.stringify([forged.created_by_name, forged.created_at]));
  const again = await one(DIRECTOR, `update workers set created_by_name = 'Faked', created_at = '2001-01-01', notes = 'x' where id = $1 returning *`, [forged.id]);
  ok("who added them and when cannot be rewritten by an update", again.created_by_name === "Pema Production" && again.created_at.getFullYear() > 2020 && again.updated_by_name === "Dina Director");
}
ok("a worker can be made inactive and active again", (await q(HR_EDIT, `update workers set status = 'Inactive' where id = $1 returning status`, [finisher.id]))[0].status === "Inactive"
  && (await q(HR_EDIT, `update workers set status = 'Active' where id = $1 returning status`, [finisher.id]))[0].status === "Active");

// ==================================================================================================================================
group("C. Handing work over (order_piece_work)");
const cut1 = await assign(PRODUCTION, ORD1, "Cutting", cutter.id, 8.5);
ok("a production editor hands ORD-001's Cutting to Ram at NPR 8.50 a piece, nothing done yet", cut1.pieces_done === 0 && Number(cut1.rate_per_piece) === 8.5 && cut1.created_by_name === "Pema Production");
{
  const [e] = await logOf("piece_work_id = $1", [cut1.id]);
  ok("the database wrote it to the log: assigned, who, which order, which worker, the price",
    logOf && e.kind === "assigned" && e.person_name === "Pema Production" && e.person_id === P_PROD && e.order_no === "ORD-001" && e.worker_name === "Ram Bahadur"
    && e.stage === "Cutting" && Number(e.rate_after) === 8.5 && e.pieces_after === 0 && e.via === "app", JSON.stringify(e));
}
await refuses("the same worker cannot be given the same step of the same order twice", assign(PRODUCTION, ORD1, "Cutting", cutter.id, 9), /order_piece_work_one_per_worker|duplicate key/i);
ok("…but may be given the next step", (await assign(PRODUCTION, ORD1, "Stitching", cutter.id, 40)).stage === "Stitching");
await refuses("only the three steps are accepted", assign(PRODUCTION, ORD1, "Quality Check", stitcher.id, 5), /check constraint|violates/i);
await refuses("a negative price is refused", assign(PRODUCTION, ORD1, "Cutting", stitcher.id, -1), /check constraint|violates/i);
await refuses("negative pieces are refused", assign(PRODUCTION, ORD1, "Cutting", stitcher.id, 5, -3), /check constraint|violates/i);
await refuses("an order that does not exist is refused", assign(PRODUCTION, "00000000-0000-0000-0000-00000000dead", "Cutting", stitcher.id, 5), /foreign key|violates/i);
await refuses("a worker that does not exist is refused", assign(PRODUCTION, ORD1, "Cutting", "00000000-0000-0000-0000-00000000dead", 5), /foreign key|violates/i);

group("C2. Who may hand work over");
await refuses("an Employees editor cannot (that is the Production page's job)", assign(HR_EDIT, ORD2, "Cutting", cutter.id, 8), /row-level security/i);
await refuses("an Orders reader cannot", assign(ORDERS_VIEWER, ORD2, "Cutting", cutter.id, 8), /row-level security/i);
await refuses("staff cannot", assign(STAFF, ORD2, "Cutting", cutter.id, 8), /row-level security/i);
await refuses("a wrong-issuer token cannot", assign(WRONG_ISSUER, ORD2, "Cutting", cutter.id, 8), /row-level security/i);
ok("a director can", (await assign(DIRECTOR, ORD2, "Cutting", cutter.id, 7)).order_id === ORD2);
const pwSeen = (who) => n(who, `select count(*)::int as n from order_piece_work`);
ok("production and orders readers and a director see the piece work; an Employees reader and staff do not",
  (await pwSeen(PRODUCTION)) === 3 && (await pwSeen(ORDERS_VIEWER)) === 3 && (await pwSeen(DIRECTOR)) === 3 && (await pwSeen(HR_VIEW)) === 0 && (await pwSeen(STAFF)) === 0);

group("C3. Pieces, price and the total of the order");
{
  const up = await one(PRODUCTION, `update order_piece_work set pieces_done = 70 where id = $1 returning *`, [cut1.id]);
  ok("the pieces done are updated", up.pieces_done === 70 && up.updated_by_name === "Pema Production");
  const [e] = (await logOf("piece_work_id = $1 and kind = 'pieces'", [cut1.id]));
  ok("the log says who changed them, and from what to what", e && e.pieces_before === 0 && e.pieces_after === 70 && e.person_name === "Pema Production" && e.worker_name === "Ram Bahadur");
}
{
  const before = (await logOf("piece_work_id = $1", [cut1.id])).length;
  await q(PRODUCTION, `update order_piece_work set pieces_done = 70 where id = $1`, [cut1.id]);
  ok("saving the same numbers again writes nothing to the log", (await logOf("piece_work_id = $1", [cut1.id])).length === before);
}
{
  await q(DIRECTOR, `update order_piece_work set rate_per_piece = 9 where id = $1`, [cut1.id]);
  const e = (await logOf("piece_work_id = $1 and kind = 'rate'", [cut1.id]))[0];
  ok("a change of price is logged with who made it", e && Number(e.rate_before) === 8.5 && Number(e.rate_after) === 9 && e.person_name === "Dina Director");
  await q(DIRECTOR, `update order_piece_work set rate_per_piece = 10, pieces_done = 90 where id = $1`, [cut1.id]);
  const both = (await logOf("piece_work_id = $1 and id > $2", [cut1.id, e.id]));
  ok("price and pieces changed in one save are two entries", both.length === 2 && both.map((x) => x.kind).sort().join() === "pieces,rate", JSON.stringify(both.map((x) => x.kind)));
}
await refuses("pieces over the order's quantity are refused (ORD-001 has 120)", q(PRODUCTION, `update order_piece_work set pieces_done = 121 where id = $1`, [cut1.id]), /This order has 120 pieces/);
{
  const second = await assign(PRODUCTION, ORD1, "Cutting", stitcher.id, 8, 30);
  ok("a second worker on the same step counts against the same total (90 + 30 = 120)", second.pieces_done === 30);
  await refuses("…and one piece more is refused, saying how many are left", q(PRODUCTION, `update order_piece_work set pieces_done = 31 where id = $1`, [second.id]), /only 30 more can be added/);
  await refuses("a new worker whose pieces would pass it is refused", assign(PRODUCTION, ORD1, "Cutting", finisher.id, 8, 1), /only 0 more can be added/);
  ok("another step of the same order has its own total", (await assign(PRODUCTION, ORD1, "Finishing & Pressing", finisher.id, 5, 120)).pieces_done === 120);
}
await refuses("the worker of piece work cannot be swapped by an update", q(PRODUCTION, `update order_piece_work set worker_id = $2 where id = $1`, [cut1.id, finisher.id]), /cannot be changed/);
await refuses("neither can the order", q(PRODUCTION, `update order_piece_work set order_id = $2 where id = $1`, [cut1.id, ORD2]), /cannot be changed/);
await refuses("nor the step", q(PRODUCTION, `update order_piece_work set stage = 'Stitching' where id = $1`, [cut1.id]), /cannot be changed/);
{
  await asRoot(`update orders set quantity = 60 where id = $1`, [ORD1]);
  ok("an order whose quantity was lowered below the pieces already counted can still have its price corrected",
    (await q(PRODUCTION, `update order_piece_work set rate_per_piece = 11 where id = $1 returning id`, [cut1.id])).length === 1);
  await refuses("…but its pieces cannot be raised", q(PRODUCTION, `update order_piece_work set pieces_done = 95 where id = $1`, [cut1.id]), /This order has 60 pieces/);
  await asRoot(`update orders set quantity = 120 where id = $1`, [ORD1]);
}
{
  await asRoot(`update orders set quantity = 0 where id = $1`, [ORD3]);
  ok("an order with no quantity set cannot be checked against, so it is not refused", (await assign(PRODUCTION, ORD3, "Cutting", cutter.id, 6, 40)).pieces_done === 40);
  await asRoot(`update orders set quantity = 50 where id = $1`, [ORD3]);
}

group("C4. Taking a worker off");
{
  const gone = await assign(PRODUCTION, ORD2, "Stitching", stitcher.id, 30, 12);
  ok("a production editor takes a worker off", (await q(PRODUCTION, `delete from order_piece_work where id = $1 returning id`, [gone.id])).length === 1);
  const [e] = await logOf("piece_work_id = $1 and kind = 'removed'", [gone.id]);
  ok("the log keeps what was taken off, with who did it", e && e.pieces_before === 12 && Number(e.rate_before) === 30 && e.worker_name === "Sita Rai" && e.person_name === "Pema Production" && e.order_no === "ORD-002", JSON.stringify(e));
  ok("an Employees editor cannot take one off (the delete changes nothing)", (await q(HR_EDIT, `delete from order_piece_work where id = $1 returning id`, [cut1.id])).length === 0);
}
await refuses("a worker who has work on record cannot be deleted", q(DIRECTOR, `delete from workers where id = $1`, [cutter.id]), /foreign key|violates/i);
{
  const spare = await addWorker(HR_EDIT, "Spare Worker");
  ok("a worker with no work on record can", (await q(HR_EDIT, `delete from workers where id = $1 returning id`, [spare.id])).length === 1);
}

group("C5. The order itself goes");
{
  const doomed = await assign(PRODUCTION, ORD3, "Stitching", stitcher.id, 20, 10);
  await asRoot(`delete from orders where id = $1`, [ORD3]);
  ok("its piece work goes with it", (await asRoot(`select count(*)::int as n from order_piece_work where order_id = $1`, [ORD3]))[0].n === 0);
  const removedRows = await logOf("order_id = $1 and kind = 'removed'", [ORD3]);
  ok("the log still holds what it was (every row of that order, taken off)", removedRows.length === 2 && removedRows.some((r) => r.piece_work_id === doomed.id && r.pieces_before === 10), JSON.stringify(removedRows.map((r) => r.piece_work_id)));
  ok("…and the whole history of those rows is still there", (await logOf("order_id = $1", [ORD3])).length >= 4);
}

// ==================================================================================================================================
group("D. The log is read-only");
const lookLog = (who) => n(who, `select count(*)::int as n from order_piece_log`);
ok("production and orders readers and a director read it; an Employees reader and staff do not",
  (await lookLog(PRODUCTION)) > 0 && (await lookLog(ORDERS_VIEWER)) > 0 && (await lookLog(DIRECTOR)) > 0 && (await lookLog(HR_VIEW)) === 0 && (await lookLog(STAFF)) === 0);
ok("fs_order_piece_log gives the same people the same rows", (await n(PRODUCTION, `select count(*)::int as n from fs_order_piece_log`)) === (await lookLog(PRODUCTION)) && (await n(HR_VIEW, `select count(*)::int as n from fs_order_piece_log`)) === 0);
await refuses("the app cannot write to it (a director, even)", q(DIRECTOR, `insert into order_piece_log (order_id, stage, kind) values ($1, 'Cutting', 'assigned')`, [ORD1]), /permission denied/i);
await refuses("a production editor cannot update it", q(PRODUCTION, `update order_piece_log set person_name = 'Somebody' where id = 1`), /permission denied/i);
await refuses("nor delete from it", q(PRODUCTION, `delete from order_piece_log`), /permission denied/i);
await refuses("the server's key cannot write to it either", q(SERVICE, `insert into order_piece_log (order_id, stage, kind) values ($1, 'Cutting', 'assigned')`, [ORD1]), /permission denied/i);
await refuses("even the owner cannot update it (the history is frozen)", asRoot(`update order_piece_log set person_name = 'X' where id = 1`), /cannot be edited or deleted/);
await refuses("…or delete from it", asRoot(`delete from order_piece_log`), /cannot be edited or deleted/);
await refuses("…or truncate it", asRoot(`truncate order_piece_log`), /cannot be edited or deleted/);
{
  const kinds = new Set((await logOf()).map((r) => r.kind));
  ok("the log holds all four kinds of event by now", ["assigned", "pieces", "rate", "removed"].every((k) => kinds.has(k)), [...kinds].join());
}
{
  const viaServer = await one(SERVICE, `insert into order_piece_work (order_id, stage, worker_id, rate_per_piece) values ($1, 'Stitching', $2, 25) returning id::text as id`, [ORD2, finisher.id]);
  const [e] = await logOf("piece_work_id = $1", [viaServer.id]);
  ok("a change made with the server's key is logged as 'server', with nobody's name", e && e.via === "server" && e.person_id === null && e.person_name === null, JSON.stringify(e));
  await asRoot(`update order_piece_work set pieces_done = 3 where id = $1`, [viaServer.id]);
  const [d] = await logOf("piece_work_id = $1 and kind = 'pieces'", [viaServer.id]);
  ok("one made directly in the database is logged as 'database'", d && d.via === "database", JSON.stringify(d));
}

// ==================================================================================================================================
group("E. The change history (0076) records the two tables people write to");
{
  const cl = (t, op) => asRoot(`select * from change_log where table_name = $1 ${op ? "and op = $2" : ""} order by id`, op ? [t, op] : [t]);
  const wIns = await cl("workers", "insert");
  ok("adding a worker is in the change history, with who", wIns.length >= 4 && wIns.some((r) => r.label === "Ram Bahadur" && r.person_name === "Dina Director" && r.via === "app"), JSON.stringify(wIns.map((r) => r.label)));
  const wUpd = (await cl("workers", "update")).find((r) => r.label === "Ram Bahadur");
  ok("a change to one shows the values before and after", wUpd && wUpd.old_values.phone === "9800000001" && wUpd.new_values.phone === "9800000009" && wUpd.person_name === "Hema Editor", JSON.stringify(wUpd));
  const pUpd = (await cl("order_piece_work", "update")).find((r) => r.changed?.includes("pieces_done"));
  ok("so does a change to the pieces done", pUpd && pUpd.old_values.pieces_done !== undefined && pUpd.person_name !== null, JSON.stringify(pUpd));
  ok("a taken-off worker is in it as a delete", (await cl("order_piece_work", "delete")).length >= 1);
  ok("the piece log itself is not copied into it (it is a history already)", (await cl("order_piece_log")).length === 0);
}

// ==================================================================================================================================
group("F. The schema-map generator can read the views (scripts/gen-schema-map.cjs: its own code, extracted from the file)");
{
  const start = GENERATOR.indexOf("function selectItems");
  const end = GENERATOR.indexOf("return { map, derived: [...new Set(derived)] };", start) + "return { map, derived: [...new Set(derived)] };\n}".length;
  const { parseViewDef } = new Function(`${GENERATOR.slice(start, end)}\nreturn { selectItems, parseViewDef };`)();
  const parse = async (view, table) => {
    const cols = new Set((await asRoot(`select column_name from information_schema.columns where table_schema = 'public' and table_name = $1`, [table])).map((r) => r.column_name));
    const def = (await asRoot(`select pg_get_viewdef($1::regclass, true) as d`, ["public." + view]))[0].d;
    return parseViewDef(def, cols, table);
  };
  const w = await parse("fs_workers", "workers");
  ok("workers: every field the card writes maps to its column", ["name:full_name", "phone:phone", "stages:stages", "notes:notes", "status:status"].every((p) => w.map[p.split(":")[0]] === p.split(":")[1]), JSON.stringify(w.map));
  const pw = await parse("fs_order_piece_work", "order_piece_work");
  ok("piece work: orderId, stage, workerId, ratePerPiece and piecesDone map to their columns",
    pw.map.orderId === "order_id" && pw.map.stage === "stage" && pw.map.workerId === "worker_id" && pw.map.ratePerPiece === "rate_per_piece" && pw.map.piecesDone === "pieces_done", JSON.stringify(pw.map));
  ok("piece work: nothing that is joined in from the order or the worker can be written back (order number, customer, style, quantity, worker name)",
    ["orderNo", "customerName", "styleName", "orderQuantity", "workerName"].every((k) => !(k in pw.map) && pw.derived.includes(k)), JSON.stringify([pw.map, pw.derived]));
  const lg = await parse("fs_order_piece_log", "order_piece_log");
  ok("the log: every key maps to a column of its own", lg.map.pieceWorkId === "piece_work_id" && lg.map.personName === "person_name" && lg.map.piecesAfter === "pieces_after" && lg.derived.length === 0, JSON.stringify([lg.map, lg.derived]));
}
{
  const row = await one(PRODUCTION, `select * from fs_order_piece_work limit 1`);
  ok("fs_order_piece_work reads in the app's shape (camelCase, ids as text, the order and worker named)",
    typeof row.id === "string" && typeof row.orderId === "string" && typeof row.workerId === "string" && row.orderNo && row.workerName && "ratePerPiece" in row && "piecesDone" in row, JSON.stringify(row));
}

// ==================================================================================================================================
group("G. Undo");
await db.exec(UNDO);
const S3 = await snapshot(db);
ok("the undo puts the database back exactly as it was before the migration", S3 === S0, (() => { const a = JSON.parse(S0), b = JSON.parse(S3); return Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).join(); })());
ok("the undo can be run again", (await errorOf(db.exec(UNDO))) === "");
ok("the change history it had already written is still there", (await asRoot(`select count(*)::int as n from change_log where table_name in ('workers', 'order_piece_work')`))[0].n > 0);
await db.exec(MIGRATION);
ok("and the migration can be applied again afterwards", (await asRoot(`select count(*)::int as n from workers`))[0].n === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
