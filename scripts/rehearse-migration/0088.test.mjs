// Rehearsal of 0088_outreach_requests.sql and its undo on a scratch Postgres. Nothing here touches the live database.
//
// What it proves: the migration applies (and applies a second time) on top of 0084_outreach.sql and adds only what it means to; the columns and
// the five functions the phone app is built against are there with the promised names and types; a reply the reader of replies called
// interested becomes a quote request or a sample request (once, however many times the reply is saved or re-read), the team that may edit
// Billing is told with a link to it, and nobody else; the sample's whole state machine (every step and every refusal of a step, repeated clicks);
// replies to a sample waiting for its address (an address, a question, a no, a reply nobody can read, plain thanks, the limit of asking);
// the fixed emails' guards (claim, send, record, failure); the quote's send guard; who can see and change what; outreach_record_inbound still
// does everything it did; the message kind check keeps its kinds and gains two; the undo restores the original.
// Not covered: the push itself (mobile_notifications_push calls pg_net, which PGlite does not have); the Worker (see the Worker tests).
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { buildEnv, as, snapshot, FIREBASE } from "./env.mjs";

const REPO = fileURLToPath(new URL("../../supabase/", import.meta.url));
const read = (p) => fs.readFileSync(REPO + p, "utf8").replace(/\r\n/g, "\n");
const BASELINE = read("migrations/0000_baseline.sql");
const M0049 = read("migrations/0049_marketing_tabs.sql");
const M0084 = read("migrations/0084_outreach.sql");
const MIGRATION = read("migrations/0088_outreach_requests.sql");
const UNDO = read("undo/0088_outreach_requests.undo.sql");

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${String(detail).slice(0, 600)}` : ""); }
};
const group = (t) => console.log("\n" + t);

const db = await buildEnv();
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const one = async (sql, args) => (await rows(sql, args))[0];
const fails = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };
const said = (e) => e?.message ?? "";
// env.mjs's as() always rolls back, which is right for reading. A change made by a person has to stay for the next step: the same, but committed.
async function asKeep(who, fn) {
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
  } catch (error) {
    await db.exec("rollback");
    throw error;
  } finally {
    await db.exec("set session authorization postgres");
  }
}

// ─── what 0084 and 0088 stand on: the Billing tables, the Marketing tab rules, the phone's notification feed ───
await db.exec(BASELINE.match(/^create table if not exists quotations \(\n[\s\S]*?^\);/m)[0]);
await db.exec(`alter table quotations add constraint quotations_pkey primary key (id); alter table quotations add constraint quotations_quotation_no_key unique (quotation_no);`);
await db.exec(M0049.match(/create table if not exists marketing_tabs \([\s\S]*?\);\n\ncreate table if not exists position_marketing_tabs \([\s\S]*?\);/)[0]);
for (const f of ["app_can_view_marketing_tab", "app_can_edit_marketing_tab"]) {
  await db.exec(M0049.match(new RegExp(`create or replace function public\\.${f}\\([\\s\\S]*?\\$function\\$;`))[0]);
}
await db.exec(`
  grant select, insert, update, delete on quotations, marketing_tabs, position_marketing_tabs to authenticated, service_role;
  -- the columns the live table has (0100 in the phone app's repo), with text standing in for citext
  create table mobile_notifications (
    id uuid primary key default gen_random_uuid(), recipient_email text not null, recipient_id uuid references people(id),
    type text not null default 'info', event_type text not null default '', section text not null default 'dashboard',
    title text not null default 'Update', body text not null default '', deep_link text,
    actor_name text not null default 'Someone', read boolean not null default false, created_at timestamptz not null default now());
  insert into sections (id, label, sort_order) values ('marketing','Marketing',5), ('billing','Billing',6);
  -- the director may do everything; the Nepal admin edits Billing but has no Outreach; staff only look at Billing
  insert into position_permissions (position_id, section_id, can_view, can_edit) values
    ('director','marketing',true,true), ('director','billing',true,true),
    ('nepal_admin','marketing',false,false), ('nepal_admin','billing',true,true),
    ('staff','marketing',false,false), ('staff','billing',true,false)
    on conflict (position_id, section_id) do update set can_view = excluded.can_view, can_edit = excluded.can_edit;
`);
await db.exec(M0084);
await db.exec(`insert into position_marketing_tabs (position_id, tab_id, can_view, can_edit) values ('nepal_admin','outreach',false,false) on conflict do nothing`);

const DINA = "uid-director", NABIN = "uid-admin", SITA = "uid-staff";
const ID = { dina: "00000000-0000-0000-0000-0000000000d1", nabin: "00000000-0000-0000-0000-0000000000a1", sita: "00000000-0000-0000-0000-0000000000b1" };
const PROSPECT = "11111111-0000-0000-0000-000000000001", MAILBOX = "22222222-0000-0000-0000-000000000001", SEQ = "33333333-0000-0000-0000-000000000001", ENROL = "44444444-0000-0000-0000-000000000001";
const NOBODY = "99999999-0000-0000-0000-000000000009";
await db.exec(`
  insert into outreach_mailboxes (id, email, from_name, signature, status) values ('${MAILBOX}', 'sam@kazi.test', 'Sam Rai', 'Sam Rai, Kazi Manufacturing', 'active');
  insert into outreach_sequences (id, name, mailbox_id) values ('${SEQ}', 'Hoodies', '${MAILBOX}');
  insert into outreach_prospects (id, email, first_name, last_name, company, phone, website, city, country, status)
    values ('${PROSPECT}', 'anna@northbound.test', 'Anna', 'Kowalski', 'Northbound Apparel', '+44 161 555 0100', 'northbound.co.uk', 'Manchester', 'United Kingdom', 'contacted');
  insert into outreach_enrollments (id, sequence_id, prospect_id, mailbox_id, status, last_step_position, gmail_thread_id, thread_subject, rfc_message_ids)
    values ('${ENROL}', '${SEQ}', '${PROSPECT}', '${MAILBOX}', 'active', 1, 'thread-1', 'Hoodies for Northbound', array['<m1@kazi.test>']);
`);

const before = await snapshot(db);
group("Applying");
await db.exec(MIGRATION);
await db.exec(MIGRATION);
ok("applies, and applies a second time", true);

// ─── helpers for the scenes below ───
const AN = (over = {}) => ({ summary: "Asked for prices", intent: "interested", wants: ["quote"], specs: { items: [] }, is_address: false, address: null, needs_human: false, ...over });
const ADDRESS = { name: "Anna Kowalski", line1: "Unit 4, Mill Lane", city: "Manchester", postal_code: "M4 5BA", country: "United Kingdom", phone: "+44 161 555 0100" };
let seq = 0;
const inbound = async (fields = {}) => {
  seq++;
  const p = {
    mailbox_id: MAILBOX, kind: "reply", gmail_message_id: `g-${seq}`, gmail_thread_id: "thread-1", from_email: "anna@northbound.test", to_email: "sam@kazi.test",
    subject: "Re: Hoodies for Northbound", snippet: "Yes please send prices", occurred_at: new Date().toISOString(), free_mail_domains: [], ...fields,
  };
  if (p.analysis === undefined && p.intent) p.analysis = AN({ intent: p.intent, wants: p.wants ?? [] });
  const result = (await one("select outreach_record_inbound($1::jsonb) as r", [JSON.stringify(p)])).r;
  return { result, id: (await one("select id from outreach_messages where gmail_message_id = $1", [p.gmail_message_id]))?.id };
};
const reqs = (where = "true") => rows(`select * from outreach_requests where ${where} order by created_at, kind`);
const lastReq = async (kind) => (await rows("select * from outreach_requests where kind = $1 order by created_at desc limit 1", [kind]))[0];
const notes = () => rows("select p.full_name who, n.* from mobile_notifications n join people p on p.id = n.recipient_id order by n.created_at, p.full_name");
const titles = async () => [...new Set((await notes()).map((n) => n.title))];
const events = (id) => rows("select event, detail from outreach_request_events where request_id = $1 order by created_at, id", [id]);
const clearNotes = () => db.exec("delete from mobile_notifications");
const reset = async () => {
  await db.exec(`delete from outreach_requests; delete from mobile_notifications; delete from outreach_messages; delete from outreach_suppressions;
    update outreach_enrollments set status = 'active', status_detail = null where id = '${ENROL}';
    update outreach_prospects set status = 'contacted', replied_at = null where id = '${PROSPECT}';
    update outreach_mailboxes set status = 'active' where id = '${MAILBOX}';`);
};
const rpc = (sub, fn, args = []) => asKeep({ sub }, async () => (await one(`select ${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args)).r);
const dina = (fn, args) => rpc(DINA, fn, args);
// the Worker, as the service role (the scratch database's superuser)
const svc = async (fn, args = []) => (await one(`select ${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args)).r;

// a sample request that the team has accepted and whose first email has gone out: awaiting_address
async function awaitingSample() {
  await reset();
  await inbound({ intent: "interested", wants: ["sample"], analysis: AN({ summary: "Asked for a sample", wants: ["sample"] }), snippet: "Could we have a sample please?" });
  const r = await lastReq("sample");
  await dina("outreach_request_decide", [r.id, true]);
  const tick = await svc("outreach_requests_tick", [5]);
  const claimed = await svc("outreach_request_claim_email", [r.id, "address_request"]);
  await svc("outreach_request_email_sent", [JSON.stringify({ request_id: r.id, email: "address_request", from_email: "sam@kazi.test", to_email: "anna@northbound.test", subject: "Re: Hoodies for Northbound", body: "Hello Anna", gmail_message_id: `sent-${++seq}`, gmail_thread_id: "thread-1" })]);
  await clearNotes();
  return { id: r.id, tick, claimed };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
group("What the phone app is built against");
const cols = Object.fromEntries((await rows("select column_name, data_type from information_schema.columns where table_name = 'outreach_requests'")).map((c) => [c.column_name, c.data_type]));
const wantCols = { id: "uuid", kind: "text", status: "text", company: "text", contact_name: "text", contact_email: "text", contact_phone: "text", website: "text", summary: "text", specs: "jsonb",
  reply_excerpt: "text", reason: "text", delivery: "jsonb", delivery_received_at: "timestamp with time zone", tracking_note: "text", posted_at: "timestamp with time zone", assigned_to: "uuid",
  decided_by: "uuid", decided_at: "timestamp with time zone", decision_note: "text", address_requests_sent: "smallint", quotation_number: "text", created_at: "timestamp with time zone", updated_at: "timestamp with time zone" };
ok("outreach_requests has the contract's columns, with its types", Object.entries(wantCols).every(([c, t]) => cols[c] === t), JSON.stringify(Object.entries(wantCols).filter(([c, t]) => cols[c] !== t)));
const sig = async (name) => (await rows("select pg_get_function_arguments(p.oid) a, p.prosecdef d, p.proconfig c, pg_get_function_result(p.oid) r from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1", [name]))[0];
for (const [name, args] of Object.entries({
  outreach_request_assign: "p_request uuid",
  outreach_request_decide: "p_request uuid, p_accept boolean, p_tell_them boolean DEFAULT false, p_note text DEFAULT NULL::text",
  outreach_request_set_address: "p_request uuid, p_address jsonb",
  outreach_request_mark_posted: "p_request uuid, p_tracking text DEFAULT NULL::text, p_tell_them boolean DEFAULT true",
  outreach_request_dismiss: "p_request uuid, p_reason text DEFAULT NULL::text",
})) {
  const s = await sig(name);
  ok(`${name}(${args.split(",")[0]}…): security definer, search_path '', returns json`, s && s.a === args && s.d === true && /search_path=""/.test(String(s.c)) && s.r === "jsonb", JSON.stringify(s));
}

group("The message kind check keeps every kind and gains quote and sample");
const kinds = async () => (await one(`select pg_get_constraintdef(oid) d from pg_constraint where conrelid = 'public.outreach_messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ '''reply'''`)).d;
const def = await kinds();
ok("old kinds still allowed", ["sequence", "test", "reply", "auto_reply", "bounce"].every((k) => def.includes(`'${k}'`)), def);
ok("quote and sample allowed", def.includes("'quote'") && def.includes("'sample'"), def);
ok("still only one kind constraint", (await rows(`select 1 from pg_constraint where conrelid = 'public.outreach_messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ '''reply'''`)).length === 1);
ok("a kind that is not allowed is still refused", !!(await fails(() => db.exec("insert into outreach_messages (direction, kind) values ('outbound', 'nonsense')"))));
await db.exec(`alter table outreach_messages drop constraint outreach_messages_kind_check;
  alter table outreach_messages add constraint outreach_messages_kind_check check (kind in ('sequence','test','reply','auto_reply','bounce','letter'))`);
await db.exec(MIGRATION);
ok("another migration's extra kind survives running this one again", (await kinds()).includes("'letter'") && (await kinds()).includes("'quote'"), await kinds());

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
group("A reply that is not interested makes nothing");
for (const [intent, wants] of [["not_interested", []], ["question", []], ["unclear", []], [null, null], ["question", ["quote"]]]) {
  await reset();
  await inbound({ intent, wants, analysis: intent ? AN({ intent, wants: wants ?? [] }) : undefined });
  ok(`intent ${intent} wants ${JSON.stringify(wants)}: no request, no notification`, (await reqs()).length === 0 && (await notes()).length === 0);
}
await reset();
await inbound({ kind: "auto_reply", intent: "interested", analysis: AN() });
ok("an auto-reply never makes a request, whatever it says", (await reqs()).length === 0);
await reset();
await db.exec("insert into outreach_suppressions (value, reason) values ('anna@northbound.test', 'manual')");
await inbound({ intent: "interested", analysis: AN() });
ok("an address on the do-not-contact list makes none", (await reqs()).length === 0);
await reset();
ok("a reply from someone who is not a prospect is ignored as before", (await inbound({ from_email: "stranger@elsewhere.test", gmail_thread_id: "other", intent: "interested", analysis: AN() })).result === "ignored");

group("An interested reply makes a quote request and tells the people who can edit Billing");
await reset();
const first = await inbound({ intent: "interested", analysis: AN({ summary: "Asked for prices; mentions 200 hoodies", specs: { items: [{ name: "hoodies", quantity: 200 }] } }) });
ok("the reply is still recorded as a reply (the mail pass is unchanged)", first.result === "reply", first.result);
let got = await reqs();
ok("one open quote request, new", got.length === 1 && got[0].kind === "quote" && got[0].status === "new" && got[0].source === "reply_detected", JSON.stringify(got.map((g) => [g.kind, g.status])));
const q1 = got[0];
ok("summary, specs and excerpt come from the analysis", q1.summary === "Asked for prices; mentions 200 hoodies" && q1.specs.items[0].quantity === 200 && q1.reply_excerpt === "Yes please send prices" && q1.analysis_source === "rules", JSON.stringify([q1.summary, q1.specs, q1.reply_excerpt]));
ok("the reason says what was said and what was understood", q1.reason === 'Replied: "Yes please send prices" (Asked for prices; mentions 200 hoodies)', q1.reason);
ok("the contact is copied from the prospect", q1.contact_email === "anna@northbound.test" && q1.company === "Northbound Apparel" && q1.contact_name === "Anna Kowalski" && q1.website === "northbound.co.uk" && q1.contact_phone === "+44 161 555 0100");
ok("the thread, subject and mailbox to answer from are kept", q1.thread_subject === "Hoodies for Northbound" && q1.gmail_thread_id === "thread-1" && q1.mailbox_id === MAILBOX && q1.enrollment_id === ENROL);
let n = await notes();
ok("director and Nepal admin (Billing edit) are told, not staff (view only), not the inactive person", n.map((x) => x.who).join(",") === "Dina Director,Nabin Admin", n.map((x) => x.who).join(","));
ok("title, body, event, section, type, actor", n[0].title === "Quote request: Northbound Apparel" && n[0].body === "Asked for prices; mentions 200 hoodies" && n[0].event_type === "request.quote.new" && n[0].section === "billing" && n[0].type === "info" && n[0].actor_name === "Outreach", JSON.stringify(n[0]));
ok("the link opens the request", n[0].deep_link === `/requests/${q1.id}`, n[0].deep_link);
ok("it has a line in its timeline", (await events(q1.id)).map((e) => e.event).join() === "created");

group("Who is told follows personal rules too");
await reset();
await db.exec(`insert into person_permission_overrides (person_id, section_id, can_view, can_edit) values ('${ID.dina}', 'billing', true, false)`);
await inbound({ intent: "interested", analysis: AN() });
ok("a personal 'no' to editing Billing is respected", (await notes()).map((x) => x.who).join(",") === "Nabin Admin", (await notes()).map((x) => x.who).join(","));
await db.exec("delete from person_permission_overrides");
await reset();
await db.exec(`insert into person_permission_overrides (person_id, section_id, can_view, can_edit) values ('${ID.sita}', 'billing', true, true)`);
await inbound({ intent: "interested", analysis: AN() });
ok("a personal 'yes' is respected", (await notes()).map((x) => x.who).join(",") === "Dina Director,Nabin Admin,Sita Staff", (await notes()).map((x) => x.who).join(","));
await db.exec("delete from person_permission_overrides");
await db.exec("update people set status = 'Inactive' where id = '" + ID.nabin + "'");
await reset();
await inbound({ intent: "interested", analysis: AN() });
ok("someone who has left is not told", (await notes()).map((x) => x.who).join(",") === "Dina Director", (await notes()).map((x) => x.who).join(","));
await db.exec("update people set status = 'Active' where id = '" + ID.nabin + "'");

group("No analysis summary: the notification carries the first 120 characters of the reply");
await reset();
await inbound({ intent: "interested", analysis: AN({ summary: null }), snippet: "x".repeat(200) });
n = await notes();
ok("120 characters", n[0].body === "x".repeat(120), `${n[0].body.length}`);
await reset();
await inbound({ intent: "interested", analysis: null, snippet: "Yes please send prices" });
ok("a reply with only an intent still makes a request (no analysis at all)", (await reqs()).length === 1 && (await notes())[0].body === "Yes please send prices");

group("Quote by default; a sample only when asked for by name; both asked: two requests, each with its own notification");
await reset();
await inbound({ intent: "interested", wants: [], analysis: AN({ wants: [], summary: "Said they are interested" }) });
got = await reqs();
ok("interested with no ask: a quote request", got.length === 1 && got[0].kind === "quote", JSON.stringify(got.map((g) => g.kind)));
await reset();
await inbound({ intent: "interested", wants: ["sample"], analysis: AN({ wants: ["sample"], summary: "Asked for a sample" }), snippet: "Could we have a sample?" });
got = await reqs(); n = await notes();
ok("a sample asked for: one sample request, no quote", got.length === 1 && got[0].kind === "sample" && got[0].status === "new", JSON.stringify(got.map((g) => g.kind)));
ok("its notification says sample and links to it", n.length === 2 && n[0].title === "Sample request: Northbound Apparel" && n[0].event_type === "request.sample.new" && n[0].deep_link === `/requests/${got[0].id}`, JSON.stringify(n[0]));
await reset();
await inbound({ intent: "interested", wants: ["quote", "sample"], analysis: AN({ wants: ["quote", "sample"], summary: "Asked for prices and a sample" }), snippet: "Please send prices and a sample" });
got = await reqs(); n = await notes();
ok("both asked: a quote request and a sample request", got.length === 2 && got.map((g) => g.kind).join() === "quote,sample");
ok("two notifications each, each with its own link", n.length === 4 && new Set(n.map((x) => x.deep_link)).size === 2 && (await titles()).sort().join("|") === "Quote request: Northbound Apparel|Sample request: Northbound Apparel", (await titles()).join("|"));

group("The same reply, saved again or read again, never makes a second request or a second alert");
await reset();
const m1 = await inbound({ intent: "interested", analysis: AN({ summary: "Asked for prices" }) });
await db.query("update outreach_messages set body = 'Yes please send prices, thanks' where id = $1", [m1.id]);
await db.query("update outreach_messages set intent = 'interested', wants = '{quote}' where id = $1", [m1.id]);
ok("saving the reply's text and its intent again: still one request, one alert", (await reqs()).length === 1 && (await notes()).length === 2 && (await lastReq("quote")).reply_excerpt === "Yes please send prices, thanks");
await inbound({ intent: "interested", analysis: AN({ summary: "Also asked about minimums" }), snippet: "Also, what is your MOQ?" });
got = await reqs();
ok("a second interested reply is added to the same request", got.length === 1 && got[0].reply_excerpt === "Also, what is your MOQ?" && /Also, what is your MOQ/.test(got[0].reason) && got[0].summary === "Also asked about minimums", JSON.stringify(got[0]));
ok("…and nobody is told again", (await notes()).length === 2);

group("The AI pass reads the reply later: summary and specs are filled in, and the team hears of the details ONCE");
await reset();
const m2 = await inbound({ intent: "interested", analysis: AN({ summary: "Asked for prices" }), snippet: "Hi, 200 black hoodies with our logo please, sizes S-XL, by March" });
await clearNotes();
const ai = { summary: "Wants 200 black hoodies with an embroidered logo, sizes S-XL, by March", intent: "interested", wants: ["quote"],
  specs: { items: [{ name: "hoodie", quantity: 200, colour: "black", size: "S-XL" }], logo_or_embroidery: "embroidered logo", deadline: "March" }, is_address: false, address: null, needs_human: false };
await db.query("update outreach_messages set analysis = $2::jsonb, analysis_source = 'ai', analysed_at = now() where id = $1", [m2.id, JSON.stringify(ai)]);
got = await reqs(); n = await notes();
ok("the request now carries the AI's summary and specs", got.length === 1 && got[0].summary === ai.summary && got[0].specs.items[0].colour === "black" && got[0].specs.deadline === "March" && got[0].analysis_source === "ai", JSON.stringify([got[0].summary, got[0].analysis_source]));
ok("ONE 'details added' alert, to the same people, linking to the same request", n.length === 2 && n[0].title === "Details added: Northbound Apparel" && n[0].body === ai.summary && n[0].deep_link === `/requests/${got[0].id}` && n[0].event_type === "request.quote.new", JSON.stringify(n[0]));
await clearNotes();
await db.query("update outreach_messages set analysis = analysis || '{\"summary\": \"Wants 200 black hoodies, S-XL, by March\"}'::jsonb where id = $1", [m2.id]);
ok("a further re-read says nothing more", (await notes()).length === 0 && (await reqs()).length === 1);
ok("the timeline remembers it", (await events(got[0].id)).map((e) => e.event).join() === "created,details_added");
await reset();
const m3 = await inbound({ intent: "interested", analysis: AN({ summary: "Asked for prices" }) });
await dina("outreach_request_assign", [(await lastReq("quote")).id]);
await clearNotes();
await db.query("update outreach_messages set analysis = $2::jsonb, analysis_source = 'ai' where id = $1", [m3.id, JSON.stringify(ai)]);
ok("once somebody is preparing it, the AI's details are filled in without any alert", (await notes()).length === 0 && (await lastReq("quote")).summary === ai.summary);
await reset();
const m4 = await inbound({ intent: "interested", analysis: AN({ summary: "Asked for prices" }) });
await db.query("update outreach_messages set intent = 'not_interested', analysis = $2::jsonb, analysis_source = 'ai' where id = $1", [m4.id, JSON.stringify({ ...ai, intent: "not_interested" })]);
ok("read again as 'not interested': the request stays for a person to dismiss, and nothing new is made", (await reqs()).length === 1);

group("Read again as a sample only: the quote request that was only assumed is taken back, if nobody touched it");
await reset();
const m5 = await inbound({ intent: "interested", wants: [], analysis: AN({ wants: [], summary: "Said they are interested" }), snippet: "Could we try one?" });
await db.query("update outreach_messages set intent = 'interested', wants = '{sample}', analysis = $2::jsonb, analysis_source = 'ai' where id = $1", [m5.id, JSON.stringify(AN({ wants: ["sample"], summary: "Wants to try a sample" }))]);
got = await reqs();
ok("a sample request now exists; the assumed quote request is dismissed", got.length === 2 && got.find((g) => g.kind === "sample").status === "new" && got.find((g) => g.kind === "quote").status === "dismissed" && /only ask for a sample/.test(got.find((g) => g.kind === "quote").dismiss_reason), JSON.stringify(got.map((g) => [g.kind, g.status])));

group("A failing trigger never stops a reply being saved");
await reset();
await db.exec("alter table mobile_notifications rename to mobile_notifications_gone");
const saved = await inbound({ intent: "interested", analysis: AN() });
ok("no notification feed: the reply is still saved and the request still made", saved.result === "reply" && (await reqs()).length === 1, saved.result);
await db.exec("alter table mobile_notifications_gone rename to mobile_notifications");
await reset();
await db.exec("alter table outreach_requests rename to outreach_requests_gone");
const saved2 = await inbound({ intent: "interested", analysis: AN() });
ok("no requests table at all: the reply is still saved", saved2.result === "reply" && (await one("select count(*)::int c from outreach_messages where kind = 'reply'")).c === 1, saved2.result);
await db.exec("alter table outreach_requests_gone rename to outreach_requests");

group("outreach_record_inbound keeps what 0084 did, and now keeps what the reader understood");
await reset();
await inbound({ intent: "interested", wants: ["quote", "sample", "tea"], analysis: AN({ summary: "s" }) });
let msg = await one("select intent, wants, analysis->>'summary' s, analysis_source, analysed_at is not null a from outreach_messages where kind = 'reply'");
ok("intent, wants (an unknown want dropped), analysis, when and by whom", msg.intent === "interested" && msg.wants.join() === "quote,sample" && msg.s === "s" && msg.analysis_source === "rules" && msg.a, JSON.stringify(msg));
await reset();
await inbound({ intent: "bananas", wants: "quote", analysis: "text" });
msg = await one("select intent, wants, analysis from outreach_messages where kind = 'reply'");
ok("an unknown intent, a wants that is not a list, an analysis that is not an object: stored as nothing, reply still saved", msg.intent === null && msg.wants === null && msg.analysis === null, JSON.stringify(msg));
await reset();
await inbound({ intent: "interested", analysis: { summary: "x".repeat(25000) } });
msg = await one("select analysis from outreach_messages where kind = 'reply'");
ok("an analysis over 20000 bytes is left out and the reply is still saved", msg.analysis === null);
await reset();
await inbound({ kind: "auto_reply", intent: "interested", wants: ["quote"], analysis: AN() });
msg = await one("select intent, wants, analysis from outreach_messages");
ok("an auto-reply never keeps an intent", msg.intent === null && msg.wants === null && msg.analysis === null);
await reset();
await inbound({ intent: "not_interested", analysis: AN({ intent: "not_interested", wants: [] }) });
const e = await one("select status from outreach_enrollments where id = $1", [ENROL]);
const pr = await one("select status, replied_at is not null replied from outreach_prospects where id = $1", [PROSPECT]);
ok("the reply still ends the enrolment and marks the prospect replied", e.status === "replied" && pr.status === "replied" && pr.replied);
await reset();
ok("a duplicate is still a duplicate", (await inbound({ gmail_message_id: "dup" })).result === "reply" && (await inbound({ gmail_message_id: "dup" })).result === "duplicate");
await reset();
ok("an opt-out is still an opt-out", (await inbound({ unsubscribe: true, intent: "not_interested", analysis: AN({ intent: "not_interested", wants: [] }), snippet: "unsubscribe" })).result === "unsubscribe" && (await one("select count(*)::int c from outreach_suppressions")).c === 1);
await reset();
ok("a bounce is still a bounce", (await inbound({ kind: "bounce", from_email: "mailer-daemon@googlemail.com", failed_recipient: "anna@northbound.test", subject: "Delivery Status Notification (Failure)" })).result === "bounce");

group("outreach_message_set_body: the reply's text and what the rules make of it, unless the AI has spoken");
await reset();
const sb = await inbound({ intent: "unclear", wants: [], analysis: AN({ intent: "unclear", wants: [], summary: "Said thanks" }), snippet: "Thanks, 200 hoodies" });
await svc("outreach_message_set_body", [JSON.stringify({ message_id: sb.id, body: "Thanks, 200 hoodies in black please. Cheers, Anna", intent: "interested", wants: ["quote"], analysis: AN({ summary: "Mentions 200 hoodies", specs: { items: [{ name: "hoodies", quantity: 200 }] } }) })]);
msg = await one("select body, intent, wants, analysis->>'summary' s, analysis_source from outreach_messages where id = $1", [sb.id]);
ok("the body is stored and the rules' reading is replaced by the one of the whole text", msg.body.startsWith("Thanks, 200 hoodies in black") && msg.intent === "interested" && msg.wants.join() === "quote" && msg.s === "Mentions 200 hoodies" && msg.analysis_source === "rules", JSON.stringify(msg));
ok("…which raised the request, by the update trigger", (await reqs()).length === 1 && (await lastReq("quote")).specs.items[0].quantity === 200);
await db.query("update outreach_messages set analysis_source = 'ai', analysis = analysis || '{\"summary\":\"AI says hi\"}'::jsonb where id = $1", [sb.id]);
await svc("outreach_message_set_body", [JSON.stringify({ message_id: sb.id, body: "Longer text again", intent: "not_interested", wants: [], analysis: AN({ summary: "rules again" }) })]);
msg = await one("select body, intent, analysis->>'summary' s, analysis_source from outreach_messages where id = $1", [sb.id]);
ok("once the AI has written its analysis the rules never replace it (only the body is refreshed)", msg.body === "Longer text again" && msg.intent === "interested" && msg.s === "AI says hi" && msg.analysis_source === "ai", JSON.stringify(msg));
ok("a message that is not there is not an error", !(await fails(() => svc("outreach_message_set_body", [JSON.stringify({ message_id: NOBODY, body: "x" })]))));
ok("an unknown intent in the body update is ignored", await (async () => {
  await svc("outreach_message_set_body", [JSON.stringify({ message_id: (await inbound({ intent: "unclear", analysis: AN({ intent: "unclear", wants: [] }) })).id, body: "y", intent: "bananas" })]);
  return true;
})());

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
group("Who can see and change requests");
await reset();
await inbound({ intent: "interested", analysis: AN() });
const reqId = (await lastReq("quote")).id;
const countAs = (sub, table = "outreach_requests", role = "authenticated") => as(db, { sub, role }, async () => (await one(`select count(*)::int c from ${table}`)).c);
ok("anon sees nothing and has no grant", !!(await fails(() => as(db, { sub: "x", role: "anon", iss: "https://x.supabase.co/auth/v1" }, () => db.query("select 1 from outreach_requests")))));
ok("a director reads them (and the timeline)", (await countAs(DINA)) === 1 && (await countAs(DINA, "outreach_request_events")) === 1);
ok("Billing view (staff) reads them", (await countAs(SITA)) === 1 && (await countAs(SITA, "outreach_request_events")) === 1);
await db.exec("update position_permissions set can_view = false where position_id = 'staff' and section_id = 'billing'");
ok("someone without Billing view reads none", (await countAs(SITA)) === 0 && (await countAs(SITA, "outreach_request_events")) === 0);
await db.exec("update position_permissions set can_view = true where position_id = 'staff' and section_id = 'billing'");
ok("a caller whose token is from another issuer reads none", (await as(db, { sub: DINA, iss: "https://evil.example", aud: "x" }, async () => (await one("select count(*)::int c from outreach_requests")).c)) === 0);
for (const [what, sql] of [["insert", `insert into outreach_requests (kind, contact_email) values ('quote','x@y.test')`], ["update", `update outreach_requests set status = 'sent', sent_at = now()`], ["delete", "delete from outreach_requests"],
  ["insert a timeline line", `insert into outreach_request_events (request_id, event) values ('${reqId}', 'x')`], ["delete a timeline line", "delete from outreach_request_events"]]) {
  ok(`nobody writes the tables directly (${what})`, !!(await fails(() => as(db, { sub: DINA }, () => db.query(sql)))));
}
ok("a Billing viewer cannot change a request", said(await fails(() => rpc(SITA, "outreach_request_assign", [reqId]))).includes("Billing edit"));
ok("anon cannot call the staff functions", !!(await fails(() => as(db, { sub: "x", role: "anon", iss: "https://x.supabase.co/auth/v1" }, () => db.query("select outreach_request_assign($1)", [reqId])))));
for (const f of ["outreach_request_begin_send($1, 'quote', null)", "outreach_requests_tick(5)", "outreach_request_claim_email($1, 'address_request')", "outreach_request_notify($1, 'x','y','z')", "outreach_message_set_body('{}')", "outreach_request_to_attention($1, 'x')"]) {
  ok(`a signed-in person cannot call ${f.split("(")[0]}`, !!(await fails(() => as(db, { sub: DINA }, () => db.query(`select ${f}`, f.includes("$1") ? [reqId] : [])))));
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
group("The state machine: every step, and every refusal of a step");
const Q = (n) => `55555555-0000-0000-0000-00000000000${n}`;
await db.exec(`insert into quotations (id, quotation_no, client_name, status) values ('${Q(1)}', 'QT-041', 'Northbound Apparel', 'Draft'), ('${Q(2)}', 'QT-042', 'Other', 'Cancelled'), ('${Q(3)}', 'QT-043', 'Northbound Apparel', 'Accepted')`);
const forced = async (kind, status) => {
  await reset();
  const extra = {
    quote: { sent: ", sent_at = now()", dismissed: ", dismissed_at = now()" },
    sample: { accepted: ", decided_at = now(), pending_email = 'address_request', email_due_at = now()", awaiting_address: ", decided_at = now(), address_requests_sent = 1, last_address_request_at = now()",
      address_received: ", decided_at = now(), delivery = '{\"line1\":\"Unit 4\",\"city\":\"Manchester\"}', delivery_received_at = now()", posted: ", decided_at = now(), delivery = '{\"line1\":\"Unit 4\"}', posted_at = now()",
      declined: ", decided_at = now()", dismissed: ", dismissed_at = now()", needs_attention: ", decided_at = now(), attention_reason = 'a question'" },
  }[kind][status] ?? "";
  const id = (await one(`insert into outreach_requests (kind, contact_email, prospect_id, mailbox_id, company) values ($1, 'anna@northbound.test', '${PROSPECT}', '${MAILBOX}', 'Northbound Apparel') returning id`, [kind])).id;
  if (status !== "new") await db.exec(`update outreach_requests set status = '${status}'${extra} where id = '${id}'`);
  return id;
};
// what each call should do to a request in each state: a new state, "same" (a repeat: nothing changes, nothing is logged) or "refused"
const SAMPLE_STATES = ["new", "accepted", "awaiting_address", "address_received", "posted", "declined", "dismissed", "needs_attention"];
const ADDR = JSON.stringify({ line1: "Unit 4, Mill Lane", city: "Manchester", postal_code: "M4 5BA", country: "UK" });
const SAMPLE_MATRIX = {
  assign: { call: (id) => ["outreach_request_assign", [id]], new: "new", accepted: "accepted", awaiting_address: "awaiting_address", address_received: "address_received", needs_attention: "needs_attention", posted: "refused", declined: "refused", dismissed: "refused" },
  accept: { call: (id) => ["outreach_request_decide", [id, true]], new: "accepted", accepted: "same", awaiting_address: "same", address_received: "same", posted: "same", needs_attention: "same", declined: "refused", dismissed: "refused" },
  decline: { call: (id) => ["outreach_request_decide", [id, false]], new: "declined", declined: "same", accepted: "refused", awaiting_address: "refused", address_received: "refused", posted: "refused", needs_attention: "refused", dismissed: "refused" },
  address: { call: (id) => ["outreach_request_set_address", [id, ADDR]], new: "address_received", accepted: "address_received", awaiting_address: "address_received", needs_attention: "address_received", address_received: "address_received", posted: "refused", declined: "refused", dismissed: "refused" },
  posted: { call: (id) => ["outreach_request_mark_posted", [id]], address_received: "posted", posted: "same", new: "refused", accepted: "refused", awaiting_address: "refused", needs_attention: "refused", declined: "refused", dismissed: "refused" },
  dismiss: { call: (id) => ["outreach_request_dismiss", [id]], new: "dismissed", accepted: "dismissed", awaiting_address: "dismissed", address_received: "dismissed", needs_attention: "dismissed", dismissed: "same", posted: "refused", declined: "refused" },
};
for (const [name, spec] of Object.entries(SAMPLE_MATRIX)) {
  const outcomes = [];
  for (const state of SAMPLE_STATES) {
    const id = await forced("sample", state);
    const evBefore = (await events(id)).length;
    const [fn, args] = spec.call(id);
    const err = await fails(() => dina(fn, args));
    const after = await one("select status from outreach_requests where id = $1", [id]);
    const evAfter = (await events(id)).length;
    const expected = spec[state];
    const good = expected === "refused" ? !!err && after.status === state && evAfter === evBefore
      : expected === "same" ? !err && after.status === state && evAfter === evBefore
      : !err && after.status === expected;
    if (!good) outcomes.push(`${state}: expected ${expected}, got ${err ? "refused: " + said(err) : after.status}`);
  }
  ok(`sample ${name}: ${SAMPLE_STATES.map((s) => `${s}→${spec[s]}`).join(", ")}`, outcomes.length === 0, outcomes.join(" | "));
}
const QUOTE_STATES = ["new", "preparing", "sent", "dismissed"];
const QUOTE_MATRIX = {
  assign: { call: (id) => ["outreach_request_assign", [id]], new: "preparing", preparing: "preparing", sent: "refused", dismissed: "refused" },
  dismiss: { call: (id) => ["outreach_request_dismiss", [id]], new: "dismissed", preparing: "dismissed", dismissed: "same", sent: "refused" },
  link: { call: (id) => ["outreach_request_link_quotation", [id, Q(1)]], new: "preparing", preparing: "preparing", sent: "refused", dismissed: "refused" },
  "mark as sent": { call: (id) => ["outreach_request_mark_sent", [id]], new: "sent", preparing: "sent", sent: "same", dismissed: "refused" },
  accept: { call: (id) => ["outreach_request_decide", [id, true]], new: "refused", preparing: "refused", sent: "refused", dismissed: "refused" },
  address: { call: (id) => ["outreach_request_set_address", [id, ADDR]], new: "refused", preparing: "refused", sent: "refused", dismissed: "refused" },
  posted: { call: (id) => ["outreach_request_mark_posted", [id]], new: "refused", preparing: "refused", sent: "refused", dismissed: "refused" },
};
for (const [name, spec] of Object.entries(QUOTE_MATRIX)) {
  const outcomes = [];
  for (const state of QUOTE_STATES) {
    const id = await forced("quote", state);
    const evBefore = (await events(id)).length;
    const [fn, args] = spec.call(id);
    const err = await fails(() => dina(fn, args));
    const after = await one("select status from outreach_requests where id = $1", [id]);
    const evAfter = (await events(id)).length;
    const expected = spec[state];
    const good = expected === "refused" ? !!err && after.status === state && evAfter === evBefore
      : expected === "same" ? !err && after.status === state && evAfter === evBefore
      : !err && after.status === expected;
    if (!good) outcomes.push(`${state}: expected ${expected}, got ${err ? "refused: " + said(err) : after.status}`);
  }
  ok(`quote ${name}: ${QUOTE_STATES.map((s) => `${s}→${spec[s]}`).join(", ")}`, outcomes.length === 0, outcomes.join(" | "));
}
ok("a state that does not belong to the kind cannot be stored", !!(await fails(() => db.exec("insert into outreach_requests (kind, contact_email, status) values ('quote', 'a@b.test', 'accepted')"))) && !!(await fails(() => db.exec("insert into outreach_requests (kind, contact_email, status) values ('sample', 'a@b.test', 'preparing')"))));

group("Each step does what it says");
let r = await forced("sample", "new");
let row = await dina("outreach_request_assign", [r]);
ok("assign on a sample only takes it", row.status === "new" && row.assigned_to === ID.dina && row.assigned_name === "Dina Director");
row = await rpc(NABIN, "outreach_request_assign", [r]);
ok("another person pressing it takes it over (and the timeline says so)", row.assigned_to === ID.nabin && (await events(r)).map((x) => x.event).join() === "assigned,assigned");
r = await forced("quote", "new");
row = await rpc(NABIN, "outreach_request_assign", [r]);
ok("assign on a quote: preparing and theirs", row.status === "preparing" && row.assigned_to === ID.nabin);
row = await dina("outreach_request_assign", [r]);
ok("a second person takes over", row.assigned_to === ID.dina && row.status === "preparing");

r = await forced("sample", "new");
row = await dina("outreach_request_decide", [r, true, false, "  Looks like a real brand  "]);
ok("accept: accepted, by whom, when, the note, and the address email is queued for now", row.status === "accepted" && row.decided_by === ID.dina && row.decided_at && row.decision_note === "Looks like a real brand" && row.pending_email === "address_request" && row.email_due_at, JSON.stringify(row));
row = await dina("outreach_request_decide", [r, true]);
ok("accepting again queues nothing more and logs nothing more", (await events(r)).filter((x) => x.event === "accepted").length === 1);
ok("declining what was accepted is refused with a sentence", said(await fails(() => dina("outreach_request_decide", [r, false]))) === "This sample was already accepted");
r = await forced("sample", "new");
row = await dina("outreach_request_decide", [r, false, true, "Not now"]);
ok("decline with 'tell them': declined, and the polite email is queued", row.status === "declined" && row.pending_email === "decline_notice" && row.decision_note === "Not now");
ok("accepting what was declined is refused", said(await fails(() => dina("outreach_request_decide", [r, true]))) === "This sample was already declined");
r = await forced("sample", "new");
row = await dina("outreach_request_decide", [r, false]);
ok("decline without 'tell them' queues no email", row.status === "declined" && row.pending_email === null);
r = await forced("sample", "new");
ok("accept/decline needs an answer, and a note of at most 500 characters", !!(await fails(() => dina("outreach_request_decide", [r, null]))) && said(await fails(() => dina("outreach_request_decide", [r, true, false, "x".repeat(501)]))).includes("too long"));
r = await forced("sample", "new");
await db.exec(`update outreach_requests set delivery = '{"raw":"Unit 4, Mill Lane, Manchester M4 5BA"}', delivery_source = 'rules' where id = '${r}'`);
row = await dina("outreach_request_decide", [r, true]);
ok("accepting a request whose first reply already gave the address skips the email", row.status === "address_received" && row.pending_email === null && row.delivery_received_at);

r = await forced("sample", "needs_attention");
row = await dina("outreach_request_set_address", [r, JSON.stringify({ name: "Anna Kowalski", line1: "Unit 4, Mill Lane", line2: "Ancoats", city: "Manchester", region: "Greater Manchester", postal_code: "M4 5BA", country: "United Kingdom", phone: "+44 161 555 0100" })]);
ok("set_address: address_received, from the team, with every field kept", row.status === "address_received" && row.delivery_source === "team" && row.delivery.region === "Greater Manchester" && row.delivery.phone === "+44 161 555 0100" && row.attention_reason === null && row.delivery_received_at);
const same = await dina("outreach_request_set_address", [r, JSON.stringify(row.delivery)]);
ok("the same address again is a repeat: nothing is logged", (await events(r)).filter((x) => x.event === "address_entered").length === 1 && same.status === "address_received");
row = await dina("outreach_request_set_address", [r, JSON.stringify({ ...row.delivery, line1: "Unit 5, Mill Lane" })]);
ok("a corrected address replaces it", row.delivery.line1 === "Unit 5, Mill Lane" && (await events(r)).filter((x) => x.event === "address_entered").length === 2);
const bad = async (address, why) => {
  r = await forced("sample", "accepted");
  const err = await fails(() => dina("outreach_request_set_address", [r, JSON.stringify(address)]));
  const still = await one("select status, delivery from outreach_requests where id = $1", [r]);
  ok(`set_address refuses ${why}`, !!err && still.status === "accepted" && still.delivery === null, said(err));
  return said(err);
};
ok("…an unknown field, named", (await bad({ line1: "x", shoe_size: "9" }, "an unknown field")) === 'The address has no field called "shoe_size"');
await bad({ line1: 42 }, "a value that is not text");
ok("…a field that is too long, named with its limit", (await bad({ line1: "x".repeat(201) }, "a first line over 200 characters")) === 'The address field "line1" is too long (at most 200 characters)');
await bad({ city: "Manchester" }, "an address without a first line");
await bad([], "something that is not a set of fields");
await bad({ line1: "x", postal_code: "x".repeat(21) }, "a postcode over 20 characters");
await bad({ line1: "   " }, "a blank first line");
r = await forced("sample", "accepted");
row = await dina("outreach_request_set_address", [r, JSON.stringify({ line1: "  Unit 4\u0007, Mill Lane  ", city: null, raw: "" })]);
ok("blank and null fields are left out; control characters and spaces are tidied", Object.keys(row.delivery).join() === "line1" && row.delivery.line1 === "Unit 4, Mill Lane", JSON.stringify(row.delivery));
r = await forced("sample", "new");
row = await dina("outreach_request_set_address", [r, JSON.stringify({ raw: "12 Rue de Rivoli\n75001 Paris\nFrance" })]);
ok("an address pasted as it is (raw, with line breaks) is kept", row.delivery.raw === "12 Rue de Rivoli\n75001 Paris\nFrance" && row.status === "address_received" && row.decided_by === ID.dina);

r = await forced("sample", "address_received");
row = await dina("outreach_request_mark_posted", [r, "  Royal Mail 48, RM123456789GB  "]);
ok("mark_posted: posted, by whom, with the tracking note, and (by default) the on-its-way email queued", row.status === "posted" && row.posted_by === ID.dina && row.tracking_note === "Royal Mail 48, RM123456789GB" && row.pending_email === "dispatch_notice" && row.posted_at, JSON.stringify(row));
const again = await dina("outreach_request_mark_posted", [r, "different", false]);
ok("repeating it changes nothing (the note stays, no second email is queued)", again.tracking_note === "Royal Mail 48, RM123456789GB" && again.pending_email === "dispatch_notice" && (await events(r)).filter((x) => x.event === "posted").length === 1);
r = await forced("sample", "address_received");
row = await dina("outreach_request_mark_posted", [r, null, false]);
ok("without 'email them' no email is queued", row.status === "posted" && row.pending_email === null && row.tracking_note === null);
r = await forced("sample", "address_received");
ok("a tracking note over 500 characters is refused", said(await fails(() => dina("outreach_request_mark_posted", [r, "x".repeat(501)]))).includes("too long"));
r = await forced("sample", "accepted");
ok("posting before there is an address says so", said(await fails(() => dina("outreach_request_mark_posted", [r]))).includes("no delivery address yet"));

r = await forced("sample", "accepted");
row = await dina("outreach_request_dismiss", [r, "  they are a competitor  "]);
ok("dismiss: dismissed, by whom, why, and the queued email is cancelled", row.status === "dismissed" && row.dismissed_by === ID.dina && row.dismiss_reason === "they are a competitor" && row.pending_email === null && row.email_due_at === null, JSON.stringify(row));
const forDismiss = await forced("sample", "new");
ok("a reason over 500 characters is refused", said(await fails(() => dina("outreach_request_dismiss", [forDismiss, "x".repeat(501)]))).includes("too long"));
ok("a request that is not there is refused, as is a viewing caller", said(await fails(() => dina("outreach_request_dismiss", [NOBODY]))) === "That request no longer exists" && !!(await fails(() => rpc(SITA, "outreach_request_dismiss", [r]))));

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
group("Replies to a sample that is waiting for its address");
let s = await awaitingSample();
const ASK = { is_address: false, address: null, needs_human: false, specs: {}, wants: [], intent: "unclear" };
let rid = s.id;
ok("setup: accepted, the first email claimed and recorded, now awaiting the address", s.claimed === true && (await lastReq("sample")).status === "awaiting_address" && (await lastReq("sample")).address_requests_sent === 1);
await inbound({ intent: "unclear", wants: [], analysis: { ...ASK, summary: "Gave a delivery address", is_address: true, address: ADDRESS }, snippet: "Anna Kowalski, Unit 4 Mill Lane, Manchester M4 5BA" });
row = await lastReq("sample");
ok("a reply with an address: address_received, the address kept", row.status === "address_received" && row.delivery.line1 === "Unit 4, Mill Lane" && row.delivery.postal_code === "M4 5BA" && row.delivery_source === "rules" && row.delivery_received_at, JSON.stringify(row.delivery));
n = await notes();
ok("…the team told once, 'Sample address received', with a link and the address as the body", n.length === 2 && n[0].title === "Sample address received: Northbound Apparel" && n[0].event_type === "request.sample.address" && n[0].deep_link === `/requests/${rid}` && /Unit 4, Mill Lane/.test(n[0].body), JSON.stringify(n[0]));
ok("…and no new request was made from that reply", (await reqs()).length === 1);

s = await awaitingSample(); rid = s.id;
const addrMsg = await inbound({ intent: "unclear", wants: [], analysis: { ...ASK, is_address: true, address: null, summary: "An address" }, snippet: "Unit 4 Mill Lane Manchester M4 5BA" });
row = await lastReq("sample");
ok("an address the rules could only keep as written is stored as raw text", row.status === "address_received" && row.delivery.raw === "Unit 4 Mill Lane Manchester M4 5BA", JSON.stringify(row.delivery));
await clearNotes();
await db.query("update outreach_messages set analysis = $2::jsonb, analysis_source = 'ai' where id = $1", [addrMsg.id, JSON.stringify({ ...ASK, is_address: true, summary: "An address", address: ADDRESS })]);
row = await lastReq("sample");
ok("the AI reads the same reply later: its structured address replaces the raw one, with no second alert", row.delivery.line1 === "Unit 4, Mill Lane" && row.delivery_source === "ai" && (await notes()).length === 0 && row.status === "address_received");
await dina("outreach_request_set_address", [rid, JSON.stringify({ ...ADDRESS, line1: "Typed by us" })]);
await db.query("update outreach_messages set analysis = analysis || '{\"summary\":\"again\"}'::jsonb where id = $1", [addrMsg.id]);
ok("an address the team typed in is never replaced by a re-read", (await lastReq("sample")).delivery.line1 === "Typed by us");

for (const [what, intent, snippet] of [["a question", "question", "Which size is the sample?"], ["a no", "not_interested", "Actually we've decided against it, sorry"]]) {
  s = await awaitingSample(); rid = s.id;
  await inbound({ intent, wants: [], analysis: { ...ASK, intent, summary: what, needs_human: intent === "question" }, snippet });
  row = await lastReq("sample"); n = await notes();
  ok(`${what}: needs_attention, with a plain reason, and the team told once`, row.status === "needs_attention" && row.attention_reason.includes(snippet.slice(0, 20)) && n.length === 2 && n[0].title === "Needs a look: Northbound Apparel (sample)" && n[0].event_type === "request.sample.attention" && n[0].deep_link === `/requests/${rid}`, JSON.stringify([row.status, row.attention_reason, n[0]?.title]));
}
ok("and from needs_attention a later reply with the address still gets it", await (async () => {
  await inbound({ intent: "unclear", wants: [], analysis: { ...ASK, is_address: true, address: ADDRESS, summary: "An address" }, snippet: "OK here: Unit 4, Mill Lane, Manchester M4 5BA" });
  return (await lastReq("sample")).status === "address_received";
})());

s = await awaitingSample(); rid = s.id;
const unread = await inbound({ intent: "unclear", wants: [], analysis: { ...ASK, needs_human: true, summary: "Could not tell" }, snippet: "see attached" });
row = await lastReq("sample");
ok("a reply the rules cannot read: waits for the AI pass (nothing yet, nobody told)", row.status === "awaiting_address" && row.reply_pending_at && (await notes()).length === 0);
await db.query("update outreach_messages set analysis = $2::jsonb, analysis_source = 'ai' where id = $1", [unread.id, JSON.stringify({ ...ASK, is_address: true, address: ADDRESS, summary: "An address in the attachment text" })]);
ok("…and the AI finds the address in time", (await lastReq("sample")).status === "address_received" && (await lastReq("sample")).reply_pending_at === null);
s = await awaitingSample(); rid = s.id;
await inbound({ intent: "unclear", wants: [], analysis: { ...ASK, needs_human: true }, snippet: "see attached" });
await db.query("update outreach_requests set reply_pending_at = now() - interval '14 minutes' where id = $1", [rid]);
await svc("outreach_requests_tick", [5]);
ok("fourteen minutes is not enough…", (await lastReq("sample")).status === "awaiting_address" && (await notes()).length === 0);
await db.query("update outreach_requests set reply_pending_at = now() - interval '16 minutes' where id = $1", [rid]);
await svc("outreach_requests_tick", [5]);
row = await lastReq("sample"); n = await notes();
ok("…after fifteen with no AI result the team is told it needs a look, once, and can type the address", row.status === "needs_attention" && /could not be read automatically/.test(row.attention_reason) && n.length === 2);
await svc("outreach_requests_tick", [5]);
ok("a second look at it says nothing more", (await notes()).length === 2);
await dina("outreach_request_set_address", [rid, JSON.stringify(ADDRESS)]);
ok("…and the typed address ends the wait", (await lastReq("sample")).status === "address_received");

group("Plain replies: asked again at most twice, an hour apart; then it needs a look");
s = await awaitingSample(); rid = s.id;
const plain = (extra = {}) => inbound({ intent: "unclear", wants: [], analysis: { ...ASK, summary: "Said thanks", ...extra }, snippet: "Thanks!" });
const pm = await plain();
row = await lastReq("sample");
ok("thanks, no address: a re-ask is queued, an hour after the last email", row.pending_email === "address_reask" && Math.abs(Date.parse(row.email_due_at) - (Date.parse(row.last_address_request_at) + 3600_000)) < 5000, JSON.stringify([row.pending_email, row.email_due_at, row.last_address_request_at]));
await db.query("update outreach_messages set analysis = analysis || '{\"summary\":\"Said thanks again\"}'::jsonb where id = $1", [pm.id]);
ok("the same reply read again queues nothing more", (await lastReq("sample")).pending_email === "address_reask" && (await events(rid)).filter((x) => x.event === "reply_received").length === 1);
ok("nothing is due before the hour", (await svc("outreach_requests_tick", [5])).emails.length === 0);
await db.query("update outreach_requests set email_due_at = now() - interval '1 minute' where id = $1", [rid]);
let t = await svc("outreach_requests_tick", [5]);
ok("an hour later it is due, with what the Worker needs", t.emails.length === 1 && t.emails[0].email === "address_reask" && t.emails[0].to_email === "anna@northbound.test" && t.emails[0].mailbox.email === "sam@kazi.test" && t.emails[0].thread.gmail_thread_id === "thread-1" && t.emails[0].thread.subject === "Hoodies for Northbound" && t.emails[0].thread.rfc_message_ids[0] === "<m1@kazi.test>" && t.emails[0].contact_name === "Anna Kowalski", JSON.stringify(t));
const sendEmail = async (kind, id = rid) => {
  const claimed = await svc("outreach_request_claim_email", [id, kind]);
  const sent = claimed ? await svc("outreach_request_email_sent", [JSON.stringify({ request_id: id, email: kind, from_email: "sam@kazi.test", to_email: "anna@northbound.test", subject: "Re: Hoodies for Northbound", body: "text", gmail_message_id: `sent-${++seq}`, gmail_thread_id: "thread-1" })]) : null;
  return { claimed, sent };
};
const [c1, c2] = await Promise.all([svc("outreach_request_claim_email", [rid, "address_reask"]), svc("outreach_request_claim_email", [rid, "address_reask"])]);
ok("two Workers claiming it at once: exactly one gets it", [c1, c2].filter(Boolean).length === 1, JSON.stringify([c1, c2]));
await svc("outreach_request_email_sent", [JSON.stringify({ request_id: rid, email: "address_reask", from_email: "sam@kazi.test", to_email: "anna@northbound.test", subject: "Re: x", body: "t", gmail_message_id: "re-1", gmail_thread_id: "thread-1" })]);
const dup = await svc("outreach_request_email_sent", [JSON.stringify({ request_id: rid, email: "address_reask", from_email: "sam@kazi.test", to_email: "anna@northbound.test", subject: "Re: x", body: "t", gmail_message_id: "re-2", gmail_thread_id: "thread-1" })]);
row = await lastReq("sample");
ok("recording it: the count goes up, the queue is empty, a second recording is a no-op", row.address_requests_sent === 2 && row.pending_email === null && dup.duplicate === true && (await one("select count(*)::int c from outreach_messages where kind = 'sample' and direction = 'outbound'")).c === 2);
await plain();
row = await lastReq("sample");
ok("a second plain reply: the last allowed re-ask is queued", row.pending_email === "address_reask" && row.address_requests_sent === 2);
await db.query("update outreach_requests set email_due_at = now() where id = $1", [rid]);
await sendEmail("address_reask");
ok("…and sent: three emails in all", (await lastReq("sample")).address_requests_sent === 3);
await clearNotes();
await plain();
row = await lastReq("sample"); n = await notes();
ok("a third plain reply: the limit is used up, so it needs a look (and nothing more is queued)", row.status === "needs_attention" && row.pending_email === null && /asked three times/.test(row.attention_reason) && n.length === 2 && n[0].title === "Needs a look: Northbound Apparel (sample)", JSON.stringify([row.status, row.attention_reason]));
ok("the timeline tells the story", (await events(rid)).map((x) => x.event).join() === "created,accepted,address_email_sent,reply_received,address_reask_sent,reply_received,address_reask_sent,needs_attention", (await events(rid)).map((x) => x.event).join());

group("A reply that arrives before the first email has gone, and one that is older than the decision");
await reset();
await inbound({ intent: "interested", wants: ["sample"], analysis: AN({ wants: ["sample"] }), snippet: "A sample please", occurred_at: new Date(Date.now() - 3600_000).toISOString() });
r = (await lastReq("sample")).id;
await dina("outreach_request_decide", [r, true]);
await inbound({ intent: "unclear", wants: [], analysis: { ...ASK, summary: "Said thanks" }, snippet: "Thanks!" });
row = await lastReq("sample");
ok("plain thanks before our email has gone changes nothing (the email is still to come)", row.status === "accepted" && row.pending_email === "address_request");
await inbound({ intent: "unclear", wants: [], analysis: { ...ASK, is_address: true, address: ADDRESS, summary: "An address" }, snippet: "Unit 4..." });
row = await lastReq("sample");
ok("an address before our email has gone: received, and the email we had queued is cancelled", row.status === "address_received" && row.pending_email === null);
await reset();
await inbound({ intent: "interested", wants: ["sample"], analysis: AN({ wants: ["sample"] }), snippet: "A sample please" });
r = (await lastReq("sample")).id;
await dina("outreach_request_decide", [r, true]);
await db.query("update outreach_requests set decided_at = now() + interval '1 hour' where id = $1", [r]);
await inbound({ intent: "unclear", wants: [], analysis: { ...ASK, is_address: true, address: ADDRESS }, snippet: "Unit 4...", occurred_at: new Date().toISOString() });
ok("a reply older than the decision is not taken as the answer to it", (await lastReq("sample")).status === "accepted");

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
group("The fixed emails: due, claim, record, fail");
s = await awaitingSample(); rid = s.id;
await dina("outreach_request_dismiss", [rid]);
ok("a request dismissed meanwhile has no email due", (await svc("outreach_requests_tick", [5])).emails.length === 0);
await reset();
await inbound({ intent: "interested", wants: ["sample"], analysis: AN({ wants: ["sample"] }), snippet: "A sample please" });
rid = (await lastReq("sample")).id;
await dina("outreach_request_decide", [rid, true]);
t = await svc("outreach_requests_tick", [5]);
ok("an accepted request: the address email is due at once", t.emails.length === 1 && t.emails[0].email === "address_request" && t.emails[0].status === "accepted");
await db.query("update outreach_requests set pending_email = 'dispatch_notice' where id = $1", [rid]);
ok("an email that does not fit the request's state is dropped, not sent", (await svc("outreach_requests_tick", [5])).emails.length === 0 && (await lastReq("sample")).pending_email === null);
ok("…and cannot be claimed", (await svc("outreach_request_claim_email", [rid, "dispatch_notice"])) === false);
await db.query("update outreach_requests set pending_email = 'address_request', email_due_at = now() + interval '10 minutes' where id = $1", [rid]);
ok("an email not yet due cannot be claimed", (await svc("outreach_request_claim_email", [rid, "address_request"])) === false);
await db.query("update outreach_requests set email_due_at = now() where id = $1", [rid]);
ok("the wrong email cannot be claimed", (await svc("outreach_request_claim_email", [rid, "address_reask"])) === false);
ok("the right one can, once", (await svc("outreach_request_claim_email", [rid, "address_request"])) === true && (await svc("outreach_request_claim_email", [rid, "address_request"])) === false);
t = await svc("outreach_requests_tick", [5]);
ok("a claimed email is not offered again", t.emails.length === 0);
await svc("outreach_request_email_failed", [rid, "address_request", "refused", "Gmail returned 503"]);
row = await lastReq("sample");
ok("Gmail refused: the claim is released, tried again in a few minutes, the error kept", row.email_claimed_at === null && row.email_attempts === 1 && row.email_error === "Gmail returned 503" && Date.parse(row.email_due_at) > Date.now() + 4 * 60_000 && row.status === "accepted");
for (const attempt of [2, 3]) {
  await db.query("update outreach_requests set email_due_at = now() where id = $1", [rid]);
  await svc("outreach_request_claim_email", [rid, "address_request"]);
  await svc("outreach_request_email_failed", [rid, "address_request", "refused", "Gmail returned 503"]);
}
row = await lastReq("sample"); n = await notes();
ok("refused three times: it needs a look, with the reason, and the team is told", row.status === "needs_attention" && row.pending_email === null && /could not be sent: Gmail returned 503/.test(row.attention_reason) && n.length >= 2, JSON.stringify([row.status, row.attention_reason]));
await reset();
await inbound({ intent: "interested", wants: ["sample"], analysis: AN({ wants: ["sample"] }), snippet: "A sample please" });
rid = (await lastReq("sample")).id;
await dina("outreach_request_decide", [rid, true]);
await svc("outreach_request_claim_email", [rid, "address_request"]);
await clearNotes();
await svc("outreach_request_email_failed", [rid, "address_request", "unusable", "sam@kazi.test needs reconnecting before it can send. Open Outreach › Mailboxes and connect it again."]);
row = await lastReq("sample"); n = await notes();
ok("a mailbox that cannot send: needs a look at once, in plain words", row.status === "needs_attention" && /needs reconnecting/.test(row.attention_reason) && n.length === 2 && n[0].title === "Needs a look: Northbound Apparel (sample)");
await reset();
await inbound({ intent: "interested", wants: ["sample"], analysis: AN({ wants: ["sample"] }), snippet: "A sample please" });
rid = (await lastReq("sample")).id;
await dina("outreach_request_decide", [rid, true]);
await svc("outreach_request_claim_email", [rid, "address_request"]);
await svc("outreach_request_email_failed", [rid, "address_request", "unknown", "The request timed out"]);
row = await lastReq("sample");
ok("an answer that never came: the claim is kept (it may have gone out), nothing is sent again", row.email_claimed_at && row.status === "accepted" && (await svc("outreach_requests_tick", [5])).emails.length === 0 && (await svc("outreach_request_claim_email", [rid, "address_request"])) === false);
await db.query("update outreach_requests set email_claimed_at = now() - interval '31 minutes' where id = $1", [rid]);
await clearNotes();
await svc("outreach_requests_tick", [5]);
row = await lastReq("sample"); n = await notes();
ok("after thirty minutes a person is asked to look in the Sent folder, once", row.status === "needs_attention" && /may or may not have gone out/.test(row.attention_reason) && row.pending_email === null && n.length === 2, row.attention_reason);

group("The decline and on-its-way emails (end states): recorded, and a failure tells the team without changing the request");
await reset();
await inbound({ intent: "interested", wants: ["sample"], analysis: AN({ wants: ["sample"] }), snippet: "A sample please" });
rid = (await lastReq("sample")).id;
await dina("outreach_request_decide", [rid, false, true]);
t = await svc("outreach_requests_tick", [5]);
ok("a decline that is to be told: the decline email is due", t.emails.length === 1 && t.emails[0].email === "decline_notice" && t.emails[0].status === "declined");
await sendEmail("decline_notice");
row = await lastReq("sample");
ok("sent: the request stays declined, no address is asked for, the queue is empty", row.status === "declined" && row.pending_email === null && row.address_requests_sent === 0 && (await events(rid)).map((x) => x.event).includes("decline_email_sent"));
await reset();
await inbound({ intent: "interested", wants: ["sample"], analysis: AN({ wants: ["sample"] }), snippet: "A sample please" });
rid = (await lastReq("sample")).id;
await dina("outreach_request_set_address", [rid, ADDR]);
await dina("outreach_request_mark_posted", [rid, "RM123"]);
t = await svc("outreach_requests_tick", [5]);
ok("posted with 'email them': the on-its-way email is due, with the tracking note", t.emails.length === 1 && t.emails[0].email === "dispatch_notice" && t.emails[0].tracking_note === "RM123");
await clearNotes();
await svc("outreach_request_claim_email", [rid, "dispatch_notice"]);
await svc("outreach_request_email_failed", [rid, "dispatch_notice", "unusable", "sam@kazi.test needs reconnecting"]);
row = await lastReq("sample"); n = await notes();
ok("it could not be sent: still posted, the team is told, the reason is kept", row.status === "posted" && row.pending_email === null && row.email_error.includes("needs reconnecting") && n.length === 2 && n[0].title === "Needs a look: Northbound Apparel (sample)", JSON.stringify(n[0]));
ok("the team is told when it is posted", await (async () => {
  await reset();
  await inbound({ intent: "interested", wants: ["sample"], analysis: AN({ wants: ["sample"] }), snippet: "A sample please" });
  const id = (await lastReq("sample")).id;
  await dina("outreach_request_set_address", [id, ADDR]);
  await clearNotes();
  await rpc(NABIN, "outreach_request_mark_posted", [id, "RM123 tracked"]);
  const m = await notes();
  return m.length === 2 && m[0].title === "Sample posted to Northbound Apparel by Nabin Admin" && m[0].event_type === "request.sample.posted" && m[0].body === "RM123 tracked" && m[0].deep_link === `/requests/${id}`;
})());

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
group("The mailbox a request is answered from (for previews)");
await reset();
await inbound({ intent: "interested", analysis: AN() });
const mbReq = (await lastReq("quote")).id;
let mb = await rpc(SITA, "outreach_request_mailbox", [mbReq]);
ok("a Billing viewer sees its address, sender name, signature and state, and nothing else", mb.email === "sam@kazi.test" && mb.from_name === "Sam Rai" && mb.signature === "Sam Rai, Kazi Manufacturing" && mb.status === "active" && Object.keys(mb).length === 4, JSON.stringify(mb));
ok("someone without Billing access does not", await (async () => {
  await db.exec("update position_permissions set can_view = false where position_id = 'staff' and section_id = 'billing'");
  const err = await fails(() => rpc(SITA, "outreach_request_mailbox", [mbReq]));
  await db.exec("update position_permissions set can_view = true where position_id = 'staff' and section_id = 'billing'");
  return !!err;
})());
ok("a request with no mailbox answers nothing", (await rpc(DINA, "outreach_request_mailbox", [NOBODY])) === null);

group("Raising a request by hand");
await reset();
const manual = (sub, kind = "quote", note = "They rang", message = null) => asKeep({ sub }, async () => (await one("select outreach_request_create_manual($1, $2, $3, $4, $5) r", [PROSPECT, ENROL, message, kind, note])).r);
ok("Billing edit without Outreach edit cannot (Nepal admin)", !!(await fails(() => manual(NABIN))));
ok("Outreach edit without Billing edit cannot", await (async () => {
  await db.exec("update position_permissions set can_edit = false where position_id = 'director' and section_id = 'billing'");
  const err = await fails(() => manual(DINA));
  await db.exec("update position_permissions set can_edit = true where position_id = 'director' and section_id = 'billing'");
  return !!err;
})());
r = await manual(DINA);
ok("both rights: a manual quote request is made", r.kind === "quote" && r.source === "manual" && r.created === true && r.status === "new" && /Requested by Dina Director: They rang/.test(r.reason) && r.notes === "They rang", JSON.stringify(r));
ok("…and the team is told, with the link", (await notes()).length === 2 && (await notes())[0].title === "Quote request: Northbound Apparel" && (await notes())[0].deep_link === `/requests/${r.id}`);
r = await manual(DINA, "quote", "second note");
ok("asking again returns the open one and adds the note, without telling the team again", r.created === false && /They rang\nsecond note/.test(r.notes) && (await reqs()).length === 1 && (await notes()).length === 2);
r = await manual(DINA, "sample", null);
ok("a sample request alongside it", r.kind === "sample" && (await reqs()).length === 2 && (await titles()).includes("Sample request: Northbound Apparel"));
ok("a kind that is not quote or sample is refused", !!(await fails(() => manual(DINA, "visit"))));
ok("a prospect that is not there is refused", !!(await fails(() => asKeep({ sub: DINA }, () => db.query("select outreach_request_create_manual($1, null, null, 'quote', null)", [NOBODY])))));
await reset();
const rm = await inbound({ intent: "unclear", wants: [], analysis: AN({ intent: "unclear", wants: [], summary: "Mentions 500 pieces", specs: { items: [{ name: "pieces", quantity: 500 }] } }), snippet: "We might need 500 pieces" });
r = await manual(DINA, "quote", "Looks real", rm.id);
ok("from a reply: the request carries what was understood of it", r.summary === "Mentions 500 pieces" && r.specs.items[0].quantity === 500 && r.message_id === rm.id && r.reply_excerpt === "We might need 500 pieces");

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
group("Quotes: what the Worker asks the database, the guard and the record");
await reset();
await inbound({ intent: "interested", analysis: AN() });
const qid = (await lastReq("quote")).id;
const ctx = async (id = qid, kind = "quote") => svc("outreach_request_send_context", [id, kind]);
let c = await ctx();
ok("a quote request with no quotation says to link one", c.ok === false && c.status === 409 && /Link or prepare a quotation/.test(c.message), JSON.stringify(c));
await dina("outreach_request_link_quotation", [qid, Q(1)]);
c = await ctx();
ok("with a quotation it gives the Worker everything it needs", c.ok === true && c.mailbox.email === "sam@kazi.test" && c.mailbox.from_name === "Sam Rai" && c.quotation.number === "QT-041" && c.request.contact_email === "anna@northbound.test" && c.request.gmail_thread_id === "thread-1" && c.rfc_message_ids[0] === "<m1@kazi.test>" && c.reply_gmail_message_id, JSON.stringify(c));
const forSample = await forced("sample", "new");
ok("a sample request is not sent as a quote", (await ctx(forSample, "sample")).message === "Only a quote request is sent as a quote by email.");
ok("an unknown request is a 404", (await ctx(NOBODY)).status === 404);
await reset();
await inbound({ intent: "interested", analysis: AN() });
const qid2 = (await lastReq("quote")).id;
await dina("outreach_request_link_quotation", [qid2, Q(1)]);
await db.exec(`update quotations set status = 'Cancelled' where id = '${Q(1)}'`);
ok("a cancelled quotation is refused", /is cancelled/.test((await ctx(qid2)).message), JSON.stringify(await ctx(qid2)));
await db.exec(`update quotations set status = 'Draft' where id = '${Q(1)}'`);
await db.exec(`update outreach_mailboxes set status = 'error' where id = '${MAILBOX}'`);
ok("a mailbox that needs reconnecting is refused", /needs reconnecting/.test((await ctx(qid2)).message));
await db.exec(`update outreach_mailboxes set status = 'paused' where id = '${MAILBOX}'`);
ok("a paused mailbox can still answer a conversation", (await ctx(qid2)).ok === true);
await db.exec(`update outreach_mailboxes set status = 'active' where id = '${MAILBOX}'`);
await db.exec("insert into outreach_suppressions (value, reason) values ('northbound.test', 'manual')");
ok("a suppressed domain is refused", /do-not-contact/.test((await ctx(qid2)).message));
await db.exec("delete from outreach_suppressions");
const begin = async (id = qid2, kind = "quote", person = ID.nabin) => svc("outreach_request_begin_send", [id, kind, person]);
const [a, b] = await Promise.all([begin(), begin()]);
ok("two presses at once: exactly one takes it, and the other is told in a sentence", [a.ok, b.ok].filter(Boolean).length === 1 && /already being sent/.test((a.ok ? b : a).message), JSON.stringify([a, b]));
row = await one("select status, sending_at is not null s from outreach_requests where id = $1", [qid2]);
ok("the request is marked as being sent (its status is still a quote status)", row.s && ["new", "preparing"].includes(row.status), JSON.stringify(row));
ok("while it is being sent: no dismiss, no re-link, no mark-as-sent, and the context refuses it", !!(await fails(() => dina("outreach_request_dismiss", [qid2]))) && !!(await fails(() => dina("outreach_request_link_quotation", [qid2, Q(3)]))) && !!(await fails(() => dina("outreach_request_mark_sent", [qid2]))) && /being sent right now/.test((await ctx(qid2)).message));
await svc("outreach_request_release_send", [qid2, "Gmail returned 503"]);
row = await one("select status, sending_at, send_error from outreach_requests where id = $1", [qid2]);
ok("Gmail refused: it returns to preparing with the reason", row.status === "preparing" && row.sending_at === null && row.send_error === "Gmail returned 503", JSON.stringify(row));
await svc("outreach_request_release_send", [qid2, "again"]);
ok("releasing a request that is not being sent changes nothing", (await one("select send_error from outreach_requests where id = $1", [qid2])).send_error === "Gmail returned 503");
const forSample2 = await forced("sample", "new");
ok("a sample cannot be taken as a quote send", (await begin(forSample2, "quote")).ok === false);
await reset();
await inbound({ intent: "interested", analysis: AN() });
const qid4 = (await lastReq("quote")).id;
await dina("outreach_request_link_quotation", [qid4, Q(1)]);
await begin(qid4);
ok("a send in progress cannot be unlocked by hand", said(await fails(() => dina("outreach_request_unlock_send", [qid4]))).includes("being sent right now"));
await db.exec("update outreach_requests set sending_at = now() - interval '5 minutes' where id = " + `'${qid4}'`);
row = await dina("outreach_request_unlock_send", [qid4]);
ok("a send that never finished can be unlocked after two minutes, with a warning about the Sent folder", row.sending_at === null && /Sent folder/.test(row.send_error) && /never finished/.test(row.send_error), row.send_error);
await begin(qid4);
await clearNotes();
const fin = (extra = {}) => ({ request_id: qid4, person_id: ID.nabin, from_email: "sam@kazi.test", to_email: "anna@northbound.test", subject: "Re: Hoodies for Northbound", body: "Hello Anna,\n\nPlease find our quotation QT-041 attached.", gmail_message_id: "sent-q1", gmail_thread_id: "thread-1", ...extra });
const finish = async (p = fin()) => svc("outreach_request_finish_send", [JSON.stringify(p)]);
let f = await finish();
ok("recording a sent quote answers ok", f.ok === true && f.duplicate === false && f.message_id, JSON.stringify(f));
row = await one("select status, sent_by_name, sent_at is not null s, sent_message_id, sending_at, quotation_number from outreach_requests where id = $1", [qid4]);
ok("the request is sent, by whom, and nothing is left locked", row.status === "sent" && row.sent_by_name === "Nabin Admin" && row.s && row.sent_message_id === f.message_id && row.sending_at === null && row.quotation_number === "QT-041", JSON.stringify(row));
const sentMsg = await one("select direction, kind, subject, body, to_email, gmail_message_id, enrollment_id, prospect_id, mailbox_id from outreach_messages where id = $1", [f.message_id]);
ok("an outbound message of kind quote is recorded, with the text and no file", sentMsg.direction === "outbound" && sentMsg.kind === "quote" && sentMsg.to_email === "anna@northbound.test" && sentMsg.gmail_message_id === "sent-q1" && sentMsg.enrollment_id === ENROL && sentMsg.prospect_id === PROSPECT && sentMsg.mailbox_id === MAILBOX && /QT-041/.test(sentMsg.body), JSON.stringify(sentMsg));
ok("the quotation is marked Sent", (await one(`select status, updated_by from quotations where id = '${Q(1)}'`)).status === "Sent");
ok("the reply that started it is marked handled, and the prospect is now interested", (await one("select handled_by from outreach_messages where kind = 'reply'")).handled_by === ID.nabin && (await one("select status from outreach_prospects where id = $1", [PROSPECT])).status === "interested");
n = await notes();
ok("the team is told who sent what to whom, with the link", n.length === 2 && n[0].title === "Quote sent to Northbound Apparel by Nabin Admin" && n[0].event_type === "request.quote.sent" && /QT-041/.test(n[0].body) && n[0].deep_link === `/requests/${qid4}`, JSON.stringify(n[0]));
f = await finish();
ok("recording it again is a no-op", f.ok === true && f.duplicate === true && (await one("select count(*)::int c from outreach_messages where kind = 'quote'")).c === 1 && (await notes()).length === 2);
ok("a sent request cannot be sent again", /already sent/.test((await ctx(qid4)).message) && (await begin(qid4)).ok === false);
await db.exec(`update quotations set status = 'Draft' where id = '${Q(1)}'`);
await reset();
await inbound({ intent: "interested", analysis: AN() });
const qid3 = (await lastReq("quote")).id;
await dina("outreach_request_link_quotation", [qid3, Q(3)]);
await begin(qid3);
await finish(fin({ request_id: qid3, gmail_message_id: "sent-q3" }));
ok("an Accepted quotation keeps its status when the quote goes out", (await one(`select status from quotations where id = '${Q(3)}'`)).status === "Accepted");
await db.exec(`delete from quotations where id = '${Q(3)}'`);
ok("a request keeps its quotation number when the quotation is deleted", (await one("select quotation_number, quotation_id from outreach_requests where id = $1", [qid3])).quotation_number === "QT-043");
ok("a finished request that is not being sent cannot be recorded against", await (async () => { const id = await forced("quote", "new"); return !!(await fails(() => finish(fin({ request_id: id })))); })());

group("Table rules");
ok("a sample-only column on a quote is refused", !!(await fails(() => db.exec(`insert into outreach_requests (kind, contact_email, address_requests_sent) values ('quote', 'a@b.test', 1)`))));
ok("a quote-only column on a sample is refused", !!(await fails(() => db.exec(`insert into outreach_requests (kind, contact_email, quotation_number) values ('sample', 'a@b.test', 'QT-1')`))));
ok("a sent request needs its time", !!(await fails(() => db.exec(`insert into outreach_requests (kind, contact_email, status) values ('quote', 'a@b.test', 'sent')`))));
ok("a made-up status is refused", !!(await fails(() => db.exec(`insert into outreach_requests (kind, contact_email, status) values ('quote', 'a@b.test', 'done')`))));
ok("an upper-case address is refused", !!(await fails(() => db.exec(`insert into outreach_requests (kind, contact_email) values ('quote', 'A@B.test')`))));
ok("one open request per person, enrolment and kind (the database insists)", await (async () => {
  await reset();
  await db.exec(`insert into outreach_requests (kind, contact_email, prospect_id, enrollment_id) values ('quote', 'a@b.test', '${PROSPECT}', '${ENROL}')`);
  return !!(await fails(() => db.exec(`insert into outreach_requests (kind, contact_email, prospect_id, enrollment_id) values ('quote', 'a@b.test', '${PROSPECT}', '${ENROL}')`)));
})());
await reset();
await inbound({ intent: "interested", analysis: AN() });
await db.exec(`delete from outreach_prospects where id = '${PROSPECT}'`);
got = await reqs();
ok("a request survives the prospect being deleted, with the contact it copied", got.length === 1 && got[0].contact_email === "anna@northbound.test" && got[0].company === "Northbound Apparel" && got[0].prospect_id === null);

group("Undo");
await db.exec(UNDO);
await db.exec(UNDO);
ok("undoes, and undoes a second time", true);
ok("the tables, the functions and the columns are gone", (await rows("select 1 from information_schema.tables where table_name in ('outreach_requests', 'outreach_request_events')")).length === 0
  && (await rows("select 1 from pg_proc where proname like 'outreach_request%' or proname in ('outreach_message_set_body', 'outreach_billing_editors', 'outreach_specs_richness', 'outreach_address_clean', 'outreach_messages_request_trg')")).length === 0
  && (await rows("select 1 from information_schema.columns where table_name = 'outreach_messages' and column_name in ('intent','wants','analysis','analysed_at','analysis_source')")).length === 0);
const def2 = await kinds();
ok("the kind check is back to what 0084 had", ["sequence", "test", "reply", "auto_reply", "bounce"].every((k) => def2.includes(`'${k}'`)) && !def2.includes("'quote'") && !def2.includes("'sample'"), def2);
ok("outreach_record_inbound is 0084's again", await (async () => {
  const body = (await one("select pg_get_functiondef('public.outreach_record_inbound(jsonb)'::regprocedure) d")).d;
  return !/intent/.test(body) && /outreach_suppressions/.test(body);
})());
const after = await snapshot(db);
ok("the snapshot of tables, functions, policies, triggers and indexes is the original", after === before, (() => {
  const A = JSON.parse(before), B = JSON.parse(after);
  return Object.keys(A).filter((k) => JSON.stringify(A[k]) !== JSON.stringify(B[k])).map((k) => `${k}: +${B[k].filter((x) => !A[k].includes(x)).join("; ")} -${A[k].filter((x) => !B[k].includes(x)).join("; ")}`).join(" | ");
})());
await db.exec(MIGRATION);
ok("and the migration applies again after an undo", true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
