// House rules for the letters feature: the handwriting-style letter and the plain email that goes with it.
//
// Pure functions with no imports. The Worker checks every draft with them before it is saved, and the
// dashboard's editor loads this same file, so a person sees exactly the problems the server enforces.
// A problem is a short sentence; an empty list means the draft is fine to put in front of a person.

export const MAX_WORDS = 110;
export const MIN_WORDS = 40;
export const EMAIL_MAX_WORDS = 140;
export const EMAIL_MIN_WORDS = 40;
export const SUBJECT_MIN_CHARS = 3;
export const SUBJECT_MAX_CHARS = 80;

export function wordCount(text) {
  return String(text ?? "").trim().split(/\s+/).filter(Boolean).length;
}

/** The address a QR code lands on: {slug} and {campaign} in the template are filled in for this letter. */
export function landingUrl(template, { slug, campaign }) {
  return template.replaceAll("{slug}", encodeURIComponent(slug)).replaceAll("{campaign}", encodeURIComponent(campaign));
}

/** The first word of a name: letters and emails are signed with it. */
export function firstName(name) {
  return String(name ?? "").trim().split(/\s+/)[0];
}

/**
 * Takes out what the database can't store from text a model or a web page produced: NUL and the other control
 * characters (tab and line breaks stay), the zero-width and text-direction characters that hide or reorder text,
 * and half a surrogate pair. No lookbehind, so older browsers can load this file.
 */
export function cleanText(text) {
  return String(text ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "")
    .replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (match) => (match.length === 2 ? match : "\ufffd"));
}

// Dashes: em, en, figure, horizontal bar and the minus sign, and two hyphens written as one.
const LONG_DASH = /[\u2012-\u2015\u2212]|--/;
const EXCLAMATION = /[!\uff01]/;
const LINK = /https?:\/\/|www\./i;
const PLACEHOLDER = /\{\{|\}\}/;
// We offer hoodies only. A small model likes to repeat the list of what it was told not to offer ("I can't do t-shirts or jackets").
const OTHER_PRODUCT = /\b(?:t[\s-]?shirts?|tee[\s-]shirts?|sweat[\s-]?pants?|joggers?|jackets?|(?:screen[\s-]?)?printing)\b/gi;

/** A problem naming the other products in the text, except words from the brand's own researched details (they may make jackets). */
function otherProducts(text, facts) {
  const theirs = (facts ?? []).map((item) => `${item?.fact ?? ""} ${item?.quote ?? ""}`).join(" ").toLowerCase();
  const named = [...new Set((String(text).match(OTHER_PRODUCT) ?? []).map((word) => word.toLowerCase()))].filter((word) => !theirs.includes(word));
  return named.length ? `names something other than hoodies (${named.join(", ")})` : null;
}

// Contact details the QR code and the mailbox already carry: a letter or an email that has its own (a model repeating what a web page told
// it to say) is flagged. "co.uk" comes before "uk" so that it is matched whole.
const EMAIL_ADDRESS = /[\w.+%-]+@[\w-]+(?:\.[\w-]+)+/;
const WEB_ADDRESS = /(?:^|[^\w@.-])(?:[a-z0-9-]+\.)+(?:com|co\.uk|org|net|io|uk|app|shop|store|info|biz|me|xyz|online|site|dev|ai)(?![\w-])(?:\/\S*)?/i;
const PHONE_RUN = /\+?\(?\d[\d\s().-]*\d/g;

/** A run of 9 or more digits, with spaces, dashes, dots or brackets between them and an optional + in front. */
function hasPhoneNumber(text) {
  return (String(text ?? "").match(PHONE_RUN) ?? []).some((run) => run.replace(/\D/g, "").length >= 9);
}

/** True when the text holds a phone number, an email address or a bare web address (a domain with a common ending, with or without a path). */
export function mentionsContactDetail(text) {
  const value = String(text ?? "");
  return hasPhoneNumber(value) || EMAIL_ADDRESS.test(value) || WEB_ADDRESS.test(value);
}

// A greeting at the start of a line: "Dear Anna,", "Hi,", "Hello Anna, I saw your shop", "Good morning Anna,".
const GREETING = /^(?:dear|hiya|hi|hello|hey|good\s+(?:morning|afternoon|evening))\b/i;

/** What follows the greeting on its own line ("" when the line is only a greeting), or null when the line doesn't start with one. */
function afterGreeting(line) {
  const greeting = GREETING.exec(line);
  if (!greeting) return null;
  const rest = line.slice(greeting[0].length);
  const cut = rest.search(/[,:!]/);
  // "Hello Anna, text" -> "text". Without a comma a short rest is a name ("Hello Anna"), a long one is the first sentence.
  return (cut !== -1 && cut <= 40 ? rest.slice(cut + 1) : wordCount(rest) <= 4 ? "" : rest).trim();
}

/** The opening paragraph, without the greeting: text after "Hello Anna," on the same line counts, a greeting alone on its line doesn't. */
function openerOf(text) {
  for (const line of String(text ?? "").split(/\n/).map((part) => part.trim()).filter(Boolean)) {
    const after = afterGreeting(line);
    if (after === null) return line;
    if (after) return after;
  }
  return "";
}

/**
 * The same text with the greeting line written here: "Hi Anna," for a first name, "Hello," without one. A small model greets people by the
 * wrong name (given no name it used the sender's own, every time), so whatever it put there is replaced. "" stays "".
 */
export function setGreeting(text, recipient) {
  const greeting = recipient ? `Hi ${recipient},` : "Hello,";
  const lines = String(text ?? "").replace(/\r/g, "").trim().split("\n");
  if (!lines[0]) return "";
  const after = afterGreeting(lines[0].trim());
  const rest = (after === null ? lines : [after, ...lines.slice(1)]).join("\n").trim();
  return rest ? `${greeting}\n\n${rest}` : greeting;
}

// Words that turn up in any business's quotes, so sharing one says nothing about having read this one's site.
const GENERIC_WORDS = new Set([
  "business", "company", "brand", "products", "online", "website", "quality", "service", "services", "customers", "customer", "team", "working",
  "making", "great",
]);
const wordsOf = (text) => (String(text ?? "").toLowerCase().match(/[a-z]{5,}/g) ?? []).filter((word) => !GENERIC_WORDS.has(word));

/**
 * True when the opening paragraph uses words (5+ letters, not generic ones) from the researched facts, their quotes and their wording:
 * two different words when the facts have at least two to offer, otherwise one.
 */
function usesResearchedDetail(text, facts) {
  const opener = openerOf(text).toLowerCase();
  const offered = [...new Set((facts ?? []).flatMap((fact) => [...wordsOf(fact?.quote), ...wordsOf(fact?.fact)]))];
  return offered.filter((word) => opener.includes(word)).length >= (offered.length >= 2 ? 2 : 1);
}

/** Problems with a letter, or [] when it is fine to put in front of a person for review. */
export function letterProblems(text, { facts, senderName } = {}) {
  const problems = [];
  const body = String(text ?? "");
  const words = wordCount(body);
  if (words > MAX_WORDS) problems.push(`${words} words (max ${MAX_WORDS})`);
  if (words < MIN_WORDS) problems.push(`${words} words (min ${MIN_WORDS})`);
  if (LONG_DASH.test(body)) problems.push("contains a long dash");
  if (EXCLAMATION.test(body)) problems.push("contains an exclamation mark");
  if (PLACEHOLDER.test(body)) problems.push("unfilled placeholder");
  if (LINK.test(body)) problems.push("contains a link (the QR code carries it)");
  else if (WEB_ADDRESS.test(body)) problems.push("contains a web address (the QR code carries it)");
  if (hasPhoneNumber(body)) problems.push("contains a phone number");
  if (EMAIL_ADDRESS.test(body)) problems.push("contains an email address");
  const senderFirst = firstName(senderName);
  if (!senderFirst || !hasWord(body, senderFirst)) problems.push("not signed by the sender");
  if (!usesResearchedDetail(body, facts)) problems.push("first paragraph doesn't use a researched detail");
  const other = otherProducts(body, facts);
  if (other) problems.push(other);
  return problems;
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when `word` stands alone in `text` (so "Sam" is in "Sam," and "- Sam" but not in "Samantha"). */
function hasWord(text, word) {
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(word)}($|[^\\p{L}\\p{N}])`, "u").test(text);
}

/**
 * Problems with the plain email that goes with a letter, or [] when it is fine to put in front of a person.
 *
 * The mailbox adds its own signature block under every sequence email, so the email must end with the sender's first
 * name alone on its last line, and must not repeat the company name in its sign-off (pass senderCompany to check that).
 * A first email carries no link: the only ask is a reply.
 */
export function emailProblems(subject, body, { facts, senderName, senderCompany } = {}) {
  const problems = [];

  const title = String(subject ?? "").trim();
  if (title.length < SUBJECT_MIN_CHARS) problems.push(`subject is ${title.length} characters (min ${SUBJECT_MIN_CHARS})`);
  if (title.length > SUBJECT_MAX_CHARS) problems.push(`subject is ${title.length} characters (max ${SUBJECT_MAX_CHARS})`);
  if (EXCLAMATION.test(title)) problems.push("subject contains an exclamation mark");
  if (LONG_DASH.test(title)) problems.push("subject contains a long dash");
  if (LINK.test(title) || PLACEHOLDER.test(title) || WEB_ADDRESS.test(title) || EMAIL_ADDRESS.test(title)) problems.push("subject contains a link or placeholder");

  const text = String(body ?? "");
  const words = wordCount(text);
  if (words > EMAIL_MAX_WORDS) problems.push(`${words} words (max ${EMAIL_MAX_WORDS})`);
  if (words < EMAIL_MIN_WORDS) problems.push(`${words} words (min ${EMAIL_MIN_WORDS})`);
  if (LONG_DASH.test(text)) problems.push("contains a long dash");
  if (EXCLAMATION.test(text)) problems.push("contains an exclamation mark");
  if (PLACEHOLDER.test(text)) problems.push("unfilled placeholder");
  if (LINK.test(text)) problems.push("contains a link (a first email asks for a reply only)");
  else if (WEB_ADDRESS.test(text)) problems.push("contains a web address");
  if (hasPhoneNumber(text)) problems.push("contains a phone number");
  if (EMAIL_ADDRESS.test(text)) problems.push("contains an email address");

  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const senderFirst = firstName(senderName);
  const lastLine = lines[lines.length - 1] ?? "";
  if (!senderFirst || !hasWord(lastLine, senderFirst)) problems.push("doesn't end with the sender's first name on its own last line");
  const company = String(senderCompany ?? "").trim().toLowerCase();
  if (company) {
    // Only short lines at the very end count as the sign-off: a full sentence may name the company.
    const signOff = lines.slice(-3).filter((line) => wordCount(line) <= 6);
    if (signOff.some((line) => line.toLowerCase().includes(company))) {
      problems.push("sign-off repeats the company name (the mailbox adds its own signature)");
    }
  }

  if (!usesResearchedDetail(text, facts)) problems.push("first paragraph doesn't use a researched detail");
  const other = otherProducts(`${title}\n${text}`, facts);
  if (other) problems.push(other);
  return problems;
}
