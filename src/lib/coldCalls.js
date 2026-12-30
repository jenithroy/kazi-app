/**
 * Marketing > Outreach > Cold calls: what the page makes of a brand and its calls (migration 0096). No database here, so it can be tested.
 */

/** What a call can end in, in the order the card offers them. */
export const OUTCOMES = [
  ["no_answer", "No answer"],
  ["call_back", "Call back"],
  ["contacted", "Contacted"],
  ["interested", "Interested"],
  ["not_interested", "Not interested"],
  ["wrong_number", "Wrong number"],
];
export const STATUS_LABEL = { new: "Not called", ...Object.fromEntries(OUTCOMES) };
export const STATUS_TONE = { new: "info", no_answer: undefined, call_back: "warn", contacted: undefined, interested: "good", not_interested: "bad", wrong_number: "bad" };
export const VIEWS = ["new", "call_back", "no_answer", "contacted", "interested", "not_interested", "wrong_number", "all"];
export const VIEW_LABEL = { ...STATUS_LABEL, all: "All" };

/** "7634120841; 7634120840" is two numbers. A leading ' is what a spreadsheet export puts before a +. */
export function splitPhones(phone) {
  const numbers = String(phone ?? "")
    .split(/[;,|]|\s\/\s|\sor\s/i)
    .map((n) => n.trim().replace(/^'/, ""))
    .filter((n) => n.replace(/\D/g, "").length >= 5);
  return [...new Set(numbers)];
}

/** A number with its country code dials from anywhere; one without is dialled as written, never given a guessed code. */
export function telHref(number) {
  const plus = number.trim().startsWith("+");
  const digits = (plus ? number.replace("(0)", "") : number).replace(/\D/g, "");
  return `tel:${plus ? "+" : ""}${digits}`;
}

export const siteName = (website) => String(website ?? "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/.*$/, "");

export function toRow(brand) {
  const history = [...(brand.calls || [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const last = history[0];
  return {
    id: brand.id,
    name: (brand.company || "").trim() || siteName(brand.website) || brand.email,
    website: brand.website || "",
    email: brand.email || "",
    phones: splitPhones(brand.phone),
    place: [brand.city, brand.country].filter(Boolean).join(", "),
    status: last?.outcome || "new",
    note: history.find((c) => c.note)?.note || "",
    calledAt: last?.created_at || null,
    callbackOn: (last?.outcome === "call_back" && last.callback_on) || null,
    history,
  };
}

/** "3 Jan". A plain date is read as that day; a moment, as the day it was in Nepal. */
export function callDay(value) {
  if (!value) return "";
  const plain = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: plain ? "UTC" : "Asia/Kathmandu" });
}
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });

export function searchRows(rows, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return rows;
  const digits = /^[\d\s()+-]+$/.test(q) ? q.replace(/\D/g, "") : "";
  return rows.filter((r) =>
    `${r.name} ${r.email} ${r.website} ${r.note}`.toLowerCase().includes(q)
    || (digits && r.phones.some((n) => n.replace(/\D/g, "").includes(digits))));
}

export const inView = (row, view) => view === "all" || row.status === view;

export function countByStatus(rows) {
  const counts = Object.fromEntries(VIEWS.map((v) => [v, 0]));
  for (const r of rows) {
    counts[r.status] += 1;
    counts.all += 1;
  }
  return counts;
}
