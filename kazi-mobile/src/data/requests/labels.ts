/**
 * The words and colours for a request: the badge on its notification, the chip with its status, the note that says where it stands,
 * and the message an accepted sample asks the prospect to answer.
 *
 * Colours are named by tone (`info`, `ok`, `warn`, `bad`, `neutral`); the components turn a tone into the theme's colours, so
 * light and dark come for free. No imports but types: tested on its own (`scripts/requests/labels.test.mjs`).
 */

import type { OutreachRequest } from './types';

export type Tone = 'info' | 'ok' | 'warn' | 'bad' | 'neutral';

/** The Feather icons these use. */
export type RequestIcon = 'file-text' | 'package' | 'map-pin' | 'alert-circle' | 'send' | 'check-circle';

export interface Badge {
  label: string;
  tone: Tone;
  icon: RequestIcon;
}

/** A notification about a request has an `event_type` that starts with this. */
export const REQUEST_EVENT_PREFIX = 'request.';

export function isRequestEvent(eventType: unknown): boolean {
  return typeof eventType === 'string' && eventType.startsWith(REQUEST_EVENT_PREFIX);
}

const EVENT_BADGES: ReadonlyMap<string, Badge> = new Map<string, Badge>([
  ['request.quote.new', { label: 'Quote request', tone: 'info', icon: 'file-text' }],
  ['request.sample.new', { label: 'Sample request', tone: 'ok', icon: 'package' }],
  ['request.sample.address', { label: 'Address received', tone: 'warn', icon: 'map-pin' }],
  ['request.sample.attention', { label: 'Needs a look', tone: 'bad', icon: 'alert-circle' }],
  ['request.quote.sent', { label: 'Quote sent', tone: 'neutral', icon: 'send' }],
  ['request.sample.posted', { label: 'Sample posted', tone: 'neutral', icon: 'check-circle' }],
]);

const GENERIC_BADGE: Badge = { label: 'Request', tone: 'neutral', icon: 'file-text' };

/** The badge on a request notification. A `request.*` event this build has not heard of gets a plain "Request". */
export function requestBadge(eventType: unknown): Badge {
  return (typeof eventType === 'string' ? EVENT_BADGES.get(eventType) : undefined) ?? GENERIC_BADGE;
}

/** What kind of request it is, as the sheet's header says it. */
export function kindBadge(kind: unknown): Badge {
  if (kind === 'quote') return EVENT_BADGES.get('request.quote.new') as Badge;
  if (kind === 'sample') return EVENT_BADGES.get('request.sample.new') as Badge;
  return GENERIC_BADGE;
}

/**
 * The company out of a notification title: "Quote request: Northbound Apparel" is Northbound Apparel, and "Needs a look: Northbound
 * Apparel (sample)" is too. Only the first ": " splits, so a company with a colon in its name stays whole.
 */
export function companyFromTitle(title: unknown): string {
  if (typeof title !== 'string') return '';
  const text = title.trim();
  const at = text.indexOf(': ');
  const rest = at >= 0 ? text.slice(at + 2).trim() : text;
  const company = rest.replace(/\s*\((?:sample|quote)\)\s*$/i, '').trim();
  return company || text;
}

// -------------------------------------------------------------------- status

const SAMPLE_STATUS: ReadonlyMap<string, { label: string; tone: Tone }> = new Map<string, { label: string; tone: Tone }>([
  ['new', { label: 'New', tone: 'info' }],
  ['accepted', { label: 'Accepted', tone: 'warn' }],
  ['awaiting_address', { label: 'Awaiting address', tone: 'warn' }],
  ['address_received', { label: 'Address received', tone: 'ok' }],
  ['posted', { label: 'Posted', tone: 'ok' }],
  ['declined', { label: 'Declined', tone: 'neutral' }],
  ['dismissed', { label: 'Dismissed', tone: 'neutral' }],
  ['needs_attention', { label: 'Needs a look', tone: 'bad' }],
]);

const QUOTE_STATUS: ReadonlyMap<string, { label: string; tone: Tone }> = new Map<string, { label: string; tone: Tone }>([
  ['new', { label: 'New', tone: 'info' }],
  ['preparing', { label: 'Preparing', tone: 'warn' }],
  ['sent', { label: 'Sent', tone: 'ok' }],
  ['dismissed', { label: 'Dismissed', tone: 'neutral' }],
]);

function titleCase(status: string): string {
  const words = status.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1).toLowerCase() : 'Unknown';
}

function statusEntry(kind: unknown, status: unknown): { label: string; tone: Tone } {
  const key = typeof status === 'string' ? status : '';
  const table = kind === 'quote' ? QUOTE_STATUS : kind === 'sample' ? SAMPLE_STATUS : undefined;
  return table?.get(key) ?? { label: titleCase(key), tone: 'neutral' };
}

/** The word on the status chip. A status this build does not know shows as plain words ("awaiting_review" becomes "Awaiting review"). */
export function statusLabel(kind: unknown, status: unknown): string {
  return statusEntry(kind, status).label;
}

export function statusTone(kind: unknown, status: unknown): Tone {
  return statusEntry(kind, status).tone;
}

// ---------------------------------------------------------------------- notes

/** How many times we asked, in words. */
export function timesAsked(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return 'not yet';
  if (count === 1) return 'once';
  if (count === 2) return 'twice';
  return `${Math.trunc(count)} times`;
}

/**
 * The one sentence under the header that says where the request stands. Null when there is nothing more to say.
 * `assignee` is the name of whoever took a quote, when the people list could say.
 */
export function stateNote(
  request: Pick<OutreachRequest, 'kind' | 'status' | 'addressRequestsSent' | 'quotationNumber' | 'trackingNote'>,
  assignee: string | null,
): string | null {
  if (request.kind === 'quote') {
    switch (request.status) {
      case 'new':
        return 'Nobody has picked this up yet.';
      case 'preparing':
        return assignee ? `${assignee} is preparing this quote.` : 'Someone is preparing this quote.';
      case 'sent':
        return request.quotationNumber ? `Quotation ${request.quotationNumber} was emailed to them.` : 'The quotation was emailed to them.';
      case 'dismissed':
        return 'This request was dismissed. No quote was sent.';
      default:
        return null;
    }
  }
  if (request.kind === 'sample') {
    switch (request.status) {
      case 'new':
        return 'Nobody has decided on this yet.';
      case 'accepted':
        return 'Accepted. We are emailing them to ask where to post it.';
      case 'awaiting_address':
        return request.addressRequestsSent > 0
          ? `Waiting for their address. We have asked ${timesAsked(request.addressRequestsSent)}.`
          : 'Waiting for their address.';
      case 'needs_attention':
        return 'Their reply was not a clear address. Read it below, then type the address in yourself or dismiss this.';
      case 'address_received':
        return 'Their address is in. Post the sample, then mark it as posted.';
      case 'posted':
        return 'The sample has been posted.';
      case 'declined':
        return 'Declined. No sample will be sent.';
      case 'dismissed':
        return 'This request was dismissed.';
      default:
        return null;
    }
  }
  return null;
}

// --------------------------------------------------------------- the ask email

// Punctuation to strip from the edges of a first name ("Maya," and "(Maya)" are Maya). Not a Unicode property escape: Hermes may not know them.
const EDGE_MARKS = /^[\s,.;:!?"'()\[\]{}<>_/\\|*#@&+=~`-]+|[\s,.;:!?"'()\[\]{}<>_/\\|*#@&+=~`-]+$/g;

/** The first word of a name, for "Hello Maya,". Nothing when there is no name, or it is an email address. */
export function firstNameOf(name: unknown): string {
  if (typeof name !== 'string') return '';
  const first = name.trim().split(/\s+/)[0] ?? '';
  if (first.includes('@')) return '';
  return first.replace(EDGE_MARKS, '');
}

/**
 * What the email an accepted sample sends says, so the person can see roughly what will go out before they confirm. It is the phone's copy:
 * the backend owns the real one (it adds the sender's name and signature, and its wording can change), so the confirm calls this
 * "a message like this", never the exact text. "Hello Maya, happy to send you a sample. ..." or "Hello, happy to send you a sample. ..." with no name.
 */
export function sampleAskMessage(contactName: unknown): string {
  const first = firstNameOf(contactName);
  return `Hello${first ? ` ${first}` : ''}, happy to send you a sample. Where should we post it? Please reply with the delivery address (name, street, town, postcode, country) and a phone number for the courier if you have one.`;
}

/** Who the email goes to, as the confirm says it: their name, else their company, else just "them". */
export function whoWeEmail(request: Pick<OutreachRequest, 'contactName' | 'company'>): string {
  return request.contactName.trim() || request.company.trim() || 'them';
}

/**
 * What the Accept confirm says. When the request already has an address (the database holds one, even if all it has is what they wrote in
 * their reply) accepting asks nobody anything: it goes straight to "Address received". Otherwise they are emailed to ask where to post it,
 * and the confirm shows a message like the one that goes.
 */
export function acceptConfirmBody(request: Pick<OutreachRequest, 'contactName' | 'company' | 'delivery'>): string {
  const who = whoWeEmail(request);
  if (request.delivery) {
    return `${who} already gave an address in their reply, so no email is sent. The request goes straight to \u201CAddress received\u201D.`;
  }
  return `We'll email ${who} to ask where to post it. A message like this:\n\n\u201C${sampleAskMessage(request.contactName)}\u201D`;
}
