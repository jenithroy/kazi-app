// Hostile mail, offline, with hard time limits. A reply is a stranger's text, read in a Worker with seconds of CPU: every input below used to take
// from one second to a minute (measured on the code before 0090's Worker change), and each must now finish in under 50 ms. Also what the bounds and the
// one-pass HTML reader must still get right, who Gmail vouches for, the addresses a message may be sent to, and the size cap on a Gmail answer.
// Pure functions and one stubbed fetch, no database. Run: node scripts/outreach-requests/hostile.test.mjs  (SHOW_TIMES=1 prints every time)
import { MAX_REPLY_CHARS, cleanReplyText, cutQuoted, htmlToText, replyTextOf, sanitise, storable } from "../../worker/lib/outreach/replyText.js";
import { classifyInbound, decodeSnippet, failedRecipient, isOptOut, parseAddress, senderAuthenticated, stripQuoted } from "../../worker/lib/outreach/classify.js";
import { analyseReply } from "../../worker/lib/outreach/analyse.js";
import { AddressError, buildMessage, buildMessageWithAttachments, formatAddress } from "../../worker/lib/outreach/mime.js";
import { GoogleError, TOO_LARGE, gmail, headerValues } from "../../worker/lib/outreach/google.js";
import { check } from "../../worker/lib/outreach/util.js";

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) pass++;
  else {
    fail++;
    console.log("  FAIL", name, detail ? `-> ${String(detail).slice(0, 400)}` : "");
  }
};
const LIMIT_MS = 50;
// the best of three: a slow machine or a garbage collection can slow one run, a pattern that backtracks is slow in every one
function timed(name, fn, limit = LIMIT_MS) {
  fn(); // once for the engine to compile the patterns
  let best = Infinity, result;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    result = fn();
    best = Math.min(best, performance.now() - t0);
  }
  ok(`${name}: under ${limit} ms`, best < limit, `${best.toFixed(1)} ms`);
  if (process.env.SHOW_TIMES) console.log(`  ${best.toFixed(1).padStart(7)} ms  ${name}`);
  return result;
}

const b64url = (text) => Buffer.from(text).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const part = (mimeType, content) => ({ mimeType, headers: [{ name: "Content-Type", value: `${mimeType}; charset="UTF-8"` }], body: { size: 0, data: b64url(content) } });
const single = (mimeType, content) => ({ id: "m1", payload: part(mimeType, content) });
const reply = (text) => replyTextOf(single("text/plain", text));
const replyHtml = (html) => replyTextOf(single("text/html", html));

// ── the inputs of the review, each of which took seconds ───────────────────────────────────────────
timed("196,000 spaces as the text of a reply (took 11.5 s)", () => reply(" ".repeat(196_000)));
timed("196,000 spaces in the middle of words", () => reply(("a" + " ".repeat(1000)).repeat(190)));
timed("sanitise: 196,000 spaces", () => sanitise(" ".repeat(196_000)));
timed("sanitise: 196,000 non-breaking spaces and spaces, then text", () => sanitise(" \u00a0".repeat(98_000) + "x"));
timed("196,000 '<' as an HTML part (took 11.9 s)", () => replyHtml("<".repeat(196_000)));
timed("htmlToText: 196,000 '<'", () => htmlToText("<".repeat(196_000)));
timed("htmlToText: '<a' repeated and one '>' at the very end", () => htmlToText("<a".repeat(90_000) + ">"));
timed("htmlToText: '<!--' repeated", () => htmlToText("<!--".repeat(50_000)));
timed("htmlToText: '<script>' repeated, never closed", () => htmlToText("<script>".repeat(7_000)));
timed("htmlToText: '<style>x' repeated, one close at the end", () => htmlToText("<style>x".repeat(7_000) + "</style>"));
timed("htmlToText: '<blockquote>' repeated, never closed", () => htmlToText("<blockquote>".repeat(5_000)));
timed("htmlToText: '<blockquote>' repeated, closed once at the end", () => htmlToText("<blockquote>".repeat(5_000) + "</blockquote>"));
timed("htmlToText: '<div class=\"' repeated", () => htmlToText('<div class="'.repeat(5_000)));
timed("htmlToText: '&' repeated", () => htmlToText("&".repeat(60_000) + "&a".repeat(20_000)));
timed("htmlToText: '<p' with an attribute that never ends", () => htmlToText("<p " + "x".repeat(60_000)));
timed("htmlToText: a tag and 100,000 characters before its '>'", () => htmlToText("<p " + "x ".repeat(50_000) + ">hello"));
timed("12,000 blank lines as the text of a reply (took 1 s)", () => reply("\n".repeat(12_000)));
timed("12,000 blank lines after a word", () => reply("hello" + "\n".repeat(12_000) + "world"));
timed("cleanReplyText: 12,000 blank lines", () => cleanReplyText("\n".repeat(12_000)));
timed("cutQuoted: 12,000 blank lines", () => cutQuoted("\n".repeat(12_000)));
timed("cutQuoted: 12,000 lines of just a space", () => cutQuoted(" \n".repeat(12_000)));
timed("a subject of 40,000 dashes through stripQuoted (took 1.8 s)", () => stripQuoted("-".repeat(40_000)));
timed("a subject of 40,000 dashes through isOptOut", () => isOptOut("-".repeat(40_000) + "\nHello"));
timed("a subject of 40,000 dashes through classifyInbound", () => classifyInbound({ from: "a@b.co", subject: "-".repeat(40_000) }));
timed("stripQuoted: 20,000 line breaks", () => stripQuoted("\n".repeat(20_000) + "x"));
timed("stripQuoted: 5,000 'On ' and 5,000 'From: '", () => stripQuoted("On ".repeat(5_000) + "From: ".repeat(5_000)));
timed("4,000 '@' as an address (took 9.7 s, a minute on a slower machine)", () => parseAddress("@".repeat(4_000)));
timed("40,000 letters and no '@' as an address", () => parseAddress("a".repeat(40_000)));
timed("a long run of '@' and dots as an address", () => parseAddress("a@".repeat(20_000) + ".x"));
timed("4,000 '@' in the failed-recipient search", () => failedRecipient({ snippet: "@".repeat(4_000) }));
timed("failedRecipient: letters, then '@', 20,000 times", () => failedRecipient({ snippet: "a".repeat(500) + "@".repeat(500) + "b".repeat(500) }));
timed("failedRecipient: header of 4,000 '@'", () => failedRecipient({ headers: { "x-failed-recipients": "@".repeat(4_000) } }));

// ── the shapes of text that make the parser of replies slow: one second and more for a hundred lines, before 0090 ─────
const rep = (s, k) => Array.from({ length: k }, () => s).join(" ");
for (const [name, line] of [
  ["Scandinavian 'skrev' and ':'", (k) => `abc. ${rep("skrev :x", k)}`],
  ["Dutch 'schreef'", (k) => `Op x ${rep("schreef :x", k)}`],
  ["Dutch 'geschreven'", (k) => `Op ${rep("geschreven :x", k)}`],
  ["Polish 'pisze'", (k) => `W dniu ${rep("pisze :x", k)}`],
  ["Polish 'napisał'", (k) => `Dnia ${rep("napisał :x", k)}`],
  ["Chinese '写道：'", (k) => `在 ${rep("写道：x", k)}`],
  ["Korean", (k) => `2024. ${rep("작성: x", k)}`],
  ["a date and a time", (k) => `2024-1-1 10:00 ${rep("x :a", k)}`],
  ["'wrote:' and 'On'", (k) => `On ${rep("x On wrote", k)}`],
  ["French 'écrit'", (k) => `Le ${rep("écrit x Le", k)}`],
  ["'From:' lines", (k) => `From: ${rep("<a>", k)} ${rep("]", k)}`],
]) {
  for (const [lines, k] of [[100, 8], [100, 30], [300, 3], [30, 60]]) {
    const text = Array.from({ length: lines }, () => line(k)).join("\n");
    timed(`${name}: ${lines} lines of ${k}`, () => cleanReplyText(text));
  }
}
timed("one 100 KB line starting with 'On' (took 7 s unbounded)", () => cleanReplyText("On " + "a ".repeat(50_000)));
timed("ten thousand short lines", () => cleanReplyText("a\n".repeat(10_000)));
const tenMbPlain = single("text/plain", "a ".repeat(5 * 1024 * 1024));
const tenMbHtml = single("text/html", "<p>" + "x".repeat(10 * 1024 * 1024) + "</p>");
timed("a 10 MB plain part (only its start is read)", () => replyTextOf(tenMbPlain));
timed("a 10 MB HTML part", () => replyTextOf(tenMbHtml));
{
  // 500 levels of multipart, and a message with a thousand parts
  let deep = part("text/plain", "deep words");
  for (let i = 0; i < 500; i++) deep = { mimeType: "multipart/mixed", parts: [deep] };
  const out = timed("a message 500 parts deep does not overflow the stack", () => replyTextOf({ payload: deep }));
  ok("…and says nothing it did not find (too deep to look)", out.text === "" || out.text === "deep words", out.text);
  const wide = { payload: { mimeType: "multipart/mixed", parts: Array.from({ length: 1000 }, (_, i) => part("text/plain", `part ${i}`)) } };
  const widest = timed("a message of a thousand parts", () => replyTextOf(wide));
  ok("only the first three parts are read", widest.text.split("\n").filter(Boolean).length <= 3 && widest.text.includes("part 0") && !widest.text.includes("part 5"), widest.text);
}
timed("analyseReply: 4,000 characters of words that start many patterns", () => analyseReply("send quotes samples prices ".repeat(150)));
timed("analyseReply: 4,000 characters of digits and street words", () => analyseReply("12 high street ".repeat(260)));
timed("analyseReply: 4,000 characters without any stop", () => analyseReply("we would like to send ".repeat(180)));
timed("decodeSnippet: 1 MB of entities", () => decodeSnippet("&#65;&amp;".repeat(100_000)));

// ── the cuts do not change what a real reply says ────────────────────────────────────────────────────────
ok("a plain reply is unchanged", reply("Yes please send prices\r\n").text === "Yes please send prices");
ok("spaces and blank lines are tidied as before", sanitise("a  \n  b\n\n\n\n\nc \u00a0 d\t\te") === "a\nb\n\nc d e", JSON.stringify(sanitise("a  \n  b\n\n\n\n\nc \u00a0 d\t\te")));
ok("storable only takes out what a database refuses", storable("a  b\n\tc\u0000d\u200be\ud800") === "a  b\n\tcde", JSON.stringify(storable("a  b\n\tc\u0000d\u200be\ud800")));
ok("a long reply is still cut at the limit, with an ellipsis", reply("word ".repeat(5000)).text.length === MAX_REPLY_CHARS && reply("word ".repeat(5000)).truncated === true);
ok("the words of a reply at the top of a long history are kept, the history is not", reply("Yes please, 200 hoodies.\n\n" + "On Tue, 3 Nov 2026, Sam wrote:\n" + "> hello\n".repeat(2000)).text === "Yes please, 200 hoodies.");
ok("a repeated word of a quote header does not hide the header (the fourth of each is only marked)", reply("Fine.\n\nOn Tue, Sam wrote:\n> skrev schreef skrev schreef skrev schreef skrev schreef skrev\n> geschreven pisze napisał").text === "Fine.", reply("Fine.\n\nOn Tue, Sam wrote:\n> skrev schreef skrev schreef skrev schreef skrev schreef skrev").text);
ok("words that are only calmed (skrev, schreef…) come out as they went in", reply(("skrev schreef geschreven pisze napisał 写道 ").repeat(6)).text === ("skrev schreef geschreven pisze napisał 写道 ").repeat(6).trim());
ok("no zero-width character is left in what is stored", !/\u200b/.test(reply("skrev ".repeat(10)).text));

// ── HTML, read in one pass ──────────────────────────────────────────────────────────────────────────────
const text = (html) => sanitise(htmlToText(html)).replace(/\n+/g, "\n");
ok("tags go, line breaks stay, entities are read", text("<div>Hello</div><br><p>200 hoodies &amp; caps &pound;5</p>") === "Hello\n200 hoodies & caps £5");
ok("script, style and head go with what is in them", text("<head><title>T</title><style>p{}</style></head><body><script>alert(1)</script><p>Hi</p></body>") === "Hi");
ok("a head that is never closed (HTML allows it) keeps the body", text("<head><title>x</title><body><p>Hi there</p>") === "Hi there", text("<head><title>x</title><body><p>Hi there</p>"));
ok("a script that is never closed is only a tag", text("<script>nothing closes it <p>words</p>") === "nothing closes it\nwords", text("<script>nothing closes it <p>words</p>"));
ok("comments go, conditional comments too", text("a<!-- hidden -->b<!--[if mso]><table>x</table><![endif]-->c") === "abc", text("a<!-- hidden -->b<!--[if mso]><table>x</table><![endif]-->c"));
ok("a comment that never ends takes the rest, as in a browser", text("keep<!-- never ends <p>gone</p>") === "keep");
ok("the doctype and an xml line go", text('<!DOCTYPE html><?xml version="1.0"?><p>Hi</p>') === "Hi");
ok("a less-than sign in words stays", text("if a < b and c > d then 5 < 6") === "if a < b and c > d then 5 < 6", text("if a < b and c > d then 5 < 6"));
ok("a '<' with no tag after it stays, and so does text after it", text("1 <3 you <") === "1 <3 you <", text("1 <3 you <"));
ok("Gmail's quote block cuts the rest", text('<div dir="ltr">Yes</div><div class="gmail_quote">On Tue, Sam wrote:<blockquote>old</blockquote></div><p>after</p>') === "Yes");
ok("Outlook's, Apple Mail's and Spark's blocks cut the rest too", text('<p>One</p><div id="divRplyFwdMsg">x</div><p>no</p>') === "One" && text('<p>Two</p><div id="appendonsend"></div><p>no</p>') === "Two" && text("<p>Three</p><div id='mail-editor-reference-message-container'>q</div>") === "Three");
ok("a blockquote goes with what is in it, and the words after it stay", text("<p>Sure</p><blockquote>old words</blockquote><p>and more</p>") === "Sure\nand more");
ok("a blockquote inside a blockquote goes entirely", text("<p>Sure</p><blockquote>a<blockquote>b</blockquote>c</blockquote><p>and more</p>") === "Sure\nand more", text("<p>Sure</p><blockquote>a<blockquote>b</blockquote>c</blockquote><p>and more</p>"));
ok("a blockquote that is never closed is only a tag", text("<p>Sure</p><blockquote>stays <p>too</p>") === "Sure\nstays\ntoo", text("<p>Sure</p><blockquote>stays <p>too</p>"));
ok("<br> with attributes is a line break", text("a<br class='x'>b") === "a\nb");
ok("table cells are spaces", text("<table><tr><td>a</td><td>b</td></tr></table>") === "a b", text("<table><tr><td>a</td><td>b</td></tr></table>"));
ok("an entity that is not one is left, a number out of range goes", htmlToText("&madeup; &#99999999999; ok") === "&madeup;  ok");
ok("only the first 60,000 characters of HTML are read", htmlToText("a".repeat(70_000)).length === 60_000);
ok("an HTML-only reply with a quote block reads right through replyTextOf", replyHtml('<div dir="ltr">Yes please send a quote for 300 caps</div><div class="gmail_quote">On Tue, Sam wrote:</div>').text === "Yes please send a quote for 300 caps");

// ── addresses ────────────────────────────────────────────────────────────────────────────────────────────
ok("an address with a name", JSON.stringify(parseAddress('"Anna K" <Anna@Brand.co>')) === JSON.stringify({ name: "Anna K", email: "anna@brand.co" }));
ok("a bare address", parseAddress("anna@brand.co").email === "anna@brand.co" && parseAddress("Anna anna@brand.co, bob@x.co").email === "anna@brand.co");
ok("a header of several addresses gives the first", parseAddress("a@x.co, b@y.co").email === "a@x.co");
ok("two '@' in one word is no address", parseAddress("a@b@c.com").email === "" && parseAddress("<a@b@c.com>").email === "");
ok("no dot in the domain is no address (as before)", parseAddress("anna@brand").email === "");
ok("only the first 320 characters are read", parseAddress("x".repeat(400) + " anna@brand.co").email === "");
ok("failedRecipient still finds the address in a bounce's words", failedRecipient({ snippet: "Address not found: your message wasn't delivered to john@brand.com because the address couldn't be found.", exclude: ["sam@kazi.test"] }) === "john@brand.com");

// ── who Gmail vouches for ────────────────────────────────────────────────────────────────────────────────
const AR = (...results) => `mx.google.com; ${results.join("; ")}`;
ok("DKIM pass", senderAuthenticated(AR("dkim=pass header.i=@x.com header.s=s1")));
ok("SPF pass", senderAuthenticated(AR("spf=pass (google.com: domain of a@x.com designates 1.2.3.4 as permitted sender) smtp.mailfrom=a@x.com")));
ok("DMARC pass", senderAuthenticated(AR("dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=x.com")));
ok("all three", senderAuthenticated(AR("dkim=pass header.i=@x.com", "spf=pass smtp.mailfrom=a@x.com", "dmarc=pass header.from=x.com")));
ok("none of them: not vouched for", !senderAuthenticated(AR("dkim=none", "spf=neutral smtp.mailfrom=a@x.com", "dmarc=none")));
ok("failures only: not vouched for", !senderAuthenticated(AR("dkim=fail", "spf=softfail", "dmarc=fail")));
ok("no header at all: not vouched for", !senderAuthenticated(undefined) && !senderAuthenticated("") && !senderAuthenticated(null));
ok("SPF and DKIM pass for another domain but DMARC fails for the From address: not vouched for", !senderAuthenticated(AR("dkim=pass header.i=@evil.test", "spf=pass smtp.mailfrom=a@evil.test", "dmarc=fail (p=NONE) header.from=x.com")));
ok("a pass written inside another result's text does not count", !senderAuthenticated(AR("spf=fail smtp.mailfrom=dkim=pass@evil.test", "dkim=none")));
ok("upper case and spaces around '=' are read", senderAuthenticated(AR("DKIM = PASS header.i=@x.com")));
ok("a huge header is cut, not scanned", (() => { const t0 = performance.now(); const r = senderAuthenticated("x;".repeat(1_000_000) + "dkim=pass"); return !r && performance.now() - t0 < LIMIT_MS; })());
ok("headerValues gives every value in order", JSON.stringify(headerValues({ payload: { headers: [{ name: "Authentication-Results", value: "first" }, { name: "From", value: "x" }, { name: "authentication-results", value: "second" }] } }, "AUTHENTICATION-RESULTS")) === JSON.stringify(["first", "second"]));

// ── what may be sent to ─────────────────────────────────────────────────────────────────────────────────
const refuses = (email, name) => { try { formatAddress({ name: name ?? "Anna", email }); return false; } catch (error) { return error instanceof AddressError; } };
ok("'x>,<evil@example.com' (one prospect row, two recipients) is refused", refuses("x>,<evil@example.com"));
for (const bad of ["a b@c.com", "a@b.com,c@d.com", "a@b.com;c@d.com", 'a"b@c.com', "a(b)@c.com", "<a@b.com>", "a@b@c.com", "@b.com", "a@", "", "a@b.com\r\nBcc: x@y.com", "a@b.com\nx", "a\u0000@b.com", "a:b@c.com", "a\\b@c.com", "a[1]@b.com", "a@b .com", "a@b.com ", " a@b.com", "a\u00a0@b.com"]) {
  ok(`refused: ${JSON.stringify(bad)}`, refuses(bad));
}
for (const good of ["anna@northbound.test", "anna.k+tag@northbound.co.uk", "o'brien@x.ie", "a_b-c@d-e.example", "x@y.zz"]) {
  ok(`accepted: ${good}`, formatAddress({ name: "", email: good }) === good && formatAddress({ name: "Anna", email: good }) === `Anna <${good}>`);
}
ok("the refusal says which address, and that nothing was sent", (() => { try { formatAddress({ email: "x>,<evil@example.com" }); } catch (error) { return /x>,<evil@example\.com/.test(error.message) && /nothing was sent/.test(error.message); } return false; })());
ok("the refusal does not repeat a line break into a message", (() => { try { formatAddress({ email: "a@b.com\r\nBcc: x@y.com" }); } catch (error) { return !/[\r\n]/.test(error.message); } return false; })());
ok("buildMessage refuses it, so the whole send fails before anything is built", (() => { try { buildMessage({ from: { name: "Sam", email: "sam@kazi.test" }, to: { name: "Anna", email: "x>,<evil@example.com" }, subject: "Hi", body: "Hello" }); return false; } catch (error) { return error instanceof AddressError; } })());
ok("…and so does the message with attachments", (() => { try { buildMessageWithAttachments({ from: { name: "Sam", email: "sam@kazi.test" }, to: { name: "Anna", email: "a@b.com,evil@example.com" }, subject: "Hi", body: "Hello" }); return false; } catch (error) { return error instanceof AddressError; } })());
ok("a good message is still built, with the address in To", /\r\nTo: Anna Kowalski <anna@northbound\.test>\r\n/.test(buildMessage({ from: { name: "Sam", email: "sam@kazi.test" }, to: { name: "Anna Kowalski", email: "anna@northbound.test" }, subject: "Hi", body: "Hello" })));

// ── a Gmail answer is read only up to its limit ───────────────────────────────────────────────────────
{
  const realFetch = globalThis.fetch;
  const answer = (bytes, { declared = false } = {}) => async () => {
    const body = JSON.stringify({ id: "m", payload: { body: { data: "A".repeat(bytes) } } });
    return new Response(body, { status: 200, headers: declared ? { "Content-Type": "application/json", "Content-Length": String(body.length) } : { "Content-Type": "application/json" } });
  };
  const call = (maxBytes) => gmail({}, "token", "/messages/m?format=full", {}, maxBytes ? { maxBytes } : {}).then((value) => ({ value }), (error) => ({ error }));
  try {
    globalThis.fetch = answer(500);
    ok("an answer within the limit is read", (await call(10_000)).value?.payload.body.data.length === 500);
    globalThis.fetch = answer(20_000);
    let r = await call(10_000);
    ok("an answer over the limit (no length announced) is refused: 413, reason tooLarge", r.error instanceof GoogleError && r.error.status === 413 && r.error.reason === TOO_LARGE, String(r.error?.message));
    globalThis.fetch = answer(20_000, { declared: true });
    r = await call(10_000);
    ok("…and so is one that announces its length", r.error instanceof GoogleError && r.error.reason === TOO_LARGE);
    globalThis.fetch = answer(20_000);
    r = await call(0);
    ok("without a limit, as before, any size is read", r.value?.payload.body.data.length === 20_000);
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "Not Found", errors: [{ reason: "notFound" }] } }), { status: 404, headers: { "Content-Type": "application/json" } });
    r = await call(10_000);
    ok("an error answer is still a GoogleError with its status and reason", r.error instanceof GoogleError && r.error.status === 404 && r.error.reason === "notFound");
  } finally {
    globalThis.fetch = realFetch;
  }
}

// ── what the database said, kept ─────────────────────────────────────────────────────────────────────────
ok("check keeps Postgres' code on the error it throws", (() => { try { check({ error: { message: "unsupported Unicode escape sequence", code: "22P05" } }); } catch (error) { return error.code === "22P05" && /unsupported Unicode/.test(error.message); } return false; })());
ok("check without a code throws as before, and passes a good answer through", (() => { try { check({ error: { message: "boom" } }); } catch (error) { return error.code === undefined && check({ data: 1 }).data === 1; } return false; })());
ok("decodeSnippet no longer throws on a character number that is not one", decodeSnippet("a &#99999999; b &#0; c &#65; d") === "a  b  c A d", JSON.stringify(decodeSnippet("a &#99999999; b &#0; c &#65; d")));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
