// The message builder with attachments (worker/lib/outreach/mime.js): decode its own output and check every rule of the format. No network.
// Run: node scripts/outreach-requests/mime.test.mjs
import { buildMessage, buildMessageWithAttachments, safeFilename, toBase64Url, wrapBase64 } from "../../worker/lib/outreach/mime.js";

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) pass++;
  else {
    fail++;
    console.log("  FAIL", name, detail ? `-> ${String(detail).slice(0, 500)}` : "");
  }
};

// ── a small reader for what the builder writes ───────────────────────────────────────────────
function unfold(headerBlock) {
  return headerBlock.replace(/\r\n[ \t]+/g, " ");
}
function parseHeaders(block) {
  const out = {};
  for (const line of unfold(block).split("\r\n")) {
    const i = line.indexOf(":");
    if (i > 0) out[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim();
  }
  return out;
}
function splitMessage(raw) {
  const at = raw.indexOf("\r\n\r\n");
  return { headers: parseHeaders(raw.slice(0, at)), headerBlock: raw.slice(0, at), body: raw.slice(at + 4) };
}
function parts(message) {
  const boundary = /boundary="([^"]+)"/.exec(message.headers["content-type"])[1];
  const sections = message.body.split(`--${boundary}`);
  const closing = sections.pop();
  const real = sections.slice(1).map((section) => {
    const trimmed = section.replace(/^\r\n/, "").replace(/\r\n$/, "");
    const at = trimmed.indexOf("\r\n\r\n");
    return { headers: parseHeaders(trimmed.slice(0, at)), body: trimmed.slice(at + 4) };
  });
  return { boundary, parts: real, closing };
}
function decodeQuotedPrintable(text) {
  const joined = text.replace(/=\r\n/g, "");
  const bytes = [];
  for (let i = 0; i < joined.length; i++) {
    if (joined[i] === "=" && /^[0-9A-F]{2}$/.test(joined.slice(i + 1, i + 3))) {
      bytes.push(parseInt(joined.slice(i + 1, i + 3), 16));
      i += 2;
    } else bytes.push(...Buffer.from(joined[i], "utf8"));
  }
  return Buffer.from(bytes).toString("utf8");
}
function decodeWord(value) {
  // an encoded word, and the space that only separates it from another encoded word, are one piece of text
  return value.replace(/=\?UTF-8\?B\?([^?]+)\?=(?:\s+(?==\?UTF-8))?/g, (m, b64) => Buffer.from(b64, "base64").toString("utf8"));
}

const pdfBytes = Buffer.concat([Buffer.from("%PDF-1.4\n%âãÏÓ\n1 0 obj\n<< /Type /Catalog >>\nendobj\n"), Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 37) % 256)), Buffer.from("\n%%EOF\n")]);
const base = {
  from: { name: "Sam Rai", email: "sam@kazi.test" },
  to: { name: "Anna Kowalski", email: "anna@northbound.test" },
  subject: "Re: Hoodies for Northbound",
  body: "Hello Anna,\n\nPlease find our quotation QT-041 attached.\n\nKind regards,\nSam",
  attachments: [{ filename: "QT-041.pdf", contentType: "application/pdf", base64: pdfBytes.toString("base64") }],
};

// ── the shape ────────────────────────────────────────────────────────────────────────────────
const raw = buildMessageWithAttachments({ ...base, inReplyTo: "<m2@kazi.test>", references: ["<m1@kazi.test>", "<m2@kazi.test>"], date: new Date("2026-11-03T10:02:11Z"), boundary: "=_b1" });
const message = splitMessage(raw);
const m = parts(message);
ok("the headers name the sender, the recipient, the subject, the date", message.headers.from === "Sam Rai <sam@kazi.test>" && message.headers.to === "Anna Kowalski <anna@northbound.test>" && message.headers.subject === "Re: Hoodies for Northbound" && message.headers.date === "Tue, 03 Nov 2026 10:02:11 +0000" && message.headers["mime-version"] === "1.0", JSON.stringify(message.headers));
ok("it is multipart/mixed with the boundary it names", message.headers["content-type"] === 'multipart/mixed; boundary="=_b1"' && m.boundary === "=_b1");
ok("two parts and a closing boundary", m.parts.length === 2 && m.closing === "--\r\n", JSON.stringify(m.closing));
ok("threading: In-Reply-To and References", message.headers["in-reply-to"] === "<m2@kazi.test>" && message.headers.references === "<m1@kazi.test> <m2@kazi.test>");
ok("the text part is UTF-8 quoted-printable and says what it says", m.parts[0].headers["content-type"] === 'text/plain; charset="UTF-8"' && m.parts[0].headers["content-transfer-encoding"] === "quoted-printable" && decodeQuotedPrintable(m.parts[0].body).replace(/\r\n/g, "\n") === base.body);
const file = m.parts[1];
ok("the file part: type, name, disposition, base64", file.headers["content-type"] === 'application/pdf; name="QT-041.pdf"' && file.headers["content-disposition"] === 'attachment; filename="QT-041.pdf"' && file.headers["content-transfer-encoding"] === "base64");
const lines = file.body.split("\r\n");
ok("base64 in lines of 76, the last one shorter", lines.slice(0, -1).every((l) => l.length === 76) && lines.at(-1).length <= 76 && lines.at(-1).length > 0, `${lines.map((l) => l.length).slice(-3)}`);
ok("the file comes back exactly as it went in", Buffer.from(lines.join(""), "base64").equals(pdfBytes));
ok("every line break is CRLF (no bare LF or CR anywhere)", !/(?<!\r)\n|\r(?!\n)/.test(raw));
ok("no line is longer than 998 characters (RFC 5322)", raw.split("\r\n").every((l) => l.length <= 998), `${Math.max(...raw.split("\r\n").map((l) => l.length))}`);
ok("it ends with the closing boundary and a line break", raw.endsWith("\r\n--=_b1--\r\n"));
ok("the whole message is ASCII", /^[\x00-\x7f]*$/.test(raw));

// ── subjects, names, addresses that are not plain ───────────────────────────────────────────
const odd = splitMessage(buildMessageWithAttachments({ ...base, subject: "Re: Cotizaci\u00f3n para sudaderas \u2014 Mu\u00f1oz & Hijos \u{1F44D} " + "palabra ".repeat(12), from: { name: "Zo\u00eb \u00d6zt\u00fcrk", email: "zoe@kazi.test" }, to: { name: 'Anna "The Boss" Kowalski, Esq.', email: "anna@northbound.test" } }));
ok("a long non-ASCII subject is encoded words, each short, and decodes back", /=\?UTF-8\?B\?/.test(odd.headerBlock) && decodeWord(odd.headers.subject).startsWith("Re: Cotizaci\u00f3n para sudaderas \u2014 Mu\u00f1oz & Hijos \u{1F44D}") && odd.headerBlock.split("\r\n").every((l) => l.length <= 998) && (odd.headers.subject.match(/=\?UTF-8\?B\?[^?]+\?=/g) ?? []).every((w) => w.length <= 75), odd.headers.subject);
ok("a sender name with accents is an encoded word", decodeWord(odd.headers.from).startsWith("Zo\u00eb \u00d6zt\u00fcrk <zoe@kazi.test>"), odd.headers.from);
ok("a recipient name with quotes and a comma is quoted and escaped", odd.headers.to === '"Anna \\"The Boss\\" Kowalski, Esq." <anna@northbound.test>', odd.headers.to);
const injected = splitMessage(buildMessageWithAttachments({ ...base, subject: "Hello\r\nBcc: evil@example.com", from: { name: "Sam\r\nBcc: x@y.test", email: "sam@kazi.test" } }));
ok("a line break typed into a subject or a name cannot add a header", !("bcc" in injected.headers) && !/\r\nBcc:/i.test(injected.headerBlock), injected.headerBlock);

// ── file names ───────────────────────────────────────────────────────────────────────────────
ok("a plain name stays", safeFilename("QT-041.pdf") === "QT-041.pdf");
ok("a path never survives", !/[\\/]/.test(safeFilename("../../etc/passwd.pdf")) && !/[\\/]/.test(safeFilename("C:\\Users\\x\\offer.pdf")), safeFilename("../../etc/passwd.pdf"));
ok("quotes, colons, stars, line breaks and control characters go", safeFilename('Of"fer:*?<>|\r\n\t\u0000.pdf') === "Of-fer- .pdf".replace("- .", "- .") || !/["':*?<>|\r\n\t\u0000]/.test(safeFilename('Of"fer:*?<>|\r\n\t\u0000.pdf')), safeFilename('Of"fer:*?<>|\r\n\t\u0000.pdf'));
ok("a very long name is cut to 100 characters and keeps its extension", (() => { const n = safeFilename("x".repeat(400) + ".pdf"); return n.length <= 100 && n.endsWith(".pdf"); })());
ok("an emoji is not cut in half", (() => { const n = safeFilename("\u{1F44D}".repeat(150) + ".pdf"); return Array.from(n).length <= 100 && !/[\ud800-\udbff](?![\udc00-\udfff])/.test(n); })());
ok("nothing left falls back", safeFilename("///") !== "" && safeFilename("") === "attachment" && safeFilename(null, "quote.pdf") === "quote.pdf");
const unicodeName = splitMessage(buildMessageWithAttachments({ ...base, attachments: [{ filename: "Cotizaci\u00f3n \u00d1u\u00f1ez \u2014 2026.pdf", contentType: "application/pdf", base64: "JVBERi0=" }] }));
const fileParts = parts(unicodeName).parts[1];
ok("a non-ASCII file name has an ASCII fallback and the RFC 2231 form", /filename="[\x20-\x7e]+"; filename\*=UTF-8''Cotizaci%C3%B3n%20%C3%91u%C3%B1ez%20%E2%80%94%202026\.pdf/.test(fileParts.headers["content-disposition"]) && /name\*=UTF-8''/.test(fileParts.headers["content-type"]), fileParts.headers["content-disposition"]);
ok("the file part's headers are ASCII too", /^[\x00-\x7f]*$/.test(JSON.stringify(fileParts.headers)));

// ── wrapping and boundaries ─────────────────────────────────────────────────────────────────
ok("wrapBase64: exact multiples, remainders, empty", wrapBase64("A".repeat(152)) === "A".repeat(76) + "\r\n" + "A".repeat(76) && wrapBase64("A".repeat(77)) === "A".repeat(76) + "\r\nA" && wrapBase64("") === "" && wrapBase64("AB") === "AB");
ok("each message has its own random boundary, and it appears nowhere in the content", (() => {
  const a = buildMessageWithAttachments(base), b = buildMessageWithAttachments(base);
  const ba = /boundary="([^"]+)"/.exec(a)[1], bb = /boundary="([^"]+)"/.exec(b)[1];
  return ba !== bb && /^=_kazi_[0-9a-f]{24}$/.test(ba) && a.split(`--${ba}`).length === 4;
})());
ok("two attachments are two parts", parts(splitMessage(buildMessageWithAttachments({ ...base, attachments: [base.attachments[0], { filename: "b.pdf", contentType: "application/pdf", base64: "JVBERi0=" }] }))).parts.length === 3);
ok("no attachment is still a valid multipart with just the text", parts(splitMessage(buildMessageWithAttachments({ ...base, attachments: [] }))).parts.length === 1);
ok("a body that looks like a boundary cannot break out (quoted-printable keeps it a text line, and the random boundary is not guessable)", (() => {
  const evil = buildMessageWithAttachments({ ...base, body: "--=_b1\r\nContent-Type: text/html\r\n\r\n<script>", boundary: "=_kazi_realboundary" });
  return parts(splitMessage(evil)).parts.length === 2;
})());
ok("the plain builder is unchanged: one text part, quoted-printable", (() => { const r = splitMessage(buildMessage({ ...base })); return r.headers["content-type"] === 'text/plain; charset="UTF-8"' && decodeQuotedPrintable(r.body).replace(/\r\n/g, "\n") === base.body; })());

// ── the form Gmail takes ─────────────────────────────────────────────────────────────────────
const ref = (text) => Buffer.from(text, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
ok("base64url of ASCII, with the characters base64 would use for + and /", toBase64Url("\u003e\u003e\u003f\u003f~~") === ref("\u003e\u003e\u003f\u003f~~") && toBase64Url("hello+/ world") === ref("hello+/ world"));
ok("base64url of non-ASCII is the UTF-8 bytes', no padding", toBase64Url("h\u00e9llo \u{1F44D}") === ref("h\u00e9llo \u{1F44D}") && !toBase64Url("a").includes("="));
ok("a whole message round-trips through it", Buffer.from(toBase64Url(raw).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("latin1") === raw);
ok("empty", toBase64Url("") === "");

// ── what it costs ───────────────────────────────────────────────────────────────────────────
const big = Buffer.alloc(5 * 1024 * 1024 - 100, 7).toString("base64");
let t0 = performance.now();
const bigRaw = buildMessageWithAttachments({ ...base, attachments: [{ filename: "big.pdf", contentType: "application/pdf", base64: big }] });
const build = performance.now() - t0;
t0 = performance.now();
const encoded = toBase64Url(bigRaw);
const convert = performance.now() - t0;
ok("a 5 MB PDF: built and converted in well under a second of CPU (the Worker takes 400 KB at most now, so this is more than twelve times its worst case)", build + convert < 1000 && encoded.length > bigRaw.length, `build ${build.toFixed(0)} ms, convert ${convert.toFixed(0)} ms`);
console.log(`  (info) a 5 MB PDF: building the message ${build.toFixed(1)} ms, converting it for Gmail ${convert.toFixed(1)} ms in Node`);
const small = Buffer.alloc(150 * 1024, 7).toString("base64");
t0 = performance.now();
toBase64Url(buildMessageWithAttachments({ ...base, attachments: [{ filename: "q.pdf", contentType: "application/pdf", base64: small }] }));
console.log(`  (info) a 150 KB PDF (the usual quotation): ${(performance.now() - t0).toFixed(2)} ms in Node`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
