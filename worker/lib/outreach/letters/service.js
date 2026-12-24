// The letters pipeline against the database: research one letter, write one, save a staff edit, and the automatic pass that does the
// first two for the oldest waiting letter. Everything here runs with the service role, after the route checked who is asking.
//
//   new -> researched -> drafted                                                       an email draft, no printed letter (the usual way)
//                     -> written | needs_edit -> approved | rejected -> posted         with a printed letter (approving and posting are people's)
//   research can also end in no_facts or inactive (company dissolved), or failed. A missing postal address only rules out the printed letter.
//   The email draft has a review of its own (email_review, migration 0091): approved ones go into the autopilot's follow up.
//
// Every function returns the letter row as the page needs it (LETTER_FIELDS). A move to the next status is optimistic (advance): it
// only happens if nobody else changed the letter since it was read, otherwise the caller gets a 409.
//
// Outgoing requests: a letter's research is about 20 of the run's 50 (<= 6 pages, a postcode check, <= 2 Companies House pages, the model,
// ~8 database calls). The model calls are counted in memory and written to outreach_ai_usage once, at the end, not one by one.
import { ConfigError } from "../crypto.js";
import { check, errorMessage, HttpError, requestsLeft, serviceClient, startBudget } from "../util.js";
import { lookupCompany } from "./companies-house.js";
import { askJson, requireKey } from "./llm.js";
import { research, siteUrl, validatePostcode } from "./research.js";
import { cleanText, emailProblems, landingUrl, letterProblems } from "./rules.js";
import { writeEmail, writeLetter } from "./write.js";

/** Cloudflare drops a proxied request after about 100 s without an answer, so a page action finishes well inside that. */
export const UI_DEADLINE_MS = 75_000;
/** The scheduled pass has no browser waiting; it still stops well before its lease (240 s) runs out. */
export const CRON_DEADLINE_MS = 200_000;
const LEASE_SECONDS = 240;
// The pass needs about 30 outgoing requests for one letter (see the top of this file); less than this and it waits for the next run.
const MIN_PASS_REQUESTS = 30;
const MIN_WRITE_REQUESTS = 12;
// Writing needs at least one model call (up to 40 s); with less time than this the letter waits, researched, for the next pass.
const MIN_WRITE_MS = 25_000;
// The automatic pass gives up on a letter that fails this many times for its own reasons, so one bad letter can't hold up the queue.
const MAX_AUTO_TRIES = 3;
// After an error (no model answering, a rejected key, the database down) the automatic pass waits this long before it tries again.
const BACKOFF_MS = 10 * 60_000;

const MAX_BODY = 2000;
const MAX_SUBJECT = 200;
const MAX_EMAIL_BODY = 3000;

/** The columns of a letter the page shows: what every function here returns. */
export const LETTER_FIELDS =
  "id, status, status_detail, facts, recipient, address, pages, body, problems, email_subject, email_body, email_problems, email_used_at, email_review, email_auto_approved, landing_url, researched_at, written_at, reviewed_at, updated_at";
const LETTER_WITH_PROSPECT = `${LETTER_FIELDS}, slug, prospect:outreach_prospects(id, company, email, website, first_name, last_name, fields)`;

const RESEARCH_FROM = ["new", "failed", "no_facts", "no_address"];
const WRITE_FROM = ["researched", "drafted", "written", "needs_edit", "rejected"];
// A new email draft leaves the printed letter alone, so it can be asked for after that was approved or posted too.
const WRITE_EMAIL_FROM = [...WRITE_FROM, "approved", "posted"];
const EDIT_FROM = ["drafted", "written", "needs_edit", "rejected", "approved"];

const nowIso = () => new Date().toISOString();
const todayUtc = () => new Date().toISOString().slice(0, 10);

/** The first `max` characters of a text, without half of a surrogate pair at the end (cleanText would turn that into a replacement character). */
function clip(text, max) {
  const value = String(text ?? "");
  if (value.length <= max) return value;
  const last = value.charCodeAt(max - 1);
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}
const shortReason = (error, max = 140) => cleanText(clip(errorMessage(error).replace(/\s+/g, " ").trim(), max)) || "unknown error";

/**
 * Failures that aren't the letter's fault: no key, a key OpenRouter rejects, no model answering because they are rate limited or down
 * (a 502 of kind "busy", or postcodes.io down), a setting that is missing, or the invocation running out of outgoing requests. A letter isn't
 * marked failed for these, so one outage can't turn a whole queue into failed letters.
 * A 502 of kind "answer" (a model replied with something unusable) or "site" (the prospect's website didn't answer just now) is about
 * the letter, and counts against its automatic tries.
 */
export function isSystemic(error) {
  if (error instanceof ConfigError) return true;
  if (error instanceof HttpError) {
    if (error.status === 502) return error.kind !== "answer" && error.kind !== "site";
    if ([400, 503].includes(error.status)) return true;
  }
  return /too many subrequests|out of time/i.test(errorMessage(error));
}

// ─── database access: a few small functions ───────────────────────────────────────────────────────────────────────────────

export async function settings(db) {
  const { data } = check(await db.from("outreach_letter_settings").select("*").eq("id", true).single());
  return data;
}

async function letterById(db, id) {
  const { data } = check(await db.from("outreach_letters").select(LETTER_WITH_PROSPECT).eq("id", id).maybeSingle());
  if (!data) throw new HttpError(404, "That letter no longer exists.");
  return data;
}

/**
 * Moves a letter on only if nobody else changed it since it was read: its status must still be one of `from`, and (when `updatedAt` is
 * given, as it is wherever the letter was read first) its updated_at must be the one that was read, so a slow rewrite can't overwrite
 * an edit made meanwhile. Returns the row.
 */
async function advance(db, id, from, patch, updatedAt) {
  let query = db.from("outreach_letters").update(patch).eq("id", id).in("status", from);
  if (updatedAt) query = query.eq("updated_at", updatedAt);
  const { data } = check(await query.select(LETTER_FIELDS));
  if (!data?.length) throw new HttpError(409, "This letter was just changed by someone or something else. Reload and try again.");
  return data[0];
}

/** Marks a letter failed, if it is still where it was. Best effort: the error that got us here is the one to report. */
async function failLetter(db, id, from, detail) {
  try {
    await advance(db, id, from, { status: "failed", status_detail: clip(detail, 300) });
  } catch (error) {
    console.error("Letters: couldn't mark the letter failed:", errorMessage(error));
  }
}

/**
 * The automatic pass's try on a letter failed for a reason that is about that letter: count it, and after MAX_AUTO_TRIES mark the letter
 * failed with the reason, so it stops coming back first. Best effort, like failLetter.
 */
async function countFailedTry(db, letter, from, error) {
  const tries = Number(letter.auto_attempts ?? 0) + 1;
  const patch =
    tries >= MAX_AUTO_TRIES
      ? { auto_attempts: tries, status: "failed", status_detail: `Gave up after ${MAX_AUTO_TRIES} automatic tries: ${shortReason(error, 280)}` }
      : { auto_attempts: tries };
  try {
    await advance(db, letter.id, from, patch);
  } catch (failure) {
    console.error("Letters: couldn't count the failed try:", errorMessage(failure));
  }
}

async function callsToday(db) {
  const { data } = check(await db.from("outreach_ai_usage").select("calls").eq("day", todayUtc()).maybeSingle());
  return Number(data?.calls ?? 0);
}

/**
 * The letter the next pass should work on (status new or researched). The automatic pass leaves out a letter that has used up its tries
 * and takes the ones that have failed least often first (then the oldest), so a letter that keeps failing goes to the back of the queue.
 * Someone pressing Run now gets the oldest waiting letter, whatever its tries.
 */
async function oldestWaiting(db, automatic) {
  let query = db.from("outreach_letters").select("id, status, auto_attempts").in("status", ["new", "researched"]);
  if (automatic) query = query.lt("auto_attempts", MAX_AUTO_TRIES).order("auto_attempts", { ascending: true });
  const { data } = check(await query.order("created_at", { ascending: true }).limit(1));
  return data?.[0] ?? null;
}

/** Adds n model calls to today's count. Best effort: counting must never fail a letter, so it never throws. Returns today's total, or null. */
export async function countCall(db, n = 1) {
  try {
    const { data, error } = await db.rpc("outreach_ai_count", { p_n: n });
    return error || typeof data !== "number" ? null : data;
  } catch {
    return null;
  }
}

/** Model calls made by one action, counted in memory (onCall) and written once at the end (flush). */
function makeTally(db) {
  const tally = {
    calls: 0,
    written: 0,
    onCall: () => {
      tally.calls++;
    },
    async flush() {
      const pending = tally.calls - tally.written;
      if (pending <= 0) return;
      tally.written = tally.calls;
      await countCall(db, pending);
    },
  };
  return tally;
}

/** Writes the count out without ever failing the action that made the calls: its own result is what the caller needs. */
async function flushQuietly(tally) {
  try {
    await tally.flush();
  } catch (error) {
    console.error("Letters: couldn't write the model call count:", errorMessage(error));
  }
}

const modelsOf = (cfg) => [cfg.model, ...(Array.isArray(cfg.fallback_models) ? cfg.fallback_models : [])];
const askWith = (env, deadline, tally, passes) => (args) => askJson(env, { ...args, deadline, passes, onCall: () => tally.onCall() });

/** The prospect's own name as a recipient, or null when the prospect has no first name. */
function prospectRecipient(prospect) {
  const name = (value) => cleanText(clip(String(value ?? "").trim(), 40)).trim();
  const firstName = name(prospect.first_name);
  if (!firstName) return null;
  return { firstName, lastName: name(prospect.last_name), role: "", source: "prospect" };
}

// ─── research ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Reads the prospect's website (and Companies House when the prospect has a company_number), keeps what can be checked, and moves the
 * letter to researched, no_facts or inactive. A prospect with no usable website makes it failed. A site that didn't answer just
 * now (down, slow, rate limiting) leaves the letter as it was and throws HttpError 502 kind "site".
 * opts: { deadline, cfg (settings already read), tally (the caller counts the model calls), passes (how often to go through the model list),
 *         auto (the automatic pass is asking: it counts the letter's failed tries itself, so a failure doesn't mark the letter failed here) }
 */
export async function researchOne(env, db, id, opts = {}) {
  requireKey(env);
  const deadline = opts.deadline ?? Date.now() + UI_DEADLINE_MS;
  const [cfg, letter] = await Promise.all([opts.cfg ?? settings(db), letterById(db, id)]);
  if (!RESEARCH_FROM.includes(letter.status)) throw new HttpError(409, "This letter has already been researched.");
  const prospect = letter.prospect;
  if (!String(prospect?.website ?? "").trim()) {
    return advance(db, id, [letter.status], { status: "failed", status_detail: "The prospect has no website." }, letter.updated_at);
  }
  if (!siteUrl(prospect.website)) {
    return advance(db, id, [letter.status], { status: "failed", status_detail: "The prospect's website isn't a public web address." }, letter.updated_at);
  }

  const tally = opts.tally ?? makeTally(db);
  try {
    const companyNumber = String(prospect.fields?.company_number ?? "").trim().toUpperCase();
    const [found, register] = await Promise.all([
      research({ company: prospect.company, website: prospect.website }, { models: modelsOf(cfg), ask: askWith(env, deadline, tally, opts.passes), deadline }),
      lookupCompany(companyNumber, { deadline }).catch(() => null),
    ]);
    if (found.transient) throw new HttpError(502, "The website didn't answer just now. Try again in a few minutes.", "site");

    let address = found.address ? { ...found.address, source: "website" } : null;
    if (!address && register?.office) {
      const postalCode = await validatePostcode(register.office.postalCode);
      if (postalCode) address = { ...register.office, postalCode, country: "GB", source: "companies_house", url: register.url };
    }
    const fromSite = found.founder ? { ...found.founder, source: "website" } : null;
    const fromRegister = register?.soleDirector ? { ...register.soleDirector, source: "companies_house", url: register.url } : null;
    const recipient = fromSite ?? fromRegister ?? prospectRecipient(prospect);

    const status = register?.active === false ? "inactive" : !found.ok ? "no_facts" : "researched";
    const detail =
      status === "inactive" ? "Companies House lists the company as not active."
      : status === "no_facts" ? (found.reason === "website could not be read" ? "The website couldn't be read." : "Nothing on the website could be checked word for word.")
      : null;

    return await advance(
      db,
      id,
      [letter.status],
      {
        status,
        status_detail: detail,
        facts: found.facts ?? [],
        recipient,
        address,
        pages: found.pages ?? [],
        researched_at: nowIso(),
        auto_attempts: 0,
      },
      letter.updated_at,
    );
  } catch (error) {
    // A failure nobody expected (not an HttpError, which says what happened and leaves the letter alone) writes the letter off when a person
    // asked for the research. The automatic pass counts its tries instead.
    if (!opts.auto && !(error instanceof HttpError) && !isSystemic(error)) {
      await failLetter(db, id, [letter.status], `Research failed: ${shortReason(error, 280)}`);
    }
    throw error;
  } finally {
    if (!opts.tally) await flushQuietly(tally);
  }
}

// ─── writing ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The email draft, as the columns to store. A failure here never fails the letter: it is stored as a problem on the email (unless mustWork). The draft is
 * new, so a copy of an older one in the prospect's fields is no longer the one on the page: email_used_at is cleared.
 */
async function draftEmail({ company, founder, facts, sender, models, ask, mustWork = false }) {
  try {
    if (requestsLeft() < 6) throw new Error("this run has no outgoing requests left");
    const mail = await writeEmail({ company, founder, facts, sender, models, ask });
    const subject = clip(mail.subject, MAX_SUBJECT);
    const body = clip(mail.body, MAX_EMAIL_BODY);
    const problems =
      subject === mail.subject && body === mail.body ? mail.problems : emailProblems(subject, body, { facts, senderName: sender.name, senderCompany: sender.company });
    return { email_subject: subject || null, email_body: body || null, email_problems: problems, email_used_at: null };
  } catch (error) {
    if (mustWork) throw error;
    return { email_subject: null, email_body: null, email_problems: [`email draft failed: ${shortReason(error)}`], email_used_at: null };
  }
}

/**
 * Writes the drafts from the researched facts, checks them against the house rules and saves them.
 *   the email           always, unless it has been approved (what was approved is what is sent) or only the letter was asked for
 *   the printed letter  when it was asked for, or when the settings say every prospect gets one (write_letters) and there is an address.
 *                       It is saved as written, or needs_edit when it still breaks a rule; its review is cleared, so it is looked at again.
 * With no printed letter the row becomes drafted (or keeps its status, when an older letter is already there).
 * opts: { deadline, cfg, tally, passes } as for researchOne; only: "email" | "letter" for just that one
 */
export async function writeOne(env, db, id, opts = {}) {
  requireKey(env);
  const deadline = opts.deadline ?? Date.now() + UI_DEADLINE_MS;
  const [cfg, letter] = await Promise.all([opts.cfg ?? settings(db), letterById(db, id)]);
  const only = opts.only ?? null;
  if (!(only === "email" ? WRITE_EMAIL_FROM : WRITE_FROM).includes(letter.status)) throw new HttpError(409, "Research this one first.");
  const approvedEmail = letter.email_review === "approved";
  if (only === "email" && approvedEmail) throw new HttpError(409, "This email is approved. Take it back before rewriting it.");
  if (only === "letter" && !letter.address) throw new HttpError(409, "No postal address was found, so a printed letter can't be sent.", "letter");
  const wantLetter = only === "letter" || (only !== "email" && Boolean(cfg.write_letters) && Boolean(letter.address));
  // Asked for just the printed letter, a prospect with no email draft still gets one: the draft is what the rest of the page works with.
  const wantEmail = !approvedEmail && (only !== "letter" || !letter.email_body);
  const senderName = String(cfg.sender_name ?? "").trim();
  if (!senderName) throw new HttpError(400, "Set the sender's name in Outreach settings first.");
  const facts = Array.isArray(letter.facts) ? letter.facts : [];
  // kind "letter": not somebody else's change (the other 409s). This letter can't be written as it is, so the automatic pass counts it as a failed try.
  if (!facts.length) throw new HttpError(409, "This letter has no researched details to write from. Research it again.", "letter");

  const sender = { name: senderName, company: String(cfg.sender_company ?? "").trim() };
  const models = modelsOf(cfg);
  const company = String(letter.prospect?.company ?? "").trim();
  const tally = opts.tally ?? makeTally(db);
  const ask = askWith(env, deadline, tally, opts.passes);
  try {
    const patch = { written_at: nowIso(), auto_attempts: 0 };
    // With no letter to save, a failed email is a failed run, not a problem to store: the error reaches whoever asked, and the row stays as it was.
    if (wantEmail) Object.assign(patch, await draftEmail({ company, founder: letter.recipient, facts, sender, models, ask, mustWork: !wantLetter }));
    if (wantLetter) {
      const drafted = await writeLetter({ company, founder: letter.recipient, facts, sender, models, ask });
      const body = clip(drafted.letter, MAX_BODY);
      const problems = body === drafted.letter ? drafted.problems : letterProblems(body, { facts, senderName });
      Object.assign(patch, {
        body,
        problems,
        status: problems.length ? "needs_edit" : "written",
        landing_url: landingUrl(cfg.landing_url, { slug: letter.slug, campaign: cfg.campaign }),
        reviewed_by: null,
        reviewed_at: null,
      });
    } else if (letter.status === "researched") {
      patch.status = "drafted";
    }
    return await advance(db, id, [letter.status], patch, letter.updated_at);
  } finally {
    if (!opts.tally) await flushQuietly(tally);
  }
}

// ─── editing ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

const given = (value) => value !== undefined && value !== null;

/**
 * Saves a person's edit. `body` is the letter text: it is checked again, the letter goes back to written or needs_edit, and approval is
 * cleared. email_subject and email_body edit the email draft: only its problems are recomputed, the letter's status is left alone, and
 * when the text of the draft changes email_used_at is cleared (the copy in the prospect's fields is no longer this one).
 * Send only what changed. Text is saved as typed (up to 2000 / 200 / 3000 characters); the problems list is what tells the person what to fix.
 */
export async function editOne(db, id, edit = {}) {
  const [cfg, letter] = await Promise.all([settings(db), letterById(db, id)]);
  if (!EDIT_FROM.includes(letter.status)) throw new HttpError(409, "This letter can't be edited any more.");
  if (letter.email_review === "approved" && (given(edit.email_subject) || given(edit.email_body))) {
    throw new HttpError(409, "This email is approved. Take it back before changing it.");
  }
  const patch = {};

  if (given(edit.body)) {
    if (typeof edit.body !== "string") throw new HttpError(400, "Send the letter's new text as body.");
    const text = cleanText(edit.body).replace(/\r/g, "").trim();
    if (text.length > MAX_BODY) throw new HttpError(400, "That letter is too long.");
    const problems = letterProblems(text, { facts: letter.facts, senderName: cfg.sender_name });
    Object.assign(patch, { body: text, problems, status: problems.length ? "needs_edit" : "written", reviewed_by: null, reviewed_at: null });
  }

  if (given(edit.email_subject) || given(edit.email_body)) {
    for (const field of ["email_subject", "email_body"]) {
      if (given(edit[field]) && typeof edit[field] !== "string") throw new HttpError(400, `Send ${field} as text.`);
    }
    const subject = given(edit.email_subject) ? cleanText(edit.email_subject).replace(/\s+/g, " ").trim() : String(letter.email_subject ?? "");
    const body = given(edit.email_body) ? cleanText(edit.email_body).replace(/\r/g, "").trim() : String(letter.email_body ?? "");
    if (subject.length > MAX_SUBJECT) throw new HttpError(400, `That email subject is too long (max ${MAX_SUBJECT} characters).`);
    if (body.length > MAX_EMAIL_BODY) throw new HttpError(400, `That email is too long (max ${MAX_EMAIL_BODY} characters).`);
    if (!subject && !body) {
      Object.assign(patch, { email_subject: null, email_body: null, email_problems: [] });
    } else {
      const problems = emailProblems(subject, body, { facts: letter.facts, senderName: cfg.sender_name, senderCompany: cfg.sender_company });
      Object.assign(patch, { email_subject: subject, email_body: body, email_problems: problems });
    }
    if (subject !== String(letter.email_subject ?? "") || body !== String(letter.email_body ?? "")) patch.email_used_at = null;
  }

  if (!Object.keys(patch).length) throw new HttpError(400, "Send the letter's new text as body, or email_subject / email_body.");
  return advance(db, id, [letter.status], patch, letter.updated_at);
}

// ─── the automatic pass ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Why a pass should do nothing right now, or null when it should go ahead. Throws ConfigError when the Worker has no OpenRouter key. */
async function reasonNotToRun(env, db, cfg, manual, autopilot) {
  if (!manual && !autopilot && !cfg.auto_write) return "auto_write is off";
  requireKey(env);
  if (!String(cfg.sender_name ?? "").trim()) return "the sender's name isn't set in letter settings";
  if (requestsLeft() < MIN_PASS_REQUESTS) return "not enough outgoing requests left in this run";
  if ((await callsToday(db)) >= cfg.daily_ai_limit) return "daily limit";
  return null;
}

/** After an error the automatic pass waits (see BACKOFF_MS). Reads the state only: the wait itself is not written down anywhere. */
async function backoffReason(db) {
  const { data } = check(await db.from("outreach_letter_state").select("last_run_at, last_error").eq("id", true).maybeSingle());
  const lastRun = Date.parse(data?.last_run_at ?? "");
  return data?.last_error && Number.isFinite(lastRun) && Date.now() - lastRun < BACKOFF_MS ? "backing off after an error" : null;
}

/**
 * One pass: research and write the oldest waiting letter (status new or researched). Run by the schedule when auto_write is on, and by
 * "Run now" (manual: true, which ignores auto_write and the wait after an error). Returns { researched, written, failed, skipped, calls }
 * (counts of letters, and of model calls), plus `error` when something that isn't the letter's fault stopped it (or, for Run now, when no
 * model could handle the letter or its site didn't answer: the person is told, but it isn't recorded as a run error); or { skipped: "<why>" }
 * when it did nothing ("busy", "auto_write is off", "daily limit", "nothing to do", "backing off after an error", ...).
 *
 * The automatic pass differs from Run now in three ways. It goes through the model list once, not twice, so an outage costs it one request
 * per model. After an error it waits 10 minutes (it reads outreach_letter_state first and writes nothing for the skip). And it counts the
 * tries a letter fails for its own reasons (auto_attempts): it takes the letters with the fewest failed tries first, and after 3 failed
 * tries marks the letter failed, so a letter that no model can handle can't hold up the rest of the queue. Failures that aren't the
 * letter's (see isSystemic) never count.
 *
 * The lease (outreach_letters_claim, 240 s) is taken next, so two passes never write the same letter. From then on
 * outreach_letters_finish always runs, whatever happens, which releases the lease and records the result (even "auto_write is off", so the
 * page can tell that the schedule is alive). A pass that couldn't take the lease records nothing: the run that holds it will.
 *
 * options: { manual, autopilot (the autopilot is on, which writes whatever auto_write says), deadline, keepBudget (the caller opened this run's request count with withBudget: don't start it again), db (tests) }
 */
export async function runLettersPass(env, { manual = false, autopilot = false, deadline, keepBudget = false, db: injectedDb } = {}) {
  const db = injectedDb ?? serviceClient(env);
  const until = deadline ?? Date.now() + (manual ? UI_DEADLINE_MS : CRON_DEADLINE_MS);

  if (!manual) {
    const wait = await backoffReason(db);
    if (wait) return { skipped: wait };
  }
  const { data: claimed } = check(await db.rpc("outreach_letters_claim", { p_seconds: LEASE_SECONDS }));
  if (!claimed) return { skipped: "busy" };
  // Only a run that holds the lease starts its count again: one that was refused must not reset another run's.
  if (!keepBudget) startBudget(env);

  const summary = { researched: 0, written: 0, failed: 0, skipped: 0, calls: 0 };
  const tally = makeTally(db);
  const passes = manual ? 2 : 1;
  let waiting = null;
  let step = "research";
  let reason = null;
  let fatal = null;
  let shown = null;
  try {
    const cfg = await settings(db);
    reason = await reasonNotToRun(env, db, cfg, manual, autopilot);
    if (!reason) {
      waiting = await oldestWaiting(db, !manual);
      if (!waiting) reason = "nothing to do";
    }
    if (waiting) {
      let status = waiting.status;
      if (status === "new") {
        const row = await researchOne(env, db, waiting.id, { deadline: until, cfg, tally, passes, auto: !manual });
        status = row.status;
        // The research worked (whatever it found), so the letter's earlier failed tries are behind it.
        waiting.auto_attempts = 0;
        if (status === "researched") summary.researched++;
        else if (status === "failed") summary.failed++;
        else summary.skipped++;
      }
      if (status === "researched") {
        step = "write";
        if (until - Date.now() < MIN_WRITE_MS || requestsLeft() < MIN_WRITE_REQUESTS) {
          summary.skipped++;
        } else {
          await writeOne(env, db, waiting.id, { deadline: until, cfg, tally, passes });
          summary.written++;
        }
      }
    }
  } catch (error) {
    if (!waiting || isSystemic(error)) {
      // Nothing wrong with a letter: the database, a missing key, a model outage. The letter stays as it was.
      fatal = shortReason(error, 300);
    } else if (manual && error instanceof HttpError && (error.status === 502 || error.kind === "letter")) {
      // Run now tells the person why no model gave anything usable (or the site didn't answer, or the letter has nothing to write from). That is
      // about this letter: it is not an error that makes the schedule wait, and the letter and its automatic tries are left alone.
      shown = shortReason(error, 300);
    } else if (error instanceof HttpError && (error.status === 409 || error.status === 404) && error.kind !== "letter") {
      // Someone else moved the letter first, or deleted it: nothing to report.
      summary.skipped++;
    } else {
      summary.failed++;
      const from = step === "write" ? ["researched"] : [waiting.status];
      if (!manual) await countFailedTry(db, waiting, from, error);
      // A person's Run now writes a letter off for something unexpected, as the page's own Write button does.
      else if (step === "write" && !(error instanceof HttpError)) await failLetter(db, waiting.id, from, `Writing failed: ${shortReason(error, 280)}`);
    }
  } finally {
    summary.calls = tally.calls;
    if (fatal || shown) summary.error = fatal ?? shown;
    if (reason) summary.reason = reason;
    await flushQuietly(tally);
    try {
      check(await db.rpc("outreach_letters_finish", { p_summary: summary, p_error: fatal }));
    } catch (error) {
      console.error("Letters: couldn't release the lease:", errorMessage(error));
    }
  }
  if (reason) return { skipped: reason };
  return summary;
}
