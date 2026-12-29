import { supabase } from "../../supabase";
import { getProspect, listMailboxes, mailboxSentCounts } from "./api";
import { LETTER_FIELDS, loadLetterSettings, normaliseLetter } from "./lettersApi";
import { firstRows } from "./rows";

// Reads and writes for the one Outreach page (components/outreach/OutreachBoard.jsx), made as the signed-in person. Where each prospect stands is
// worked out by the database (the outreach_pipeline view, migration 0091), so the page, its counts and the autopilot can't disagree.

export const PIPELINE_PAGE = 25;

function fail(error, fallback) {
  if (!error) return;
  if (error.code === "42501") throw new Error(/edit access/.test(error.message ?? "") ? error.message : "Your account doesn't have permission to do that.");
  if (["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(error.code)) {
    throw new Error("This page needs the latest database update: apply supabase/migrations/0092_outreach_accounts.sql (see OUTREACH.md).");
  }
  throw new Error(error.message || fallback);
}

/** Everything above the list: the switch, the counts, the mailboxes and what they sent, the settings and the mail schedule's state. */
export async function loadBoard() {
  const [autopilot, counts, mailboxes, sent, settings, worker] = await Promise.all([
    supabase.from("outreach_autopilot").select("*").eq("id", true).maybeSingle(),
    supabase.rpc("outreach_pipeline_counts_by_mailbox"),
    listMailboxes(),
    mailboxSentCounts(),
    loadLetterSettings(),
    supabase.from("outreach_worker_state").select("last_run_at, last_error").maybeSingle(),
  ]);
  for (const result of [autopilot, counts, worker]) fail(result.error, "Couldn't load Outreach");
  return {
    autopilot: autopilot.data ?? { enabled: false, review_first: 20, review_all: false, sequence_id: null },
    countRows: counts.data ?? [],
    mailboxes,
    sent,
    settings,
    worker: worker.data,
  };
}

/** The first `limit` prospects in a stage, of one account or of all. Oldest first where someone has to work through them, latest change first elsewhere. */
export async function listStage(stage, { search = "", limit = PIPELINE_PAGE, account = "" } = {}) {
  return firstRows((from, size) => readStage(stage, { search, account, from, size }), limit, 1000);
}

async function readStage(stage, { search, account, from, size }) {
  let query = supabase
    .from("outreach_pipeline")
    .select("*", { count: "exact" })
    .range(from, from + size - 1);
  query = ["new", "researched", "to_approve"].includes(stage)
    ? query.order("created_at", { ascending: true }).order("prospect_id")
    : query.order("changed_at", { ascending: false }).order("prospect_id");
  if (account) query = query.eq("mailbox_id", account);
  // PostgREST `or` filters treat commas and brackets as syntax; searches only need words.
  const term = search.replace(/[,()*%\\"]/g, " ").trim();
  // A search looks through every stage: someone typing a name wants that brand, wherever it is.
  if (term) query = query.or(["company", "email", "first_name", "last_name"].map((column) => `${column}.ilike.%${term}%`).join(","));
  else query = query.eq("stage", stage);
  const { data, error, count } = await query;
  fail(error, "Couldn't load the brands");
  return { rows: data, total: count ?? 0 };
}

/** One brand for the side panel: the prospect with its enrolments and messages, its draft, and its line in the pipeline. */
export async function loadBrand(prospectId) {
  const [prospect, letter, line] = await Promise.all([
    getProspect(prospectId),
    supabase.from("outreach_letters").select(LETTER_FIELDS).eq("prospect_id", prospectId).maybeSingle(),
    supabase.from("outreach_pipeline").select("*").eq("prospect_id", prospectId).maybeSingle(),
  ]);
  fail(letter.error || line.error, "Couldn't load this brand");
  if (!prospect || !line.data) return null;
  return { prospect, letter: letter.data ? normaliseLetter(letter.data) : null, line: line.data };
}

/** Hands a brand to another account. The database refuses once an email has gone to it. */
export async function moveBrand(prospectId, mailboxId) {
  const { data, error } = await supabase.from("outreach_prospects").update({ mailbox_id: mailboxId }).eq("id", prospectId).select("id");
  fail(error, "Couldn't move the brand");
  if (!data?.length) throw new Error("Your account doesn't have permission to do that.");
}

/** action: "approve", "skip" or "reset" (take back). Resolves to how many changed; the database leaves out any that aren't allowed to. */
export async function reviewEmails(letterIds, action) {
  const { data, error } = await supabase.rpc("outreach_email_review", { p_letters: letterIds, p_action: action });
  fail(error, "Couldn't save that");
  return data ?? 0;
}

/** Changes the switch or the review rule: any of { enabled, reviewFirst, reviewAll }. Resolves to the row as saved. */
export async function setAutopilot({ enabled = null, reviewFirst = null, reviewAll = null }) {
  const { data, error } = await supabase.rpc("outreach_autopilot_set", { p_enabled: enabled, p_review_first: reviewFirst, p_review_all: reviewAll });
  fail(error, "Couldn't change the autopilot");
  return data;
}
