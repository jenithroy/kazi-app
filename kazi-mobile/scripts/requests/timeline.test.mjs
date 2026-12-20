// node --test scripts/requests/*.test.mjs        (Node 23.6 or newer, which reads TypeScript directly)
import test from 'node:test';
import assert from 'node:assert/strict';

import { toRequest } from '../../src/data/requests/normalise.ts';
import { buildTimeline } from '../../src/data/requests/timeline.ts';
import { PERSON_A, PERSON_B, contractRow } from './fixtures.mjs';

const names = (id) => ({ [PERSON_A]: 'Sita Rai', [PERSON_B]: 'Bikash Thapa' })[id] ?? null;
const timeline = (over, lookup = names) => buildTimeline(toRequest(contractRow(over)), lookup);
const labels = (entries) => entries.map((e) => e.label);

test('a new sample request has just the day it came in', () => {
  const t = timeline({ status: 'new', decided_by: null, decided_at: null, delivery: null, delivery_received_at: null });
  assert.deepEqual(labels(t), ['Request received']);
  assert.equal(t[0].at, '2026-03-03T08:00:00.000Z');
});

test('an accepted sample says who accepted it and when', () => {
  const t = timeline({ status: 'awaiting_address', delivery: null, delivery_received_at: null });
  assert.deepEqual(labels(t), ['Request received', 'Accepted by Sita Rai']);
  assert.equal(t[1].at, '2026-03-03T10:00:00.000Z');
});

test('an address that came in, and a posted parcel with its tracking note', () => {
  const t = timeline({ status: 'posted', posted_at: '2026-03-05T12:00:00.000Z', tracking_note: 'Royal Mail 1234' });
  assert.deepEqual(labels(t), ['Request received', 'Accepted by Sita Rai', 'Address received', 'Posted']);
  assert.equal(t[2].at, '2026-03-04T09:30:00.000Z');
  assert.equal(t[3].at, '2026-03-05T12:00:00.000Z');
  assert.equal(t[3].detail, 'Royal Mail 1234');
});

test('a declined request says who did it', () => {
  assert.deepEqual(labels(timeline({ status: 'declined', delivery: null, delivery_received_at: null })), ['Request received', 'Declined by Sita Rai']);
});

test('a dismissed request uses the database\'s own dismissal columns: who, when and why', () => {
  const t = timeline({
    status: 'dismissed',
    delivery: null,
    delivery_received_at: null,
    decided_by: null,
    decided_at: null,
    dismissed_by_name: 'Bikash Thapa',
    dismissed_at: '2026-03-06T10:00:00.000Z',
    dismiss_reason: 'Not a real request',
  });
  assert.deepEqual(labels(t), ['Request received', 'Dismissed by Bikash Thapa']);
  assert.equal(t[1].at, '2026-03-06T10:00:00.000Z');
  assert.equal(t[1].detail, 'Not a real request');
});

test('a dismissal recorded the old way (as a decision) still reads, and one with no one named is just "Dismissed" at its last change', () => {
  const old = timeline({ status: 'dismissed', delivery: null, delivery_received_at: null, decided_by: PERSON_B });
  assert.deepEqual(labels(old), ['Request received', 'Dismissed by Bikash Thapa']);
  const anon = timeline({ status: 'dismissed', delivery: null, delivery_received_at: null, decided_by: null, decided_at: null });
  assert.deepEqual(labels(anon), ['Request received', 'Dismissed']);
  assert.equal(anon[1].at, '2026-03-04T09:30:00.000Z'); // updated_at
});

test('the name kept on the row is used when the people list cannot say', () => {
  const t = timeline({ status: 'awaiting_address', delivery: null, delivery_received_at: null, decided_by_name: 'Maya Rao' }, () => null);
  assert.equal(t[1].label, 'Accepted by Maya Rao');
  // the people list wins when it knows
  assert.equal(timeline({ status: 'awaiting_address', delivery: null, delivery_received_at: null, decided_by_name: 'Maya Rao' })[1].label, 'Accepted by Sita Rai');
});

test('who posted it, from the name on the row', () => {
  const t = timeline({ status: 'posted', posted_at: '2026-03-05T12:00:00.000Z', posted_by_name: 'Bikash Thapa' });
  assert.equal(t[t.length - 1].label, 'Posted by Bikash Thapa');
});

test('a decision note rides along as the detail', () => {
  const t = timeline({ status: 'declined', delivery: null, delivery_received_at: null, decision_note: 'Too small an order' });
  assert.equal(t[1].detail, 'Too small an order');
});

test('someone the people list cannot name is "a teammate"; nobody at all is just the verb', () => {
  const unknown = timeline({ status: 'awaiting_address', delivery: null, delivery_received_at: null }, () => null);
  assert.equal(unknown[1].label, 'Accepted by a teammate');
  const nobody = timeline({ status: 'awaiting_address', delivery: null, delivery_received_at: null, decided_by: null });
  assert.equal(nobody[1].label, 'Accepted');
});

test('a sample that was never decided shows no decision, even if it has a status that follows one', () => {
  const t = timeline({ status: 'needs_attention', decided_by: null, decided_at: null, delivery: null, delivery_received_at: null });
  assert.deepEqual(labels(t), ['Request received']);
});

test('an address with no time of its own is not claimed to have arrived', () => {
  const t = timeline({ status: 'address_received', delivery_received_at: null });
  assert.ok(!labels(t).includes('Address received'));
});

test('quotes: taken by someone, then sent with its number', () => {
  const preparing = timeline({ kind: 'quote', status: 'preparing', assigned_to: PERSON_B, decided_by: null, decided_at: null, delivery: null, delivery_received_at: null });
  assert.deepEqual(labels(preparing), ['Request received', 'Taken by Bikash Thapa']);
  assert.equal(preparing[1].at, null);
  const sent = timeline({ kind: 'quote', status: 'sent', assigned_to: PERSON_B, quotation_number: 'QT-0042', decided_by: null, decided_at: null, delivery: null, delivery_received_at: null });
  assert.deepEqual(labels(sent), ['Request received', 'Taken by Bikash Thapa', 'Quotation QT-0042 sent']);
  assert.equal(sent[2].at, '2026-03-04T09:30:00.000Z'); // no sent_at on the row: its last change
  const sentRow = timeline({ kind: 'quote', status: 'sent', assigned_to: null, assigned_name: 'Bikash Thapa', sent_at: '2026-03-04T11:00:00.000Z', sent_by_name: 'Bikash Thapa', quotation_number: 'QT-0042', decided_by: null, decided_at: null, delivery: null, delivery_received_at: null });
  assert.deepEqual(labels(sentRow), ['Request received', 'Taken by Bikash Thapa', 'Quotation QT-0042 sent by Bikash Thapa']);
  assert.equal(sentRow[2].at, '2026-03-04T11:00:00.000Z');
  const dismissed = timeline({ kind: 'quote', status: 'dismissed', decided_by: PERSON_A, delivery: null, delivery_received_at: null });
  assert.deepEqual(labels(dismissed), ['Request received', 'Dismissed by Sita Rai']);
});

test('a row with no usable dates still builds, with times left empty', () => {
  const t = timeline({ created_at: 'nonsense', decided_at: null, delivery_received_at: 5, posted_at: {}, status: 'awaiting_address' });
  assert.equal(t[0].at, null);
  assert.ok(t.every((e) => e.at === null || typeof e.at === 'string'));
});
