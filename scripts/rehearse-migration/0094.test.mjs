// Rehearsal of 0094_leads.sql and its undo on a scratch Postgres. Nothing here touches the live database.
//   node 0094.test.mjs      (or: npm run test:0094)
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { as } from "./env.mjs";
import { freshOrdersDb, MIGRATION_0071 } from "./orders-env.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => fs.readFileSync(REPO + p, "utf8").replace(/\r\n/g, "\n");
const M0083 = read("supabase/migrations/0083_order_archive.sql");
const M0094 = read("supabase/migrations/0094_leads.sql");
const U0094 = read("supabase/undo/0094_leads.undo.sql");

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${detail}` : ""); }
};
const group = (t) => console.log("\n" + t);
async function raises(promise) {
  try { await promise; return { raised: false, message: "", code: "" }; }
  catch (e) { return { raised: true, message: String(e.message), code: String(e.code || "") }; }
}

const DIRECTOR = { sub: "uid-director" }, ADMIN = { sub: "uid-admin" }, STAFF = { sub: "uid-staff" }, STRANGER = { sub: "uid-nobody" };

const db = await freshOrdersDb();
await db.exec(MIGRATION_0071);
await db.exec(M0083);
// Meta's lead-form table, as far as the two new policies need it
await db.exec(`
  create table public.meta_leads (id text primary key, full_name text, status text not null default 'new');
  alter table public.meta_leads enable row level security;
  grant select, update on public.meta_leads to authenticated;
  insert into public.meta_leads (id, full_name) values ('m1', 'Meta Person');
`);

const webOrder = (over = {}) => ({
  key: randomUUID(), customer_name: "Shop", style_name: "Hoodie", quantity: 10, message: "hi",
  web: { v: 1, kind: "quote", contact: { name: "A", email: `o${randomUUID().slice(0, 8)}@example.test` } }, ...over,
});
const order = async (args) => (await db.query(`select public.ingest_website_order($1::jsonb) as r`, [JSON.stringify(args)])).rows[0].r;
const lead = async (over = {}) => {
  const args = {
    key: randomUUID(), site: "kazi", source: "quote", name: "Buyer", email: `l${randomUUID().slice(0, 8)}@example.test`,
    summary: "Hoodie", quantity: 100, message: "Please quote", web: { v: 1, kind: "quote", contact: { name: "Buyer" } }, ...over,
  };
  const r = (await db.query(`select public.ingest_website_lead($1::jsonb) as r`, [JSON.stringify(args)])).rows[0].r;
  return { ...r, args };
};

// two website orders that arrived before this migration: one untouched, one already being cut
const early = await order(webOrder());
const working = await order(webOrder());
await db.query(`update public.orders set stage = 'Cutting' where id = $1`, [working.id]);

group("applying");
await db.exec(M0094);
ok("applies", true);
const again = await raises(db.exec(M0094));
ok("applies a second time", !again.raised, again.message);
const released = async (id) => (await db.query(`select released_at from public.orders where id = $1`, [id])).rows[0].released_at;
ok("a website order not yet worked on waits for Sales", (await released(early.id)) === null);
ok("a website order already being made stays in production", (await released(working.id)) !== null);
const view = (await db.query(`select "releasedAt", "releasedBy", source, "orderId", "archivedAt" from public.fs_orders where id = $1`, [working.id])).rows[0];
ok("fs_orders carries releasedAt and keeps the older columns", view.releasedAt && view.releasedBy === "Already in production" && view.source === "website", JSON.stringify(view));

group("taking a lead");
const first = await lead({ company: "Acme" });
ok("is stored with a WEB number", first.ok && /^WEB-\d{3,}$/.test(first.ref), JSON.stringify(first));
const resent = (await db.query(`select public.ingest_website_lead($1::jsonb) as r`, [JSON.stringify(first.args)])).rows[0].r;
ok("a resend returns the same lead and adds nothing", resent.duplicate === true && resent.ref === first.ref);
ok("is not an order", (await db.query(`select count(*)::int as n from public.orders`)).rows[0].n === 5);
for (const [what, over] of [["a key", { key: "nope" }], ["a site", { site: "other" }], ["a source", { source: "spam" }], ["an e-mail", { email: "" }]]) {
  const r = await raises(lead(over));
  ok(`${what} that is wrong is refused`, r.raised && r.code === "PT400", `${r.code} ${r.message}`);
}
const popup = await lead({ source: "popup", site: "blanks", name: "", summary: "", quantity: "", web: {} });
ok("an e-mail alone is enough (popup)", popup.ok === true);

group("limits");
const same = "often@example.test";
for (let i = 0; i < 5; i++) await lead({ email: same });
const sixth = await raises(lead({ email: same }));
ok("a sixth request from one e-mail within the hour is refused", sixth.raised && sixth.code === "PT429", `${sixth.code} ${sixth.message}`);
const orderSame = await raises(order(webOrder({ web: { contact: { name: "A", email: same } } })));
ok("leads count against the website order limit too", orderSame.raised && orderSame.code === "PT429", `${orderSame.code} ${orderSame.message}`);
ok("a replay skips the limits", (await lead({ email: same, replay: true })).ok === true);

group("who may do what");
const denied = async (who, sql) => {
  const r = await raises(as(db, who, () => db.query(sql)));
  return r.raised && /permission denied/i.test(r.message);
};
ok("a signed-in user cannot call the intake function", await denied(DIRECTOR, `select public.ingest_website_lead('{}'::jsonb)`));
ok("anon cannot read leads", await denied({ sub: "x", role: "anon" }, `select * from public.fs_leads`));
const count = (who) => as(db, who, async () => (await db.query(`select count(*)::int as n from public.fs_leads`)).rows[0].n);
ok("a director reads the leads", (await count(DIRECTOR)) > 0);
ok("staff without Sales or Orders read none", (await count(STAFF)) === 0);
ok("a stranger reads none", (await count(STRANGER)) === 0);
const setStatus = (who) => as(db, who, async () => (await db.query(`update public.leads set status = 'contacted' where ref = $1 returning id`, [first.ref])).rows.length);
ok("a director marks one contacted", (await setStatus(DIRECTOR)) === 1);
ok("someone who may only view cannot", (await setStatus(ADMIN)) === 0);
ok("what the sender wrote cannot be changed", await denied(DIRECTOR, `update public.leads set message = 'x'`));
ok("nobody adds a lead from the app", await denied(DIRECTOR, `insert into public.leads (ref, key, email) values ('WEB-999', gen_random_uuid(), 'a@b.co')`));

group("winning a lead");
const firstId = (await db.query(`select id from public.leads where ref = $1`, [first.ref])).rows[0].id;
await as(db, DIRECTOR, async () => {
  const r = (await db.query(`select public.lead_to_order($1) as r`, [firstId])).rows[0].r;
  ok("makes an order with the lead's number", r.ok && r.ref === first.ref);
  const o = (await db.query(`select "orderId", "customerName", quantity::int as q, source, "releasedAt", stage from public.fs_orders where id = $1`, [r.orderId])).rows[0];
  ok("the order waits on the Sales page", o.orderId === first.ref && o.customerName === "Acme" && o.q === 100 && o.source === "website" && o.releasedAt === null && o.stage === "Order Received", JSON.stringify(o));
  const l = (await db.query(`select status, "orderId" from public.fs_leads where ref = $1`, [first.ref])).rows[0];
  ok("the lead is marked won and points at it", l.status === "won" && l.orderId === r.orderId);
  const twice = (await db.query(`select public.lead_to_order($1) as r`, [firstId])).rows[0].r;
  ok("pressing again does not make a second order", twice.orderId === r.orderId);
});
const viewOnly = await raises(as(db, ADMIN, () => db.query(`select public.lead_to_order($1)`, [firstId])));
ok("someone who may only view cannot make an order", viewOnly.raised);

group("sales access");
await db.exec(`
  insert into sections (id, label, sort_order) values ('sales', 'Sales', 4);
  insert into position_permissions (position_id, section_id, can_view, can_edit) values ('staff', 'sales', true, true)
    on conflict (position_id, section_id) do update set can_view = true, can_edit = true;
`);
ok("Sales access reads the leads", (await count(STAFF)) > 0);
ok("and marks them", (await setStatus(STAFF)) === 1);
const meta = await as(db, STAFF, async () => (await db.query(`update public.meta_leads set status = 'contacted' returning id`)).rows.length);
ok("and reads and updates Meta's lead-form leads", meta === 1);

group("undo");
const undone = await raises(db.exec(U0094));
ok("the undo applies", !undone.raised, undone.message);
ok("leads are gone", (await db.query(`select to_regclass('public.leads') as t`)).rows[0].t === null);
const back = await raises(db.exec(M0094));
ok("and the migration applies again", !back.raised, back.message);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
