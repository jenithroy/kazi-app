/**
 * Leads: the plain rules of Sales > Leads (nothing here draws anything or talks to the database).
 *
 * A lead is somebody who has asked for something and not bought yet. They come from two tables:
 *   leads        what the two websites sent (migration 0094): quote forms, popups, merch, embroidery requests
 *   meta_leads   Meta's lead forms (migration 0053), which keep their own words for the same stages
 */
import { ago } from "./commRecord";

export const STATUSES = [["new", "New"], ["contacted", "Contacted"], ["quoted", "Quoted"], ["won", "Won"], ["lost", "Lost"]];
export const STATUS_LABEL = Object.fromEntries(STATUSES);
export const STATUS_TONE = { new: "warn", contacted: "info", quoted: "info", won: "good" };

export const SOURCE_LABEL = {
  quote: "Quote", design: "Design", pricing: "Pricing", popup: "Popup", merch: "Merch", quiz: "Quiz", embroidery: "Embroidery", meta: "Meta form",
};
export const SITE_LABEL = { kazi: "Kazi", blanks: "Blanks", meta: "Meta ads" };

/** The table's own word for a stage, and ours. */
const FROM_META = { new: "new", contacted: "contacted", qualified: "quoted", converted: "won", archived: "lost" };
const TO_META = Object.fromEntries(Object.entries(FROM_META).map(([theirs, ours]) => [ours, theirs]));
export const metaStatus = (status) => TO_META[status] || "new";

export function fromWeb(row) {
  return {
    key: `web:${row.id}`, table: "leads", id: row.id, ref: row.ref || "", site: row.site, source: row.source,
    name: row.name || "", email: row.email || "", phone: row.phone || "", company: row.company || "",
    summary: row.summary || "", quantity: row.quantity ?? null, message: row.message || "",
    status: row.status || "new", notes: row.notes || "", orderId: row.orderId || "", at: row.createdAt || "", web: row.web || null,
  };
}

export function fromMeta(row) {
  return {
    key: `meta:${row.id}`, table: "meta_leads", id: row.id, ref: "", site: "meta", source: "meta",
    name: row.fullName || "", email: row.email || "", phone: row.phoneNumber || "", company: "",
    summary: row.formName || row.campaignName || "", quantity: null, message: "",
    status: FROM_META[row.status] || "new", notes: row.notes || "", orderId: "", at: row.leadCreatedAt || row.createdAt || "",
    city: row.city || "", campaign: row.campaignName || "", ad: row.adName || "", answers: row.rawData || {},
  };
}

/** Both lists as one, newest first. */
export const mergeLeads = (web, meta) =>
  [...web.map(fromWeb), ...meta.map(fromMeta)].sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));

export const leadName = (lead) => lead.name || lead.email || lead.phone || "Someone";

/** "open" is being dealt with: contacted or quoted, not yet won or lost. */
export const inView = (lead, view) => view === "all" || (view === "open" ? lead.status === "contacted" || lead.status === "quoted" : lead.status === view);

export function searchLeads(rows, query) {
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return rows;
  return rows.filter((l) => {
    const text = [l.name, l.email, l.phone, l.company, l.summary, l.message, l.ref, l.notes, SOURCE_LABEL[l.source], SITE_LABEL[l.site]]
      .filter(Boolean).join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** "5m ago" for a week, then the day it came in, in Kathmandu ("3 Oct 2026"). */
export function when(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return ago(iso) || new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kathmandu" });
}
