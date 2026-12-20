// Stand-in for callWorker: POST /api/outreach quote_send, answered the way the real Worker answers, and changing the same in-memory rows.
import { finishSend, lockSend, releaseSend, requestRow, has } from "./supabase.js";

export const calls = (window.__worker = []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function callWorker(path, body) {
  calls.push({ path, body: { ...body, pdf_base64: body.pdf_base64 ? `${String(body.pdf_base64).slice(0, 12)}… (${body.pdf_base64.length} chars)` : body.pdf_base64 }, pdfHead: atob(String(body.pdf_base64 ?? "").slice(0, 8)) });
  await sleep(window.__workerDelay ?? (has("slow") ? 900 : 40));
  // what the Worker checks before it goes near Gmail: which quotation the PDF is of, and that it is still the one the request points at
  if (path === "/api/outreach" && body.action === "quote_send") {
    if (!body.quotation_id) throw new Error("This page is out of date: it didn't say which quotation the PDF is of, so nothing was sent. Refresh the page and try again.");
    const now = requestRow(body.request_id);
    if (body.quotation_id !== now.quotation_id) {
      throw new Error(`The quotation linked to this request has changed since you opened this email${now.quotation_number ? ` (it is now ${now.quotation_number})` : ""}, so the PDF is not the one that was meant. Nothing was sent. Close the email, check the quotation and send it again.`);
    }
  }
  if (window.__workerFail) {
    const how = window.__workerFail;
    if (how === "gmail") { releaseSend(body.request_id, "Gmail didn't accept the email (Daily user sending quota exceeded)."); throw new Error("Gmail didn't accept the email (Daily user sending quota exceeded). Nothing was sent. Try again in a minute."); }
    if (how === "noanswer") { lockSend(body.request_id); throw new Error("The answer from Gmail never came, so the email may or may not have been sent. Look in sales@kazimfg.test's Sent folder. This request stays locked, so it can't be sent twice; after two minutes it can be released."); }
    if (how === "reconnect") throw new Error("sales@kazimfg.test needs reconnecting before it can send. Open Outreach › Mailboxes and connect it again.");
    throw new Error(String(how));
  }
  if (path !== "/api/outreach" || body.action !== "quote_send") throw new Error("That didn't work (404).");
  const request = requestRow(body.request_id);
  if (window.__workerUnrecorded) {
    lockSend(body.request_id);
    return { ok: true, recorded: false, to: request.contact_email, warning: "The email was sent, but it couldn't be written down here (connection reset). Look in sales@kazimfg.test's Sent folder. The request stays locked so it can't be sent twice." };
  }
  lockSend(body.request_id);
  finishSend(body.request_id);
  return { ok: true, to: request.contact_email, quotation: request.quotation_number, message_id: "msg-1" };
}
