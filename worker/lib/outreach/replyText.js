// The words of a reply, out of a Gmail message (format=full): the text/plain part, else the text/html part with its tags taken away; the
// history it quotes cut off (by node-email-reply-parser, see cutQuoted); nothing a database refuses to store; at most MAX_REPLY_CHARS characters.
//
//   replyTextOf(message)  ->  { text, truncated }      message is the JSON Gmail's messages.get answers with
//   cleanReplyText(raw)   ->  string                   the same cut and clean-up, for text that is already text
//
// Only the start of a part is ever read (READ_AT_MOST base64 characters), so a newsletter-sized message costs what a short one does.
//
// A reply is a stranger's text, read in a Worker with seconds of CPU. So the amount read is cut to a fixed size BEFORE any pattern runs (at most
// MAX_PARTS parts, MAX_PART_CHARS characters of a plain part and MAX_HTML_CHARS of an HTML one), runs of spaces and blank lines are collapsed
// before the patterns that look at line ends (a run of 200,000 spaces took eleven seconds, twelve thousand blank lines one), and HTML is taken
// apart by a scanner that reads each character once (the patterns it replaced took twelve seconds for 200,000 "<").
// The package's own index.js ends in a command-line block that calls require(), which a Worker bundle does not have (Cloudflare refuses it: error 10021),
// so the parser class is imported directly and called the way index.js's parse(text, true) does.
import ReplyParser from "node-email-reply-parser/lib/Parser.js";
const parseReply = (text) => {
  const email = new ReplyParser().parse(text);
  return email ? email.getVisibleText() : "";
};

export const MAX_REPLY_CHARS = 4000;
const READ_AT_MOST = 262_144; // base64url characters of one part: about 190 KB of text
export const MAX_PARTS = 3;
export const MAX_PART_CHARS = 30_000; // characters of one plain-text part that are read
export const MAX_HTML_CHARS = 60_000; // characters of one HTML part that are read
const MAX_PARTS_VISITED = 200; // parts of one message looked through for text
const MAX_PART_DEPTH = 12;
const MAX_CUT_INPUT_CHARS = MAX_PART_CHARS * MAX_PARTS;

const BAD_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** Text a database accepts, with nothing else changed: no lone surrogates, no control or zero-width characters (tabs and line breaks stay). */
export function storable(text) {
  return String(text ?? "").replace(LONE_SURROGATE, "").replace(BAD_CONTROL, "");
}

/** Text a database accepts and a person can read: no control characters, no lone surrogates, tidy line breaks and spaces. */
export function sanitise(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(LONE_SURROGATE, "")
    .replace(BAD_CONTROL, "")
    // runs of spaces first: after this no two spaces sit side by side, so the line-end patterns below look at one character, not at a run
    // (a pattern for "spaces, then a line break" is quadratic on a long run of spaces that is not followed by one)
    .replace(/[ \u00a0]{2,}/g, " ")
    .replace(/[ \u00a0]\n/g, "\n")
    .replace(/\n[ \u00a0]/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ─── the history a reply quotes ──────────────────────────────────────────────────────────

// The cut itself is node-email-reply-parser (MIT; a port of GitHub's email_reply_parser, 80,000 downloads a week): "On … wrote:" headers in a dozen
// languages, Outlook's From/Sent blocks, "-----Original Message-----", ">" lines, "Sent from my iPhone", and the signature below "-- ". On our fixtures
// (UK English headers, Outlook blocks, Apple Mail and Gmail mobile, forwarded blocks, signatures, answers written between quoted lines, German
// and French headers) it was right every time; the other packages looked at were not (planer 15 of 21, agentextract 16, unquotemail 13).
// It is given text of a bounded size, though: its header patterns take quadratic time on a long line (one 100 KB line took seven seconds), and
// a stranger's reply is untrusted input in a Worker with seconds of CPU at most. The reply's own words are at the top, so only the top is read:
// at most MAX_PARSE_CHARS characters in at most MAX_PARSE_LINES lines, and a very long line (a paragraph typed without line breaks) is broken at a
// space. Its patterns for Dutch, Polish, Chinese and Scandinavian "… wrote:" lines also look across line breaks for a word and then for a ":"; with
// many of those words in the text their work grows with the cube of the number of lines (a hundred lines with a dozen of them each took a quarter
// of a second), so a real header's one word is left alone and the fourth of each word on has a zero-width space put inside it, which stops the
// patterns taking it for a header and which sanitise() takes out again.
const MAX_PARSE_CHARS = 8_000;
const MAX_PARSE_LINES = 100;
const MAX_LINE_CHARS = 400;
const TRIGGER_WORDS = /skrev|schreef|geschreven|pisze|napisał|写道/g;
const MAX_TRIGGERS = 3;

function calmTriggers(text) {
  const seen = new Map();
  return text.replace(TRIGGER_WORDS, (word) => {
    const count = (seen.get(word) ?? 0) + 1;
    seen.set(word, count);
    return count > MAX_TRIGGERS ? `${word[0]}\u200b${word.slice(1)}` : word;
  });
}

function boundedForParser(text) {
  const head = text.length > MAX_PARSE_CHARS ? text.slice(0, MAX_PARSE_CHARS) : text;
  const lines = [];
  for (const line of head.split("\n", MAX_PARSE_LINES)) {
    let rest = line;
    while (rest.length > MAX_LINE_CHARS && lines.length < MAX_PARSE_LINES) {
      let cut = rest.lastIndexOf(" ", MAX_LINE_CHARS);
      if (cut < MAX_LINE_CHARS / 2) cut = /[\ud800-\udbff]/.test(rest[MAX_LINE_CHARS - 1]) ? MAX_LINE_CHARS - 1 : MAX_LINE_CHARS;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut).replace(/^ /, "");
    }
    if (lines.length >= MAX_PARSE_LINES) break;
    lines.push(rest);
  }
  return calmTriggers(lines.join("\n"));
}

/** What the parser keeps of text that sanitise() has already tidied (that text has no zero-width space left, so any in the answer is calmTriggers's). */
function visibleOf(clean) {
  return String(parseReply(boundedForParser(clean)) ?? "").replace(/\u200b/g, "");
}

/** Takes away the history a reply quotes and the signature under "-- ". What is left is what the person wrote. */
export function cutQuoted(text) {
  return visibleOf(sanitise(String(text ?? "").slice(0, MAX_CUT_INPUT_CHARS)));
}

/** The same cut and clean-up for text that is already text. */
export function cleanReplyText(raw) {
  return sanitise(visibleOf(sanitise(String(raw ?? "").slice(0, MAX_CUT_INPUT_CHARS))));
}

// ─── HTML ────────────────────────────────────────────────────────────────────────────────

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", pound: "£", euro: "€", copy: "©", reg: "®", hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·", eacute: "é", egrave: "è", agrave: "à", ouml: "ö", uuml: "ü", auml: "ä", szlig: "ß", ntilde: "ñ", ccedil: "ç" };
const decodeEntities = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[body.toLowerCase()] ?? match;
  });

// Elements whose content is not text, kept apart from the rest: dropped with everything inside (an opening tag with no closing one anywhere after it
// is only a tag). A line break goes where these start (opening) or end (closing); a table cell is a space.
const HIDDEN_ELEMENTS = new Set(["script", "style", "head", "title", "svg", "noscript"]);
const BREAK_BEFORE = new Set(["br", "p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6"]);
const BREAK_AFTER = new Set(["p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "table", "ul", "ol", "blockquote"]);
// the history Gmail, Outlook and Apple Mail wrap in a block of its own; everything after it is history too
const QUOTE_CLASS = /\bclass=["'][^"']*\bgmail_quote\b/i;
const QUOTE_ID = /\bid=["'](?:divRplyFwdMsg|appendonsend|mail-editor-reference-message-container)["']/i;
const MAX_TAG_CHARS = 2000; // a "<" with no ">" within this many characters is a "<", not a tag

/**
 * Plain text out of an HTML mail: the history cut (Gmail's and Outlook's quote blocks, blockquotes), the tags taken away, the entities read.
 * One pass over the text, each character looked at once: nothing here backtracks, whatever the mail contains (the first version used lazy patterns,
 * and 200,000 "<" took twelve seconds). Only the first MAX_HTML_CHARS characters are read.
 */
export function htmlToText(html) {
  const source = String(html ?? "").slice(0, MAX_HTML_CHARS);
  const end = source.length;
  let out = "";
  let at = 0;
  let quoted = 0; // how many blockquotes deep the scan is: while it is above 0 nothing is kept

  // the next ">" at or after a place, remembered, so many "<" in a row do not each look all the way to the end for one
  let nextGt = -2;
  const gtAfter = (from) => {
    if (nextGt !== -1 && nextGt < from) nextGt = source.indexOf(">", from);
    return nextGt;
  };
  // the first closing tag of an element after a place; once there is none after one place there is none after any later place
  const closers = new Map();
  const closerAfter = (name, from) => {
    let entry = closers.get(name);
    if (!entry) closers.set(name, (entry = { re: new RegExp(`</${name}\\b`, "gi"), none: false }));
    if (entry.none) return -1;
    entry.re.lastIndex = from;
    const found = entry.re.exec(source);
    if (!found) entry.none = true;
    return found ? found.index : -1;
  };

  while (at < end) {
    const lt = source.indexOf("<", at);
    if (lt === -1) {
      if (!quoted) out += source.slice(at);
      break;
    }
    if (!quoted && lt > at) out += source.slice(at, lt);

    if (source.startsWith("<!--", lt)) {
      const close = source.indexOf("-->", lt + 4);
      if (close === -1) break; // a comment that never ends takes the rest of the mail with it, as it does in a browser
      at = close + 3;
      continue;
    }
    const gt = gtAfter(lt + 1);
    if (gt === -1 || gt - lt > MAX_TAG_CHARS) {
      if (!quoted) out += "<";
      at = lt + 1;
      continue;
    }
    const tag = source.slice(lt + 1, gt);
    const named = /^(\/)?([a-z][a-z0-9]*)/i.exec(tag);
    if (!named) {
      if (tag[0] === "!" || tag[0] === "?") {
        at = gt + 1; // <!DOCTYPE html>, <?xml … ?>
      } else {
        if (!quoted) out += "<"; // "a < b": a less-than sign
        at = lt + 1;
      }
      continue;
    }
    const name = named[2].toLowerCase();
    at = gt + 1;

    if (named[1]) {
      if (name === "blockquote") {
        if (quoted) quoted--;
        else out += "\n";
      } else if (!quoted && BREAK_AFTER.has(name)) out += "\n";
      continue;
    }
    if (name === "blockquote") {
      // quoted history, when the quote is closed somewhere after; a blockquote that never closes is only a tag
      if (closerAfter("blockquote", gt + 1) !== -1) quoted++;
      continue;
    }
    if (quoted) continue;
    if (name === "div" && (QUOTE_CLASS.test(tag) || QUOTE_ID.test(tag))) break;
    if (HIDDEN_ELEMENTS.has(name)) {
      if (!tag.endsWith("/")) {
        const closing = closerAfter(name, gt + 1);
        if (closing !== -1) {
          const closingEnd = gtAfter(closing + 2);
          at = closingEnd === -1 ? end : closingEnd + 1;
        }
      }
      continue;
    }
    if (BREAK_BEFORE.has(name)) out += "\n";
    else if (name === "td") out += " ";
  }
  return decodeEntities(out);
}

// ─── the message ─────────────────────────────────────────────────────────────────────────

function bytesOfBase64Url(data) {
  // READ_AT_MOST is a whole number of base64 groups, so a cut there is clean; a shorter string may come without its "=" padding
  let clean = String(data ?? "").slice(0, READ_AT_MOST).replace(/-/g, "+").replace(/_/g, "/");
  let length = clean.length;
  while (length > 0 && clean.charCodeAt(length - 1) === 61) length--;
  clean = clean.slice(0, length);
  clean += "=".repeat((4 - (clean.length % 4)) % 4);
  try {
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return new Uint8Array(0);
  }
}

const header = (part, name) => (part.headers ?? []).find((h) => String(h.name).toLowerCase() === name)?.value ?? "";

/** A part's text (its first `limit` characters), in the charset it says it is in. A charset nobody knows, or bytes that are not in it, still give text (never an error). */
function decodePart(part, limit) {
  const bytes = bytesOfBase64Url(part.body?.data);
  if (!bytes.length) return "";
  const charset = /charset\s*=\s*"?([\w.:-]+)"?/i.exec(String(header(part, "content-type")).slice(0, 300))?.[1]?.toLowerCase() ?? "utf-8";
  for (const label of [charset, "utf-8"]) {
    try {
      return new TextDecoder(label, { fatal: false }).decode(bytes).slice(0, limit);
    } catch {
      /* a label this runtime does not know: the next one */
    }
  }
  return "";
}

/** The parts of a type that have text of their own (attachments never), in the order the message has them, depth first. At most MAX_PARTS of them. */
function findParts(root, type) {
  const found = [];
  const stack = root ? [{ part: root, depth: 0 }] : [];
  let visited = 0;
  while (stack.length && visited < MAX_PARTS_VISITED && found.length < MAX_PARTS) {
    const { part, depth } = stack.pop();
    visited++;
    const isAttachment = Boolean(part.filename) || Boolean(part.body?.attachmentId && !part.body?.data);
    if (!isAttachment && String(part.mimeType ?? "").toLowerCase() === type && part.body?.data) found.push(part);
    const children = depth < MAX_PART_DEPTH && Array.isArray(part.parts) ? part.parts.slice(0, MAX_PARTS_VISITED) : [];
    for (let i = children.length - 1; i >= 0; i--) if (children[i]) stack.push({ part: children[i], depth: depth + 1 });
  }
  return found;
}

/**
 * @param {object} message  Gmail's messages.get (format=full) answer
 * @returns {{ text: string, truncated: boolean }}  text is "" when the message has no text part at all
 */
export function replyTextOf(message) {
  const payload = message?.payload;
  let clean = "";
  const plain = findParts(payload, "text/plain");
  if (plain.length) clean = sanitise(plain.map((part) => decodePart(part, MAX_PART_CHARS)).join("\n"));
  if (!clean) {
    const html = findParts(payload, "text/html");
    if (html.length) clean = sanitise(html.map((part) => htmlToText(decodePart(part, MAX_HTML_CHARS))).join("\n"));
  }
  const text = sanitise(visibleOf(clean));
  return text.length > MAX_REPLY_CHARS ? { text: text.slice(0, MAX_REPLY_CHARS - 1).replace(/[\ud800-\udbff]$/, "") + "…", truncated: true } : { text, truncated: false };
}
