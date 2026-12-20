/**
 * In-memory stand-in for `outreach_requests` and its five functions, used only when Supabase is unconfigured. It moves a request
 * through the same statuses, with the same refusals and the same sentences, as the database functions do (migration 0088), so every
 * state of the sheet can be reached by tapping.
 */

import { simulateLatency } from '../mock/delay';

import { RequestActionError } from './errors';
import { MOCK_FLAKY_ID, MOCK_ME_ID, mockPersonName, seedRequests } from './mock';
import { isUuid } from './normalise';
import type { OutreachRequest, RequestActionCall } from './types';

let rows: OutreachRequest[] = seedRequests();

const copy = (request: OutreachRequest): OutreachRequest => ({
  ...request,
  specs: { ...request.specs, items: request.specs.items.map((item) => ({ ...item })) },
  delivery: request.delivery ? { ...request.delivery } : null,
});

/** How many times the flaky request has been asked for (see MOCK_FLAKY_ID). */
let flakyReads = 0;

export async function fetchRequest(id: string): Promise<OutreachRequest | null> {
  await simulateLatency(350);
  if (!isUuid(id)) return null;
  // The first two reads fail (the first try and the automatic retry); the third, from the Retry button, works.
  if (id.toLowerCase() === MOCK_FLAKY_ID && flakyReads < 2) {
    flakyReads += 1;
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }
  const found = rows.find((r) => r.id === id.toLowerCase());
  return found ? copy(found) : null;
}

const refuse = (message: string): never => {
  throw new RequestActionError(message);
};

/** What each `outreach_request_*` function does to a row, as the database does it; a repeat of what already happened answers with the row. */
export async function performAction(call: RequestActionCall): Promise<OutreachRequest> {
  await simulateLatency(450);
  const current = rows.find((r) => r.id === call.id.toLowerCase());
  if (!current) return refuse('That request no longer exists');

  const now = new Date().toISOString();
  // The database keeps the doer's name beside their id.
  const me = mockPersonName(MOCK_ME_ID) ?? 'You';
  let next: OutreachRequest = current;

  switch (call.type) {
    case 'assign': {
      if (['sent', 'posted', 'declined', 'dismissed'].includes(current.status)) {
        refuse(`This request is already ${current.status} and can't be taken`);
      }
      next = {
        ...current,
        assignedTo: MOCK_ME_ID,
        assignedName: me,
        status: current.kind === 'quote' && current.status === 'new' ? 'preparing' : current.status,
      };
      break;
    }
    case 'decide': {
      if (current.kind !== 'sample') refuse('Only a sample request is accepted or declined');
      if (current.status === 'dismissed') refuse('This request was dismissed');
      if (current.status !== 'new') {
        // The same answer again is the row; the opposite answer is refused.
        if ((current.status !== 'declined') === call.accept) break;
        refuse(`This sample was already ${current.status === 'declined' ? 'declined' : 'accepted'}`);
      }
      const decided = {
        decidedBy: MOCK_ME_ID,
        decidedByName: me,
        decidedAt: now,
        decisionNote: (call.note ?? '').trim(),
        assignedTo: current.assignedTo ?? MOCK_ME_ID,
      };
      if (!call.accept) {
        next = { ...current, ...decided, status: 'declined' };
      } else if (current.delivery) {
        // Their first reply already gave an address: nothing to ask.
        next = { ...current, ...decided, status: 'address_received', deliveryReceivedAt: current.deliveryReceivedAt ?? now };
      } else {
        // The database queues the email that asks for the address: "accepted" until the Worker has sent it, then "awaiting_address".
        next = { ...current, ...decided, status: 'accepted' };
      }
      break;
    }
    case 'set_address': {
      if (current.kind !== 'sample') refuse('Only a sample request has a delivery address');
      if (!['new', 'accepted', 'awaiting_address', 'needs_attention', 'address_received'].includes(current.status)) {
        refuse(`This request is ${current.status}, so its address can no longer be changed`);
      }
      next = {
        ...current,
        status: 'address_received',
        delivery: {
          name: call.address.name,
          line1: call.address.line1,
          line2: call.address.line2,
          city: call.address.city,
          region: call.address.region,
          postalCode: call.address.postal_code,
          country: call.address.country,
          phone: call.address.phone,
          raw: '',
        },
        deliverySource: 'team',
        deliveryReceivedAt: now,
        decidedBy: current.decidedBy ?? MOCK_ME_ID,
        decidedAt: current.decidedAt ?? now,
        assignedTo: current.assignedTo ?? MOCK_ME_ID,
      };
      break;
    }
    case 'mark_posted': {
      if (current.kind !== 'sample') refuse('Only a sample request is posted');
      if (current.status === 'posted') break;
      if (current.status !== 'address_received') refuse("There is no delivery address yet, so the sample can't be marked as posted");
      next = { ...current, status: 'posted', postedAt: now, postedByName: me, trackingNote: call.tracking.trim() };
      break;
    }
    case 'dismiss': {
      if (current.status === 'dismissed') break;
      if (['sent', 'posted', 'declined'].includes(current.status)) refuse(`This request is already ${current.status} and can't be dismissed`);
      next = { ...current, status: 'dismissed', dismissedAt: now, dismissedByName: me, dismissReason: (call.reason ?? '').trim() };
      break;
    }
  }

  if (next !== current) {
    next = { ...next, updatedAt: now };
    rows = rows.map((r) => (r.id === next.id ? next : r));
  }
  return copy(next);
}
