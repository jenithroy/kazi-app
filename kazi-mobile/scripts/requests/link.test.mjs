// node --test scripts/requests/*.test.mjs        (Node 23.6 or newer, which reads TypeScript directly)
import test from 'node:test';
import assert from 'node:assert/strict';

import { isRequestsPath, moduleHref, parseRequestLink, resolveNotificationLink } from '../../src/data/requests/link.ts';
import { ID } from './fixtures.mjs';

test('parseRequestLink: /requests/<uuid> gives the id, lower case', () => {
  assert.equal(parseRequestLink(`/requests/${ID}`), ID);
  assert.equal(parseRequestLink(`/requests/${ID.toUpperCase()}`), ID);
  assert.equal(parseRequestLink(`  /requests/${ID}  `), ID);
});

test('parseRequestLink: a trailing slash, query or fragment is allowed', () => {
  assert.equal(parseRequestLink(`/requests/${ID}/`), ID);
  assert.equal(parseRequestLink(`/requests/${ID}?from=push`), ID);
  assert.equal(parseRequestLink(`/requests/${ID}#top`), ID);
  assert.equal(parseRequestLink(`/requests/${ID}/?a=1&b=2`), ID);
});

test('parseRequestLink: malformed links give null', () => {
  const bad = [
    '/requests/',
    '/requests',
    '/requests/not-a-uuid',
    '/requests/12345',
    `/requests/${ID}/edit`,
    `/requests/${ID}/edit/more`,
    `/requests/${ID}x`,
    `/requests/x${ID}`,
    `/requests/${ID.slice(0, -1)}`, // one character short
    `/requests/${ID}0`, // one character long
    `/requests/${ID.replace(/-/g, '')}`, // no dashes
    `/requests//${ID}`,
    `//requests/${ID}`,
    `requests/${ID}`, // no leading slash
    `/Requests/${ID}`,
    `/request/${ID}`,
    `/requestsfoo/${ID}`,
    `https://kazimfg.com.np/requests/${ID}`,
    `kazimobile://requests/${ID}`,
    `/requests/${ID}\nx`,
    `/requests/${ID}?a\nb`,
    `/requests/${ID}%0a`,
    `/requests/${ID.replace('3f2a', 'zzzz')}`,
    '/billing',
    '/',
    '',
    '   ',
  ];
  for (const link of bad) assert.equal(parseRequestLink(link), null, `expected null for ${JSON.stringify(link)}`);
});

test('parseRequestLink: not a string, or absurdly long', () => {
  for (const v of [null, undefined, 5, true, {}, [], [`/requests/${ID}`], () => 1]) assert.equal(parseRequestLink(v), null);
  assert.equal(parseRequestLink(`/requests/${ID}?${'a'.repeat(5000)}`), null);
});

test('isRequestsPath: anything under /requests, valid or not', () => {
  for (const v of ['/requests', '/requests/', '/requests/x', `/requests/${ID}`, '/requests?x=1', '/requests#a', ' /requests/x ']) {
    assert.equal(isRequestsPath(v), true, v);
  }
  for (const v of ['/requestsfoo', '/Requests/x', 'requests/x', '/billing', '/', '', null, undefined, 3, '/a/requests/x']) {
    assert.equal(isRequestsPath(v), false, String(v));
  }
});

test('moduleHref: the six tab modules open as pushed pages, nothing else changes', () => {
  assert.equal(moduleHref('/billing'), '/module/billing');
  assert.equal(moduleHref('/billing?focus=INV-0042'), '/module/billing?focus=INV-0042');
  assert.equal(moduleHref('/finance?tab=bank'), '/module/finance?tab=bank');
  assert.equal(moduleHref('/tasks?focus=abc'), '/module/tasks?focus=abc');
  assert.equal(moduleHref('/production'), '/module/production');
  assert.equal(moduleHref('/inventory/x'), '/module/inventory/x');
  assert.equal(moduleHref('/marketing#a'), '/module/marketing#a');
  for (const same of ['/chat?thread=abc', '/attendance', '/order-management', '/', '/notifications', '/billingfoo', '/module/billing', '/more', '/settings']) {
    assert.equal(moduleHref(same), same);
  }
});

test('resolveNotificationLink: no link means nothing to open', () => {
  for (const v of [null, undefined, '', '   ', 5, {}, true]) assert.deepEqual(resolveNotificationLink(v), { kind: 'none' });
});

test('resolveNotificationLink: a request link opens the sheet', () => {
  assert.deepEqual(resolveNotificationLink(`/requests/${ID}`), { kind: 'request', requestId: ID });
  assert.deepEqual(resolveNotificationLink(`/requests/${ID.toUpperCase()}/`), { kind: 'request', requestId: ID });
});

test('resolveNotificationLink: a malformed request link opens the Notifications screen, never a route', () => {
  for (const link of ['/requests', '/requests/', '/requests/not-a-uuid', `/requests/${ID}/extra`, '/requests?x=1', '/requests/12345678']) {
    assert.deepEqual(resolveNotificationLink(link), { kind: 'notifications' }, link);
  }
});

test('resolveNotificationLink: every other link is followed as it always was', () => {
  assert.deepEqual(resolveNotificationLink('/billing?focus=INV-0042'), { kind: 'route', href: '/module/billing?focus=INV-0042' });
  assert.deepEqual(resolveNotificationLink('/chat?thread=abc'), { kind: 'route', href: '/chat?thread=abc' });
  assert.deepEqual(resolveNotificationLink('/finance?tab=bank'), { kind: 'route', href: '/module/finance?tab=bank' });
  assert.deepEqual(resolveNotificationLink('/order-management'), { kind: 'route', href: '/order-management' });
  assert.deepEqual(resolveNotificationLink('/'), { kind: 'route', href: '/' });
  assert.deepEqual(resolveNotificationLink('/requestsfoo'), { kind: 'route', href: '/requestsfoo' });
  assert.deepEqual(resolveNotificationLink('/somewhere/unknown'), { kind: 'route', href: '/somewhere/unknown' });
});
