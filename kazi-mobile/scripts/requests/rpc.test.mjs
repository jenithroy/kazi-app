// node --test scripts/requests/*.test.mjs        (Node 23.6 or newer, which reads TypeScript directly)
import test from 'node:test';
import assert from 'node:assert/strict';

import { rpcFor } from '../../src/data/requests/rpc.ts';
import { ID } from './fixtures.mjs';

const ADDRESS = { name: 'A', line1: 'B', line2: '', city: 'C', region: '', postal_code: 'D', country: 'E', phone: '' };

test('assign: outreach_request_assign(p_request)', () => {
  assert.deepEqual(rpcFor({ type: 'assign', id: ID }), { fn: 'outreach_request_assign', params: { p_request: ID } });
});

test('decide: outreach_request_decide(p_request, p_accept, p_tell_them, p_note)', () => {
  assert.deepEqual(rpcFor({ type: 'decide', id: ID, accept: true, tellThem: true }), {
    fn: 'outreach_request_decide',
    params: { p_request: ID, p_accept: true, p_tell_them: true },
  });
  assert.deepEqual(rpcFor({ type: 'decide', id: ID, accept: false, tellThem: false }), {
    fn: 'outreach_request_decide',
    params: { p_request: ID, p_accept: false, p_tell_them: false },
  });
  assert.deepEqual(rpcFor({ type: 'decide', id: ID, accept: false, tellThem: true, note: '  Too small  ' }).params, {
    p_request: ID,
    p_accept: false,
    p_tell_them: true,
    p_note: 'Too small',
  });
  assert.ok(!('p_note' in rpcFor({ type: 'decide', id: ID, accept: true, tellThem: true, note: '   ' }).params));
});

test('set_address: outreach_request_set_address(p_request, p_address) with the database key names', () => {
  const call = rpcFor({ type: 'set_address', id: ID, address: ADDRESS });
  assert.equal(call.fn, 'outreach_request_set_address');
  assert.deepEqual(Object.keys(call.params).sort(), ['p_address', 'p_request']);
  assert.deepEqual(Object.keys(call.params.p_address).sort(), ['city', 'country', 'line1', 'line2', 'name', 'phone', 'postal_code', 'region']);
});

test('mark_posted: outreach_request_mark_posted(p_request, p_tracking, p_tell_them)', () => {
  assert.deepEqual(rpcFor({ type: 'mark_posted', id: ID, tracking: 'Royal Mail 123', tellThem: true }), {
    fn: 'outreach_request_mark_posted',
    params: { p_request: ID, p_tracking: 'Royal Mail 123', p_tell_them: true },
  });
  assert.deepEqual(rpcFor({ type: 'mark_posted', id: ID, tracking: '   ', tellThem: false }).params, { p_request: ID, p_tell_them: false });
});

test('dismiss: outreach_request_dismiss(p_request, p_reason)', () => {
  assert.deepEqual(rpcFor({ type: 'dismiss', id: ID }), { fn: 'outreach_request_dismiss', params: { p_request: ID } });
  assert.deepEqual(rpcFor({ type: 'dismiss', id: ID, reason: ' not a real request ' }).params, { p_request: ID, p_reason: 'not a real request' });
  assert.deepEqual(rpcFor({ type: 'dismiss', id: ID, reason: '' }).params, { p_request: ID });
});

test('only the five functions the contract names are ever called', () => {
  const names = new Set([
    rpcFor({ type: 'assign', id: ID }).fn,
    rpcFor({ type: 'decide', id: ID, accept: true, tellThem: true }).fn,
    rpcFor({ type: 'set_address', id: ID, address: ADDRESS }).fn,
    rpcFor({ type: 'mark_posted', id: ID, tracking: '', tellThem: true }).fn,
    rpcFor({ type: 'dismiss', id: ID }).fn,
  ]);
  assert.deepEqual([...names].sort(), [
    'outreach_request_assign',
    'outreach_request_decide',
    'outreach_request_dismiss',
    'outreach_request_mark_posted',
    'outreach_request_set_address',
  ]);
});
