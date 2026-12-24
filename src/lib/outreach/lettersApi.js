import { supabase } from "../../supabase";
import { callWorker } from "../workerApi";

// Browser-side reads and writes for Marketing › Outreach › Letters, made as the signed-in person: row level security
// (supabase/migrations/0086_outreach_letters.sql) keeps it to people with the Outreach tab. Reading, and the small changes
// (start letters, approve or reject, mark posted, use the email draft, the settings) go straight to the database. Anything that
// reads a website or calls a model runs in the Worker (POST /api/outreach), because that is where the keys are.

// PostgREST gives back at most this many rows a request, so a longer list is read in pages.
const ROWS_PER_REQUEST = 1000;
const MAX_ROWS = 20000;

// The columns the Letters screen draws, searches or sends back; the rest of a row is never shown, so it is not read.
export const LETTER_FIELDS =
  "id, prospect_id, slug, code, status, status_detail, facts, recipient, address, pages, body, problems, email_subject, email_body, email_problems, email_used_at, email_review, email_auto_approved, landing_url, seed, reviewed_at, posted_at, scan_count, last_scan_at, updated_at";
export const LETTER_COLUMNS = `${LETTER_FIELDS}, prospect:outreach_prospects(id, company, email, website)`;

// The columns the database lets an admin change on the settings row.
export const SETTING_COLUMNS = [
  "model",
  "fallback_models",
  "campaign",
  "landing_url",
  "scan_base_url",
  "qr_mode",
  "qr_url",
  "sender_name",
  "sender_company",
  "hand_style",
  "ink",
  "page_size",
  "write_emails",
  "write_letters",
  "auto_write",
  "daily_ai_limit",
];

const SETTING_PROBLEMS = {
  model: "The model name isn't allowed. Use an id from OpenRouter, for example google/gemma-4-31b-it:free.",
  fallback_models: "The fallback models aren't allowed. Use up to four OpenRouter ids, separated by commas.",
  campaign: "The campaign name can only use lower case letters, numbers and dashes, up to 40 characters.",
  landing_url: "The landing page address must start with https:// and contain {slug}.",
  scan_base_url: "The scan address must start with https:// and have no path, for example https://kazimfg.com.np.",
  qr_mode: "That QR code choice isn't allowed. Choose one QR code on every letter, or a different one on each letter.",
  qr_url: "The QR code address must start with https://, have no spaces and be at most 400 characters.",
  sender_name: "The sender's name is too long. Use 80 characters at most.",
  sender_company: "The company name is too long. Use 80 characters at most.",
  hand_style: "That handwriting style isn't allowed.",
  ink: "The ink must be blue or black.",
  page_size: "The page size must be A5 or A4.",
  daily_ai_limit: "The daily limit must be a whole number from 1 to 20,000.",
};

function fail(error, fallback) {
  if (!error) return;
  const message = String(error.message ?? "");
  if (error.code === "42501") throw new Error("Your account doesn't have permission to do that.");
  if (["42P01", "42883", "PGRST205", "PGRST202"].includes(error.code)) {
    throw new Error("Letters isn't set up yet. The database change 0086_outreach_letters hasn't been applied.");
  }
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  throw new Error(message || fallback);
}

const callFunction = (body) => callWorker("/api/outreach", body, { page: "Outreach" });

async function workerLetter(body) {
  const data = await callFunction(body);
  if (data?.ok === false) throw new Error(typeof data.error === "string" && data.error ? data.error : "That didn't work. Try again.");
  return data;
}

/** The day the free model allowance is counted by (UTC, as the database counts it). */
export const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);

/**
 * Makes a row safe to draw: lists are lists and the prospect is an object or null, whatever the database or the Worker sent.
 * Nothing else in the screen has to check for a missing `facts` or `problems`.
 */
export function normaliseLetter(row) {
  const list = (value) => (Array.isArray(value) ? value : []);
  return {
    ...row,
    facts: list(row.facts).filter((fact) => fact && typeof fact === "object"),
    problems: list(row.problems).filter((item) => typeof item === "string" && item),
    email_problems: list(row.email_problems).filter((item) => typeof item === "string" && item),
    pages: list(row.pages).filter((item) => typeof item === "string" && item),
    prospect: row.prospect && typeof row.prospect === "object" ? row.prospect : null,
  };
}

/** Puts the part of a letter the Worker sends back over the whole row already on screen. */
export const mergeLetter = (current, update) => normaliseLetter({ ...current, ...update });

// --- keeping what is on screen when an answer lands late -------------------------------------------
// A full reload takes a while and shows the database as it was when it was asked for. A person may approve a letter, or the run may finish
// one, before it lands. The database sets `updated_at` on every change to a letter (and to the settings), so a row already on screen that is
// newer than the one that just arrived is the one to keep.

const changedAt = (row) => {
  const time = Date.parse(row?.updated_at ?? "");
  return Number.isNaN(time) ? null : time;
};

/** True when `row` was changed in the database after `other`. A row with no time is never newer, so an answer without one wins. */
export function isNewer(row, other) {
  const a = changedAt(row);
  const b = changedAt(other);
  return a !== null && b !== null && a > b;
}

/** Puts a part of a letter over its row, unless the row on screen is already newer than that answer. */
export const patchRows = (letters, update) => letters.map((row) => (row.id === update.id && !isNewer(row, update) ? mergeLetter(row, update) : row));

/** Swaps in rows just read from the database, except where the row on screen is newer. Rows that were not read stay as they are. */
export function mergeRows(letters, fresh) {
  const byId = new Map(fresh.map((row) => [row.id, row]));
  return letters.map((row) => {
    const next = byId.get(row.id);
    return next && !isNewer(row, next) ? next : row;
  });
}

/**
 * A whole new read (`loadLetters()`) laid over what is on screen. The letters are the new read's (new ones are added, ones the database no
 * longer has are dropped) except where the row on screen is newer. The counts and the state are the new read's. The settings follow the
 * same rule as a letter, so a late read can't undo a save.
 */
export function mergeSnapshot(current, next) {
  if (!current) return next;
  const mine = new Map(current.letters.map((row) => [row.id, row]));
  return {
    ...next,
    letters: next.letters.map((row) => (mine.has(row.id) && isNewer(mine.get(row.id), row) ? mine.get(row.id) : row)),
    settings: isNewer(current.settings, next.settings) ? current.settings : next.settings,
  };
}

/** Puts what the run kept (letter id -> the part of the letter the Worker sent) over any row that is older than it. */
export function applyPatches(letters, patches) {
  if (!patches.size) return letters;
  return letters.map((row) => {
    const patch = patches.get(row.id);
    return patch && isNewer(patch, row) ? mergeLetter(row, patch) : row;
  });
}

async function readAllLetters() {
  const rows = [];
  let total = Infinity;
  // The server may cap a page below ROWS_PER_REQUEST, so the next page starts after what has really arrived and the loop ends on the count.
  while (rows.length < total && rows.length < MAX_ROWS) {
    const { data, error, count } = await supabase
      .from("outreach_letters")
      .select(LETTER_COLUMNS, { count: "exact" })
      .order("updated_at", { ascending: false })
      .order("id")
      .range(rows.length, rows.length + ROWS_PER_REQUEST - 1);
    fail(error, "Couldn't load the letters");
    total = count ?? 0;
    if (!data?.length) break;
    rows.push(...data);
  }
  // A letter that changed while the pages were being read can turn up twice.
  const seen = new Set();
  return rows.filter((row) => !seen.has(row.id) && seen.add(row.id)).map(normaliseLetter);
}

/**
 * Everything the Letters screen draws: the letters (newest change first), the one settings row, today's AI calls, the state of the
 * automatic run, and how many prospects have a website (the ones a letter could be started for).
 */
export async function loadLetters() {
  const [letters, settings, usage, state, eligible] = await Promise.all([
    readAllLetters(),
    supabase.from("outreach_letter_settings").select("*").eq("id", true).maybeSingle(),
    supabase.from("outreach_ai_usage").select("day, calls").eq("day", utcDay()).maybeSingle(),
    supabase.from("outreach_letter_state").select("last_run_at, last_run_summary, last_error").eq("id", true).maybeSingle(),
    // The same prospects the start function skips by status; the do-not-contact list is checked by the database itself.
    supabase
      .from("outreach_prospects")
      .select("id", { count: "exact", head: true })
      .not("website", "is", null)
      .neq("website", "")
      .not("status", "in", "(customer,not_interested,bounced,unsubscribed)"),
  ]);
  for (const result of [settings, usage, state, eligible]) fail(result.error, "Couldn't load the letters");
  if (!settings.data) throw new Error("The letter settings are missing. Has the database change 0086_outreach_letters been applied?");
  return {
    letters,
    settings: settings.data,
    aiToday: { day: usage.data?.day ?? utcDay(), calls: usage.data?.calls ?? 0 },
    state: state.data ?? null,
    prospectsWithWebsite: eligible.count ?? 0,
  };
}

/** The one settings row, read on its own (the page reads it again right before it draws something to print). */
export async function loadLetterSettings() {
  const { data, error } = await supabase.from("outreach_letter_settings").select("*").eq("id", true).maybeSingle();
  fail(error, "Couldn't read the letter settings");
  if (!data) throw new Error("The letter settings are missing. Has the database change 0086_outreach_letters been applied?");
  return data;
}

/** Reads these letters again (after the database changed them), 100 at a time so the address stays short. */
export async function loadLettersByIds(ids) {
  const rows = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from("outreach_letters").select(LETTER_COLUMNS).in("id", ids.slice(i, i + 100));
    fail(error, "Couldn't read the letters again");
    rows.push(...(data ?? []));
  }
  return rows.map(normaliseLetter);
}

/** Starts a letter for each of these prospects, or for every prospect with a website when `prospectIds` is null. Returns how many were started. */
export async function addLetters(prospectIds = null) {
  const { data, error } = await supabase.rpc("outreach_letters_add", { p_prospects: prospectIds });
  fail(error, "Couldn't start the letters");
  return data ?? 0;
}

/** Approves or rejects letters. Returns how many changed: the database leaves out any that aren't allowed to move. */
export async function reviewLetters(ids, approve) {
  const { data, error } = await supabase.rpc("outreach_letters_review", { p_letters: ids, p_approve: approve });
  fail(error, "Couldn't update those letters");
  return data ?? 0;
}

/** After the letters are posted. `posted = false` puts them back to approved. Returns how many changed. */
export async function markLettersPosted(ids, posted = true) {
  const { data, error } = await supabase.rpc("outreach_letters_mark_posted", { p_letters: ids, p_posted: posted });
  fail(error, posted ? "Couldn't mark those letters as posted" : "Couldn't undo that");
  return data ?? 0;
}

/**
 * Copies the letter's clean email draft into the prospect's fields (ai_subject and ai_body), so a sequence email written with
 * {{ai_subject}} and {{ai_body}} sends it. Resolves to false when there was nothing clean to copy.
 */
export async function useLetterEmail(id) {
  const { data, error } = await supabase.rpc("outreach_letter_use_email", { p_letter: id });
  fail(error, "Couldn't copy the email draft");
  return data === true;
}

/** Saves changes to the one settings row (admins only). Resolves to the row as saved. */
export async function saveLetterSettings(patch) {
  const row = Object.fromEntries(SETTING_COLUMNS.filter((key) => key in patch).map((key) => [key, patch[key]]));
  if (!Object.keys(row).length) throw new Error("There is nothing to save.");
  const { data, error } = await supabase.from("outreach_letter_settings").update(row).eq("id", true).select("*").maybeSingle();
  if (error?.code === "23514") {
    const column = /outreach_letter_settings_([a-z_]+)_check/.exec(String(error.message ?? ""))?.[1];
    throw new Error(SETTING_PROBLEMS[column] ?? "One of the settings isn't allowed. Check the addresses, names and numbers.");
  }
  // The two QR settings are columns added by database change 0089: before it is applied, saving them is refused by name.
  if (["42703", "PGRST204"].includes(error?.code) && /qr_(mode|url)/.test(String(error.message ?? ""))) {
    throw new Error("Choosing the QR code needs the database change 0089_outreach_letters_single_qr, which hasn't been applied yet.");
  }
  fail(error, "Couldn't save the settings");
  // Row level security drops an update from someone who isn't an admin without an error, so an empty answer means it didn't happen.
  if (!data) throw new Error("Only admins can change these settings.");
  return data;
}

// --- the Worker: reads websites and calls the model ----------------------------------------------

/** Reads the prospect's website and keeps the facts it can quote. Resolves to { ok, letter }. */
export const researchLetter = (id) => workerLetter({ action: "letter_research", id });

/** Writes the email draft (and the printed letter, when the settings want one). `only`: "email" or "letter" for just that one. Resolves to { ok, letter }. */
export const writeLetter = (id, only) => workerLetter({ action: "letter_write", id, only });

/** Saves edited text: `patch` is any of { body, email_subject, email_body }. The Worker checks it against the house rules. Resolves to { ok, letter }. */
export function editLetter(id, patch) {
  const changes = Object.fromEntries(["body", "email_subject", "email_body"].filter((key) => patch[key] !== undefined).map((key) => [key, patch[key]]));
  return workerLetter({ action: "letter_edit", id, ...changes });
}

/** Does one step of the automatic pass now (anyone with Edit on Outreach). Resolves to { ok, summary }. */
export const runLettersNow = () => workerLetter({ action: "letters_run" });

// --- addresses the page draws with ---------------------------------------------------------------

/** The address of the one QR code when the settings don't give one (the default of database change 0089). */
export const DEFAULT_QR_URL = "https://kazimanufacturing.com/?utm_source=letter&utm_campaign=letters";

/** "single" (one QR code on every letter) or "per_letter". A settings row from before database change 0089 has no mode, and is single. */
export const qrModeOf = (settings) => (settings?.qr_mode === "per_letter" ? "per_letter" : "single");

/**
 * The address the QR code on a letter holds. Single mode (the default): the one address from the settings, the same on every letter,
 * straight to the landing page; nothing is counted here. Per-letter mode: the scan address, then the letter's own code; it counts the scan
 * and forwards to the landing page.
 */
export function letterQrUrl(row, settings) {
  if (qrModeOf(settings) === "single") return String(settings?.qr_url || DEFAULT_QR_URL).trim();
  const base = String(settings?.scan_base_url ?? "").replace(/\/+$/, "");
  return base && row?.code ? `${base}/l/${row.code}` : "";
}

const longDate = (date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** The date written at the top of the letter: the day it was posted (so printing it again later doesn't change it), otherwise today. */
export function letterDateText(row, now = new Date()) {
  const posted = row?.status === "posted" && row.posted_at ? new Date(row.posted_at) : null;
  return longDate(posted && !Number.isNaN(posted.getTime()) ? posted : now);
}

/** What the handwriting drawing code wants for one letter. */
export const letterForRender = (row, settings) => ({
  body: row.body ?? "",
  seed: row.seed,
  qrUrl: letterQrUrl(row, settings),
  slug: row.slug,
  dateText: letterDateText(row),
});
