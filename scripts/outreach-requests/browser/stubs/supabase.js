// In-memory stand-in for the supabase-js client: the requests tables and the outreach_request_* functions, mirroring what migration 0088 does
// (same statuses, same refusals, same sentences), so the real Billing › Requests screen can be driven end to end without a network.
// The hash is `scenario|path|profile|variant,variant|theme`; the variants shape the data (many, empty, missing, readfail, …).
const T0 = Date.now();
const MIN = 60000;
const HOUR = 3600000;
const DAY = 86400000;
const ago = (ms) => new Date(T0 - ms).toISOString();
const hashParts = decodeURIComponent(location.hash.slice(1)).split("|");
const variants = (hashParts[3] || "").split(",").filter(Boolean);
export const has = (v) => variants.includes(v);

let seq = 5000;
const uuid = () => {
  seq += 1;
  const hex = seq.toString(16).padStart(12, "0");
  return `00000000-0000-4000-8000-${hex}`;
};

if (has("failonce")) window.__failList = 1;      // the first read of the list fails, the next ones work
export const log = [];                    // every write: { rpc, args }
export const calls = (window.__calls = []);

const blank = {
  kind: "quote", status: "new", source: "reply_detected", company: null, contact_name: null, contact_email: "", contact_phone: null, website: null, contact_city: null, contact_country: null,
  summary: null, specs: null, analysis_source: "rules", reply_excerpt: null, reply_received_at: null, reason: "", prospect_id: null, enrollment_id: null, message_id: null, mailbox_id: "mb-1",
  thread_subject: null, gmail_thread_id: "thread-1", quotation_id: null, quotation_number: null, sending_at: null, send_error: null, sent_at: null, sent_by: null, sent_by_name: null,
  delivery: null, delivery_received_at: null, delivery_source: null, tracking_note: null, posted_at: null, posted_by: null, posted_by_name: null, decided_by: null, decided_by_name: null,
  decided_at: null, decision_note: null, address_requests_sent: 0, last_address_request_at: null, pending_email: null, email_due_at: null, email_claimed_at: null, email_attempts: 0, email_error: null,
  reply_pending_at: null, attention_reason: null, notes: null, assigned_to: null, assigned_name: null, dismissed_at: null, dismissed_by_name: null, dismiss_reason: null,
};

const req = (id, over) => ({ ...blank, id, created_at: ago(DAY), updated_at: ago(DAY), reply_received_at: ago(DAY), prospect_id: `p-${id}`, ...over });

const REPLY = {
  northbound: "Hi Sam,\n\nThanks for getting in touch. Yes, we are looking for a supplier for our autumn range. Could you send prices for 200 hoodies in black and navy, sizes S to XL, with our logo embroidered on the chest? We would need them by March.\n\nAnna",
  sample: "Hello,\n\nThis looks interesting. Could you send us a sample of the hoodie before we decide? We make about 300 a year.\n\nThanks,\nMarta",
  address: "Yes please send a sample!\n\nMarta Schneider\nBahnhofstrasse 12\n8001 Zürich\nSwitzerland\n+41 44 555 01 23",
};

function fixtures() {
  const rows = [
    req("a1", { kind: "quote", status: "new", company: "Northbound Apparel", contact_name: "Anna Kowalski", contact_email: "anna@northbound.test", contact_phone: "+44 161 496 0000", website: "northbound.test", contact_city: "Manchester", contact_country: "United Kingdom",
      summary: "Asked for prices: 200 hoodies, embroidery, by March", specs: { items: [{ name: "hoodies", quantity: 200, colour: "black and navy", size: "S-XL", notes: "" }], logo_or_embroidery: "embroidery on the chest", deadline: "March" },
      reply_excerpt: REPLY.northbound, thread_subject: "Custom hoodies for Northbound", reason: 'Replied: "Could you send prices for 200 hoodies" (detected: Asked for prices)', created_at: ago(7 * MIN), updated_at: ago(7 * MIN), reply_received_at: ago(8 * MIN) }),
    req("a2", { kind: "quote", status: "preparing", company: "Alder & Co", contact_name: "Ada Alder", contact_email: "ada@alder.test", summary: "Asked for a price list", reply_excerpt: "Please send your price list and minimum order quantities.", thread_subject: "Small-run hoodies", assigned_to: "u2", assigned_name: "Priya Shah", created_at: ago(5 * HOUR), updated_at: ago(2 * HOUR) }),
    req("a3", { kind: "quote", status: "preparing", company: "Cedar Clothing", contact_name: "Cara Cedar", contact_email: "cara@cedar.test", summary: "Asked for prices: 80 jackets", reply_excerpt: "Can you quote for 80 jackets with our woven label?", thread_subject: "Jackets", assigned_to: "me", assigned_name: "Sam Rai", quotation_id: "q17", quotation_number: "QT-017", created_at: ago(2 * DAY), updated_at: ago(3 * HOUR) }),
    req("a4", { kind: "quote", status: "sent", company: "Delta Denim", contact_name: "Dan Delta", contact_email: "dan@delta.test", summary: "Asked for prices: 120 aprons", reply_excerpt: "Quote for 120 denim aprons please.", thread_subject: "Aprons", assigned_name: "Sam Rai", quotation_id: "q12", quotation_number: "QT-012", sent_at: ago(DAY), sent_by_name: "Sam Rai", created_at: ago(4 * DAY), updated_at: ago(DAY) }),
    req("00000000-0000-4000-8000-0000000000a5", { kind: "quote", status: "dismissed", company: "Elm Outfitters", contact_name: "Eve Elm", contact_email: "eve@elm.test", summary: null, reply_excerpt: "Please remove me from your list.", dismissed_at: ago(6 * DAY), dismissed_by_name: "Priya Shah", dismiss_reason: "They only asked to be removed", created_at: ago(7 * DAY), updated_at: ago(6 * DAY) }),
    req("a6", { kind: "quote", status: "preparing", company: "Foxglove Studio", contact_name: "Finn Fox", contact_email: "finn@foxglove.test", summary: "Asked for prices: 60 tote bags", reply_excerpt: "Prices for 60 tote bags?", assigned_name: "Sam Rai", quotation_id: "q18", quotation_number: "QT-018", sending_at: ago(30 * 1000), created_at: ago(DAY), updated_at: ago(60 * 1000) }),
    req("a7", { kind: "quote", status: "preparing", company: "Ginkgo Goods", contact_name: "Gina Ginkgo", contact_email: "gina@ginkgo.test", summary: "Asked for prices: 40 caps", reply_excerpt: "Quote for 40 caps please.", assigned_name: "Sam Rai", quotation_id: "q19", quotation_number: "QT-019", sending_at: ago(10 * MIN), send_error: null, created_at: ago(DAY), updated_at: ago(10 * MIN) }),
    req("a8", { kind: "sample", status: "new", company: "Harbour & Pine", contact_name: "Marta Schneider", contact_email: "marta@harbourpine.test", contact_phone: "+41 44 555 01 23", website: "https://harbourpine.test", contact_country: "Switzerland",
      summary: "Asked for a sample: hoodie", specs: { items: [{ name: "hoodie", quantity: 1 }], other: "about 300 a year" }, reply_excerpt: REPLY.sample, thread_subject: "Hoodies for Harbour & Pine", reason: 'Replied: "Could you send us a sample" (detected: Asked for a sample)', created_at: ago(20 * MIN), updated_at: ago(20 * MIN), reply_received_at: ago(21 * MIN) }),
    req("a9", { kind: "sample", status: "new", company: "Ivy Lane", contact_name: "Ivy Lane", contact_email: "hello@ivylane.test", summary: "Asked for a sample, and sent an address", reply_excerpt: REPLY.address, thread_subject: "Samples", delivery: { raw: "Marta Schneider\nBahnhofstrasse 12\n8001 Zürich\nSwitzerland", phone: "+41 44 555 01 23" }, delivery_received_at: ago(HOUR), delivery_source: "rules", created_at: ago(HOUR), updated_at: ago(HOUR) }),
    req("b1", { kind: "sample", status: "accepted", company: "Juniper Knitwear", contact_name: "Jo Juniper", contact_email: "jo@juniper.test", summary: "Asked for a sample: knit beanie", reply_excerpt: "Could we try a sample of your beanie?", decided_by_name: "Sam Rai", decided_at: ago(40 * 1000), pending_email: "address_request", email_due_at: ago(30 * 1000), assigned_name: "Sam Rai", created_at: ago(3 * HOUR), updated_at: ago(40 * 1000) }),
    req("b2", { kind: "sample", status: "awaiting_address", company: "Kestrel Outdoor", contact_name: "Kit Kestrel", contact_email: "kit@kestrel.test", summary: "Asked for a sample: fleece", reply_excerpt: "A sample of the fleece would help.", decided_by_name: "Priya Shah", decided_at: ago(DAY), address_requests_sent: 2, last_address_request_at: ago(3 * HOUR), assigned_name: "Priya Shah", created_at: ago(2 * DAY), updated_at: ago(3 * HOUR) }),
    req("b3", { kind: "sample", status: "address_received", company: "Larch & Lime", contact_name: "Lena Larch", contact_email: "lena@larch.test", summary: "Asked for a sample: hoodie", reply_excerpt: "Sure, here is the address.", decided_by_name: "Sam Rai", decided_at: ago(2 * DAY), assigned_name: "Sam Rai", delivery: { raw: "Lena Larch\n14 Mill Lane\nBristol BS1 4DJ\nUnited Kingdom", name: "Lena Larch", line1: "14 Mill Lane", city: "Bristol", postal_code: "BS1 4DJ", country: "United Kingdom", phone: "07700 900123" }, delivery_received_at: ago(2 * HOUR), delivery_source: "rules", created_at: ago(3 * DAY), updated_at: ago(2 * HOUR) }),
    req("b4", { kind: "sample", status: "posted", company: "Maple Mills", contact_name: "Max Maple", contact_email: "max@maple.test", summary: "Asked for a sample: tee", reply_excerpt: "Please send a sample tee.", decided_by_name: "Sam Rai", decided_at: ago(5 * DAY), assigned_name: "Sam Rai", delivery: { name: "Max Maple", line1: "2 Quay Street", city: "Dublin", postal_code: "D02 X285", country: "Ireland" }, delivery_received_at: ago(4 * DAY), delivery_source: "team", posted_at: ago(2 * DAY), posted_by_name: "Sam Rai", tracking_note: "An Post tracked, EE123456789IE", created_at: ago(6 * DAY), updated_at: ago(2 * DAY) }),
    req("b5", { kind: "sample", status: "declined", company: "Nettle & Rye", contact_name: "Nia Nettle", contact_email: "nia@nettle.test", summary: "Asked for a sample", reply_excerpt: "Could we get a free sample?", decided_by_name: "Priya Shah", decided_at: ago(3 * DAY), decision_note: "Too small an order to sample", created_at: ago(4 * DAY), updated_at: ago(3 * DAY) }),
    req("b6", { kind: "sample", status: "needs_attention", company: "Oakley Wear", contact_name: "Olly Oakley", contact_email: "olly@oakley.test", summary: "Asked for a sample", reply_excerpt: "Do you ship to the US, and what would customs cost? I would not want a surprise bill for a sample.", decided_by_name: "Sam Rai", decided_at: ago(2 * DAY), address_requests_sent: 1, attention_reason: "They wrote back with a question instead of an address: “Do you ship to the US, and what would customs cost?”", assigned_name: "Sam Rai", created_at: ago(3 * DAY), updated_at: ago(5 * HOUR) }),
    req("b7", { kind: "sample", status: "address_received", company: "Poplar Print", contact_name: "Pia Poplar", contact_email: "pia@poplar.test", summary: "Asked for a sample", reply_excerpt: "We spoke on the phone. Details to follow.", decided_by_name: "Sam Rai", assigned_name: "Sam Rai", delivery: { name: "Pia Poplar", line1: "Thamel Marg 7", line2: "Ward 26", city: "Kathmandu", postal_code: "44600", country: "Nepal", phone: "+977 1 5550123" }, delivery_received_at: ago(HOUR), delivery_source: "team", created_at: ago(DAY), updated_at: ago(HOUR) }),
  ];
  return rows;
}

function manyRows() {
  const out = [];
  for (let i = 0; i < 100; i += 1) {
    const sample = i % 3 === 0;
    out.push(req(`m${i}`, {
      kind: sample ? "sample" : "quote", status: sample ? ["new", "accepted", "awaiting_address", "address_received", "posted", "declined"][i % 6] : ["new", "preparing", "sent", "dismissed"][i % 4],
      company: `Brand number ${i + 1}`, contact_name: `Person ${i + 1}`, contact_email: `p${i}@brand${i}.test`, summary: sample ? "Asked for a sample" : `Asked for prices: ${50 + i} items`,
      reply_excerpt: "Please send details.", created_at: ago(i * HOUR * 3), updated_at: ago(i * HOUR * 2), assigned_name: i % 2 ? "Sam Rai" : null,
    }));
  }
  return out;
}

export const quotations = [
  { id: "q17", quotationNumber: "QT-017", clientName: "Cedar Clothing", status: "Draft", date: "2026-12-18", totalNPR: 184000, currency: "NPR", updatedAt: ago(3 * HOUR), items: [] },
  { id: "q18", quotationNumber: "QT-018", clientName: "Foxglove Studio", status: "Draft", date: "2026-12-19", totalNPR: 62000, currency: "NPR", updatedAt: ago(HOUR), items: [] },
  { id: "q19", quotationNumber: "QT-019", clientName: "Ginkgo Goods", status: "Draft", date: "2026-12-19", totalNPR: 41500, currency: "NPR", updatedAt: ago(HOUR), items: [] },
  { id: "q12", quotationNumber: "QT-012", clientName: "Delta Denim", status: "Sent", date: "2026-12-15", totalNPR: 96000, currency: "NPR", updatedAt: ago(DAY), items: [] },
  { id: "q10", quotationNumber: "QT-010", clientName: "Northbound Apparel", status: "Accepted", date: "2026-11-02", totalNPR: 310000, currency: "NPR", updatedAt: ago(30 * DAY), items: [] },
  { id: "q09", quotationNumber: "QT-009", clientName: "Harbour & Pine", status: "Rejected", date: "2026-10-20", totalNPR: 75000, currency: "NPR", updatedAt: ago(40 * DAY), items: [] },
  { id: "q08", quotationNumber: "QT-008", clientName: "Alder & Co", status: "Draft", date: "2026-10-12", totalNPR: 120000, currency: "NPR", updatedAt: ago(50 * DAY), items: [] },
];

export const db = {
  outreach_requests: has("empty") ? [] : has("many") ? [...fixtures(), ...manyRows()] : fixtures(),
  outreach_request_events: [],
  quotations: quotations.map((q) => ({ ...q })),
};
if (has("onlydone")) db.outreach_requests = db.outreach_requests.filter((r) => ["sent", "posted", "declined", "dismissed"].includes(r.status));

const ev = (request_id, event, actor_name, detail, created_at) => db.outreach_request_events.push({ id: uuid(), request_id, event, actor_name, detail, created_at });
// timelines for a few of them
ev("a1", "created", null, "Quote request raised from their reply", ago(7 * MIN));
ev("a3", "created", null, "Quote request raised from their reply", ago(2 * DAY));
ev("a3", "preparing", "Sam Rai", "Started on the quotation", ago(DAY));
ev("a3", "quotation_linked", "Sam Rai", "QT-017", ago(3 * HOUR));
ev("a4", "created", null, "Quote request raised from their reply", ago(4 * DAY));
ev("a4", "quotation_linked", "Sam Rai", "QT-012", ago(2 * DAY));
ev("a4", "quote_sent", "Sam Rai", "Quotation QT-012 emailed to dan@delta.test", ago(DAY));
ev("a8", "created", null, "Sample request raised from their reply", ago(20 * MIN));
ev("b2", "created", null, "Sample request raised from their reply", ago(2 * DAY));
ev("b2", "accepted", "Priya Shah", "Accepted. An email asking where to post it goes out within a minute", ago(DAY));
ev("b2", "address_email_sent", null, "Emailed kit@kestrel.test", ago(DAY));
ev("b2", "address_reask_sent", null, "Emailed kit@kestrel.test", ago(3 * HOUR));
ev("b3", "created", null, "Sample request raised from their reply", ago(3 * DAY));
ev("b3", "accepted", "Sam Rai", "Accepted. An email asking where to post it goes out within a minute", ago(2 * DAY));
ev("b3", "address_received", null, "They sent a delivery address", ago(2 * HOUR));
ev("b6", "needs_attention", null, "They wrote back with a question instead of an address", ago(5 * HOUR));
ev("b6", "email_failed", null, "Gmail didn't accept it (rate limit); it will be tried again", ago(2 * DAY));
ev("b4", "posted", "Sam Rai", "An Post tracked, EE123456789IE. They are being told it is on its way", ago(2 * DAY));
ev("b4", "dispatch_email_sent", null, "Emailed max@maple.test", ago(2 * DAY));

// ─── the functions: one per outreach_request_* in the migration ─────────────────────────────────────────────────────────────────────

const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const find = (id) => db.outreach_requests.find((r) => r.id === id) ?? fail("P0002", "That request no longer exists");
const touch = (r, patch) => { Object.assign(r, patch, { updated_at: new Date().toISOString() }); return r; };
const who = () => ({ id: "me", name: "Sam Rai" });
const editor = () => { if ((window.__who || "admin") === "viewer") fail("42501", "Only people with Billing edit access can change a request"); };
const note500 = (text, what) => { if (String(text ?? "").length > 500) fail("22023", `The ${what} is too long (500 characters at most)`); };
const snapshot = (r) => JSON.parse(JSON.stringify(r));
const add = (r, event, detail) => ev(r.id, event, who().name, detail, new Date().toISOString());

const addressClean = (address) => {
  if (!address || typeof address !== "object" || Array.isArray(address)) fail("22023", "The address has to be a set of fields (name, line1, line2, city, region, postal_code, country, phone)");
  const limits = { name: 120, line1: 200, line2: 200, city: 100, region: 100, postal_code: 20, country: 100, phone: 40, raw: 600 };
  const tidy = {};
  for (const [key, value] of Object.entries(address)) {
    if (!(key in limits)) fail("22023", `The address has no field called "${key}"`);
    if (value === null) continue;
    if (typeof value !== "string") fail("22023", `The address field "${key}" has to be text`);
    const text = value.replace(/\r/g, "").trim();
    if (!text) continue;
    if (text.length > limits[key]) fail("22023", `The address field "${key}" is too long (at most ${limits[key]} characters)`);
    tidy[key] = text;
  }
  if (!tidy.line1 && !tidy.raw) fail("22023", "The address needs at least its first line");
  return tidy;
};

const mailboxFor = (r) => {
  if (has("nomailbox") || !r.mailbox_id) return null;
  return { email: "sales@kazimfg.test", from_name: "Sam Rai", signature: "Sam Rai\nKazi Manufacturing\nkazimfg.test", status: has("disconnected") ? "error" : "active" };
};

const functions = {
  outreach_request_mailbox: ({ p_request }) => mailboxFor(find(p_request)),
  outreach_request_assign: ({ p_request }) => {
    editor();
    const r = find(p_request);
    if (["sent", "posted", "declined", "dismissed"].includes(r.status)) fail("22023", `This request is already ${r.status} and can't be taken`);
    const mine = r.assigned_to === "me";
    const wasNew = r.kind === "quote" && r.status === "new";
    touch(r, { assigned_to: "me", assigned_name: who().name, status: wasNew ? "preparing" : r.status });
    if (wasNew) add(r, "preparing", "Started on the quotation"); else if (!mine) add(r, "assigned", "Took it");
    return snapshot(r);
  },
  outreach_request_decide: ({ p_request, p_accept, p_tell_them, p_note }) => {
    editor();
    if (p_accept === null || p_accept === undefined) fail("22023", "Say whether to accept or decline the sample");
    note500(p_note, "note");
    const r = find(p_request);
    if (r.kind !== "sample") fail("22023", "Only a sample request is accepted or declined");
    if (r.status === "dismissed") fail("22023", "This request was dismissed");
    if (r.status !== "new") {
      if ((r.status !== "declined") === p_accept) return snapshot(r);
      fail("22023", `This sample was already ${r.status === "declined" ? "declined" : "accepted"}`);
    }
    const base = { decided_by: "me", decided_by_name: who().name, decided_at: new Date().toISOString(), decision_note: (p_note || "").trim() || null, assigned_to: r.assigned_to ?? "me", assigned_name: r.assigned_name ?? who().name };
    if (p_accept) {
      if (r.delivery) { touch(r, { ...base, status: "address_received" }); add(r, "accepted", "Accepted. The address was already in their reply, so no email was needed"); }
      else { touch(r, { ...base, status: "accepted", pending_email: "address_request", email_due_at: new Date().toISOString() }); add(r, "accepted", "Accepted. An email asking where to post it goes out within a minute"); }
    } else {
      touch(r, { ...base, status: "declined", pending_email: p_tell_them ? "decline_notice" : null });
      add(r, "declined", p_tell_them ? "Declined. They are being told, by a short polite email" : "Declined. They were not told");
    }
    return snapshot(r);
  },
  outreach_request_set_address: ({ p_request, p_address }) => {
    editor();
    const address = addressClean(p_address);
    const r = find(p_request);
    if (r.kind !== "sample") fail("22023", "Only a sample request has a delivery address");
    if (!["new", "accepted", "awaiting_address", "needs_attention", "address_received"].includes(r.status)) fail("22023", `This request is ${r.status}, so its address can no longer be changed`);
    touch(r, { status: "address_received", delivery: address, delivery_received_at: new Date().toISOString(), delivery_source: "team", decided_by: r.decided_by ?? "me", decided_by_name: r.decided_by_name ?? who().name, decided_at: r.decided_at ?? new Date().toISOString(), assigned_name: r.assigned_name ?? who().name, attention_reason: null });
    add(r, "address_entered", "Typed in by the team");
    return snapshot(r);
  },
  outreach_request_mark_posted: ({ p_request, p_tracking, p_tell_them }) => {
    editor();
    note500(p_tracking, "tracking note");
    const r = find(p_request);
    if (r.kind !== "sample") fail("22023", "Only a sample request is posted");
    if (r.status === "posted") return snapshot(r);
    if (r.status !== "address_received") fail("22023", r.delivery ? `This request is ${r.status}` : "There is no delivery address yet, so the sample can't be marked as posted");
    const tell = p_tell_them !== false;
    touch(r, { status: "posted", posted_at: new Date().toISOString(), posted_by: "me", posted_by_name: who().name, tracking_note: (p_tracking || "").trim() || null, pending_email: tell ? "dispatch_notice" : null });
    add(r, "posted", `${(p_tracking || "").trim() || "No tracking note"}${tell ? ". They are being told it is on its way" : ". They were not told"}`);
    return snapshot(r);
  },
  outreach_request_dismiss: ({ p_request, p_reason }) => {
    editor();
    note500(p_reason, "reason");
    const r = find(p_request);
    if (r.status === "dismissed") return snapshot(r);
    if (["sent", "posted", "declined"].includes(r.status)) fail("22023", `This request is already ${r.status} and can't be dismissed`);
    touch(r, { status: "dismissed", dismissed_at: new Date().toISOString(), dismissed_by_name: who().name, dismiss_reason: (p_reason || "").trim() || null });
    add(r, "dismissed", (p_reason || "").trim() || "Dismissed");
    return snapshot(r);
  },
  outreach_request_link_quotation: ({ p_request, p_quotation }) => {
    editor();
    const r = find(p_request);
    if (r.kind !== "quote") fail("22023", "Only a quote request has a quotation");
    if (!["new", "preparing"].includes(r.status)) fail("22023", `This request is ${r.status}, so its quotation can no longer be changed`);
    if (r.sending_at) fail("22023", "The quote is being emailed, so its quotation can't be changed");
    if (p_quotation === null) { touch(r, { quotation_id: null, quotation_number: null }); add(r, "quotation_unlinked", null); return snapshot(r); }
    const q = db.quotations.find((x) => x.id === p_quotation) ?? fail("P0002", "That quotation no longer exists");
    if (["Cancelled", "Rejected"].includes(q.status)) fail("22023", `That quotation is ${q.status.toLowerCase()}`);
    if (r.quotation_id !== p_quotation) add(r, "quotation_linked", q.quotationNumber);
    touch(r, { quotation_id: q.id, quotation_number: q.quotationNumber, status: "preparing", assigned_to: r.assigned_to ?? "me", assigned_name: r.assigned_name ?? who().name });
    return snapshot(r);
  },
  outreach_request_unlock_send: ({ p_request }) => {
    editor();
    const r = find(p_request);
    if (!r.sending_at) return snapshot(r);
    if (Date.now() - Date.parse(r.sending_at) < 2 * MIN) fail("22023", "The quote is being emailed right now. Give it a couple of minutes");
    touch(r, { sending_at: null });
    add(r, "send_released", "An unfinished send was released");
    return snapshot(r);
  },
  outreach_request_mark_sent: ({ p_request }) => {
    editor();
    const r = find(p_request);
    if (r.kind !== "quote") fail("22023", "Only a quote request is marked as sent");
    if (r.status === "sent") return snapshot(r);
    touch(r, { status: "sent", sent_at: new Date().toISOString(), sent_by_name: who().name, sending_at: null });
    add(r, "marked_sent", "Sent by hand, outside the app");
    return snapshot(r);
  },
};

// what the Worker's quote_send does to the database when it succeeds (outreach_request_finish_send): used by stubs/workerApi.js
export function finishSend(requestId) {
  const r = find(requestId);
  touch(r, { status: "sent", sent_at: new Date().toISOString(), sent_by_name: who().name, sending_at: null, send_error: null });
  const q = db.quotations.find((x) => x.id === r.quotation_id);
  if (q && q.status === "Draft") q.status = "Sent";
  ev(r.id, "quote_sent", who().name, `Quotation ${r.quotation_number} emailed to ${r.contact_email}`, new Date().toISOString());
  return r;
}
export function lockSend(requestId, error) {
  const r = find(requestId);
  touch(r, { sending_at: new Date().toISOString(), send_error: error ?? null });
}
export function releaseSend(requestId, error) {
  const r = find(requestId);
  touch(r, { sending_at: null, send_error: error ?? null });
}
export const requestRow = find;

// ─── a query builder, enough for what the screen asks ─────────────────────────────────────────────────────────────────────────────

function builder(table) {
  const q = { table, filters: [], order: null, limit: null, head: false, count: false, single: null };
  const run = async () => {
    calls.push({ from: table, filters: q.filters.map((f) => f.join(" ")), head: q.head });
    if (has("missing") && table.startsWith("outreach_request")) return { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.outreach_requests' in the schema cache" }, count: null };
    if (has("readfail") && table === "outreach_requests") return { data: null, error: { code: "08006", message: "TypeError: Failed to fetch" }, count: null };
    if ((window.__failList || 0) > 0 && table === "outreach_requests" && !q.head) { window.__failList -= 1; return { data: null, error: { code: "08006", message: "TypeError: Failed to fetch" }, count: null }; }
    let rows = (db[table] ?? db[table.replace(/^fs_/, "")] ?? []).slice();      // the app reads its documents through the fs_* views: the same rows here
    // "hidefromlist": the dismissed request is older than the newest ones the list holds, so only a read of that one request finds it
    if (has("hidefromlist") && table === "outreach_requests" && !q.filters.some((f) => f[1] === "id")) rows = rows.filter((r) => r.id !== "00000000-0000-4000-8000-0000000000a5");
    for (const [kind, column, value] of q.filters) rows = rows.filter((r) => (kind === "eq" ? r[column] === value : value.includes(r[column])));
    if (q.order) rows.sort((a, b) => (String(a[q.order.column]) < String(b[q.order.column]) ? -1 : 1) * (q.order.ascending ? 1 : -1));
    const count = rows.length;
    if (q.limit != null) rows = rows.slice(0, q.limit);
    if (q.head) return { data: null, error: null, count };
    const data = rows.map(snapshot);
    if (q.single === "maybe") return { data: data[0] ?? null, error: null, count };
    if (q.single === "one") return data[0] ? { data: data[0], error: null, count } : { data: null, error: { code: "PGRST116", message: "No rows" }, count };
    return { data, error: null, count: q.count ? count : null };
  };
  const api = {
    select(_cols, opts = {}) { q.head = Boolean(opts.head); q.count = Boolean(opts.count); return api; },
    eq(column, value) { q.filters.push(["eq", column, value]); return api; },
    in(column, value) { q.filters.push(["in", column, value]); return api; },
    order(column, opts = {}) { q.order = { column, ascending: opts.ascending !== false }; return api; },
    limit(n) { q.limit = n; return api; },
    maybeSingle() { q.single = "maybe"; return api; },
    single() { q.single = "one"; return api; },
    then(resolve, reject) { return run().then(resolve, reject); },
  };
  return api;
}

export const supabase = {
  from: (table) => builder(table),
  async rpc(name, args = {}) {
    calls.push({ rpc: name, args });
    log.push({ rpc: name, args });
    await new Promise((r) => setTimeout(r, has("slow") ? 400 : 30));
    const forced = window.__rpcFail?.[name];
    if (forced) return { data: null, error: typeof forced === "string" ? { code: "22023", message: forced } : forced };
    const fn = functions[name];
    if (!fn) return { data: null, error: { code: "42883", message: `function ${name} does not exist` } };
    try { return { data: fn(args), error: null }; } catch (error) { return { data: null, error: { code: error.code ?? "XX000", message: error.message } }; }
  },
  auth: { getSession: async () => ({ data: { session: { access_token: "test-token" } } }) },
};
export default supabase;
export const getSupabaseAccessToken = async () => "test-token";
export const authClient = { auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
export const authRedirectUrl = (path = "/login") => path;
export const createSignupClient = () => authClient;
export const SUPABASE_URL = "https://stub.invalid";
