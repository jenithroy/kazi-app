// The page's side of drafting with the computer's own model (OUTREACH_LOCAL_AI.md): the greeting the code writes, asking llama-server,
// finding out why it can't be reached, and the loop that writes brand after brand. No browser and no model: a stand-in server on this
// machine and injected parts. Run: node scripts/outreach-requests/local-ai.test.mjs
import http from "node:http";
import { emailProblems, letterProblems, setGreeting } from "../../worker/lib/outreach/letters/rules.js";
import { DEFAULT_LOCAL_URL, askLocalAi, checkLocalAi, isThisComputer, loadLocalAi, saveLocalAi } from "../../src/lib/outreach/localAi.js";
import { finishJob, runLocalWriter, writeNow } from "../../src/lib/outreach/localWriter.js";

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) pass++;
  else {
    fail++;
    console.log("  FAIL", name, detail !== "" ? `-> ${JSON.stringify(detail)?.slice(0, 400)}` : "");
  }
};
const rejects = async (promise) => promise.then(() => null, (error) => error.message);

// ── the greeting ────────────────────────────────────────────────────────────────────────────
ok("a wrong name is replaced", setGreeting("Hi Sam,\n\nI saw your shop.", "Anna") === "Hi Anna,\n\nI saw your shop.");
ok("with no name it is Hello", setGreeting("Hi Sam,\n\nI saw your shop.", null) === "Hello,\n\nI saw your shop.");
ok("text on the greeting's line is kept", setGreeting("Hi Sam, I saw your shop.\n\nMore.", "Anna") === "Hi Anna,\n\nI saw your shop.\n\nMore.");
ok("a missing greeting is added", setGreeting("I saw your shop.", "Anna") === "Hi Anna,\n\nI saw your shop.");
ok("a greeting with no comma goes too", setGreeting("Dear Priya Nair\n\nI saw it.", null) === "Hello,\n\nI saw it.");
ok("so does good morning", setGreeting("Good morning Tom,\nI saw it.", "Anna") === "Hi Anna,\n\nI saw it.");
ok("nothing stays nothing", setGreeting("  ", "Anna") === "" && setGreeting(undefined, null) === "");

// ── hoodies only ────────────────────────────────────────────────────────────────────────────
const RACE = [{ fact: "They organise a ten mile race across the moor", quote: "We organise a ten mile race across the moor." }];
const other = (problems) => problems.find((problem) => problem.startsWith("names something other than hoodies"));
const written = (line) => `Hi Tom,\n\nI read that you organise a ten mile race across the moor. ${line}\n\nKind regards,\nSam`;
const sender = { facts: RACE, senderName: "Sam Rai" };
ok("saying what we don't make is a problem", other(letterProblems(written("I only make hoodies, so I can't do t-shirts or jackets."), sender)) === "names something other than hoodies (t-shirts, jackets)", letterProblems(written("I only make hoodies, so I can't do t-shirts or jackets."), sender));
ok("in an email too", Boolean(other(emailProblems("Hoodies for your race", written("I can also do sweatpants and screen printing."), sender))));
ok("and in its subject", Boolean(other(emailProblems("Jackets for your race", written("I make hoodies."), sender))));
ok("hoodies alone are fine", !other(emailProblems("Hoodies for your race", written("I make custom hoodies with embroidery."), sender)));
const waxed = [{ fact: "They make waxed jackets in Hull", quote: "We make waxed jackets in Hull." }];
ok("their own product is not ours", !other(emailProblems("Hoodies for your team", "Hi Tom,\n\nI saw you make waxed jackets in Hull. I make hoodies.\n\nKind regards,\nSam", { facts: waxed, senderName: "Sam Rai" })));

// ── asking the model ────────────────────────────────────────────────────────────────────────
const seen = [];
let reply = (res) => res.end(JSON.stringify({ choices: [{ message: { content: '{"subject":"a"}' } }] }));
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    seen.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
    reply(res);
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const QUESTION = { system: "be brief", user: "{}", temperature: 0.6, maxTokens: 3500, schema: { type: "object" } };

ok("the launcher's port is the default", DEFAULT_LOCAL_URL === "http://127.0.0.1:8081");
ok("the answer is the model's text", (await askLocalAi(url, QUESTION)) === '{"subject":"a"}');
const sent = seen.at(-1);
ok("asked the chat address", sent.method === "POST" && sent.url === "/v1/chat/completions", sent);
ok(
  "with the question, no thinking and the schema",
  JSON.stringify(sent.body) === JSON.stringify({
    messages: [{ role: "system", content: "be brief" }, { role: "user", content: "{}" }],
    temperature: 0.6, max_tokens: 3500, stream: false, chat_template_kwargs: { enable_thinking: false },
    response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema: { type: "object" } } },
  }),
  sent.body,
);
reply = (res) => { res.statusCode = 400; res.end(JSON.stringify({ error: { message: "request exceeds the available context size" } })); };
const refusal = await askLocalAi(url, QUESTION).then(() => null, (error) => error);
ok("the model's own reason is passed on", /context size/.test(refusal.message));
ok("and marked as about this question", refusal.refused === true);
reply = (res) => { res.statusCode = 400; res.end(JSON.stringify({ error: { message: "unknown field" } })); };
ok("nor is a fault that would hit every brand", (await askLocalAi(url, QUESTION).then(() => null, (error) => error)).refused !== true);
const failure = () => askLocalAi(url, QUESTION, { timeoutMs: 150 }).then(() => null, (error) => error);
reply = (res) => { res.statusCode = 500; res.end("{}"); };
ok("a fault while answering counts against this brand", (await failure()).refused === true);
reply = (res) => { res.statusCode = 503; res.end("{}"); };
ok("a model still loading does not", (await failure()).refused !== true);
reply = () => {};
ok("nor does a slow answer go uncounted", (await failure()).refused === true);
server.closeAllConnections();
reply = () => {};
ok("an answer that never comes is given up", /too long/.test(await rejects(askLocalAi(url, QUESTION, { timeoutMs: 150 }))));
server.closeAllConnections();
await new Promise((resolve) => server.close(resolve));
ok("a stopped model says so", /isn't answering/.test(await rejects(askLocalAi(url, QUESTION))));

// ── why it can't be reached ─────────────────────────────────────────────────────────────────
const allowed = { query: async () => ({ state: "granted" }) };
const models = async () => Response.json({ data: [{ id: "C:\\AI\\model\\Qwen-4B.Q6_K.gguf" }] });
const calls = [];
const good = await checkLocalAi({ url, permissions: allowed, fetchImpl: async (address, init) => { calls.push({ address, init }); return models(); } });
ok("a running model is named", good.ok === true && good.model === "Qwen-4B.Q6_K", good);
ok("the browser is told it is this computer", calls[0].address === `${url}/v1/models` && calls[0].init.targetAddressSpace === "loopback", calls[0]);
const denied = await checkLocalAi({ url, permissions: { query: async () => ({ state: "denied" }) }, fetchImpl: models });
ok("blocked by the browser", denied.ok === false && denied.reason === "blocked", denied);
const origins = await checkLocalAi({ url, permissions: allowed, fetchImpl: async (address, init) => { if (init.mode === "no-cors") return new Response(""); throw new TypeError("Failed to fetch"); } });
ok("running, but it does not allow this site", origins.reason === "origins", origins);
const off = await checkLocalAi({ url, permissions: { query: async () => { throw new TypeError("unknown permission"); } }, fetchImpl: async () => { throw new TypeError("Failed to fetch"); } });
ok("not running", off.reason === "off", off);

// The browser holds the request while the person reads its permission question.
const slow = (ms) => (address, init) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => resolve(models()), ms);
  init.signal.addEventListener("abort", () => { clearTimeout(timer); reject(new TypeError("aborted")); });
});
ok("given time, a slow first answer is waited for", (await checkLocalAi({ url, permissions: allowed, fetchImpl: slow(150), timeoutMs: 2000 })).ok === true);
ok("without it, the wait ends", (await checkLocalAi({ url, permissions: allowed, fetchImpl: slow(400), timeoutMs: 50 })).ok === false);
let state = "prompt";
const refusedNow = await checkLocalAi({ url, permissions: { query: async () => ({ state }) }, fetchImpl: async () => { state = "denied"; throw new TypeError("Failed to fetch"); } });
ok("refused at the question: blocked, not off", refusedNow.reason === "blocked", refusedNow);

// ── the switch is this computer's ───────────────────────────────────────────────────────────
const memory = () => { const map = new Map(); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), map }; };
const store = memory();
ok("off until turned on", JSON.stringify(loadLocalAi(store)) === JSON.stringify({ on: false, url: DEFAULT_LOCAL_URL }));
saveLocalAi({ on: true }, store);
ok("it is remembered", loadLocalAi(store).on === true && [...store.map.keys()][0] === "kazi.outreach.localAi");
store.map.set("kazi.outreach.localAi", "not json");
ok("broken storage means off", loadLocalAi(store).on === false);
ok("blocked storage means off", loadLocalAi({ getItem: () => { throw new Error("blocked"); } }).on === false);
ok("an address that isn't on this computer is not used", (store.setItem("kazi.outreach.localAi", JSON.stringify({ on: true, url: "https://evil.example" })), loadLocalAi(store).url === DEFAULT_LOCAL_URL));

ok("only addresses on this computer count", isThisComputer("http://127.0.0.1:8081") && isThisComputer("http://localhost") && !isThisComputer("http://192.168.1.5:8081") && !isThisComputer("http://127.0.0.1.evil.example"));

// ── one brand, step by step ─────────────────────────────────────────────────────────────────
const job = (id, kind, extra = {}) => ({ id, kind, only: null, company: `Brand ${id}`, version: `v-${id}-${kind}`, try: 1, ask: { system: kind }, ...extra });
{
  const saves = [];
  const answers = [{ job: job("a", "email"), letter: { id: "a", status: "researched" } }, { job: null, letter: { id: "a", status: "drafted" } }];
  const asked = [];
  const letter = await finishJob(job("a", "research", { pages: [{ url: "u", text: "t" }] }), {
    ask: async (question) => { asked.push(question.system); return `answer to ${question.system}`; },
    save: async (body) => { saves.push(body); return answers.shift(); },
  });
  ok("research, then the email", JSON.stringify(asked) === '["research","email"]' && letter.status === "drafted", asked);
  ok("each answer goes back with what it answers", JSON.stringify(saves[0]) === JSON.stringify({ id: "a", kind: "research", only: null, version: "v-a-research", try: 1, pages: [{ url: "u", text: "t" }], text: "answer to research" }), saves[0]);
}
{
  const saves = [];
  const error = await rejects(finishJob(job("b", "email"), { ask: async () => { throw new Error("model stopped"); }, save: async (body) => { saves.push(body); return { job: null }; } }));
  ok("a model that stops gives the brand back", error === "model stopped" && saves.length === 1 && saves[0].error === true && saves[0].id === "b", saves);
}
{
  const stop = new AbortController();
  const saves = [];
  let asks = 0;
  await rejects(finishJob(job("c", "research"), { signal: stop.signal, ask: async () => { asks++; return "x"; }, save: async (body) => { saves.push(body); stop.abort(); return { job: job("c", "email") }; } }));
  ok("switched off halfway: the next step is given back, not asked", asks === 1 && saves.length === 2 && saves[1].error === true, saves);
}
{
  const error = await rejects(finishJob(job("d", "email"), { ask: async () => "?", save: async () => ({ job: null, failed: "no answer that could be read" }) }));
  ok("an answer the server gives up on is an error", error === "no answer that could be read", error);
}

{
  const saves = [];
  const refusal = Object.assign(new Error("too long"), { refused: true });
  await rejects(finishJob(job("e", "research"), { ask: async () => { throw refusal; }, save: async (body) => { saves.push(body); return { job: null }; } }));
  ok("a refused question is reported as refused", saves[0].error === true && saves[0].refused === "too long" && saves[0].version === "v-e-research", saves[0]);
}

// ── brand after brand ───────────────────────────────────────────────────────────────────────
/** Runs the loop over a script of local_next answers until the script is used up. */
async function run(script, { added = [], ask = async () => "x", ready } = {}) {
  const stop = new AbortController();
  const log = [];
  await runLocalWriter({
    signal: stop.signal,
    ready,
    start: async () => { log.push("start"); return added.shift() ?? 0; },
    next: async () => {
      const step = script.shift();
      if (!step) { stop.abort(); return { job: null, wait: "nothing" }; }
      if (step instanceof Error) throw step;
      return step;
    },
    save: async (body) => { log.push(body.error ? `gave back ${body.id}` : `saved ${body.id}`); return { job: null, letter: { id: body.id } }; },
    ask,
    sleep: async (ms) => { log.push(`wait ${ms / 1000}s`); },
    onState: (state) => { if (state.problem) log.push(`problem: ${state.problem}`); if (state.writing) log.push(`writing ${state.writing}`); if (state.done) log.push("done one"); },
  });
  return log;
}
const is = (log, expected) => JSON.stringify(log) === JSON.stringify(expected);

let log = await run([{ job: job("a", "email") }, { job: job("b", "email") }]);
ok("one brand after another", is(log, ["writing Brand a", "saved a", "done one", "writing Brand b", "saved b", "done one"]), log);
log = await run([{ job: null, wait: "nothing" }, { job: job("a", "email") }], { added: [2] });
ok("new imports are started and written at once", is(log, ["start", "writing Brand a", "saved a", "done one"]), log);
log = await run([{ job: null, wait: "nothing" }]);
ok("with nothing new it waits a minute", is(log, ["start", "wait 60s"]), log);
log = await run([{ job: null, wait: "busy" }]);
ok("busy elsewhere: 20 seconds", is(log, ["wait 20s"]), log);
log = await run([{ job: null, wait: "again" }, { job: job("a", "email") }]);
ok("a brand that could not be read: straight on to the next", is(log, ["wait 1s", "writing Brand a", "saved a", "done one"]), log);
log = await run([{ job: null, wait: "Set the sender's name in Outreach settings first." }]);
ok("what the server says is shown", is(log, ["problem: Set the sender's name in Outreach settings first.", "wait 60s"]), log);
let first = true;
log = await run([{ job: job("a", "email") }, { job: job("b", "email") }], { ask: async () => { if (first) { first = false; throw new Error("The AI isn't answering."); } return "x"; } });
ok("a model that fails is waited for, then it carries on", is(log, ["writing Brand a", "gave back a", "problem: The AI isn't answering.", "wait 30s", "writing Brand b", "saved b", "done one"]), log);
let checks = 0;
log = await run([{ job: job("a", "email") }], { ready: async () => (checks++ === 0 ? "No AI is running." : null) });
ok("with the model off, the server is not asked", is(log, ["problem: No AI is running.", "wait 30s", "writing Brand a", "saved a", "done one"]), log);
const down = new Error("down");
const waits = (entries) => entries.filter((entry) => entry.startsWith("wait")).join(", ");
log = await run([down, down, down, { job: null, wait: "nothing" }, down]);
ok("each failure in a row waits longer, and a quiet queue starts over", waits(log) === "wait 30s, wait 60s, wait 120s, wait 60s, wait 30s", waits(log));
log = await run([down, down, down, down, down, down, down]);
ok("never longer than ten minutes", waits(log) === "wait 30s, wait 60s, wait 120s, wait 240s, wait 480s, wait 600s, wait 600s", waits(log));
const stuck = new Error("too slow");
log = await run([{ job: job("a", "email") }, { job: job("a", "email") }, { job: job("b", "email") }, { job: job("c", "email") }], { ask: (() => { let n = 0; return async () => { n++; if (n === 3) return "x"; throw stuck; }; })() });
ok("a brand that keeps failing slows the loop, one that works resets it", waits(log) === "wait 30s, wait 60s, wait 30s", waits(log));
log = await run([new Error("Could not reach the server.")]);
ok("so is a server that can't be reached", is(log, ["problem: Could not reach the server.", "wait 30s"]), log);

// ── one brand a person asked for ────────────────────────────────────────────────────────────
{
  const steps = [{ job: null, wait: "busy" }, { job: null, wait: "busy" }, { job: job("a", "email") }];
  let waits = 0;
  const letter = await writeNow({ next: async () => steps.shift(), save: async () => ({ job: null, letter: { id: "a" } }), ask: async () => "x", sleep: async () => { waits++; } });
  ok("it waits while another brand is being written", letter.id === "a" && waits === 2, { letter, waits });
}
{
  let asked = 0;
  const error = await rejects(writeNow({ next: async () => { asked++; return { job: null, wait: "busy" }; }, save: async () => ({}), ask: async () => "x", sleep: async () => {}, tries: 4 }));
  ok("but not for ever", /busy/.test(error) && asked === 4, { error, asked });
}
ok("a step that needs no model hands its letter back", (await writeNow({ next: async () => ({ job: null, letter: { id: "b", status: "failed" } }), save: async () => ({}), ask: async () => "x", sleep: async () => {} })).status === "failed");
ok("nothing at all is an error", /Nothing was written/.test(await rejects(writeNow({ next: async () => ({ job: null }), save: async () => ({}), ask: async () => "x", sleep: async () => {} }))));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
