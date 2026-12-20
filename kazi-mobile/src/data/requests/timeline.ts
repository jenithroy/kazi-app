/**
 * A short history of a request, built only from the row's own timestamps: received, taken or decided (and by whom), address in,
 * posted, sent, dismissed. Nothing is invented: an entry with no time of its own shows without one.
 *
 * `nameOf` turns a `people.id` into a name when the people list can say (the sheet passes the existing people lookup); failing that, the
 * name the database kept on the row is used; failing that, the entry says "a teammate". No imports but types: tested on its own (`scripts/requests/timeline.test.mjs`).
 */

import type { OutreachRequest } from './types';

export interface TimelineEntry {
  /** Stable key for the list. */
  key: string;
  /** "Accepted by Sita Rai". */
  label: string;
  /** ISO time, or null when the row has no time for it. */
  at: string | null;
  /** A second line, e.g. the tracking note. */
  detail: string;
}

export type TimelineInput = Pick<
  OutreachRequest,
  | 'kind'
  | 'status'
  | 'createdAt'
  | 'updatedAt'
  | 'assignedTo'
  | 'assignedName'
  | 'decidedBy'
  | 'decidedByName'
  | 'decidedAt'
  | 'decisionNote'
  | 'sentAt'
  | 'sentByName'
  | 'postedByName'
  | 'dismissedAt'
  | 'dismissedByName'
  | 'dismissReason'
  | 'delivery'
  | 'deliveryReceivedAt'
  | 'postedAt'
  | 'trackingNote'
  | 'quotationNumber'
>;

/** Statuses a sample only reaches after someone said yes. */
const ACCEPTED_STATES = new Set(['accepted', 'awaiting_address', 'address_received', 'posted', 'needs_attention']);

/** " by Sita Rai": from the people list, else the name on the row; " by a teammate" when somebody did it and nobody can say who; nothing when it is not known that anybody did. */
function by(id: string | null, storedName: string, nameOf: (id: string) => string | null): string {
  const name = (id ? nameOf(id) : null) ?? (storedName.trim() || null);
  if (name) return ` by ${name}`;
  return id ? ' by a teammate' : '';
}

export function buildTimeline(request: TimelineInput, nameOf: (id: string) => string | null): TimelineEntry[] {
  const entries: TimelineEntry[] = [{ key: 'received', label: 'Request received', at: request.createdAt, detail: '' }];

  if (request.kind === 'quote') {
    if ((request.assignedTo || request.assignedName) && (request.status === 'preparing' || request.status === 'sent')) {
      entries.push({ key: 'taken', label: `Taken${by(request.assignedTo, request.assignedName, nameOf)}`, at: null, detail: '' });
    }
    if (request.status === 'sent') {
      entries.push({
        key: 'sent',
        label: `${request.quotationNumber ? `Quotation ${request.quotationNumber} sent` : 'Quotation sent'}${by(null, request.sentByName, nameOf)}`,
        at: request.sentAt ?? request.updatedAt,
        detail: '',
      });
    }
  }

  const decided = (label: string) =>
    entries.push({
      key: 'decided',
      label: `${label}${by(request.decidedBy, request.decidedByName, nameOf)}`,
      at: request.decidedAt,
      detail: request.decisionNote,
    });
  if (request.status === 'declined') decided('Declined');
  else if (request.status === 'dismissed') {
    // Dismissing is recorded on its own columns (who, when, why), not as a decision; a row from an older database may still carry it as one.
    entries.push({
      key: 'dismissed',
      label: `Dismissed${request.dismissedByName ? by(null, request.dismissedByName, nameOf) : by(request.decidedBy, request.decidedByName, nameOf)}`,
      at: request.dismissedAt ?? request.decidedAt ?? request.updatedAt,
      detail: request.dismissReason || request.decisionNote,
    });
  } else if (request.kind === 'sample' && ACCEPTED_STATES.has(request.status) && (request.decidedAt || request.decidedBy)) decided('Accepted');

  if (request.delivery && request.deliveryReceivedAt) {
    entries.push({ key: 'address', label: 'Address received', at: request.deliveryReceivedAt, detail: '' });
  }
  if (request.postedAt) {
    entries.push({ key: 'posted', label: `Posted${by(null, request.postedByName, nameOf)}`, at: request.postedAt, detail: request.trackingNote });
  }
  return entries;
}
