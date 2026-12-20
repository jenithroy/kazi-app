// node --test scripts/requests/*.test.mjs        (Node 23.6 or newer, which reads TypeScript directly)
import test from 'node:test';
import assert from 'node:assert/strict';

import { displayWebsite, mailtoUrl, telUrl, webUrl } from '../../src/data/requests/contact.ts';

test('mailtoUrl: an address becomes a mailto: link', () => {
  assert.equal(mailtoUrl('maya@northbound.example'), 'mailto:maya@northbound.example');
  assert.equal(mailtoUrl('  maya.l+quotes@sub.northbound.co.uk '), 'mailto:maya.l%2Bquotes@sub.northbound.co.uk');
  assert.equal(mailtoUrl("o'brien@example.com"), "mailto:o'brien@example.com");
});

test('mailtoUrl: anything that is not one address stays plain text', () => {
  const bad = ['', ' ', 'maya', 'maya@', '@x.com', 'maya@x', 'a b@x.com', 'a@b@c.com', 'a@x.com, b@x.com', '<a@x.com>', 'a@x.com?cc=evil@x.com', 'a@x.c', 'javascript:alert(1)', 'a@x.com\nbcc:b@x.com', 'x'.repeat(300) + '@x.com'];
  for (const v of bad) assert.equal(mailtoUrl(v), null, JSON.stringify(v.slice(0, 40)));
  for (const v of [null, undefined, 5, {}, []]) assert.equal(mailtoUrl(v), null);
});

test('telUrl: a number becomes a tel: link made of digits (and a leading +)', () => {
  assert.equal(telUrl('+44 20 7946 0958'), 'tel:+442079460958');
  assert.equal(telUrl('(555) 123-4567'), 'tel:5551234567');
  assert.equal(telUrl('+977-1-4412345'), 'tel:+97714412345');
  assert.equal(telUrl('0161 496 0000'), 'tel:01614960000');
  assert.equal(telUrl('  +1.555.123.4567  '), 'tel:+15551234567');
});

test('telUrl: an extension is never dialled as part of the number', () => {
  assert.equal(telUrl('+44 20 7946 0958 ext. 12'), 'tel:+442079460958');
  assert.equal(telUrl('0161 496 0000 x12'), 'tel:01614960000');
});

test('telUrl: the (0) written after a country code is the digit dialled at home, so it is not dialled', () => {
  assert.equal(telUrl('+44 (0)20 7946 0958'), 'tel:+442079460958');
  assert.equal(telUrl('+44 (0) 20 7946 0958'), 'tel:+442079460958');
  assert.equal(telUrl('+44(0)20 7946 0958'), 'tel:+442079460958');
  assert.equal(telUrl('+44 ( 0 ) 20 7946 0958'), 'tel:+442079460958');
  assert.equal(telUrl('+49 (0) 30 1234567'), 'tel:+49301234567');
  assert.equal(telUrl('+977 (0)1 4412345'), 'tel:+97714412345');
  assert.equal(telUrl('+44 (0)20 7946 0958 ext. 12'), 'tel:+442079460958');
  // a number with no country code keeps every digit: they are the ones dialled at home
  assert.equal(telUrl('(0161) 496 0000'), 'tel:01614960000');
  assert.equal(telUrl('(0)161 496 0000'), 'tel:01614960000');
  // a (0) that is not right after the country code is left alone, and one on its own is not a number
  assert.equal(telUrl('+44 20 (0) 7946 0958'), 'tel:+4420079460958');
  assert.equal(telUrl('+44 (0)'), null);
});

test('telUrl: anything else stays plain text', () => {
  const bad = ['', ' ', 'call me', 'n/a', '1234', '+--()', '++4412345678', '12345678901234567890', 'tel:123456', '123 456 7890 ; rm', '123456\u0000789', '１２３４５６７８'];
  for (const v of bad) assert.equal(telUrl(v), null, JSON.stringify(v));
  for (const v of [null, undefined, 5, {}, []]) assert.equal(telUrl(v), null);
});

test('webUrl: a website opens over https unless it says http; a missing scheme is added', () => {
  assert.equal(webUrl('northbound.example'), 'https://northbound.example');
  assert.equal(webUrl('www.northbound.example/shop?x=1#top'), 'https://www.northbound.example/shop?x=1#top');
  assert.equal(webUrl('https://northbound.example'), 'https://northbound.example');
  assert.equal(webUrl('http://northbound.example:8080/a'), 'http://northbound.example:8080/a');
  assert.equal(webUrl('HTTPS://Northbound.Example'), 'HTTPS://Northbound.Example');
  assert.equal(webUrl('  northbound.example  '), 'https://northbound.example');
});

test('webUrl: nothing but a web address is ever opened', () => {
  const bad = [
    '',
    ' ',
    'northbound',
    'javascript:alert(1)',
    'JaVaScRiPt://example.com/%0Aalert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'ftp://example.com',
    'intent://x#Intent;scheme=http;end',
    'kazimobile://requests/1',
    '//evil.example',
    'http://',
    'https://exa mple.com',
    'https://example.com/a b',
    'https://user@example.com',
    'https://example.com\\@evil.example',
    'https://example.com:99999999/x',
    'example.com:abc',
    'x.c',
    'https://-bad.example',
    'exa_mple.com',
    `https://example.com/${'a'.repeat(400)}`,
    'https://example.com/\u0000',
  ];
  for (const v of bad) assert.equal(webUrl(v), null, JSON.stringify(v.slice(0, 50)));
  for (const v of [null, undefined, 5, {}, []]) assert.equal(webUrl(v), null);
});

test('displayWebsite: no scheme, no trailing slash', () => {
  assert.equal(displayWebsite('https://northbound.example/'), 'northbound.example');
  assert.equal(displayWebsite('HTTP://northbound.example/shop/'), 'northbound.example/shop');
  assert.equal(displayWebsite('northbound.example'), 'northbound.example');
  assert.equal(displayWebsite(null), '');
});
