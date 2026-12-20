/**
 * Quote and sample requests raised from outreach replies (`outreach_requests`).
 *
 * When a prospect answers an outreach email wanting a quote or a sample, the backend writes one of these rows and notifies
 * everyone who can edit Billing. The phone shows it in a sheet (`components/requests/request-sheet.tsx`) and lets the team act on it
 * through the `outreach_request_*` functions (`supabase.ts`).
 *
 * Everything the prospect wrote (company, specs, reply, address) is UNTRUSTED text: `normalise.ts` bounds and cleans it on the way in,
 * and the screens only ever draw it as plain text.
 */

export type RequestKind = 'quote' | 'sample';

/** The statuses a quote request goes through. */
export type QuoteStatus = 'new' | 'preparing' | 'sent' | 'dismissed';

/** The statuses a sample request goes through. */
export type SampleStatus =
  | 'new'
  | 'accepted'
  | 'awaiting_address'
  | 'address_received'
  | 'posted'
  | 'declined'
  | 'dismissed'
  | 'needs_attention';

export type RequestStatus = QuoteStatus | SampleStatus;

/** One line of what they asked for. Every field is plain text, empty when they did not say. */
export interface SpecItem {
  name: string;
  quantity: string;
  colour: string;
  size: string;
  notes: string;
}

/** What they want, as the reader of the reply understood it. Every field is plain text, empty when not mentioned. */
export interface RequestSpecs {
  items: SpecItem[];
  logoOrEmbroidery: string;
  deadline: string;
  budget: string;
  destinationCountry: string;
  other: string;
}

/**
 * Where a sample goes. `raw` is the address as the prospect wrote it in their reply (line breaks kept); the fields beside it are the reader's
 * best guess at where each part goes, so for an address that came from a reply `raw` is what is shown and copied. Empty when the address was typed in.
 */
export interface DeliveryAddress {
  name: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  phone: string;
  raw: string;
}

/** Who wrote the address on a request: the rules or the AI that read the reply, or a teammate who typed it in. Empty when the row does not say. */
export type DeliverySource = 'rules' | 'ai' | 'team' | '';

/** The address as `outreach_request_set_address` takes it (the database's own key names). */
export interface AddressPayload {
  name: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postal_code: string;
  country: string;
  phone: string;
}

/** A request as the phone holds it: the row, with camelCase names and every value cleaned. */
export interface OutreachRequest {
  id: string;
  kind: RequestKind;
  /**
   * Kept as the database wrote it, so a status this build has never heard of is still shown (read-only, with a plain label)
   * rather than hiding the request.
   */
  status: string;
  company: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  website: string;
  /** A short line saying what they asked for. */
  summary: string;
  specs: RequestSpecs;
  /** The part of their reply that raised the request. */
  replyExcerpt: string;
  /** Why the request exists, in a sentence ("Replied: ... (detected: asked for prices)"). */
  reason: string;
  delivery: DeliveryAddress | null;
  /** Who wrote `delivery`: an address a teammate typed in is shown as the fields they filled in, one read from a reply as the prospect wrote it. */
  deliverySource: DeliverySource;
  deliveryReceivedAt: string | null;
  trackingNote: string;
  postedAt: string | null;
  /** `people.id` of whoever took the quote. */
  assignedTo: string | null;
  /** `people.id` of whoever accepted or declined it. */
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string;
  /**
   * The names the database keeps beside those ids (and beside who sent, posted or dismissed it), for when the people list cannot say who
   * somebody was. Empty text when the row has none.
   */
  assignedName: string;
  decidedByName: string;
  sentByName: string;
  postedByName: string;
  dismissedByName: string;
  /** When a quote was emailed, and when a request was dismissed, and why. */
  sentAt: string | null;
  dismissedAt: string | null;
  dismissReason: string;
  /** How many times the team asked them for an address. */
  addressRequestsSent: number;
  quotationNumber: string;
  createdAt: string | null;
  updatedAt: string | null;
}

/** One thing the team does to a request. Each is a database function that checks Billing edit itself and answers with the updated row. */
export type RequestActionCall =
  /** Quote: take it (`outreach_request_assign`). */
  | { type: 'assign'; id: string }
  /** Sample: accept or decline (`outreach_request_decide`). `tellThem` emails them: the address request when accepting, a polite no when declining. */
  | { type: 'decide'; id: string; accept: boolean; tellThem: boolean; note?: string }
  /** Sample: type the address in (`outreach_request_set_address`). */
  | { type: 'set_address'; id: string; address: AddressPayload }
  /** Sample: it is on its way (`outreach_request_mark_posted`). */
  | { type: 'mark_posted'; id: string; tracking: string; tellThem: boolean }
  /** Close it (`outreach_request_dismiss`). */
  | { type: 'dismiss'; id: string; reason?: string };
