// What a person sees of a quote or sample request, as plain functions with nothing to import (so they run in a test as they are): names and
// tones for the statuses, which list a request belongs on, a delivery address and a specs object as lines of text, "5 min ago", and what a new
// quotation starts with. The database calls are in requests.js, which re-exports all of this.

// ─── what a request is called ───────────────────────────────────────────────────────────────

export const KIND_LABEL = { quote: "Quote", sample: "Sample" };

const STATUS_LABEL = {
  quote: { new: "New", preparing: "Preparing", sent: "Sent", dismissed: "Dismissed" },
  sample: { new: "New", accepted: "Accepted", awaiting_address: "Waiting for address", address_received: "Address received", posted: "Posted", declined: "Declined", dismissed: "Dismissed", needs_attention: "Needs a look" },
};
export const statusLabel = (kind, status) => STATUS_LABEL[kind]?.[status] ?? status;

/** The tone of a status's tag: what needs the team (warn, bad), what is moving (info), what is done (good), what is over (none). */
export function statusTone(status) {
  if (["new", "address_received"].includes(status)) return "warn";
  if (status === "needs_attention") return "bad";
  if (["preparing", "accepted", "awaiting_address"].includes(status)) return "info";
  if (["sent", "posted"].includes(status)) return "good";
  return undefined;
}

/** Which list a request belongs on: the ones that need the team, the ones moving along, the finished ones, the dismissed ones. */
export function groupOf(request) {
  if (["new", "needs_attention", "address_received"].includes(request.status)) return "todo";
  if (["preparing", "accepted", "awaiting_address"].includes(request.status)) return "progress";
  if (request.status === "dismissed") return "dismissed";
  return "done";
}
export const needsTeam = (request) => groupOf(request) === "todo";
export const TODO_STATUSES = ["new", "needs_attention", "address_received"];
export const isOpen = (request) => ["todo", "progress"].includes(groupOf(request));

/** Where the whole conversation with the prospect is (pages/Outreach.jsx: the prospect's page). */
export const prospectPath = (prospectId) => `/marketing/outreach/prospect?id=${encodeURIComponent(prospectId)}`;

/** "20 Dec, 14:32". */
export const when = (iso) => (iso && Number.isFinite(Date.parse(iso))
  ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
  : "");

/** The company, else the person, else the address: how a request is named in a list. */
export const requestName = (request) => request.company?.trim() || request.contact_name?.trim() || request.contact_email;

// ─── addresses ─────────────────────────────────────────────────────────────────────────────

export const ADDRESS_FIELDS = [
  { key: "name", label: "Name", limit: 120, autoComplete: "name" },
  { key: "line1", label: "Address line 1", limit: 200, autoComplete: "address-line1" },
  { key: "line2", label: "Address line 2", limit: 200, autoComplete: "address-line2" },
  { key: "city", label: "Town or city", limit: 100, autoComplete: "address-level2" },
  { key: "region", label: "County or state", limit: 100, autoComplete: "address-level1" },
  { key: "postal_code", label: "Postcode", limit: 20, autoComplete: "postal-code" },
  { key: "country", label: "Country", limit: 100, autoComplete: "country-name" },
  { key: "phone", label: "Phone for the courier", limit: 40, autoComplete: "tel" },
];
export const RAW_LIMIT = 600;

/**
 * The lines of a delivery address, as they would be written on a parcel. What a person typed in is shown as the fields they filled in; what was
 * read out of a reply is shown as the person wrote it (the faithful copy), the fields being a best guess at where each part goes.
 */
export function addressLines(delivery, source = "") {
  if (!delivery || typeof delivery !== "object") return [];
  const text = (key) => (typeof delivery[key] === "string" ? delivery[key].trim() : "");
  const byHand = source === "team" || !text("raw");
  const lines = [];
  if (text("line1") && byHand) {
    lines.push(text("name"), text("line1"), text("line2"), [text("city"), text("region"), text("postal_code")].filter(Boolean).join(" "), text("country"));
  } else if (text("raw")) {
    lines.push(...text("raw").split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
  }
  if (text("phone") && !lines.some((line) => line.includes(text("phone")))) lines.push(`Phone ${text("phone")}`);
  return lines.filter(Boolean);
}

// ─── what they asked for ─────────────────────────────────────────────────────────────────

/** The specs object as a short list of lines for a person to read: ["200 hoodies, black, S-XL", "Logo or embroidery: embroidery", …]. Untrusted text, shown as text. */
export function specLines(specs) {
  if (!specs || typeof specs !== "object") return [];
  const out = [];
  const str = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
  for (const item of Array.isArray(specs.items) ? specs.items.slice(0, 20) : []) {
    if (!item || typeof item !== "object") continue;
    const quantity = Number.isFinite(Number(item.quantity)) && item.quantity !== "" && item.quantity !== null ? Number(item.quantity).toLocaleString("en-GB") : "";
    const head = [quantity, str(item.name)].filter(Boolean).join(" ");
    const rest = [str(item.colour), str(item.size) && `size ${str(item.size)}`, str(item.notes)].filter(Boolean);
    const line = [head, ...rest].filter(Boolean).join(", ");
    if (line) out.push(line);
  }
  const extra = [
    ["Logo or embroidery", specs.logo_or_embroidery],
    ["Needed by", specs.deadline],
    ["Budget", specs.budget],
    ["Delivering to", specs.destination_country],
    ["Anything else", specs.other],
  ];
  for (const [label, value] of extra) if (str(value)) out.push(`${label}: ${str(value)}`);
  return out;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", then the date. */
export function ago(iso, now = Date.now()) {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 7 * 86_400) { const days = Math.floor(seconds / 86_400); return `${days} ${days === 1 ? "day" : "days"} ago`; }
  return new Date(then).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: new Date(then).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" });
}

/** What the new-quotation card starts with, from a quote request: who it is for and how to reach them. The lines are left for the team to fill in. */
export function quoteStartFrom(request) {
  return {
    clientName: requestName(request) || "",
    clientPhone: request.contact_phone || "",
    clientAddress: [request.contact_city, request.contact_country].filter(Boolean).join(", "),
  };
}

/** What the new-quotation card says it is for, in a few words: "Northbound Ltd: Asked for prices: 200 hoodies, embroidery". */
export function requestContext(request) {
  const summary = (request.summary || "").replace(/\s+/g, " ").trim();
  return [requestName(request), summary].filter(Boolean).join(": ");
}
