import { supabase } from "../../supabase";
import { callWorker } from "../workerApi";
import { TODO_STATUSES } from "./requestView.js";

// Quote and sample requests: what people with Billing see in Billing › Requests, what the Mail screen calls to raise one by hand, and the
// dashboard's side of sending a quote. Reads are made as the signed-in person (row level security: Billing view, migration 0088); every change
// goes through an outreach_request_* database function that checks Billing edit itself; the one email the dashboard has the Worker send
// (the quotation, with its PDF) is POST /api/outreach quote_send. Tables, access rules and the whole story: OUTREACH.md and 0088_outreach_requests.sql.
//
// The text of the emails the Worker sends by itself for a sample request is worker/lib/outreach/requestEmails.js: re-exported here so a
// dialog can show a person exactly what will go before they say yes.
export { REQUEST_EMAILS, quoteEmailBody, requestEmailBody, requestEmailSubject } from "../../../worker/lib/outreach/requestEmails.js";
export * from "./requestView.js";

function fail(error, fallback) {
  if (!error) return;
  // the database's own sentences ("This sample was already accepted") are written to be read as they are; a refusal for a missing right says which one
  let message = error.message || fallback;
  if (error.code === "42501" && !message.includes("Billing") && !message.includes("Outreach edit")) message = "Your account doesn't have permission to do that.";
  const problem = new Error(message);
  problem.code = error.code;
  throw problem;
}

/** The database does not have the requests tables yet (migration 0088 not applied). */
export const isMissingTable = (error) => ["42P01", "PGRST205"].includes(error?.code) || (/outreach_request/.test(error?.message ?? "") && /does not exist|schema cache/.test(error?.message ?? ""));

async function call(name, args, fallback) {
  const { data, error } = await supabase.rpc(name, args);
  fail(error, fallback);
  return data;
}

// ─── reading ──────────────────────────────────────────────────────────────────────────────

/** The newest requests first (at most `limit`). Whoever may view Billing sees them all; row level security decides. */
export async function listRequests({ limit = 500 } = {}) {
  const { data, error, count } = await supabase
    .from("outreach_requests")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .limit(limit);
  fail(error, "Couldn't load the requests");
  return { rows: data ?? [], total: count ?? (data?.length ?? 0) };
}

/** How many requests are waiting for the team (new, needing a look, or with an address to post to): the number on the Requests tab. */
export async function countRequestsToDo() {
  const { count, error } = await supabase.from("outreach_requests").select("id", { count: "exact", head: true }).in("status", TODO_STATUSES);
  fail(error, "Couldn't count the requests");
  return count ?? 0;
}
export const countNewRequests = countRequestsToDo;

export async function getRequest(id) {
  const { data, error } = await supabase.from("outreach_requests").select("*").eq("id", id).maybeSingle();
  fail(error, "Couldn't load the request");
  return data;
}

/** What happened to a request, oldest first: the popup's timeline. */
export async function getRequestEvents(id) {
  const { data, error } = await supabase.from("outreach_request_events").select("id, event, actor_name, detail, created_at").eq("request_id", id).order("created_at", { ascending: true });
  fail(error, "Couldn't load the timeline");
  return data ?? [];
}

/** The mailbox a request is answered from (address, sender name, signature, state), for showing an email before it goes. */
export const getRequestMailbox = (id) => call("outreach_request_mailbox", { p_request: id }, "Couldn't look up the mailbox");

// ─── changing ─────────────────────────────────────────────────────────────────────────────

export const assignRequest = (id) => call("outreach_request_assign", { p_request: id }, "Couldn't take the request");
export const decideSample = (id, accept, { tellThem = false, note = null } = {}) =>
  call("outreach_request_decide", { p_request: id, p_accept: accept, p_tell_them: tellThem, p_note: note }, accept ? "Couldn't accept the sample" : "Couldn't decline the sample");
export const setRequestAddress = (id, address) => call("outreach_request_set_address", { p_request: id, p_address: address }, "Couldn't save the address");
export const markSamplePosted = (id, { tracking = null, tellThem = true } = {}) =>
  call("outreach_request_mark_posted", { p_request: id, p_tracking: tracking, p_tell_them: tellThem }, "Couldn't mark it as posted");
export const dismissRequest = (id, reason = null) => call("outreach_request_dismiss", { p_request: id, p_reason: reason }, "Couldn't dismiss the request");
export const linkRequestQuotation = (id, quotationId) => call("outreach_request_link_quotation", { p_request: id, p_quotation: quotationId }, "Couldn't link the quotation");
export const setRequestNotes = (id, notes) => call("outreach_request_set_notes", { p_request: id, p_notes: notes }, "Couldn't save the notes");
export const unlockQuoteSend = (id) => call("outreach_request_unlock_send", { p_request: id }, "Couldn't release it");
export const markQuoteSent = (id) => call("outreach_request_mark_sent", { p_request: id }, "Couldn't mark it as sent");

/**
 * Raises a request by hand, from a reply ("Request a quote" / "Request a sample" on the Mail screen). Needs Billing edit and Outreach edit.
 * Resolves the request, plus `created: false` when there was one open already (the note is added to it).
 */
export async function createRequest({ kind, prospectId, enrollmentId = null, messageId = null, note = null }) {
  return call("outreach_request_create_manual", { p_prospect: prospectId, p_enrollment: enrollmentId, p_message: messageId, p_kind: kind, p_note: note }, "Couldn't raise the request");
}
export const requestQuote = ({ prospectId, enrollmentId, messageId, note } = {}) => createRequest({ kind: "quote", prospectId, enrollmentId, messageId, note });
export const requestSamples = ({ prospectId, enrollmentId, messageId, note } = {}) => createRequest({ kind: "sample", prospectId, enrollmentId, messageId, note });

/**
 * Emails the quotation to the person who asked, from the mailbox their reply came in on. `pdfBase64` is the quotation's PDF, as base64, and
 * `quotationId` the quotation it was made from: the Worker refuses to send it when the request has been linked to another quotation since.
 */
export const sendQuoteEmail = ({ requestId, quotationId, subject, body, pdfBase64 }) =>
  callWorker("/api/outreach", { action: "quote_send", request_id: requestId, quotation_id: quotationId, subject, body, pdf_base64: pdfBase64 }, { page: "Outreach" });
