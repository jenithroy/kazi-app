// Drafting with the model on the person's own computer (OUTREACH_LOCAL_AI.md). The server never calls an AI: local_next hands the page one
// question, the page puts it to the model, and local_save takes the answer, checks it here and saves it. One brand is worked on at a time
// (the lock of migration 0086, outreach_letters_claim), so two tabs or computers don't write the same one.
//
//   local_next { id?, only? }                                      -> { ok, job } or { ok, job: null, wait?, letter? }
//   local_save { id, kind, only?, version, try, pages?, text }     -> { ok, job, letter?, failed? }
//              { id, kind, version, error: true, refused? }   the model didn't answer: the brand is given back. `refused`: why the
//              model can never take this question, which counts a try
//
//   job  = { id, kind: "research" | "email" | "letter", only, company, version, try, pages?, ask: { system, user, temperature, maxTokens, schema } }
//   wait = "busy", "nothing", "again" (ask for the next one), or a sentence for the person
//
// Without an id the oldest waiting brand is taken. With one, only: "research" | "email" | "letter" does just that step.
import { check, errorMessage, HttpError, serviceClient } from "../util.js";
import { parseJsonObject } from "./llm.js";
import { MAX_PAGE_CHARS, readSite, researchAsk, siteUrl } from "./research.js";
import { emailProblems, landingUrl, letterProblems } from "./rules.js";
import {
  advance, clip, countFailedTry, letterById, MAX_BODY, MAX_EMAIL_BODY, MAX_SUBJECT, oldestWaiting, prospectRecipient, RESEARCH_FROM, researchOne, settings,
  signedFor, UI_DEADLINE_MS, WRITE_EMAIL_FROM, WRITE_FROM,
} from "./service.js";
import { checkEmail, checkLetter, emailAsk, letterAsk } from "./write.js";

// Long enough for a slow computer to do a brand's steps; a tab that is closed or reloaded halfway frees its brand after this at most.
const LEASE_SECONDS = 240;
const TRIES = { research: 4, email: 4, letter: 3 };
const ONLY = ["research", "email", "letter"];
const MAX_PAGES = 4;
const MAX_ANSWER_CHARS = 20_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHANGED = "This letter was just changed by someone or something else. Reload and try again.";

function letterIdOf(body) {
  if (typeof body?.id !== "string" || !UUID.test(body.id)) throw new HttpError(400, "Send the letter's id.");
  return body.id;
}

function senderOf(cfg) {
  const name = String(cfg.sender_name ?? "").trim();
  if (!name) throw new HttpError(400, "Set the sender's name in Outreach settings first.");
  return { name, company: String(cfg.sender_company ?? "").trim() };
}

// An email greets only the name the brand was imported with: it goes to that address, and the follow-ups use that name. A founder named on
// the website may be someone else.
const emailRecipient = (letter) => prospectRecipient(letter.prospect)?.firstName ?? null;
const wantsLetter = (letter, cfg, only) => only === "letter" || (!only && Boolean(cfg.write_letters) && Boolean(letter.address));

/** What to write first for a researched letter; throws a 409 saying why when there is nothing to write. */
function writingKind(letter, cfg, only) {
  if (!(only === "email" ? WRITE_EMAIL_FROM : WRITE_FROM).includes(letter.status)) throw new HttpError(409, "Research this one first.");
  const approved = letter.email_review === "approved";
  if (only === "letter" && !letter.address) throw new HttpError(409, "No postal address was found, so a printed letter can't be sent.", "letter");
  // kind "letter": this brand's own trouble, so the queue counts it as a failed try.
  if (!letter.facts?.length) throw new HttpError(409, "This letter has no researched details to write from. Research it again.", "letter");
  // Asked for just the printed letter, a brand with no email draft still gets one: the draft is what the rest of the page works with.
  if (!approved && (only !== "letter" || !letter.email_body)) return "email";
  if (wantsLetter(letter, cfg, only)) return "letter";
  throw new HttpError(409, "This email is approved. Take it back before rewriting it.");
}

function jobFor(kind, letter, cfg, { only = null, tryNo = 1, problems, pages } = {}) {
  const company = String(letter.prospect?.company ?? "").trim();
  const job = { id: letter.id, kind, only, company, version: letter.updated_at, try: tryNo };
  if (kind === "research") return { ...job, pages, ask: researchAsk({ company, website: letter.prospect?.website }, pages) };
  const question = { company, facts: letter.facts ?? [], sender: senderOf(cfg), problems };
  if (kind === "email") return { ...job, ask: emailAsk({ ...question, recipient: emailRecipient(letter) }) };
  return { ...job, ask: letterAsk({ ...question, recipient: letter.recipient?.firstName ?? null }) };
}

const noModel = async () => {
  throw new Error("there are no pages to ask about");
};

/** Where to start with one letter: { job } for the model, or { letter } when it could be settled without one. */
async function firstStep(env, db, cfg, letter, only, deadline) {
  const research = only === "research" || (!only && RESEARCH_FROM.includes(letter.status));
  if (!research) return { job: jobFor(writingKind(letter, cfg, only), letter, cfg, { only }) };
  if (!RESEARCH_FROM.includes(letter.status)) throw new HttpError(409, "This letter has already been researched.");
  const website = letter.prospect?.website;
  const pages = siteUrl(website) ? await readSite(website, { deadline }) : [];
  if (pages.transient) throw new HttpError(502, "The website didn't answer just now. Try again in a few minutes.", "site");
  // No website, or nothing readable on it: research records that itself, without a model.
  if (!pages.length) return { letter: await researchOne(env, db, letter.id, { deadline, pages, ask: noModel }) };
  return { job: jobFor("research", letter, cfg, { only, pages }) };
}

async function release(db) {
  try {
    check(await db.rpc("outreach_letters_finish", { p_summary: { local: true }, p_error: null }));
  } catch (error) {
    console.error("Letters: couldn't release the lock:", errorMessage(error));
  }
}

// Taken afresh for each further question, so a brand that takes long on a slow computer isn't taken over halfway.
async function renew(db) {
  await release(db);
  try {
    check(await db.rpc("outreach_letters_claim", { p_seconds: LEASE_SECONDS }));
  } catch (error) {
    console.error("Letters: couldn't renew the lock:", errorMessage(error));
  }
}

/** Runs `work` with the lock held, and lets it go unless there is a next question to answer (also when anything throws). */
async function holding(db, work) {
  let out;
  try {
    out = await work();
  } finally {
    if (!out?.job) await release(db);
  }
  return out;
}

export async function localNext(env, body, db = serviceClient(env)) {
  const id = body?.id ? letterIdOf(body) : null;
  const only = ONLY.includes(body?.only) ? body.only : null;
  const deadline = Date.now() + UI_DEADLINE_MS;
  const { data: claimed } = check(await db.rpc("outreach_letters_claim", { p_seconds: LEASE_SECONDS }));
  if (!claimed) return { ok: true, job: null, wait: "busy" };

  return holding(db, async () => {
    const cfg = await settings(db);
    if (id) {
      const letter = await letterById(db, id);
      const step = await firstStep(env, db, await signedFor(db, cfg, letter), letter, only, deadline);
      return { ok: true, job: step.job ?? null, letter: step.letter };
    }
    if (!String(cfg.sender_name ?? "").trim()) return { ok: true, job: null, wait: "Set the sender's name in Outreach settings first." };
    const waiting = await oldestWaiting(db);
    if (!waiting) return { ok: true, job: null, wait: "nothing" };
    const letter = await letterById(db, waiting.id);
    try {
      const step = await firstStep(env, db, await signedFor(db, cfg, letter), letter, null, deadline);
      return step.job ? { ok: true, job: step.job } : { ok: true, job: null, wait: "again", letter: step.letter };
    } catch (error) {
      // This brand's own trouble (its site didn't answer, nothing to write from) counts a try, so it can't hold up the queue.
      if (!(error instanceof HttpError) || !["site", "letter"].includes(error.kind)) throw error;
      await countFailedTry(db, waiting, [letter.status], error);
      return { ok: true, job: null, wait: "again" };
    }
  });
}

/** The pages the research question was about, as the page sends them back. The answer's quotes are checked against these. */
function pagesOf(pages) {
  const usable =
    Array.isArray(pages) && pages.length >= 1 && pages.length <= MAX_PAGES &&
    pages.every((page) => typeof page?.text === "string" && page.text.length <= MAX_PAGE_CHARS && typeof page?.url === "string" && siteUrl(page.url));
  if (!usable) throw new HttpError(400, "Those pages can't be used.");
  return pages.map((page) => ({ url: page.url, text: page.text }));
}

async function saveResearch(env, db, cfg, letter, { only, pages, answer }) {
  const row = await researchOne(env, db, letter.id, { pages, ask: async () => answer, deadline: Date.now() + UI_DEADLINE_MS });
  if (only === "research" || row.status !== "researched") return { ok: true, job: null, letter: row };
  const fresh = await letterById(db, letter.id);
  return { ok: true, letter: row, job: jobFor(writingKind(fresh, cfg, only), fresh, cfg, { only }) };
}

async function saveEmail(db, cfg, letter, { only, tryNo, answer }) {
  const sender = senderOf(cfg);
  const facts = letter.facts ?? [];
  const mail = checkEmail(answer, { recipient: emailRecipient(letter), facts, sender });
  if (mail.problems.length && tryNo < TRIES.email) return { ok: true, job: jobFor("email", letter, cfg, { only, tryNo: tryNo + 1, problems: mail.problems }) };

  // Clean, or the last try: saved either way. What is still wrong with it is for a person.
  const subject = clip(mail.subject, MAX_SUBJECT);
  const body = clip(mail.body, MAX_EMAIL_BODY);
  const problems =
    subject === mail.subject && body === mail.body ? mail.problems : emailProblems(subject, body, { facts, senderName: sender.name, senderCompany: sender.company });
  const patch = {
    email_subject: subject || null, email_body: body || null, email_problems: problems, email_used_at: null,
    written_at: new Date().toISOString(), auto_attempts: 0, ...(letter.status === "researched" ? { status: "drafted" } : {}),
  };
  const row = await advance(db, letter.id, [letter.status], patch, letter.updated_at);
  if (!wantsLetter(letter, cfg, only)) return { ok: true, job: null, letter: row };
  const fresh = await letterById(db, letter.id);
  return { ok: true, letter: row, job: jobFor("letter", fresh, cfg, { only }) };
}

async function saveLetter(db, cfg, letter, { only, tryNo, answer }) {
  const sender = senderOf(cfg);
  const facts = letter.facts ?? [];
  const drafted = checkLetter(answer, { recipient: letter.recipient?.firstName ?? null, facts, sender });
  if (drafted.problems.length && tryNo < TRIES.letter) return { ok: true, job: jobFor("letter", letter, cfg, { only, tryNo: tryNo + 1, problems: drafted.problems }) };

  const body = clip(drafted.letter, MAX_BODY);
  const problems = body === drafted.letter ? drafted.problems : letterProblems(body, { facts, senderName: sender.name });
  const patch = {
    body, problems, status: problems.length ? "needs_edit" : "written",
    landing_url: landingUrl(cfg.landing_url, { slug: letter.slug, campaign: cfg.campaign }),
    reviewed_by: null, reviewed_at: null, written_at: new Date().toISOString(), auto_attempts: 0,
  };
  return { ok: true, job: null, letter: await advance(db, letter.id, [letter.status], patch, letter.updated_at) };
}

export async function localSave(env, body, db = serviceClient(env)) {
  const id = letterIdOf(body);
  if (body.error) {
    try {
      // A question the model can never take counts a try, so that brand can't hold up the queue for ever.
      if (typeof body.refused === "string") {
        const letter = await letterById(db, id);
        if (letter.updated_at === body.version) await countFailedTry(db, letter, [letter.status], new Error(body.refused.slice(0, 300)));
      }
    } finally {
      await release(db);
    }
    return { ok: true, job: null };
  }

  const out = await holding(db, async () => {
    const { kind } = body;
    if (!Object.hasOwn(TRIES, kind)) throw new HttpError(400, "Send the kind of answer.");
    const only = ONLY.includes(body.only) ? body.only : null;
    const tryNo = Number.isInteger(body.try) && body.try > 0 ? Math.min(body.try, TRIES[kind]) : TRIES[kind];
    const pages = kind === "research" ? pagesOf(body.pages) : undefined;
    const shared = await settings(db);
    const letter = await letterById(db, id);
    const cfg = await signedFor(db, shared, letter);
    // Someone changed it while the model was writing: their change stays.
    if (letter.updated_at !== body.version) throw new HttpError(409, CHANGED);

    const answer = parseJsonObject(String(body.text ?? "").slice(0, MAX_ANSWER_CHARS));
    if (!answer) {
      if (tryNo < TRIES[kind]) return { ok: true, job: jobFor(kind, letter, cfg, { only, tryNo: tryNo + 1, pages }) };
      const failed = "The AI on this computer gave no answer that could be read.";
      await countFailedTry(db, letter, [letter.status], new Error(failed));
      return { ok: true, job: null, failed };
    }
    if (kind === "research") return saveResearch(env, db, cfg, letter, { only, pages, answer });
    return (kind === "email" ? saveEmail : saveLetter)(db, cfg, letter, { only, tryNo, answer });
  });
  if (out.job) await renew(db);
  return out;
}
