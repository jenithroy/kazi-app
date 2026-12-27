// Rehearsal of drafting by the model on the owner's computer (OUTREACH_LOCAL_AI.md): the server hands the page one question at a time
// (local_next), checks the answer and saves it (local_save). On a scratch Postgres with the brands' websites played in memory. Nothing
// here touches the live database, the network or a model. Run: node scripts/rehearse-migration/0091.local.test.mjs
//
// What it proves: the server calls no AI service; a brand goes from new to drafted through the two actions; the greeting is the code's, with
// only the imported first name; a draft that breaks a rule is asked again and after the fourth try left for a person; one brand is worked on
// at a time; a site that is down does not loop; nothing a person changed meanwhile is overwritten; and approval by rule stays switched off.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { FIREBASE } from "./env.mjs";
import { SUBS, buildOutreachEnv } from "./outreach-env.mjs";
import { WORKER_ENV, installFakes, tokenFor } from "./outreach-fakes.mjs";
import { AuthError } from "../../worker/lib/metaAuth.js";
import { handleOutreachApi } from "../../worker/lib/outreach/index.js";
import { runLettersCron } from "../../worker/lib/outreach/letters/index.js";

const SUPA = fileURLToPath(new URL("../../supabase/", import.meta.url));
const read = (p) => fs.readFileSync(SUPA + p, "utf8").replace(/\r\n/g, "\n");
const crash = (e) => { console.log("\nCRASH:", String(e?.message ?? e).slice(0, 600), e?.where ?? "", String(e?.stack ?? "").split("\n").slice(1, 4).join("\n")); process.exit(1); };
process.on("uncaughtException", crash);
process.on("unhandledRejection", crash);
let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log("  PASS", name); }
  else { fail++; console.log("  FAIL", name, detail !== "" ? `-> ${JSON.stringify(detail).slice(0, 500)}` : ""); }
};
const group = (t) => console.log("\n" + t);

const db = await buildOutreachEnv({ letters: true });
await db.exec(read("migrations/0091_outreach_autopilot.sql"));
await db.exec("update outreach_letter_settings set sender_name = 'Sam Rai', sender_company = 'Kazi Manufacturing'");
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const one = async (sql, args) => (await rows(sql, args))[0];
async function team(who, sql, args) {
  await db.exec("set session authorization authenticator");
  await db.exec("begin");
  try {
    await db.exec("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ ...FIREBASE, sub: SUBS[who], role: "authenticated" })]);
    const out = (await db.query(sql, args)).rows;
    await db.exec("commit");
    return out;
  } catch (error) {
    await db.exec("rollback");
    throw error;
  } finally {
    await db.exec("set session authorization postgres");
  }
}

// ── the brands' websites and the postcode service, in memory ─────────────────────────────────
installFakes(db);
const SITES = new Map(); // host -> { "/path": html } or an HTTP status for every page
const aiCalls = [];
const base = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(String(typeof input === "string" ? input : input.url ?? input));
  if (/openrouter|openai|anthropic|11434|8081/.test(url.host)) { aiCalls.push(url.href); throw new TypeError("the server must not call an AI"); }
  if (url.host === "api.postcodes.io") return Response.json({ status: 200, result: true });
  const site = SITES.get(url.host);
  if (site !== undefined) {
    if (typeof site === "number") return new Response("down", { status: site });
    return site[url.pathname] ? new Response(site[url.pathname], { status: 200, headers: { "Content-Type": "text/html" } }) : new Response("no", { status: 404 });
  }
  return base(input, init);
};
const ENV = { ...WORKER_ENV };

const SENTENCE = "We roast coffee in our converted chapel in Leeds.";
const html = (text) => `<!doctype html><html><body><h1>Brand</h1><p>${text}</p><p>${"We are open on weekdays and send orders across the country. ".repeat(5)}</p></body></html>`;
let n = 0;
/** An imported brand with a draft row waiting (status new), as "start letters" leaves it. */
async function brand({ firstName, site } = {}) {
  n++;
  const host = `brand${n}.test`;
  SITES.set(host, site ?? { "/": html(`${SENTENCE} Founded by Priya Nair in 2019.`) });
  const name = firstName === undefined ? `Pat${n}` : firstName;
  const id = (await one("insert into outreach_prospects (email, first_name, company, website) values ($1,$2,$3,$4) returning id", [`p${n}@${host}`, name, `Brand ${n}`, `https://${host}`])).id;
  await db.query("select outreach_letters_start(array[$1]::uuid[])", [id]);
  return { id, host, name, letter: (await one("select id from outreach_letters where prospect_id = $1", [id])).id };
}
const letter = (b) => one("select * from outreach_letters where id = $1", [b.letter]);
const locked = async () => (await one("select coalesce(locked_until > now(), false) l from outreach_letter_state")).l;
const clear = () => db.exec("delete from outreach_prospects; update outreach_letter_state set locked_until = null");

// ── the page's two actions ───────────────────────────────────────────────────────────────────
async function api(action, body = {}, who = "dina") {
  const request = new Request("https://app.test/api/outreach", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenFor(SUBS[who])}` },
    body: JSON.stringify({ action, ...body }),
  });
  try {
    const response = await handleOutreachApi(request, ENV);
    return { status: response.status, ...(await response.json()) };
  } catch (error) {
    if (error instanceof AuthError) return { status: error.status, error: error.message };
    throw error;
  }
}
const next = (body) => api("local_next", body);
const answerOf = (job, answer) => ({ id: job.id, kind: job.kind, only: job.only, version: job.version, try: job.try, pages: job.pages, text: typeof answer === "string" ? answer : JSON.stringify(answer) });
const save = (job, answer) => api("local_save", answerOf(job, answer));

const found = (b, extra = {}) => ({
  facts: [{ fact: "They roast coffee in a converted chapel in Leeds", quote: SENTENCE, url: `https://${b.host}/` }],
  founder: { first_name: "Priya", last_name: "Nair", role: "founder", quote: "Founded by Priya Nair in 2019.", url: `https://${b.host}/` },
  address: null,
  ...extra,
});
const BODY = "I read that you roast coffee in a converted chapel in Leeds, which is a lovely use for one. I run a small garment factory in Kathmandu and we make custom hoodies with your own embroidery and neck labels, from 100 pieces a style.\n\nIf a small hoodie run would help, reply and I'll send a few examples.\n\nKind regards,\nSam";
const mail = (greeting = "Hi Sam,", body = BODY) => ({ subject: "Hoodies for your team", body: `${greeting}\n\n${body}` });

group("A brand is read and drafted through the page");
const a = await brand();
let out = await next({});
let job = out.job;
ok("the oldest new brand is handed out, to research", out.status === 200 && job?.id === a.letter && job.kind === "research" && job.try === 1, out);
ok("with the pages the server read", job?.pages?.length === 1 && job.pages[0].url === `https://${a.host}/` && job.pages[0].text.includes(SENTENCE), job?.pages);
ok("and the question to ask", job?.ask?.system.includes("untrusted data") && job.ask.user.includes(SENTENCE) && job.ask.temperature === 0.1 && job.ask.maxTokens === 5000 && job.ask.schema?.type === "object", job?.ask && Object.keys(job.ask));
ok("meanwhile a second asker is told it is busy", (await next({})).wait === "busy");
await db.exec("update outreach_letter_state set locked_until = now() + interval '5 seconds'");
out = await save(job, found(a));
ok("the next step renews the hold on the brand", (await one("select locked_until > now() + interval '200 seconds' renewed from outreach_letter_state")).renewed === true);
ok("the checked facts are saved", out.status === 200 && out.letter?.status === "researched" && out.letter.facts.length === 1, out);
ok("the founder stays the printed letter's recipient", out.letter?.recipient?.firstName === "Priya", out.letter?.recipient);
job = out.job;
ok("then the email is asked for", job?.kind === "email" && job.try === 1 && job.ask.schema?.properties?.body, out.job);
ok("using the imported first name, not the founder's", JSON.parse(job.ask.user).first_name === a.name && !job.ask.user.includes("Priya"), job.ask.user);
out = await save(job, mail("Hi Sam,"));
ok("a clean email is saved as a draft", out.status === 200 && out.letter?.status === "drafted" && out.job === null, out);
ok("the code wrote the greeting", out.letter?.email_body?.startsWith(`Hi ${a.name},\n\nI read that`), out.letter?.email_body);
ok("it passes the rules and waits for a person", out.letter?.email_problems.length === 0 && (await letter(a)).email_review === null, out.letter?.email_problems);
ok("and the brand is free again", (await locked()) === false);
ok("no AI request is counted", (await one("select count(*)::int c from outreach_ai_usage")).c === 0);
ok("nothing is left waiting", (await next({})).wait === "nothing");
ok("and asking left nothing locked", (await locked()) === false);

group("Greeting with no name");
await clear();
const noName = await brand({ firstName: null });
job = (await next({})).job;
job = (await save(job, found(noName))).job;
ok("the model is given no name", JSON.parse(job.ask.user).first_name === null, job.ask.user);
out = await save(job, mail("Hi Priya,"));
ok("the email says Hello", out.letter?.email_body?.startsWith("Hello,\n\nI read that"), out.letter?.email_body);

group("A draft that breaks a rule");
await clear();
const b = await brand();
job = (await next({})).job;
job = (await save(job, found(b))).job;
const loud = mail("Hi Pat,", BODY.replace("lovely use for one.", "lovely use for one!"));
out = await save(job, loud);
ok("is asked again, with the problem listed", out.job?.kind === "email" && out.job.try === 2 && out.job.ask.user.includes("contains an exclamation mark"), out.job);
ok("and not saved yet", (await letter(b)).email_body === null && (await locked()) === true);
out = await save(out.job, loud);
out = await save(out.job, loud);
ok("a fourth try is asked for", out.job?.try === 4, out.job?.try);
out = await save(out.job, loud);
ok("the fourth answer is the last", out.status === 200 && out.job === null, out);
ok("it is kept with its problem for a person", (await letter(b)).email_problems.includes("contains an exclamation mark") && (await letter(b)).status === "drafted" && (await locked()) === false, await letter(b));

group("Answers that are no use");
await clear();
const c = await brand();
job = (await next({})).job;
out = await save(job, "I cannot do that.");
ok("an unreadable answer uses up a try", out.job?.kind === "research" && out.job.try === 2, out);
out = await api("local_save", { id: job.id, kind: job.kind, version: job.version, error: true });
ok("no answer at all gives the brand back", out.status === 200 && out.job === null && (await locked()) === false, out);
ok("untouched, and with no failed try", (await letter(c)).status === "new" && (await letter(c)).auto_attempts === 0);
job = (await next({})).job;
out = await api("local_save", { id: job.id, kind: job.kind, version: job.version, error: true, refused: "the question is too long" });
ok("a question the model refuses counts a try", (await letter(c)).auto_attempts === 1 && (await locked()) === false, await letter(c));
await db.query("update outreach_letters set auto_attempts = 0 where id = $1", [(await letter(c)).id]);
job = (await next({})).job;
for (let i = 0; i < 4 && job; i++) job = (await save(job, "nonsense")).job;
ok("four unreadable answers count one failed try", job === null && (await letter(c)).auto_attempts === 1 && (await locked()) === false, await letter(c));
job = (await next({})).job;
out = await save(job, found(c, { facts: [{ fact: "They make boats by hand", quote: "We build boats by hand.", url: `https://${c.host}/` }] }));
ok("an invented quote is not a fact", out.letter?.status === "no_facts" && out.job === null && (await locked()) === false, out);

group("Someone edits while the model is writing");
await clear();
const d = await brand();
job = (await next({})).job;
job = (await save(job, found(d))).job;
await db.query("update outreach_letters set status_detail = 'changed meanwhile' where id = $1", [d.letter]);
out = await save(job, mail());
ok("the late answer is refused", out.status === 409, out);
ok("their change stays and the brand is free", (await letter(d)).status_detail === "changed meanwhile" && (await letter(d)).email_body === null && (await locked()) === false);

group("Websites that do not answer");
await clear();
const down = await brand({ site: 503 });
for (let i = 1; i <= 3; i++) ok(`try ${i}: go on to the next brand`, (await next({})).wait === "again");
ok("after three it is given up", (await letter(down)).status === "failed" && (await next({})).wait === "nothing" && (await locked()) === false, await letter(down));
const empty = await brand({ site: {} });
ok("a site with no readable page needs no model", (await next({})).wait === "again" && (await letter(empty)).status === "no_facts");
const named = await brand({ site: 503 });
out = await next({ id: named.letter });
ok("asked for by name, the person is told", out.status === 502 && /website didn't answer/i.test(out.error) && (await locked()) === false, out);

group("Asked for by name: research only, email only, printed letter");
await clear();
const e = await brand();
job = (await next({ id: e.letter, only: "research" })).job;
out = await save(job, found(e, { address: { address1: "Unit 4", address2: "", city: "Leeds", postcode: "LS1 4AB", quote: "Unit 4, Wharf Yard, Leeds LS1 4AB", url: `https://${e.host}/` } }));
ok("research only stops after research", out.letter?.status === "researched" && out.job === null && (await locked()) === false, out);
job = (await next({ id: e.letter, only: "email" })).job;
ok("then the email only", job?.kind === "email", job);
out = await save(job, mail());
ok("with nothing after it", out.job === null && out.letter?.status === "drafted", out);
await refusedWith("a printed letter needs an address", next({ id: e.letter, only: "letter" }), 409, "No postal address");
SITES.set(e.host, { "/": html(`${SENTENCE} Founded by Priya Nair in 2019. Find us at Unit 4, Wharf Yard, Leeds LS1 4AB.`) });
await db.query("update outreach_letters set address = $2 where id = $1", [e.letter, JSON.stringify({ address1: "Unit 4", city: "Leeds", postalCode: "LS1 4AB" })]);
job = (await next({ id: e.letter, only: "letter" })).job;
ok("with an address the letter is asked for", job?.kind === "letter" && job.ask.schema?.properties?.letter, job);
out = await save(job, { letter: `Hi Sam,\n\n${BODY.replace("Kind regards,\nSam", "Scan the QR code below to see our work.\n\nSam, Kazi Manufacturing")}` });
ok("the letter greets its recipient and is saved", out.letter?.body?.startsWith("Hi Priya,\n\n") && ["written", "needs_edit"].includes(out.letter.status) && out.job === null, out);
await refusedWith("the server-side AI actions are gone", api("letter_write", { id: e.letter }), 400, "Unknown action");
await refusedWith("and so is Run now", api("letters_run"), 400, "Unknown action");

group("What is refused");
await clear();
const f = await brand();
job = (await next({})).job;
const page = job.pages[0];
await refusedWith("more than four pages", api("local_save", { ...answerOf(job, found(f)), pages: Array(5).fill(page) }), 400);
await refusedWith("a page that is too long", api("local_save", { ...answerOf(job, found(f)), pages: [{ url: page.url, text: "x".repeat(12001) }] }), 400);
await refusedWith("an address that is not a website", api("local_save", { ...answerOf(job, found(f)), pages: [{ url: "file:///etc/passwd", text: "x" }] }), 400);
await refusedWith("someone without Outreach edit", api("local_next", {}, "sita"), 403);

group("Approval by rule stays off");
await clear();
await team("dina", "select outreach_autopilot_set(true, 0, false)");
const g = await brand();
await db.query("update outreach_letters set status = 'drafted', facts = $2, email_subject = 'Hoodies', email_body = 'Hi Pat,\n\nAbout the chapel.\n\nSam', email_problems = '{}' where id = $1",
  [g.letter, JSON.stringify(found(g).facts)]);
await runLettersCron(ENV);
ok("the setting is put back to every email", (await one("select review_all r from outreach_autopilot")).r === true);
ok("a clean draft still waits for a person", (await letter(g)).email_review === null, await letter(g));
await team("dina", "select outreach_email_review($1::uuid[], 'approve')", [[g.letter]]);
await runLettersCron(ENV);
ok("an approved one is queued to send", Boolean(await one("select 1 x from outreach_enrollments where prospect_id = $1", [g.id])));

ok("the server never called an AI", aiCalls.length === 0, aiCalls);

async function refusedWith(name, pending, status, words) {
  const got = await pending;
  ok(name, got.status === status && (!words || String(got.error).includes(words)), got);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
