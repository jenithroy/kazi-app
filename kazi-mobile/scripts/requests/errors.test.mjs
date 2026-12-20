// node --test scripts/requests/*.test.mjs        (Node 23.6 or newer, which reads TypeScript directly)
import test from 'node:test';
import assert from 'node:assert/strict';

import { RequestActionError, plainError } from '../../src/data/requests/errors.ts';

test('plainError: the database\'s own sentence is shown as it came', () => {
  assert.equal(plainError({ message: 'This request is already accepted', code: 'P0001' }), 'This request is already accepted');
  assert.equal(
    plainError(new Error('Only people with Billing edit access can change a request')),
    'Only people with Billing edit access can change a request',
  );
  assert.equal(plainError('A plain string'), 'A plain string');
  assert.equal(plainError({ error: 'From a server route' }), 'From a server route');
});

test('plainError: a dropped connection says so', () => {
  for (const m of ['TypeError: Network request failed', 'Failed to fetch', 'fetch failed', 'getaddrinfo ENOTFOUND db.example', 'The request timed out', 'Load failed']) {
    assert.match(plainError(new Error(m)), /reach the server/, m);
  }
});

test('plainError: an expired session says to sign in again', () => {
  for (const m of ['JWT expired', 'invalid token', 'No suitable key or wrong key type', 'Unauthorized']) {
    assert.match(plainError({ message: m }), /sign in again/, m);
  }
});

test('plainError: a database without the actions says so', () => {
  assert.match(plainError({ message: 'Could not find the function public.outreach_request_assign(p_request) in the schema cache', code: 'PGRST202' }), /doesn't have this action/);
  assert.match(plainError({ message: 'function outreach_request_decide(uuid) does not exist' }), /doesn't have this action/);
});

test('plainError: a plain refusal of permission', () => {
  assert.match(plainError({ message: 'permission denied for function outreach_request_assign' }), /permission/);
  assert.match(plainError({ message: 'new row violates row-level security policy for table "x"' }), /permission/);
});

test('plainError: never empty, never huge, whatever it is given', () => {
  for (const v of [null, undefined, '', '   ', {}, [], 5, true, { message: '' }, { message: 5 }, new Error('')]) {
    const out = plainError(v);
    assert.equal(typeof out, 'string');
    assert.ok(out.length > 0, String(v));
  }
  const long = plainError(new Error('word '.repeat(500)));
  assert.ok(long.length <= 240);
  assert.ok(long.endsWith('…'));
  assert.equal(plainError(new Error('a\n\n  b\t c')), 'a b c');
});

test('RequestActionError carries its sentence', () => {
  const e = new RequestActionError('Already done');
  assert.equal(e.message, 'Already done');
  assert.equal(e.name, 'RequestActionError');
  assert.ok(e instanceof Error);
});
