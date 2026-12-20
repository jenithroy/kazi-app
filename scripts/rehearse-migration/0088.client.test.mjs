// The browser's side of Billing › Requests (src/lib/outreach/requests.js, the file the pop-up and the Mail screen call), run for real against the
// real SQL of 0084 + 0087 + 0088 + 0090 on the scratch Postgres, as the people who will use it: row level security, who may call what, the names of every
// argument, what comes back, and the database's own sentences reaching the screen unchanged. In memory; never the live database.
//
// How: the client module is bundled with esbuild, its `supabase` import replaced by a few lines that run the same calls as SQL under the signed-in
// person's role (rpc → `select public.f(p_arg => $1, …)` with named arguments, exactly how PostgREST calls a function; from().select() → a select
// that row level security answers), and its `callWorker` import replaced by a recorder.
// Run: node scripts/rehearse-migration/0088.client.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { as } from "./env.mjs";
import { IDS, SUBS, addProspect, buildOutreachEnv } from "./outreach-env.mjs";

const require = createRequire(import.meta.url);
const { build } = require("esbuild");
const REPO = fileURLToPath(new URL("../../", import.meta.url)).replace(/\\/g, "/");

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail ? `-> ${String(detail).slice(0, 500)}` : ""); }
};
const group = (t) => console.log("\n" + t);
const refused = async (promise) => { try { await promise; return null; } catch (error) { return error; } };

// ── the client, bundled with a database that is the real one ────────────────────────────────────────────────────────────────
const stubs = {
  name: "stubs",
  setup(b) {
    b.onResolve({ filter: /(^|\/)supabase$/ }, (a) => (a.path.startsWith(".") ? { path: "supabase-stub", namespace: "stub" } : undefined));
    b.onResolve({ filter: /(^|\/)workerApi$/ }, (a) => (a.path.startsWith(".") ? { path: "worker-stub", namespace: "stub" } : undefined));
    b.onLoad({ filter: /^supabase-stub$/, namespace: "stub" }, () => ({ contents: "export const supabase = { rpc: (...a) => globalThis.__sb.rpc(...a), from: (...a) => globalThis.__sb.from(...a) };", loader: "js" }));
    b.onLoad({ filter: /^worker-stub$/, namespace: "stub" }, () => ({ contents: "export const callWorker = (...a) => globalThis.__callWorker(...a);", loader: "js" }));
  },
};
const out = await build({ entryPoints: [REPO + "src/lib/outreach/requests.js"], bundle: true, format: "esm", platform: "node", write: false, plugins: [stubs], logLevel: "silent" });
const file = path.join(os.tmpdir(), `kazi-requests-client-${process.pid}.mjs`);
fs.writeFileSync(file, out.outputFiles[0].text);
const client = await import(pathToFileURL(file).href);
fs.unlinkSync(file);

const db = await buildOutreachEnv();

// ── what the client sends, read from its own source ───────────────────────────────────────────────────────────────────────
const source = fs.readFileSync(REPO + "src/lib/outreach/requests.js", "utf8");
const sent = [...source.matchAll(/call\("(outreach_request_[a-z_]+)",\s*\{([^}]*)\}/g)].map((m) => ({ name: m[1], keys: [...m[2].matchAll(/\b(p_[a-z_]+)\b/g)].map((k) => k[1]) }));
group("every function the client calls exists, with the arguments it sends");
ok("the client calls the dozen functions it should", sent.length === 11, sent.map((s) => s.name).join(", "));
for (const call of sent) {
  const row = (await db.query(
    `select pg_get_function_arguments(p.oid) as args, has_function_privilege('authenticated', p.oid, 'execute') as can, has_function_privilege('anon', p.oid, 'execute') as anon
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [call.name])).rows;
  const params = (row[0]?.args ?? "").split(/,\s*(?=p_)/).filter(Boolean).map((a) => ({ name: a.trim().split(/\s+/)[0], optional: /\bDEFAULT\b/i.test(a) }));
  ok(`${call.name}: one function, signed-in people may call it, anon may not`, row.length === 1 && row[0].can === true && row[0].anon === false, JSON.stringify(row));
  ok(`${call.name}: every argument the client sends is one the function has`, call.keys.every((k) => params.some((p) => p.name === k)), `${call.keys} vs ${params.map((p) => p.name)}`);
  ok(`${call.name}: every argument the function must have is sent`, params.filter((p) => !p.optional).every((p) => call.keys.includes(p.name)), `${call.keys} vs ${params.map((p) => `${p.name}${p.optional ? "?" : ""}`)}`);
}
const columns = async (table) => new Set((await db.query("select column_name from information_schema.columns where table_schema = 'public' and table_name = $1", [table])).rows.map((r) => r.column_name));
const eventColumns = await columns("outreach_request_events");
const picked = /from\("outreach_request_events"\)\.select\("([^"]+)"\)/.exec(source)?.[1].split(/,\s*/) ?? [];
ok("the timeline asks only for columns that exist", picked.length === 5 && picked.every((c) => eventColumns.has(c)), picked.join(","));
const requestColumns = await columns("outreach_requests");
ok("the filters on the list use columns that exist", ["status", "id", "created_at"].every((c) => requestColumns.has(c)));
ok("the pop-up's contract columns are all there", ["kind", "status", "company", "contact_name", "contact_email", "contact_phone", "website", "summary", "specs", "reply_excerpt", "reason", "delivery", "delivery_received_at", "tracking_note", "posted_at", "assigned_to", "decided_by", "decided_at", "decision_note", "address_requests_sent", "quotation_number", "created_at", "updated_at",
  "assigned_name", "decided_by_name", "posted_by_name", "sent_by_name", "sent_at", "sending_at", "send_error", "dismissed_at", "dismissed_by_name", "dismiss_reason", "attention_reason", "email_error", "last_address_request_at", "delivery_source", "analysis_source", "thread_subject", "reply_received_at", "contact_city", "contact_country", "prospect_id", "quotation_id"].every((c) => requestColumns.has(c)),
  [...["delivery_source", "analysis_source", "thread_subject"]].filter((c) => !requestColumns.has(c)).join(","));
const priv = async (table, what) => (await db.query("select has_table_privilege('authenticated', $1, $2) as v", [`public.${table}`, what])).rows[0].v;
ok("signed-in people can read both tables and write neither (every change goes through a function)",
  (await priv("outreach_requests", "select")) && (await priv("outreach_request_events", "select"))
  && !(await priv("outreach_requests", "insert")) && !(await priv("outreach_requests", "update")) && !(await priv("outreach_requests", "delete"))
  && !(await priv("outreach_request_events", "insert")) && !(await priv("outreach_request_events", "update")) && !(await priv("outreach_request_events", "delete")));

// ── the Worker action the client calls ────────────────────────────────────────────────────────────────────────────────────────
group("the Worker action's arguments match what the Worker reads");
const worker = fs.readFileSync(REPO + "worker/lib/outreach/requests.js", "utf8");
ok("quote_send reads request_id, quotation_id, subject, body and pdf_base64, and is the action the client names", ["request_id", "quotation_id", "subject", "body", "pdf_base64"].every((k) => worker.includes(`body.${k}`)) && /action: "quote_send"/.test(source) && /quote_send: quoteSend/.test(worker));
const calls = (globalThis.__calls = []);
globalThis.__callWorker = async (...args) => { calls.push(args); return { ok: true }; };
globalThis.__sb = { rpc: async () => ({ data: null, error: null }) };
await client.sendQuoteEmail({ requestId: "r1", quotationId: "q1", subject: "S", body: "B", pdfBase64: "JVBERi0=" });
ok("sendQuoteEmail posts exactly those five fields, the quotation the PDF was made from among them", calls[0][0] === "/api/outreach" && JSON.stringify(Object.keys(calls[0][1]).sort()) === JSON.stringify(["action", "body", "pdf_base64", "quotation_id", "request_id", "subject"]) && calls[0][1].action === "quote_send" && calls[0][1].quotation_id === "q1" && calls[0][1].request_id === "r1" && calls[0][2].page === "Outreach");

// ── the client, run for real as the people who use it ────────────────────────────────────────────────────────────────────
const IDENT = /^[a-z_][a-z0-9_]*$/;
// PostgREST answers each call in a transaction of its own, so a refusal never spoils the next call. Here a whole person's turn is one transaction
// (it is rolled back at the end), so each call gets a savepoint, and a refusal goes back to it.
let savepoints = 0;
async function guarded(work) {
  const name = `call${++savepoints}`;
  await db.exec(`savepoint ${name}`);
  try {
    const result = await work();
    await db.exec(`release savepoint ${name}`);
    return result;
  } catch (error) {
    await db.exec(`rollback to savepoint ${name}`);
    await db.exec(`release savepoint ${name}`);
    throw error;
  }
}
/** supabase-js, as far as the screen uses it, answered by Postgres under the current role. */
const makeSupabase = () => ({
  async rpc(name, args = {}) {
    if (!IDENT.test(name)) throw new Error("bad name");
    const keys = Object.keys(args);
    const values = keys.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k]));
    try {
      const res = await guarded(() => db.query(`select to_jsonb(public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})) as r`, values));
      return { data: res.rows[0].r, error: null };
    } catch (error) {
      return { data: null, error: { code: error.code, message: error.message } };
    }
  },
  from(table) {
    if (!IDENT.test(table)) throw new Error("bad table");
    const q = { cols: "*", where: [], values: [], order: "", limit: "", head: false, count: false, single: false };
    const api = {
      select(cols, opts = {}) { q.cols = cols; q.head = Boolean(opts.head); q.count = Boolean(opts.count); return api; },
      eq(c, v) { q.values.push(v); q.where.push(`${c} = $${q.values.length}`); return api; },
      in(c, vs) { q.values.push(vs); q.where.push(`${c} = any($${q.values.length})`); return api; },
      order(c, o = {}) { q.order = ` order by ${c} ${o.ascending === false ? "desc" : "asc"}`; return api; },
      limit(n) { q.limit = ` limit ${Number(n)}`; return api; },
      maybeSingle() { q.single = true; return api; },
      then(resolve, reject) {
        const where = q.where.length ? ` where ${q.where.join(" and ")}` : "";
        const run = async () => {
          try {
            const count = q.count || q.head ? Number((await guarded(() => db.query(`select count(*) as n from public.${table}${where}`, q.values))).rows[0].n) : null;
            if (q.head) return { data: null, error: null, count };
            const rows = (await guarded(() => db.query(`select ${q.cols} from public.${table}${where}${q.order}${q.limit}`, q.values))).rows;
            return { data: q.single ? rows[0] ?? null : rows, error: null, count };
          } catch (error) {
            return { data: null, error: { code: error.code, message: error.message }, count: null };
          }
        };
        return run().then(resolve, reject);
      },
    };
    return api;
  },
});
globalThis.__sb = makeSupabase();
const asPerson = (name, fn) => as(db, { sub: SUBS[name] }, fn);

const prospect = await addProspect(db, 1);
const prospect2 = await addProspect(db, 2);

group("the director (Billing edit and Outreach edit) works a quote request through the real functions");
await asPerson("dina", async () => {
  const made = await client.requestQuote({ prospectId: prospect.id, enrollmentId: prospect.enrollment, messageId: null, note: "They asked on the phone" });
  ok("requestQuote raises it and says it was new", made.created === true && made.kind === "quote" && made.status === "new" && made.contact_email === prospect.email, JSON.stringify(made).slice(0, 300));
  const again = await client.requestQuote({ prospectId: prospect.id, enrollmentId: prospect.enrollment, messageId: null });
  ok("asking again does not make a second one", again.created === false && again.id === made.id);
  const listed = await client.listRequests();
  ok("listRequests returns it with its count, newest first", listed.rows.some((r) => r.id === made.id) && listed.total >= 1 && listed.rows.every((r, i, all) => i === 0 || all[i - 1].created_at >= r.created_at));
  ok("countRequestsToDo counts what the team has to do", (await client.countRequestsToDo()) === listed.rows.filter((r) => client.TODO_STATUSES.includes(r.status)).length);
  const taken = await client.assignRequest(made.id);
  ok("assignRequest takes it: preparing, with a name", taken.status === "preparing" && taken.assigned_name && taken.assigned_to);
  const linked = await client.linkRequestQuotation(made.id, IDS.quotation);
  ok("linkRequestQuotation links the quotation and keeps its number", linked.quotation_id === IDS.quotation && linked.quotation_number === "QT-041");
  const noted = await client.setRequestNotes(made.id, "Waiting on the logo file");
  ok("setRequestNotes keeps the team's note", noted.notes === "Waiting on the logo file");
  const mailbox = await client.getRequestMailbox(made.id);
  ok("getRequestMailbox gives what the email preview needs", mailbox.email === "sam@kazi.test" && mailbox.from_name === "Sam Rai" && mailbox.signature.includes("Kazi Manufacturing") && mailbox.status === "active");
  const events = await client.getRequestEvents(made.id);
  ok("getRequestEvents is the timeline, oldest first, in the columns the pop-up reads", events.length >= 3 && events.every((e) => ["id", "event", "actor_name", "detail", "created_at"].every((c) => c in e))
    && events.map((e) => e.event).slice(0, 1)[0] === "created" && events.some((e) => e.event === "quotation_linked" && e.detail === "QT-041") && events.every((e, i, all) => i === 0 || all[i - 1].created_at <= e.created_at), events.map((e) => e.event).join(","));
  const one = await client.getRequest(made.id);
  ok("getRequest reads one", one.id === made.id && one.quotation_number === "QT-041");
  ok("getRequest of nothing is null, not an error", (await client.getRequest("99999999-9999-4999-8999-999999999999")) === null);
  const unlocked = await client.unlockQuoteSend(made.id);
  ok("unlockQuoteSend on a request that is not locked is a no-op that still answers", unlocked.id === made.id && unlocked.sending_at === null);
  const refusal = await refused(client.markSamplePosted(made.id));
  ok("a step that does not fit says why, in the database's own words, with its code", refusal && /Only a sample request is posted/.test(refusal.message) && refusal.code === "22023", refusal?.message);
  const sentNow = await client.markQuoteSent(made.id);
  ok("markQuoteSent closes it", sentNow.status === "sent" && sentNow.sent_at && sentNow.sent_by_name);
  const late = await refused(client.dismissRequest(made.id, "too late"));
  ok("a finished request cannot be dismissed: the sentence reaches the screen unchanged", late && /already sent and can't be dismissed/.test(late.message), late?.message);
  const lateLink = await refused(client.linkRequestQuotation(made.id, null));
  ok("nor can its quotation be changed", lateLink && /sent, so its quotation can no longer be changed/.test(lateLink.message), lateLink?.message);
  const nope = await refused(client.assignRequest("99999999-9999-4999-8999-999999999999"));
  ok("a request that is gone says so", nope && /no longer exists/.test(nope.message) && nope.code === "P0002", nope?.message);
});

group("the director works a sample request through the real functions");
await asPerson("dina", async () => {
  const made = await client.requestSamples({ prospectId: prospect2.id, enrollmentId: prospect2.enrollment, messageId: null, note: "Asked by phone" });
  ok("requestSamples raises a sample request", made.created === true && made.kind === "sample" && made.status === "new");
  const early = await refused(client.markSamplePosted(made.id, { tracking: "x" }));
  ok("it cannot be posted before there is an address", early && /no delivery address yet/.test(early.message), early?.message);
  const accepted = await client.decideSample(made.id, true);
  ok("decideSample(accept) queues the fixed email asking where to post it", accepted.status === "accepted" && accepted.pending_email === "address_request" && accepted.decided_by_name, JSON.stringify([accepted.status, accepted.pending_email]));
  const repeat = await client.decideSample(made.id, true);
  ok("pressing it twice is safe", repeat.status === "accepted" && repeat.id === accepted.id);
  const wrongWay = await refused(client.decideSample(made.id, false));
  ok("the opposite answer is refused, in words", wrongWay && /already accepted/.test(wrongWay.message), wrongWay?.message);
  const tooShort = await refused(client.setRequestAddress(made.id, { city: "Leeds" }));
  ok("an address with no first line is refused, in words", tooShort && /at least its first line/.test(tooShort.message), tooShort?.message);
  const odd = await refused(client.setRequestAddress(made.id, { line1: "1 Road", planet: "Mars" }));
  ok("a field that does not exist is refused", odd && /no field called "planet"/.test(odd.message), odd?.message);
  const addressed = await client.setRequestAddress(made.id, { name: "Marta Schneider", line1: "Bahnhofstrasse 12", city: "Zürich", postal_code: "8001", country: "Switzerland", phone: "+41 44 555 01 23", raw: "Marta Schneider\nBahnhofstrasse 12\n8001 Zürich\nSwitzerland" });
  ok("setRequestAddress stores it and moves to Address received", addressed.status === "address_received" && addressed.delivery.country === "Switzerland" && addressed.delivery_source === "team" && addressed.pending_email === null);
  const lines = client.addressLines(addressed.delivery, addressed.delivery_source);
  ok("addressLines reads what the database stored", lines[0] === "Marta Schneider" && lines.includes("Zürich 8001") && lines.at(-1) === "Phone +41 44 555 01 23", lines.join(" | "));
  const posted = await client.markSamplePosted(made.id, { tracking: "DHL 1234", tellThem: true });
  ok("markSamplePosted records the tracking note and queues the on-its-way email", posted.status === "posted" && posted.tracking_note === "DHL 1234" && posted.pending_email === "dispatch_notice" && posted.posted_by_name);
  const events = await client.getRequestEvents(made.id);
  ok("the timeline reads as the story", ["created", "accepted", "address_entered", "posted"].every((e) => events.some((x) => x.event === e)), events.map((e) => e.event).join(","));
  const late = await refused(client.dismissRequest(made.id));
  ok("a posted sample cannot be dismissed", late && /already posted and can't be dismissed/.test(late.message), late?.message);
});

group("a dismissed request, and one declined without telling them");
await asPerson("dina", async () => {
  const p3 = await addProspect(db, 3);
  const made = await client.requestSamples({ prospectId: p3.id, enrollmentId: p3.enrollment, messageId: null });
  const declined = await client.decideSample(made.id, false, { tellThem: false, note: "Too small an order" });
  ok("decline without telling them queues nothing and keeps the team's note", declined.status === "declined" && declined.pending_email === null && declined.decision_note === "Too small an order");
  const p4 = await addProspect(db, 4);
  const q = await client.requestQuote({ prospectId: p4.id, enrollmentId: p4.enrollment, messageId: null });
  const dismissed = await client.dismissRequest(q.id, "Duplicate");
  ok("dismissRequest keeps the reason and who", dismissed.status === "dismissed" && dismissed.dismiss_reason === "Duplicate" && dismissed.dismissed_by_name);
  const again = await client.dismissRequest(q.id, "Duplicate");
  ok("dismissing again is safe", again.status === "dismissed");
});

// requests made directly (as the owner of the scratch database, outside any person's turn) are there for whoever's turn comes next
const raw = async (n, kind, email) => {
  const p = await addProspect(db, n);
  const id = (await db.query("insert into outreach_requests (kind, status, contact_email, mailbox_id, prospect_id) values ($1, 'new', $2, $3, $4) returning id", [kind, email, IDS.mailbox, p.id])).rows[0].id;
  return { p, id };
};
const drop = (id) => db.query("delete from outreach_requests where id = $1", [id]);

group("the person from Nepal (Billing edit, no Outreach tab) can work a request, but cannot raise one by hand or have an email sent to a prospect (0090)");
{
  const { p, id } = await raw(6, "sample", "nepal@x.test");
  await asPerson("nabin", async () => {
    const noRaise = await refused(client.requestQuote({ prospectId: p.id, enrollmentId: p.enrollment, messageId: null }));
    ok("requestQuote needs Outreach edit as well: refused with the database's sentence and code 42501", noRaise && noRaise.code === "42501" && /Billing edit and Outreach edit/.test(noRaise.message), noRaise?.message);
    ok("the list is theirs to read (Billing view)", (await client.listRequests()).rows.some((r) => r.id === id));
    const noEmail = await refused(client.decideSample(id, true));
    const stillNew = (await db.query("select status, pending_email from outreach_requests where id = $1", [id])).rows[0];
    ok("accepting a sample whose address is not known (it queues the email asking for it) needs Outreach edit as well: code 42501, nothing queued", noEmail && noEmail.code === "42501" && stillNew.status === "new" && stillNew.pending_email === null, noEmail?.message);
    const noTell = await refused(client.decideSample(id, false, { tellThem: true }));
    ok("so does declining with 'tell them'", noTell && noTell.code === "42501" && (await db.query("select status from outreach_requests where id = $1", [id])).rows[0].status === "new", noTell?.message);
    const note = await client.setRequestNotes(id, "Call them on Monday");
    ok("the team's notes are theirs (Billing edit)", note.notes === "Call them on Monday");
    const dismissed = await client.dismissRequest(id, "test");
    ok("and so is dismissing it", dismissed.status === "dismissed");
  });
  await drop(id);
  // a sample whose address was already in their reply needs no email: Billing edit is enough for every step of it
  const known = await raw(7, "sample", "nepal7@x.test");
  await db.query("update outreach_requests set delivery = $1::jsonb where id = $2", [JSON.stringify({ line1: "1 Mill Lane", raw: "1 Mill Lane, M4 5BA" }), known.id]);
  await asPerson("nabin", async () => {
    const accepted = await client.decideSample(known.id, true);
    ok("accepting a sample whose address is already known sends no email, so Billing edit is enough", accepted.status === "address_received" && accepted.pending_email === null, JSON.stringify([accepted.status, accepted.pending_email]));
    const posted = await client.markSamplePosted(known.id, { tracking: "RM1", tellThem: false });
    ok("…and so is posting it without telling them", posted.status === "posted" && posted.pending_email === null);
  });
  await drop(known.id);
  const declinable = await raw(10, "sample", "nepal10@x.test");
  await asPerson("nabin", async () => {
    const declined = await client.decideSample(declinable.id, false, { tellThem: false, note: "Too small" });
    ok("declining without telling them needs Billing edit only", declined.status === "declined" && declined.pending_email === null);
  });
  await drop(declinable.id);
}

group("the staff member (Billing view only) can read everything and change nothing");
{
  const { p, id } = await raw(8, "quote", "sita@x.test");
  await db.query("insert into outreach_request_events (request_id, event, detail) values ($1, 'created', 'Raised')", [id]);
  await asPerson("sita", async () => {
    ok("sees the request", (await client.listRequests()).rows.some((r) => r.id === id));
    ok("sees its timeline", (await client.getRequestEvents(id)).length === 1);
    ok("sees the mailbox for the preview", (await client.getRequestMailbox(id))?.email === "sam@kazi.test");
    for (const [what, call] of [
      ["take it", () => client.assignRequest(id)],
      ["dismiss it", () => client.dismissRequest(id, "x")],
      ["link a quotation", () => client.linkRequestQuotation(id, IDS.quotation)],
      ["mark it sent", () => client.markQuoteSent(id)],
      ["release a lock", () => client.unlockQuoteSend(id)],
      ["write notes", () => client.setRequestNotes(id, "x")],
      ["decide a sample", () => client.decideSample(id, true)],
      ["type an address", () => client.setRequestAddress(id, { line1: "1 Road" })],
      ["mark one posted", () => client.markSamplePosted(id)],
      ["raise one", () => client.requestQuote({ prospectId: p.id, enrollmentId: p.enrollment, messageId: null })],
    ]) {
      const error = await refused(call());
      ok(`cannot ${what}: code 42501, and the sentence names what is missing`, error && error.code === "42501" && /Billing/.test(error.message), error?.message);
    }
    ok("and nothing changed", (await db.query("select status, assigned_to from outreach_requests where id = $1", [id])).rows[0].status === "new");
  });
  await drop(id);
}

group("a person who is not signed in as anyone we know sees nothing and can change nothing");
{
  const { id } = await raw(9, "quote", "x@x.test");
  await as(db, { sub: "uid-nobody-at-all" }, async () => {
    ok("the list is empty", (await client.listRequests()).rows.length === 0);
    const error = await refused(client.assignRequest(id));
    ok("and every change is refused", error && error.code === "42501", error?.message);
  });
  await drop(id);
}

group("a database that has not been updated");
{
  const gone = client.isMissingTable({ code: "PGRST205", message: "Could not find the table 'public.outreach_requests' in the schema cache" });
  ok("isMissingTable recognises PostgREST's answer and Postgres's", gone && client.isMissingTable({ code: "42P01", message: 'relation "outreach_requests" does not exist' }) && !client.isMissingTable({ code: "42501", message: "permission denied" }) && !client.isMissingTable(null));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
