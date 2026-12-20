// What the Requests screen shows of a request, as plain functions (src/lib/outreach/requestView.js) and the emails it shows before they go
// (worker/lib/outreach/requestEmails.js). No network, no browser. Run: node scripts/outreach-requests/view.test.mjs
import {
  ADDRESS_FIELDS, KIND_LABEL, TODO_STATUSES, addressLines, ago, groupOf, isOpen, needsTeam, prospectPath, quoteStartFrom, requestContext, requestName, specLines, statusLabel, statusTone, when,
} from "../../src/lib/outreach/requestView.js";
import { REQUEST_EMAILS, quoteEmailBody, requestEmailBody, requestEmailSubject } from "../../worker/lib/outreach/requestEmails.js";

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) pass++;
  else {
    fail++;
    console.log("  FAIL", name, detail ? `-> ${String(detail).slice(0, 400)}` : "");
  }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── statuses ────────────────────────────────────────────────────────────────────────────────
const QUOTE = ["new", "preparing", "sent", "dismissed"];
const SAMPLE = ["new", "accepted", "awaiting_address", "address_received", "posted", "declined", "dismissed", "needs_attention"];
const proper = (label) => typeof label === "string" && label.length > 2 && label[0] === label[0].toUpperCase() && !label.includes("_");
for (const status of QUOTE) ok(`quote ${status} has a label`, proper(statusLabel("quote", status)), statusLabel("quote", status));
for (const status of SAMPLE) ok(`sample ${status} has a label`, proper(statusLabel("sample", status)), statusLabel("sample", status));
ok("labels are plain words", statusLabel("sample", "awaiting_address") === "Waiting for address" && statusLabel("sample", "needs_attention") === "Needs a look" && statusLabel("quote", "preparing") === "Preparing");
ok("an unknown status is shown as it is, never blank", statusLabel("sample", "wibble") === "wibble" && statusLabel("nonsense", "new") === "new");
ok("kind labels", KIND_LABEL.quote === "Quote" && KIND_LABEL.sample === "Sample");

const group = (kind, status) => groupOf({ kind, status });
ok("what needs the team is To do", ["new", "needs_attention", "address_received"].every((s) => group("sample", s) === "todo") && group("quote", "new") === "todo");
ok("what is moving is In progress", ["accepted", "awaiting_address"].every((s) => group("sample", s) === "progress") && group("quote", "preparing") === "progress");
ok("what is finished is Done", ["posted", "declined"].every((s) => group("sample", s) === "done") && group("quote", "sent") === "done");
ok("dismissed is its own", group("quote", "dismissed") === "dismissed" && group("sample", "dismissed") === "dismissed");
ok("every real status lands in exactly one group", [...QUOTE.map((s) => ["quote", s]), ...SAMPLE.map((s) => ["sample", s])].every(([k, s]) => ["todo", "progress", "done", "dismissed"].includes(group(k, s))));
ok("the badge counts exactly the To do statuses", same([...TODO_STATUSES].sort(), ["address_received", "needs_attention", "new"]));
ok("needsTeam and isOpen agree with the groups", needsTeam({ status: "new" }) && !needsTeam({ status: "posted" }) && isOpen({ status: "accepted" }) && isOpen({ status: "new" }) && !isOpen({ status: "sent" }) && !isOpen({ status: "dismissed" }));
ok("tones", statusTone("new") === "warn" && statusTone("needs_attention") === "bad" && statusTone("sent") === "good" && statusTone("preparing") === "info" && statusTone("dismissed") === undefined);

// ── names ───────────────────────────────────────────────────────────────────────────────────
ok("a request is named by its company, else its person, else its address", requestName({ company: " Acme ", contact_name: "Ann", contact_email: "a@x.test" }) === "Acme"
  && requestName({ company: " ", contact_name: " Ann ", contact_email: "a@x.test" }) === "Ann" && requestName({ company: null, contact_name: null, contact_email: "a@x.test" }) === "a@x.test");
ok("the prospect page link is escaped", prospectPath("a b&c") === "/marketing/outreach/prospect?id=a%20b%26c");

// ── addresses ──────────────────────────────────────────────────────────────────────────────
ok("no address is no lines", same(addressLines(null), []) && same(addressLines({}), []) && same(addressLines("nope"), []));
ok("an address read from a reply is shown as they wrote it", same(addressLines({ raw: "A. K\n12 High St\nLeeds LS1 4AB\nUK", line1: "wrong guess", phone: "07700 900123" }, "rules"), ["A. K", "12 High St", "Leeds LS1 4AB", "UK", "Phone 07700 900123"]));
ok("an address a person typed is shown as the fields they filled in", same(addressLines({ name: "A K", line1: "12 High St", city: "Leeds", postal_code: "LS1 4AB", country: "UK", raw: "ignored" }, "team"), ["A K", "12 High St", "Leeds LS1 4AB", "UK"]));
ok("typed fields with no raw", same(addressLines({ line1: "1 Road", line2: "Flat 2", city: "Town", region: "ST", postal_code: "12345", country: "US" }), ["1 Road", "Flat 2", "Town ST 12345", "US"]));
ok("a phone already in the lines is not said twice", same(addressLines({ raw: "1 Road\nTown\nTel 0161 496 0000", phone: "0161 496 0000" }), ["1 Road", "Town", "Tel 0161 496 0000"]));
ok("non-UK addresses come out whole", same(addressLines({ raw: "Bahnhofstrasse 12\n8001 Zürich\nSwitzerland" }), ["Bahnhofstrasse 12", "8001 Zürich", "Switzerland"]) && same(addressLines({ name: "Pia", line1: "Thamel Marg 7", city: "Kathmandu", postal_code: "44600", country: "Nepal" }, "team"), ["Pia", "Thamel Marg 7", "Kathmandu 44600", "Nepal"]));
ok("odd values do not break it", same(addressLines({ line1: 5, raw: { a: 1 }, phone: null }), []));
ok("the address fields are the database's (limits too)", same(ADDRESS_FIELDS.map((f) => f.key), ["name", "line1", "line2", "city", "region", "postal_code", "country", "phone"]) && ADDRESS_FIELDS.find((f) => f.key === "postal_code").limit === 20 && ADDRESS_FIELDS.find((f) => f.key === "line1").limit === 200);

// ── specs ───────────────────────────────────────────────────────────────────────────────────
ok("no specs, no lines", same(specLines(null), []) && same(specLines({}), []) && same(specLines("x"), []));
ok("specs read as short lines", same(specLines({ items: [{ name: "hoodies", quantity: 200, colour: "black", size: "S-XL" }], logo_or_embroidery: "embroidery", deadline: "March", budget: "£5000", destination_country: "UK", other: "rush" }),
  ["200 hoodies, black, size S-XL", "Logo or embroidery: embroidery", "Needed by: March", "Budget: £5000", "Delivering to: UK", "Anything else: rush"]));
ok("big quantities get separators", specLines({ items: [{ name: "caps", quantity: 12000 }] })[0] === "12,000 caps");
ok("an item without a quantity is still a line", same(specLines({ items: [{ name: "hoodie" }, { quantity: "" }, null, "x"] }), ["hoodie"]));
ok("at most twenty items", specLines({ items: Array.from({ length: 50 }, (_, i) => ({ name: `item${i}`, quantity: 10 })) }).length === 20);
ok("text from a stranger stays text", specLines({ items: [{ name: "<img src=x onerror=alert(1)>", quantity: 5 }] })[0] === "5 <img src=x onerror=alert(1)>");

// ── time ────────────────────────────────────────────────────────────────────────────────────
const now = Date.parse("2026-12-20T12:00:00Z");
const before = (ms) => new Date(now - ms).toISOString();
ok("a moment ago", ago(before(20 * 1000), now) === "just now" && ago(before(-5000), now) === "just now");
ok("minutes, hours, days", ago(before(5 * 60e3), now) === "5 min ago" && ago(before(3 * 3600e3), now) === "3 h ago" && ago(before(26 * 3600e3), now) === "1 day ago" && ago(before(3 * 86400e3), now) === "3 days ago");
ok("older than a week is a date", /^\d{1,2} [A-Z][a-z]{2}$/.test(ago(before(20 * 86400e3), now)) && /\d{4}$/.test(ago(before(400 * 86400e3), now)));
ok("rubbish gives nothing", ago("nope", now) === "" && ago(null, now) === "" && when("nope") === "" && when(null) === "");

// ── a new quotation starts from the request ────────────────────────────────────────────────
const start = quoteStartFrom({ company: "Northbound Apparel", contact_phone: "+44 161 496 0000", contact_city: "Manchester", contact_country: "United Kingdom", summary: "Asked for prices: 200 hoodies", reply_excerpt: "secret words" });
ok("client, phone and place start in", same(start, { clientName: "Northbound Apparel", clientPhone: "+44 161 496 0000", clientAddress: "Manchester, United Kingdom" }));
ok("nothing from the reply goes onto a legal document", !JSON.stringify(start).includes("secret") && !("note" in start));
ok("a request with little still starts a quotation", same(quoteStartFrom({ contact_email: "a@x.test" }), { clientName: "a@x.test", clientPhone: "", clientAddress: "" }));
ok("what it is for", requestContext({ company: "Northbound Apparel", summary: "Asked for prices:  200  hoodies" }) === "Northbound Apparel: Asked for prices: 200 hoodies" && requestContext({ contact_email: "a@x.test" }) === "a@x.test");

// ── the emails a person is shown before they go ──────────────────────────────────────────────
const who = { contactName: "Anna Kowalski", senderName: "Sam Rai", signature: "{{sender_name}}\nKazi Manufacturing" };
const hello = requestEmailBody("address_request", who);
ok("greets by first name, one sentence, signs off, then the signature", hello === `Hello Anna,\n\n${REQUEST_EMAILS.address_request.line}\n\nKind regards,\nSam\n\nSam Rai\nKazi Manufacturing`, JSON.stringify(hello));
ok("no name still reads well", requestEmailBody("decline_notice", { signature: "" }).startsWith("Hello,\n\n") && requestEmailBody("decline_notice", {}).endsWith("Kind regards,"));
ok("the tracking note goes in the dispatch email, on one line, and nowhere else", requestEmailBody("dispatch_notice", { ...who, trackingNote: "DHL\n123  456" }).includes("Your sample is on its way. DHL 123 456")
  && !requestEmailBody("address_request", { ...who, trackingNote: "DHL" }).includes("DHL"));
ok("a signature that cannot be filled in is left out, not sent with its braces", !requestEmailBody("address_request", { ...who, signature: "{{no_such_thing}}" }).includes("{{"));
ok("the four emails and only four", same(Object.keys(REQUEST_EMAILS).sort(), ["address_reask", "address_request", "decline_notice", "dispatch_notice"]));
let threw = false;
try { requestEmailBody("anything_else", who); } catch { threw = true; }
ok("there is no way to ask for any other text", threw);
ok("a subject is a reply in their thread", requestEmailSubject("Custom hoodies") === "Re: Custom hoodies" && requestEmailSubject("Re: Custom hoodies") === "Re: Custom hoodies" && requestEmailSubject("", "Your quotation") === "Your quotation" && requestEmailSubject(null) === "Your sample");
const q = quoteEmailBody({ ...who, quotationNumber: "QT-041" });
ok("the quotation email's starting text", q.startsWith("Hello Anna,\n\nThanks for your reply. Please find our quotation QT-041 attached. It is valid for 30 days.\n\nIf anything needs changing, just reply to this email.\n\nKind regards,\nSam\n\nSam Rai"), JSON.stringify(q));
ok("without a number it still reads", quoteEmailBody({ contactName: "A" }).includes("Please find our quotation attached."));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
