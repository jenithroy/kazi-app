// node --test scripts/requests/*.test.mjs        (Node 23.6 or newer, which reads TypeScript directly)
import test from 'node:test';
import assert from 'node:assert/strict';

import { isKnownStatus, planActions } from '../../src/data/requests/actions.ts';
import { QUOTE_STATUSES, SAMPLE_STATUSES } from './fixtures.mjs';

// What each kind and status offers a person who may edit Billing, in button order (the first is the main button).
const EXPECTED = {
  quote: {
    new: ['assign', 'dismiss'],
    preparing: [],
    sent: [],
    dismissed: [],
  },
  sample: {
    new: ['accept', 'decline', 'dismiss'],
    accepted: ['enter_address'],
    awaiting_address: ['enter_address'],
    needs_attention: ['enter_address', 'dismiss'],
    address_received: ['mark_posted'],
    posted: [],
    declined: [],
    dismissed: [],
  },
};

test('the table covers every status the contract names, for both kinds', () => {
  assert.deepEqual(Object.keys(EXPECTED.quote).sort(), [...QUOTE_STATUSES].sort());
  assert.deepEqual(Object.keys(EXPECTED.sample).sort(), [...SAMPLE_STATUSES].sort());
});

test('planActions: every kind and status, for someone who may edit Billing', () => {
  for (const [kind, byStatus] of Object.entries(EXPECTED)) {
    for (const [status, actions] of Object.entries(byStatus)) {
      const plan = planActions(kind, status, true);
      assert.deepEqual([...plan.actions], actions, `${kind}/${status} actions`);
      assert.equal(plan.readOnly, actions.length ? null : 'state', `${kind}/${status} readOnly`);
    }
  }
});

test('planActions: without Billing edit nothing can be done; the note says why only where something could have been', () => {
  for (const [kind, byStatus] of Object.entries(EXPECTED)) {
    for (const [status, actions] of Object.entries(byStatus)) {
      const plan = planActions(kind, status, false);
      assert.deepEqual([...plan.actions], [], `${kind}/${status} must offer nothing`);
      assert.equal(plan.readOnly, actions.length ? 'permission' : 'state', `${kind}/${status} readOnly`);
    }
  }
});

test('planActions: the quote buttons never appear on a sample, and the sample buttons never on a quote', () => {
  const quoteOnly = new Set(['assign']);
  const sampleOnly = new Set(['accept', 'decline', 'mark_posted', 'enter_address']);
  for (const status of [...QUOTE_STATUSES, ...SAMPLE_STATUSES]) {
    for (const a of planActions('sample', status, true).actions) assert.ok(!quoteOnly.has(a), `${a} on sample/${status}`);
    for (const a of planActions('quote', status, true).actions) assert.ok(!sampleOnly.has(a), `${a} on quote/${status}`);
  }
  // a sample status that a quote does not have offers nothing on a quote
  for (const status of ['accepted', 'awaiting_address', 'address_received', 'posted', 'declined', 'needs_attention']) {
    assert.deepEqual([...planActions('quote', status, true).actions], []);
  }
});

test('planActions: an unknown kind or status offers nothing and never throws', () => {
  const odd = ['', 'sending', 'Awaiting_Address', ' new', 'NEW', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'x'.repeat(10000)];
  for (const kind of ['quote', 'sample', 'meeting', '', '__proto__', 'constructor']) {
    for (const status of odd) {
      for (const canEdit of [true, false]) {
        const plan = planActions(kind, status, canEdit);
        assert.deepEqual([...plan.actions], [], `${kind}/${status.slice(0, 20)}`);
        assert.equal(plan.readOnly, 'state');
      }
    }
  }
  for (const v of [undefined, null, 5, {}, []]) assert.deepEqual([...planActions(v, v, true).actions], []);
});

test('isKnownStatus: only the contract statuses of the right kind', () => {
  for (const s of QUOTE_STATUSES) assert.equal(isKnownStatus('quote', s), true);
  for (const s of SAMPLE_STATUSES) assert.equal(isKnownStatus('sample', s), true);
  assert.equal(isKnownStatus('quote', 'accepted'), false);
  assert.equal(isKnownStatus('sample', 'preparing'), false);
  assert.equal(isKnownStatus('sample', 'sending'), false);
  assert.equal(isKnownStatus('other', 'new'), false);
  assert.equal(isKnownStatus('quote', '__proto__'), false);
});
