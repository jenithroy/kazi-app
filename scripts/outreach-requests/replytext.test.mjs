// The text of a reply out of a Gmail message (worker/lib/outreach/replyText.js): quoted history, signatures, HTML-only mail, other character sets,
// enormous mail, characters a database refuses. Pure functions, no network. Run: node scripts/outreach-requests/replytext.test.mjs
import { MAX_REPLY_CHARS, cleanReplyText, cutQuoted, htmlToText, replyTextOf, sanitise } from "../../worker/lib/outreach/replyText.js";

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) pass++;
  else {
    fail++;
    console.log("  FAIL", name, detail ? `-> ${String(detail).slice(0, 400)}` : "");
  }
};

const b64url = (bytes) => Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const part = (mimeType, content, extra = {}) => ({
  mimeType,
  headers: [{ name: "Content-Type", value: `${mimeType}; charset="${extra.charset ?? "UTF-8"}"` }],
  body: { size: 0, data: b64url(typeof content === "string" ? Buffer.from(content, extra.encoding ?? "utf8") : content) },
  ...(extra.filename ? { filename: extra.filename } : {}),
});
const message = (...parts) => ({ id: "m1", payload: { mimeType: "multipart/alternative", headers: [], parts } });
const single = (mimeType, content, extra) => ({ id: "m1", payload: part(mimeType, content, extra) });
const textOf = (m) => replyTextOf(m).text;

// ── plain text ───────────────────────────────────────────────────────────────────────────────
ok("a plain reply", textOf(single("text/plain", "Yes please send prices\r\n")) === "Yes please send prices");
ok("top-posted: the history under 'On … wrote:' is cut", textOf(single("text/plain", "Yes please, 200 hoodies.\n\nOn Tue, 3 Nov 2026 at 10:02, Sam Rai <sam@kazi.test> wrote:\n> Could you tell us if you are interested?\n> Sam")) === "Yes please, 200 hoodies.");
ok("…even when the header wraps over two lines", textOf(single("text/plain", "Sounds good.\n\nOn Tuesday, 3 November 2026 at 10:02:11 GMT, Sam Rai\n<sam@kazi.test> wrote:\n> hello")) === "Sounds good.");
ok("Outlook's From/Sent block is cut", textOf(single("text/plain", "Thanks, send the quote.\n\nFrom: Sam Rai <sam@kazi.test>\nSent: 03 November 2026 10:02\nTo: Anna\nSubject: Hoodies\n\nHello Anna...")) === "Thanks, send the quote.");
ok("'Original Message' is cut", textOf(single("text/plain", "OK\n\n-----Original Message-----\nFrom: Sam\nHello")) === "OK");
ok("German and French headers are cut", textOf(single("text/plain", "Gerne.\n\nAm 03.11.2026 um 10:02 schrieb Sam Rai <sam@kazi.test>:\n> Hallo")) === "Gerne." && textOf(single("text/plain", "Oui.\n\nLe 3 nov. 2026 à 10:02, Sam a écrit :\n> Bonjour")) === "Oui.");
ok("an inline answer between quoted lines stays; the quoted lines go", textOf(single("text/plain", "> Which sizes?\nS to XL\n> Which colours?\nBlack and navy")) === "S to XL\nBlack and navy");
ok("bottom-posted: the answer below the history stays", textOf(single("text/plain", "On Tue, 3 Nov 2026, Sam wrote:\n> Are you interested?\n\nYes, send prices.")) === "Yes, send prices.");
ok("a signature below '-- ' is cut", textOf(single("text/plain", "Send prices please.\n\n-- \nAnna Kowalski\nDirector, Northbound Apparel\n0161 496 0000")) === "Send prices please.");
ok("…also when the client lost the space after the dashes", textOf(single("text/plain", "Send prices.\n--\nAnna")) === "Send prices.");
ok("'Sent from my iPhone' is cut", textOf(single("text/plain", "Yes please\n\nSent from my iPhone\n\nOn 3 Nov, Sam wrote:\n> hi")) === "Yes please");
ok("a reply that is only quoted text is nothing", textOf(single("text/plain", "> hello\n> there")) === "");
ok("a dash in the middle of the text is not a signature", textOf(single("text/plain", "We need 200 -- maybe 300 -- hoodies")) === "We need 200 -- maybe 300 -- hoodies");

// ── which part ───────────────────────────────────────────────────────────────────────────────
ok("text/plain is preferred over text/html", textOf(message(part("text/plain", "plain words"), part("text/html", "<p>html words</p>"))) === "plain words");
const paragraphs = (text) => text.replace(/\n+/g, "\n");
ok("HTML-only mail: tags go, line breaks stay", paragraphs(textOf(single("text/html", "<div>Hello</div><br><p>200 hoodies &amp; caps &pound;5</p>"))) === "Hello\n200 hoodies & caps £5", textOf(single("text/html", "<div>Hello</div><br><p>200 hoodies &amp; caps &pound;5</p>")));
ok("HTML: script, style and the head are not text", textOf(single("text/html", "<html><head><title>T</title><style>p{color:red}</style></head><body><script>alert(1)</script><p>Hi there</p></body></html>")) === "Hi there");
ok("HTML: Gmail's quote block is cut", textOf(single("text/html", '<div dir="ltr">Yes please</div><br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">On Tue, Sam wrote:<br></div><blockquote class="gmail_quote">Interested?</blockquote></div>')) === "Yes please");
ok("HTML: a blockquote alone is cut", paragraphs(textOf(single("text/html", "<p>Sure</p><blockquote>old words</blockquote><p>and more</p>"))) === "Sure\nand more");
ok("HTML: Outlook's reply block is cut", textOf(single("text/html", '<p>Go ahead</p><div id="divRplyFwdMsg"><b>From:</b> Sam<br>Sent: today</div><p>old</p>')) === "Go ahead");
ok("HTML entities: numeric, hex, and an unknown one left as it is", htmlToText("&#163;5 &#x20AC;6 &madeup;") === "£5 €6 &madeup;");
ok("HTML with a nonsense entity number does not throw", htmlToText("&#99999999999; ok") === " ok");
ok("a nested multipart finds the text", textOf({ payload: { mimeType: "multipart/mixed", parts: [{ mimeType: "multipart/alternative", parts: [part("text/plain", "deep text")] }, part("application/pdf", "%PDF-1.4", { filename: "form.pdf" })] } }) === "deep text");
ok("an attachment is never read as the reply", textOf({ payload: { mimeType: "multipart/mixed", parts: [part("text/plain", "my notes", { filename: "notes.txt" })] } }) === "");
ok("a message with no text at all", textOf({ payload: { mimeType: "multipart/mixed", parts: [{ mimeType: "image/png", body: { attachmentId: "x", size: 5 } }] } }) === "" && textOf({}) === "" && textOf(null) === "");

// ── other character sets ─────────────────────────────────────────────────────────────────────
ok("ISO-8859-1", textOf(single("text/plain", Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x20, 0xa3, 0x35, 0x30]), { charset: "ISO-8859-1" })) === "café £50");
ok("windows-1252 curly apostrophe and euro", textOf(single("text/plain", Buffer.from([0x49, 0x92, 0x6d, 0x20, 0x80, 0x35]), { charset: "windows-1252" })) === "I’m €5");
ok("UTF-8 with accents and an emoji", textOf(single("text/plain", "Größe: 42 👍 – danke")) === "Größe: 42 👍 – danke");
ok("Shift_JIS", textOf(single("text/plain", Buffer.from([0x83, 0x6e, 0x83, 0x43]), { charset: "Shift_JIS" })) === "ハイ");
ok("bytes that are not UTF-8 in a UTF-8 mail do not throw", (() => { const t = textOf(single("text/plain", Buffer.from([0xff, 0xfe, 0x68, 0x69]))); return typeof t === "string" && t.includes("hi"); })());
ok("a charset nobody knows is read as UTF-8", textOf(single("text/plain", "plain ascii", { charset: "x-made-up-set" })) === "plain ascii");
ok("a part with broken base64 is nothing, not an error", textOf({ payload: { mimeType: "text/plain", headers: [], body: { data: "@@@@not base64!!" } } }) === "");

// ── enormous, and characters a database refuses ──────────────────────────────────────────────
const long = "word ".repeat(5000);
let r = replyTextOf(single("text/plain", long));
ok("longer than the cap: cut at it, ends with an ellipsis, says so", r.text.length === MAX_REPLY_CHARS && r.text.endsWith("…") && r.truncated === true, `${r.text.length}`);
const huge = Buffer.alloc(10 * 1024 * 1024, "a ").toString();
const t0 = performance.now();
r = replyTextOf(single("text/plain", Buffer.from(huge)));
const took = performance.now() - t0;
ok("a 10 MB part is cut to the cap, quickly (only its start is read)", r.text.length <= MAX_REPLY_CHARS && r.truncated === true && took < 500, `${r.text.length} chars in ${took.toFixed(0)} ms`);
r = replyTextOf(single("text/html", "<p>" + "x".repeat(8 * 1024 * 1024) + "</p>"));
ok("a huge HTML part too", r.text.length <= MAX_REPLY_CHARS, `${r.text.length}`);
ok("control characters, NUL, bidi marks and zero-width characters go", sanitise("Hello\u0000\u0007 wor\u200bld\u202e!") === "Hello world!");
ok("a lone surrogate goes; a whole emoji stays", sanitise("Hi \ud83d there \ud83d\udc4d and \udc4d") === "Hi there 👍 and");
ok("line breaks are tidied, tabs and runs of spaces become one space", sanitise("a\r\nb\r\n\r\n\r\n\r\nc\t\td   e") === "a\nb\n\nc d e");
ok("what is stored always passes the database's rules", (() => {
  const nasty = String.fromCharCode(0, 1, 2, 0xd800, 0xdc00 - 1, 0x202e) + "text" + "\ud800";
  const out = cleanReplyText(nasty);
  return !/[\u0000-\u0008\ud800-\udbff](?![\udc00-\udfff])/.test(out) && out === "text";
})());
ok("cutting at the cap never leaves half an emoji", (() => {
  const text = "a".repeat(MAX_REPLY_CHARS - 2) + "👍👍";
  const out = replyTextOf(single("text/plain", text)).text;
  return out.length <= MAX_REPLY_CHARS && !/[\ud800-\udbff]…$/.test(out);
})());
ok("cutQuoted alone keeps the text before the history and nothing after", cutQuoted("a\n\nOn Mon, 1 Jan 2026, X wrote:\nb").trim() === "a");

// ── the library is quadratic on a long line: it only ever sees bounded text ──────────────────
{
  const slow = (text) => { const t0 = performance.now(); const out = cleanReplyText(text); return { out, ms: performance.now() - t0 }; };
  let r = slow("On " + "a ".repeat(50000));
  ok("one 100 KB line starting with 'On' (it took 7 seconds unbounded) is read in a blink", r.ms < 250 && r.out.startsWith("On a a a"), `${r.ms.toFixed(0)} ms`);
  r = slow(Array.from({ length: 3000 }, () => "On the other hand we could consider this option").join("\n"));
  ok("three thousand lines starting with 'On'", r.ms < 250, `${r.ms.toFixed(0)} ms`);
  r = slow("Le " + "x ".repeat(60000) + "\nEl " + "y ".repeat(60000) + "\nIl " + "z ".repeat(60000));
  ok("long lines starting with Le, El and Il too", r.ms < 250, `${r.ms.toFixed(0)} ms`);
  r = slow("From: " + "a<b>".repeat(40000));
  ok("a long From: line", r.ms < 250, `${r.ms.toFixed(0)} ms`);
  const paragraph = ("We would like to order hoodies and caps for the whole team, and we need them in black and navy with our logo. ").repeat(30).trim();
  ok("a paragraph typed as one long line is kept whole (only broken at spaces)", cleanReplyText(paragraph).replace(/\s+/g, " ") === paragraph, cleanReplyText(paragraph).length + " vs " + paragraph.length);
  ok("a very long word with no space is cut cleanly, no half emoji", !/[\ud800-\udbff](?![\udc00-\udfff])/.test(cleanReplyText("\u{1F44D}".repeat(1000))));
  ok("only the top of a huge reply is read", cleanReplyText("hello\n".repeat(20000)).length > 100 && replyTextOf(single("text/plain", "hello\n".repeat(200000))).text.length <= MAX_REPLY_CHARS);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
