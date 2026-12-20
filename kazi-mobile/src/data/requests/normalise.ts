/**
 * Turns what the database sends for a request into what the phone holds (`OutreachRequest`).
 *
 * Plain functions with no imports but types, so they can be run, and tested, on their own (`scripts/requests/*.test.mjs`).
 *
 * The company, the specs, the reply and the address are written by a stranger and read by a machine before they reach us. So
 * nothing here trusts a shape: a value of the wrong type becomes empty text, a long one is cut, a control character or a
 * right-to-left override is dropped, and a `jsonb` column that arrives as a string is parsed. A row that cannot be read at all
 * (no id, an unknown kind) becomes `null`, and the sheet says it is not available.
 */

import type { DeliveryAddress, DeliverySource, OutreachRequest, RequestSpecs, SpecItem } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Longest `jsonb` text that is parsed. The columns hold a few hundred characters; anything past this is not ours. */
const MAX_JSON_CHARS = 100_000;

/** Items past this many are dropped: a reply that lists a thousand products is not a real order, and the sheet must stay quick. */
export const MAX_SPEC_ITEMS = 50;

// Control characters except tab and newline, DEL, the C1 controls, the right-to-left overrides and isolates (they can make one
// piece of text read as another), and the byte-order mark. Built from a string so the source holds no raw control characters.
const UNWANTED = new RegExp(
  '[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF]',
  'g',
);

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Cuts to `max` characters with an ellipsis, never leaving half of an emoji behind. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = text.slice(0, Math.max(0, max - 1));
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/**
 * Plain text from an untrusted value. Strings and finite numbers only; anything else (an object, a list, a boolean, null) is
 * empty text. One line unless `multiline`, in which case line breaks are kept (never more than one blank line).
 */
export function cleanText(value: unknown, max: number, multiline = false): string {
  let text: string;
  if (typeof value === 'string') text = value;
  else if (typeof value === 'number' && Number.isFinite(value)) text = String(value);
  else return '';
  // Bound the work first: a pasted megabyte must not cost a megabyte of passes.
  if (text.length > max * 3 + 16) text = text.slice(0, max * 3 + 16);
  text = text.replace(UNWANTED, '');
  text = multiline
    ? text
        .replace(/[\u2028\u2029]/g, '\n')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/ ?\n ?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
    : text.replace(/\s+/g, ' ');
  return clip(text.trim(), max);
}

/** An object from a `jsonb` column: PostgREST sends it parsed, but a text column or an old row may hold it as a string. */
function jsonObject(raw: unknown): Record<string, unknown> | null {
  if (isPlainObject(raw)) return raw;
  if (typeof raw === 'string' && raw.length <= MAX_JSON_CHARS) {
    try {
      const parsed: unknown = JSON.parse(raw);
      return isPlainObject(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function emptySpecs(): RequestSpecs {
  return { items: [], logoOrEmbroidery: '', deadline: '', budget: '', destinationCountry: '', other: '' };
}

function toItem(entry: unknown): SpecItem | null {
  // A bare string ("200 black hoodies") is taken as the item's name rather than lost.
  const obj = typeof entry === 'string' ? { name: entry } : isPlainObject(entry) ? entry : null;
  if (!obj) return null;
  const item: SpecItem = {
    name: cleanText(obj.name, 120),
    quantity: cleanText(obj.quantity, 40),
    colour: cleanText(obj.colour ?? obj.color, 60),
    size: cleanText(obj.size ?? obj.sizes, 80),
    notes: cleanText(obj.notes, 300),
  };
  return item.name || item.quantity || item.colour || item.size || item.notes ? item : null;
}

/** `specs` jsonb: `{ items: [{ name, quantity, colour, size, notes }], logo_or_embroidery, deadline, budget, destination_country, other }`, every key optional. */
export function toSpecs(raw: unknown): RequestSpecs {
  const obj = jsonObject(raw);
  if (!obj) return emptySpecs();
  const items: SpecItem[] = [];
  if (Array.isArray(obj.items)) {
    for (const entry of obj.items.slice(0, MAX_SPEC_ITEMS)) {
      const item = toItem(entry);
      if (item) items.push(item);
    }
  }
  return {
    items,
    logoOrEmbroidery: cleanText(obj.logo_or_embroidery ?? obj.logoOrEmbroidery, 300),
    deadline: cleanText(obj.deadline, 120),
    budget: cleanText(obj.budget, 120),
    destinationCountry: cleanText(obj.destination_country ?? obj.destinationCountry, 120),
    other: cleanText(obj.other, 600, true),
  };
}

/**
 * `delivery` jsonb: `{ name, line1, line2, city, region, postal_code, country, phone, raw }`, or null. `raw` is the address as the prospect wrote it in
 * their reply, and an address that holds only that (the reader could not split it) is still an address. An address with nothing in it is no address.
 */
export function toDelivery(raw: unknown): DeliveryAddress | null {
  const obj = jsonObject(raw);
  if (!obj) return null;
  const address: DeliveryAddress = {
    name: cleanText(obj.name, 160),
    line1: cleanText(obj.line1, 200),
    line2: cleanText(obj.line2, 200),
    city: cleanText(obj.city, 100),
    region: cleanText(obj.region, 100),
    postalCode: cleanText(obj.postal_code ?? obj.postalCode, 30),
    country: cleanText(obj.country, 100),
    phone: cleanText(obj.phone, 40),
    raw: cleanText(obj.raw, 600, true),
  };
  return Object.values(address).some(Boolean) ? address : null;
}

/** `delivery_source`: who wrote the address. Anything the database does not use (or a column an old row lacks) is empty, and shown as a reply's address. */
function toDeliverySource(value: unknown): DeliverySource {
  return value === 'rules' || value === 'ai' || value === 'team' ? value : '';
}

/** A timestamp the database wrote, kept as its own text, or null when it is not a date. */
function toIso(value: unknown): string | null {
  return typeof value === 'string' && value.length <= 64 && !Number.isNaN(Date.parse(value)) ? value : null;
}

function toUuid(value: unknown): string | null {
  return isUuid(value) ? value.toLowerCase() : null;
}

/** A small whole number (how many times we asked), 0 to 99. */
function toCount(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d{1,6}$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 0), 99) : 0;
}

/** One `outreach_requests` row, or what an `outreach_request_*` function returns, as the phone holds it. Null when it cannot be one. */
export function toRequest(raw: unknown): OutreachRequest | null {
  if (!isPlainObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim().toLowerCase() : '';
  if (!isUuid(id)) return null;
  const rawKind = raw.kind;
  const kind = rawKind === 'quote' || rawKind === 'sample' ? rawKind : null;
  if (!kind) return null;
  return {
    id,
    kind,
    status: cleanText(raw.status, 40).toLowerCase(),
    company: cleanText(raw.company, 200),
    contactName: cleanText(raw.contact_name, 200),
    contactEmail: cleanText(raw.contact_email, 254),
    contactPhone: cleanText(raw.contact_phone, 60),
    website: cleanText(raw.website, 300),
    summary: cleanText(raw.summary, 1000, true),
    specs: toSpecs(raw.specs),
    replyExcerpt: cleanText(raw.reply_excerpt, 4000, true),
    reason: cleanText(raw.reason, 600),
    delivery: toDelivery(raw.delivery),
    deliverySource: toDeliverySource(raw.delivery_source),
    deliveryReceivedAt: toIso(raw.delivery_received_at),
    trackingNote: cleanText(raw.tracking_note, 500),
    postedAt: toIso(raw.posted_at),
    assignedTo: toUuid(raw.assigned_to),
    decidedBy: toUuid(raw.decided_by),
    decidedAt: toIso(raw.decided_at),
    decisionNote: cleanText(raw.decision_note, 500),
    assignedName: cleanText(raw.assigned_name, 120),
    decidedByName: cleanText(raw.decided_by_name, 120),
    sentByName: cleanText(raw.sent_by_name, 120),
    postedByName: cleanText(raw.posted_by_name, 120),
    dismissedByName: cleanText(raw.dismissed_by_name, 120),
    sentAt: toIso(raw.sent_at),
    dismissedAt: toIso(raw.dismissed_at),
    dismissReason: cleanText(raw.dismiss_reason, 500),
    addressRequestsSent: toCount(raw.address_requests_sent),
    quotationNumber: cleanText(raw.quotation_number, 60),
    createdAt: toIso(raw.created_at),
    updatedAt: toIso(raw.updated_at),
  };
}

/** What an RPC hands back: the row, or a one-row list holding it. */
export function toRequestFromRpc(data: unknown): OutreachRequest | null {
  return toRequest(Array.isArray(data) ? data[0] : data);
}
