// The four emails the Worker sends by itself for a sample request. FIXED TEMPLATES, nothing else: no model writes to a prospect, ever. The
// dashboard shows the first one word for word before a person accepts a sample (their click is what authorises it), so this file is
// loaded by the Worker, which sends, and by the dashboard, which previews: what is previewed is what goes.
//
//   address_request   after Accept: where should we post it?
//   address_reask     they answered without an address: asked once more (at most twice, an hour apart)
//   decline_notice    the team said no and ticked "Tell them": polite, offers a quote instead
//   dispatch_notice   the team posted it and ticked "Email them": it is on its way (and the tracking note the team typed)
//
// Plain JavaScript, imports only template.js (the same {{variables}} the mailbox's signature may use).
import { renderTemplate, replySubject } from "./template.js";

export const REQUEST_EMAILS = {
  address_request: { label: "Asks where to post the sample", line: "Happy to send you a sample. Where should we post it? Please reply with the delivery address (name, street, town, postcode, country) and a phone number for the courier if you have one." },
  address_reask: { label: "Asks for the address again", line: "Thanks! To post the sample we just need the delivery address (street, town, postcode, country)." },
  decline_notice: { label: "Says we can't send a sample, and offers a quote", line: "Thank you for your interest. We aren't able to send a sample at the moment, but we would be glad to put together a quote for your order. If you tell us what you have in mind (the items, how many, and any logo), we will send prices." },
  dispatch_notice: { label: "Says the sample is on its way", line: "Your sample is on its way." },
};

const firstWord = (text) => String(text ?? "").trim().split(/\s+/)[0] ?? "";
const oneLine = (text) => String(text ?? "").replace(/\s+/g, " ").trim();

/** "Re: <the thread's subject>", or a plain subject when there is no thread to answer. */
export function requestEmailSubject(threadSubject, fallback = "Your sample") {
  const subject = oneLine(threadSubject);
  return subject ? replySubject(subject) : fallback;
}

/**
 * The exact text of one of the emails.
 * @param {"address_request" | "address_reask" | "decline_notice" | "dispatch_notice"} email
 * @param {{ contactName?: string | null, senderName?: string | null, signature?: string | null, trackingNote?: string | null }} context
 *        contactName: the prospect's name (its first word greets them); senderName: the mailbox's sender name; signature: the mailbox's signature
 */
export function requestEmailBody(email, { contactName = "", senderName = "", signature = "", trackingNote = "" } = {}) {
  const template = REQUEST_EMAILS[email];
  if (!template) throw new Error(`There is no such email: ${email}`);
  const first = firstWord(contactName);
  const sender = firstWord(senderName);
  let line = template.line;
  if (email === "dispatch_notice" && oneLine(trackingNote)) line += ` ${oneLine(trackingNote).slice(0, 500)}`;
  return letter(first, [line], sender, signature, senderName);
}

/** Greeting, paragraphs, sign-off, and the mailbox's signature (which may use {{sender_name}} and the like; one that cannot be filled in is left out rather than sent with its braces). */
function letter(first, paragraphs, sender, signature, senderName) {
  let text = `${first ? `Hello ${first},` : "Hello,"}\n\n${paragraphs.join("\n\n")}\n\nKind regards,${sender ? `\n${sender}` : ""}`;
  const mark = String(signature ?? "").trim();
  if (mark) {
    const rendered = renderTemplate(mark, { sender: { name: senderName }, prospect: { first_name: first } }, "signature");
    if (!rendered.missing.length && rendered.text.trim()) text += `\n\n${rendered.text.trim()}`;
  }
  return text;
}

/**
 * The text the dashboard offers when a person emails a quotation (they can change it before it goes: this one is a starting point, not a
 * fixed template). The same greeting, sign-off and signature as the automatic emails.
 */
export function quoteEmailBody({ contactName = "", senderName = "", signature = "", quotationNumber = "" } = {}) {
  const number = oneLine(quotationNumber);
  return letter(
    firstWord(contactName),
    [`Thanks for your reply. Please find our quotation${number ? ` ${number}` : ""} attached. It is valid for 30 days.`, "If anything needs changing, just reply to this email."],
    firstWord(senderName),
    signature,
    senderName,
  );
}
