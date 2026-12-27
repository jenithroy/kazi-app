// The letters against the database: research one prospect, save a staff edit, and what the two share with local.js, which writes the drafts.
// Everything here runs with the service role, after the route checked who is asking.
//
//   new -> researched -> drafted                                                       an email draft, no printed letter (the usual way)
//                     -> written | needs_edit -> approved | rejected -> posted         with a printed letter (approving and posting are people's)
//   research can also end in no_facts or inactive (company dissolved), or failed. A missing postal address only rules out the printed letter.
//   The email draft has a review of its own (email_review, migration 0091): approved ones go into the autopilot's follow up.
//
// No AI service is called from here or anywhere on the server: the model is on the person's computer (OUTREACH_LOCAL_AI.md).
//
// Every function returns the letter row as the page needs it (LETTER_FIELDS). A move to the next status is optimistic (advance): it
// only happens if nobody else changed the letter since it was read, otherwise the caller gets a 409.
import { ConfigError } from "../crypto.js";
import { check, errorMessage, HttpError, serviceClient } from "../util.js";
import { lookupCompany } from "./companies-house.js";
import { research, siteUrl, validatePostcode } from "./research.js";
import { cleanText, emailProblems, letterProblems } from "./rules.js";

/** Cloudflare drops a proxied request after about 100 s without an answer, so a page action finishes well inside that. */
export const UI_DEADLINE_MS = 75_000;
// The queue gives up on a letter that fails this many times for its own reasons, so one bad letter can't hold up the others.
const MAX_AUTO_TRIES = 3;

export const MAX_BODY = 2000;
export const MAX_SUBJECT = 200;
export const MAX_EMAIL_BODY = 3000;

/** The columns of a letter the page shows: what every function here returns. */
export const LETTER_FIELDS =
  "id, status, status_detail, facts, recipient, address, pages, body, problems, email_subject, email_body, email_problems, email_used_at, email_review, email_auto_approved, landing_url, researched_at, written_at, reviewed_at, updated_at";
const LETTER_WITH_PROSPECT = `${LETTER_FIELDS}, slug, auto_attempts, prospect:outreach_prospects(id, company, email, website, first_name, last_name, fields)`;

export const RESEARCH_FROM = ["new", "failed", "no_facts", "no_address"];
export const WRITE_FROM = ["researched", "drafted", "written", "needs_edit", "rejected"];
// A new email draft leaves the printed letter alone, so it can be asked for after that was approved or posted too.
export const WRITE_EMAIL_FROM = [...WRITE_FROM, "approved", "posted"];
const EDIT_FROM = ["drafted", "written", "needs_edit", "rejected", "approved"];

const nowIso = () => new Date().toISOString();

/** The first `max` characters of a text, without half of a surrogate pair at the end (cleanText would turn that into a replacement character). */
export function clip(text, max) {
  const value = String(text ?? "");
  if (value.length <= max) return value;
  const last = value.charCodeAt(max - 1);
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}
export const shortReason = (error, max = 140) => cleanText(clip(errorMessage(error).replace(/\s+/g, " ").trim(), max)) || "unknown error";

/**
 * Failures that aren't the letter's fault: postcodes.io down (a 502 of kind "busy"), a setting that is missing, or the invocation running out
 * of outgoing requests. A letter isn't marked failed for these, so one outage can't turn a whole queue into failed letters.
 * A 502 of kind "site" (the prospect's website didn't answer just now) is about the letter, and counts against its tries.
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

/** The settings as they apply to one brand: what is written for it is signed with the name of the account that emails it. */
export async function signedFor(db, cfg, letter) {
  // Errors are left alone: until migration 0092 a brand has no account, and the name in Settings stands.
  const { data: prospect } = await db.from("outreach_prospects").select("mailbox_id").eq("id", letter.prospect?.id).maybeSingle();
  if (!prospect?.mailbox_id) return cfg;
  const { data: mailbox } = await db.from("outreach_mailboxes").select("from_name").eq("id", prospect.mailbox_id).maybeSingle();
  const name = String(mailbox?.from_name ?? "").trim();
  return name ? { ...cfg, sender_name: name } : cfg;
}

export async function letterById(db, id) {
  const { data } = check(await db.from("outreach_letters").select(LETTER_WITH_PROSPECT).eq("id", id).maybeSingle());
  if (!data) throw new HttpError(404, "That letter no longer exists.");
  return data;
}

/**
 * Moves a letter on only if nobody else changed it since it was read: its status must still be one of `from`, and (when `updatedAt` is
 * given, as it is wherever the letter was read first) its updated_at must be the one that was read, so a slow rewrite can't overwrite
 * an edit made meanwhile. Returns the row.
 */
export async function advance(db, id, from, patch, updatedAt) {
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
 * The queue's try on a letter failed for a reason that is about that letter: count it, and after MAX_AUTO_TRIES mark the letter
 * failed with the reason, so it stops coming back first. Best effort, like failLetter.
 */
export async function countFailedTry(db, letter, from, error) {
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

/**
 * The letter to work on next (status new or researched). A letter that has used up its tries is left out, and the ones that have failed
 * least often come first (then the oldest), so a letter that keeps failing goes to the back of the queue.
 */
export async function oldestWaiting(db) {
  const query = db.from("outreach_letters").select("id, status, auto_attempts").in("status", ["new", "researched"]).lt("auto_attempts", MAX_AUTO_TRIES);
  const { data } = check(await query.order("auto_attempts", { ascending: true }).order("created_at", { ascending: true }).limit(1));
  return data?.[0] ?? null;
}

/** The prospect's own name as a recipient, or null when the prospect has no first name. */
export function prospectRecipient(prospect) {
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
 * opts: { deadline, ask (answers researchAsk: the model's answer, already received), pages (the pages that question was about, so the
 *         site isn't read again) }
 */
export async function researchOne(env, db, id, opts = {}) {
  const deadline = opts.deadline ?? Date.now() + UI_DEADLINE_MS;
  const letter = await letterById(db, id);
  if (!RESEARCH_FROM.includes(letter.status)) throw new HttpError(409, "This letter has already been researched.");
  const prospect = letter.prospect;
  if (!String(prospect?.website ?? "").trim()) {
    return advance(db, id, [letter.status], { status: "failed", status_detail: "The prospect has no website." }, letter.updated_at);
  }
  if (!siteUrl(prospect.website)) {
    return advance(db, id, [letter.status], { status: "failed", status_detail: "The prospect's website isn't a public web address." }, letter.updated_at);
  }

  try {
    const companyNumber = String(prospect.fields?.company_number ?? "").trim().toUpperCase();
    const [found, register] = await Promise.all([
      research({ company: prospect.company, website: prospect.website }, { ask: opts.ask, pagesImpl: opts.pages && (async () => opts.pages), deadline }),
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
    // A failure nobody expected (not an HttpError, which says what happened and leaves the letter alone) writes the letter off.
    if (!(error instanceof HttpError) && !isSystemic(error)) {
      await failLetter(db, id, [letter.status], `Research failed: ${shortReason(error, 280)}`);
    }
    throw error;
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
  const [shared, letter] = await Promise.all([settings(db), letterById(db, id)]);
  const cfg = await signedFor(db, shared, letter);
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
