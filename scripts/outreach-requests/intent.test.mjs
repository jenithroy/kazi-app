// The rules that read a reply (worker/lib/outreach/classify.js classifyIntent, analyse.js): what it asks for, what it says no to, the address it
// carries, the numbers in it. Pure functions, no network. Run: node scripts/outreach-requests/intent.test.mjs
//
// Precision matters more than recall (a false alarm tells the whole team), so the table is as much about what must NOT raise a request.
// Each row: [reply text, intent, wants]. Replies are the kind a UK business really writes.
import { classifyIntent } from "../../worker/lib/outreach/classify.js";
import { analyseReply, extractSpecs, findAddress, isPlainReply } from "../../worker/lib/outreach/analyse.js";

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) pass++;
  else {
    fail++;
    console.log("  FAIL", name, detail ? `-> ${detail}` : "");
  }
};
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

const I = "interested", N = "not_interested", Q = "question", U = "unclear";
const CASES = [
  // ── asks for prices and quotes ───────────────────────────────────────────────────────────────
  ["Hi Sam, thanks for getting in touch. Could you send over some prices for 200 hoodies?", I, ["quote"]],
  ["Yes please send prices", I, ["quote"]],
  ["Hello, can you send me a quote for 500 embroidered caps? Thanks, Dave", I, ["quote"]],
  ["What's your MOQ and lead time?", I, ["quote"]],
  ["How much would 300 branded hoodies cost?", I, ["quote"]],
  ["What are your prices for embroidered polos?", I, ["quote"]],
  ["Please send your price list", I, ["quote"]],
  ["We'd be keen to see a quotation for 100 pieces", I, ["quote"]],
  ["Can you quote for 250 black t-shirts with our logo on the chest?", I, ["quote"]],
  ["Pricing please", I, ["quote"]],
  ["What is your minimum order quantity?", I, ["quote"]],
  ["Do you have a minimum order?", I, ["quote"]],
  ["Could we get a quote for 1,000 tote bags please?", I, ["quote"]],
  ["Cheers Sam. Happy to look at your prices if you can send them over", I, ["quote"]],
  ["What do you charge for embroidery on a hoodie?", I, ["quote"]],
  // ── interest without a specific ask ──────────────────────────────────────────────────────────
  ["Yes we are interested, can you tell us more?", I, []],
  ["Sounds good, let's have a call next week", I, []],
  ["Hi Sam, we're looking for a new manufacturer for our hoodie range. Happy to chat.", I, []],
  ["Interested! Please call me on 07700 900123", I, []],
  ["I'd love to hear more about what you do", I, []],
  ["Thanks Sam, this is quite timely. Can you do embroidered beanies?", I, []],
  ["Yes please", I, []],
  ["Sounds great. Send me more info.", I, []],
  ["Could you give me a call tomorrow?", I, []],
  ["Keen to learn more, can we book a call?", I, []],
  ["We are interested in a trial order of 100 hoodies", I, []],
  ["Hello Sam, yes we'd like to order some hoodies for our staff", I, []],
  ["Not sure about prices yet but it sounds interesting, call me", I, []],
  // ── a physical sample ────────────────────────────────────────────────────────────────────────
  ["Could you send us a sample?", I, ["sample"]],
  ["Can we try a sample hoodie before we commit?", I, ["sample"]],
  ["Do you send samples?", I, ["sample"]],
  ["We'd like a sample of your fabric first please", I, ["sample"]],
  ["Please send a sample", I, ["sample"]],
  ["Is it possible to get swatches?", I, ["sample"]],
  ["Can I get a sample posted to our studio?", I, ["sample"]],
  ["Sample please", I, ["sample"]],
  ["I'd like to see a sample", I, ["sample"]],
  ["Do you send free samples?", I, ["sample"]],
  ["Could we get a sample made up in navy?", I, ["sample"]],
  ["Can you send a sample pack?", I, ["sample"]],
  ["We'd need to see a sample before ordering", I, ["sample"]],
  ["Is a sample free or do you charge?", I, ["sample"]],
  ["Send me a sample of the 320gsm fleece", I, ["sample"]],
  ["Please post a hoodie sample to our London office", I, ["sample"]],
  ["can u send a sample pls", I, ["sample"]],
  ["Could we have a sample please? We make school hoodies", I, ["sample"]],
  ["Could you post us a sample hoodie and a price list?", I, ["quote", "sample"]],
  ["Please send prices and a sample", I, ["quote", "sample"]],
  ["Can we have a quote and a sample of the hoodie?", I, ["quote", "sample"]],
  ["How much for a sample?", I, ["quote", "sample"]],
  // ── a sample they do not want ────────────────────────────────────────────────────────────────
  ["No need for samples", N, []],
  ["We have enough samples already", N, []],
  ["Not interested in samples, thanks", N, []],
  ["Samples aren't needed", N, []],
  ["We already received your samples, thanks", N, []],
  ["We don't need samples, just send prices", I, ["quote"]],
  ["No samples please, but could you send a price list?", I, ["quote"]],
  ["No need for samples, please send prices", I, ["quote"]],
  ["We have our own samples", U, []],
  // ── photos, a catalogue, examples of work: interest, not a sample ───────────────────────────
  ["Could you send some photos of your previous work?", I, []],
  ["Do you have a catalogue?", I, []],
  ["Can I see a portfolio of what you've made?", I, []],
  ["Please send your lookbook", I, []],
  ["Show me what you make", I, []],
  // ── no ───────────────────────────────────────────────────────────────────────────────────────
  ["Not interested, thanks", N, []],
  ["No thanks", N, []],
  ["Thanks but no thanks, we already have a supplier", N, []],
  ["Please remove me from your mailing list", N, []],
  ["Unsubscribe", N, []],
  ["We already work with a manufacturer in Portugal", N, []],
  ["We make everything in-house, thanks", N, []],
  ["Stop emailing me", N, []],
  ["Not interested in prices, thanks", N, []],
  ["We're all set, thanks", N, []],
  ["Please don't contact us again", N, []],
  ["This isn't relevant to us", N, []],
  ["Your prices are too high for us", N, []],
  ["We don't need any more suppliers", N, []],
  ["We use a supplier in Turkey and are happy with them", N, []],
  ["Thanks, we do already have a supplier but would be keen to compare prices", N, []],
  ["No, thank you", N, []],
  ["This is spam", N, []],
  ["We no longer make hoodies", N, []],
  // ── questions about who you are, or anything else ───────────────────────────────────────────
  ["Who are you and how did you get my email address?", Q, []],
  ["Which company is this?", Q, []],
  ["Where are you based?", Q, []],
  ["Is this a scam?", Q, []],
  ["What do you actually do?", Q, []],
  ["How did you find us?", Q, []],
  // ── put off, hedged, away, passed on, nothing to read ───────────────────────────────────────
  ["Yes we are interested but not this year", U, []],
  ["Thanks, maybe next year", U, []],
  ["We might be interested one day", U, []],
  ["I'm out of the office until Monday 14th with limited access to email", U, []],
  ["Thanks for your email. I'll keep your details on file", U, []],
  ["Not at the moment, but please send prices for the future", U, []],
  ["Interested in the future, will be in touch", U, []],
  ["Hi, forwarding this to our buyer Sarah who looks after it", U, []],
  ["Great, thanks", U, []],
  ["OK thanks", U, []],
  ["We only work with UK manufacturers", U, []],
  ["Thanks for getting in touch", U, []],
  ["Will take a look at your website", U, []],
  ["", U, []],
  ["👍", U, []],
];
for (const [text, intent, wants] of CASES) {
  const got = classifyIntent(text);
  ok(`"${text}"`, got.intent === intent && same(got.wants, wants), `expected ${intent} ${JSON.stringify(wants)}, got ${got.intent} ${JSON.stringify(got.wants)} (${got.signal})`);
}
ok(`the table has at least 60 cases (${CASES.length}), and at least 25 about samples`, CASES.length >= 60 && CASES.filter(([t]) => /sample|swatch/i.test(t)).length >= 25, `${CASES.filter(([t]) => /sample|swatch/i.test(t)).length}`);

// ── only the reply's own words count ─────────────────────────────────────────────────────────
ok("quoted history is not read", classifyIntent("Thanks, will think about it.\n\nOn Tue, 3 Nov 2026 at 10:02, Sam Rai <sam@kazi.test> wrote:\n> Could you send prices? Interested in samples?").intent === U);
ok("a quoted line starting with > is not read", classifyIntent("Thanks!\n> If you'd like prices, just say yes").intent === U);
ok("the opt-out flag from isOptOut() wins over every positive word", classifyIntent("yes please send prices", { optOut: true }).intent === N);
ok("curly apostrophes read like straight ones", classifyIntent("We’re not interested, thanks").intent === N && classifyIntent("What’s your MOQ?").intent === I);
ok("capitals and shouting do not matter", classifyIntent("YES PLEASE SEND PRICES").intent === I && classifyIntent("NOT INTERESTED").intent === N);
ok("an address or link in the text is not read as words", classifyIntent("Our site https://example.com/prices-and-samples has it all").intent === U);
ok("'for example' is not an ask for examples", classifyIntent("For example, we sell hoodies").intent === U);
ok("the signal is one short phrase", classifyIntent("Yes please send prices").signal === "asked for prices" && classifyIntent("Could we try a sample first?").signal === "asked for a sample" && classifyIntent("Please send prices and a sample").signal === "asked for prices and a sample");
ok("a negative never leaves wants behind", (() => { const g = classifyIntent("No thanks to the prices, we have a supplier"); return g.intent === N && g.wants.length === 0; })());

// ── the numbers in a reply ───────────────────────────────────────────────────────────────────
const SPECS = [
  ["Could you quote for 200 hoodies?", [{ name: "hoodies", quantity: 200 }]],
  ["We need around 500 pieces", [{ name: "pieces", quantity: 500 }]],
  ["1,000 units please", [{ name: "units", quantity: 1000 }]],
  ["Probably 100+ t-shirts and 50 x caps", [{ name: "t-shirts", quantity: 100 }, { name: "caps", quantity: 50 }]],
  ["It is £200 hoodies", []],
  ["Call 0161 496 0000", []],
  ["We started in 2016", []],
  ["Order 5 hoodies for the team", []],
  ["a minimum of 50 pieces", [{ name: "pieces", quantity: 50 }]],
  ["200 black hoodies", []],
];
for (const [text, items] of SPECS) {
  const got = extractSpecs(text).items;
  ok(`specs "${text}"`, JSON.stringify(got) === JSON.stringify(items), JSON.stringify(got));
}
ok("a logo, embroidery, printing, a month, a budget", (() => {
  const s = extractSpecs("200 hoodies with our embroidered logo by March, budget £5,000");
  return s.logo_or_embroidery === "embroidery" && s.deadline === "by March" && s.budget === "£5,000" && s.items[0].quantity === 200;
})(), JSON.stringify(extractSpecs("200 hoodies with our embroidered logo by March, budget £5,000")));
ok("printing is not embroidery", extractSpecs("screen printed tees").logo_or_embroidery === "printing");
ok("no budget without the word", extractSpecs("it cost £5000 last year").budget === undefined);
ok("deadlines: by 15 June, before Christmas, by the end of May", extractSpecs("by 15 June").deadline === "by 15 June" && extractSpecs("needed before Christmas").deadline === "before Christmas" && extractSpecs("done by the end of May").deadline === "by the end of May");
ok("nothing silly with nothing in it", JSON.stringify(extractSpecs("")) === '{"items":[]}');

// ── addresses, in the shapes the countries we send to write them ────────────────────────────
const YES = [
  ["UK, on lines", "Anna Kowalski\nUnit 4, Mill Lane\nManchester\nM4 5BA\nUnited Kingdom", { postal_code: "M4 5BA", country: "United Kingdom", name: "Anna Kowalski", line1: "Unit 4, Mill Lane", city: "Manchester" }],
  ["UK, in a sentence", "Sure, please send it to Unit 4, Mill Lane, Manchester M4 5BA. Thanks! Anna", { postal_code: "M4 5BA" }],
  ["UK with a phone number", "Anna Kowalski, 12 Station Road, Leeds LS1 4DY, UK. Phone 0113 496 0000", { postal_code: "LS1 4DY", country: "UK", phone: "0113 496 0000" }],
  ["UK, London postcode", "Please post it to Dave Jones, 22 Baker Street, London NW1 6XE", { postal_code: "NW1 6XE" }],
  ["UK, with greeting and sign-off", "Hi Sam, yes please! Our address is:\nNorthbound Apparel\n4 Mill Lane\nManchester\nM4 5BA\nThanks, Anna", { postal_code: "M4 5BA", name: "Northbound Apparel" }],
  ["US", "John Smith\n350 Fifth Avenue\nNew York, NY 10118\nUSA", { postal_code: "10118", region: "NY", country: "USA", name: "John Smith" }],
  ["US, on one line", "Ship to 1600 Pennsylvania Avenue NW, Washington, DC 20500, USA", { postal_code: "20500", region: "DC" }],
  ["Germany", "Musterstraße 12, 10115 Berlin, Germany", { postal_code: "10115", city: "Berlin", country: "Germany" }],
  ["France", "12 Rue de Rivoli\n75001 Paris\nFrance", { country: "France" }],
  ["Spain", "Calle Mayor 5, 28013 Madrid, España", { postal_code: "28013", city: "Madrid", country: "España" }],
  ["Italy", "Via Roma 10, 20121 Milano, Italy", { country: "Italy" }],
  ["Netherlands", "Keizersgracht 123, 1015 CJ Amsterdam", { postal_code: "1015 CJ" }],
  ["Ireland", "12 Main Street, Dublin D02 X285, Ireland", { postal_code: "D02 X285", country: "Ireland" }],
  ["Canada", "123 Main St, Toronto, ON M5V 2T6, Canada", { postal_code: "M5V 2T6", country: "Canada" }],
  ["Australia", "5 George St, Sydney NSW 2000, Australia", { country: "Australia" }],
  ["India", "Flat 4B, MG Road, Bengaluru 560001, India", { postal_code: "560001", country: "India" }],
  ["Nepal", "Sankhamul-31, Kathmandu 44600, Nepal", { postal_code: "44600", country: "Nepal" }],
  ["UAE, with no postcode at all", "Office 12, Business Bay, Dubai, UAE", { country: "UAE" }],
  ["New Zealand, a PO box", "PO Box 123, Auckland 1140, New Zealand", { country: "New Zealand" }],
  ["a phone number with the address", "Unit 4, Mill Lane, Manchester M4 5BA\nTel: +44 161 496 0000", { postal_code: "M4 5BA", phone: "+44 161 496 0000" }],
];
for (const [name, text, expect] of YES) {
  const got = findAddress(text);
  const addr = got.address ?? {};
  const wrong = Object.entries(expect).filter(([k, v]) => addr[k] !== v);
  ok(`address: ${name}`, got.is_address === true && typeof addr.raw === "string" && addr.raw.length > 5 && wrong.length === 0, `${got.is_address} ${JSON.stringify(addr)} wrong: ${JSON.stringify(wrong)}`);
}
const NO = [
  "Thanks!", "Yes please", "Can you send it to our Manchester office?", "Call me on 07700 900123", "We need 200 hoodies by March", "Our office is on Mill Lane",
  "We are based in London, UK, and we need 200 hoodies", "My number is 0161 496 0000", "We ordered 5,000 units last year", "See you at 10 Downing Street tomorrow",
  "Which size is the sample?", "Same address as before please", "Thanks, Anna -- Anna Kowalski Director, Northbound Apparel 0161 496 0000 On Tue, 3 Nov 2026 at 10:02, Sam Rai", "Call 0161 496 0000 On Monday please", "Order 12345 Shipped today", "Please use the address on the invoice", "Our designer is in Leeds and our studio in Bristol",
];
for (const text of NO) ok(`not an address: "${text}"`, findAddress(text).is_address === false, JSON.stringify(findAddress(text)));
ok("a long reply is not an address", findAddress("x ".repeat(900) + "Unit 4, Mill Lane, Manchester M4 5BA").is_address === false);
ok("quoted history is not read for an address", findAddress("Thanks!\n\nOn Tue, 3 Nov 2026, Sam wrote:\n> Unit 4, Mill Lane, Manchester M4 5BA").is_address === false);

// ── the whole analysis ───────────────────────────────────────────────────────────────────────
let a = analyseReply("Yes please send prices for 200 hoodies with embroidered logos by March");
ok("summary: what was asked, then what was said", a.analysis.summary === "Asked for prices: 200 hoodies, embroidery, by March" && a.intent === I && same(a.wants, ["quote"]), a.analysis.summary);
ok("the analysis has the documented shape", ["summary", "intent", "wants", "specs", "is_address", "address", "needs_human"].every((k) => k in a.analysis) && a.analysis.is_address === false && a.analysis.address === null && a.analysis.needs_human === true);
ok("…and says when nobody needs to read the reply", analyseReply("Yes please").analysis.needs_human === false);
a = analyseReply("Could you post us a sample hoodie and a price list?");
ok("summary: both", a.analysis.summary === "Asked for prices and a sample", a.analysis.summary);
a = analyseReply("Interested, call me");
ok("summary: interest without an ask", a.analysis.summary === "Said they are interested" && a.wants.length === 0);
a = analyseReply("Not interested, thanks");
ok("a no: says so, and a person is to read it", a.analysis.intent === N && /said no/i.test(a.analysis.summary) && a.analysis.needs_human === true);
a = analyseReply("Which size is the sample?");
ok("a question: a person is to read it", a.analysis.intent === Q && a.analysis.needs_human === true && !a.analysis.is_address);
a = analyseReply("Thanks!");
ok("plain thanks: nobody needs to read it", a.analysis.needs_human === false && isPlainReply("Thanks!") && !isPlainReply("Thanks! I will send it on 12 June"));
a = analyseReply("Please see the attached form for our warehouse details and the delivery windows we have available during the week, thank you");
ok("something the rules cannot place: a person is to read it", a.analysis.needs_human === true && a.analysis.is_address === false);
a = analyseReply("Anna Kowalski\nUnit 4, Mill Lane\nManchester\nM4 5BA\nUnited Kingdom");
ok("an address: said so, with the fields, and nobody needs to read it", a.analysis.is_address === true && a.analysis.address.postal_code === "M4 5BA" && a.analysis.needs_human === false && a.analysis.summary === "Sent a delivery address");
a = analyseReply("Yes please! Send it to Unit 4, Mill Lane, Manchester M4 5BA");
ok("interest and an address in one reply", a.intent === I && a.analysis.is_address === true && a.analysis.address.postal_code === "M4 5BA");
a = analyseReply("Not interested", { optOut: true });
ok("an opt-out is a no", a.intent === N);
ok("everything stays within the sizes the database allows", (() => {
  const big = analyseReply("Yes please send prices for 200 hoodies " + "word ".repeat(2000));
  return JSON.stringify(big.analysis).length < 20000 && (big.analysis.summary ?? "").length <= 200;
})());
ok("a reply of nothing", analyseReply("").intent === U && analyseReply(null).intent === U && analyseReply(undefined).analysis.is_address === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
