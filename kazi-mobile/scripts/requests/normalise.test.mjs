// node --test scripts/requests/*.test.mjs        (Node 23.6 or newer, which reads TypeScript directly)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_SPEC_ITEMS,
  cleanText,
  emptySpecs,
  isUuid,
  toDelivery,
  toRequest,
  toRequestFromRpc,
  toSpecs,
} from '../../src/data/requests/normalise.ts';
import { ID, PERSON_A, contractRow } from './fixtures.mjs';

const halfEmoji = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

test('toRequest: a contract row becomes the phone shape', () => {
  const r = toRequest(contractRow());
  assert.equal(r.id, ID);
  assert.equal(r.kind, 'sample');
  assert.equal(r.status, 'address_received');
  assert.equal(r.company, 'Northbound Apparel');
  assert.equal(r.contactName, 'Maya Lindqvist');
  assert.equal(r.contactEmail, 'maya@northbound.example');
  assert.equal(r.contactPhone, '+44 20 7946 0958');
  assert.equal(r.website, 'northbound.example');
  assert.equal(r.summary, 'Wants a sample hoodie before ordering 200.');
  assert.equal(r.replyExcerpt, 'Yes please, send a sample. 200 black hoodies, sizes S-XL.');
  assert.equal(r.delivery.postalCode, 'M3 4LZ');
  assert.equal(r.delivery.city, 'Manchester');
  assert.equal(r.deliveryReceivedAt, '2026-03-04T09:30:00.000Z');
  assert.equal(r.decidedBy, PERSON_A);
  assert.equal(r.addressRequestsSent, 1);
  assert.equal(r.trackingNote, '');
  assert.equal(r.postedAt, null);
  assert.equal(r.assignedTo, null);
  assert.equal(r.specs.items.length, 2);
  assert.equal(r.specs.items[0].quantity, '200'); // a number became text
});

test('toRequest: the names and times the database keeps beside the ids', () => {
  const r = toRequest(
    contractRow({
      assigned_name: ' Bikash  Thapa ',
      decided_by_name: 'Sita Rai',
      sent_by_name: 'Bikash Thapa',
      posted_by_name: 'Sita\u202E Rai',
      dismissed_by_name: 'Bikash Thapa',
      sent_at: '2026-03-04T11:00:00.000Z',
      dismissed_at: 'not a date',
      dismiss_reason: 'Not a real request',
    }),
  );
  assert.equal(r.assignedName, 'Bikash Thapa');
  assert.equal(r.decidedByName, 'Sita Rai');
  assert.equal(r.sentByName, 'Bikash Thapa');
  assert.equal(r.postedByName, 'Sita Rai');
  assert.equal(r.dismissedByName, 'Bikash Thapa');
  assert.equal(r.sentAt, '2026-03-04T11:00:00.000Z');
  assert.equal(r.dismissedAt, null);
  assert.equal(r.dismissReason, 'Not a real request');
  const bare = toRequest(contractRow());
  assert.equal(bare.assignedName, '');
  assert.equal(bare.sentAt, null);
  assert.equal(bare.dismissReason, '');
});

test('toRequest: a quote row', () => {
  const r = toRequest(contractRow({ kind: 'quote', status: 'sent', quotation_number: 'QT-0042', assigned_to: PERSON_A.toUpperCase(), delivery: null }));
  assert.equal(r.kind, 'quote');
  assert.equal(r.quotationNumber, 'QT-0042');
  assert.equal(r.assignedTo, PERSON_A); // ids are kept lower case
  assert.equal(r.delivery, null);
});

test('toRequest: a row that cannot be one is null, never a throw', () => {
  const bad = [
    null,
    undefined,
    'text',
    5,
    [],
    {},
    contractRow({ id: undefined }),
    contractRow({ id: 'not-a-uuid' }),
    contractRow({ id: 5 }),
    contractRow({ kind: 'meeting' }),
    contractRow({ kind: undefined }),
    contractRow({ kind: 'QUOTE' }),
  ];
  for (const v of bad) assert.equal(toRequest(v), null, JSON.stringify(v)?.slice(0, 60));
});

test('toRequest: wrong types become empty text, zero or null', () => {
  const r = toRequest(
    contractRow({
      company: { name: 'x' },
      contact_name: ['a'],
      contact_email: true,
      contact_phone: null,
      website: 7,
      summary: undefined,
      reply_excerpt: 12.5,
      reason: false,
      status: 42,
      delivery_received_at: 'yesterday',
      posted_at: 5,
      decided_at: {},
      created_at: [],
      updated_at: '',
      assigned_to: 'nope',
      decided_by: 5,
      address_requests_sent: 'lots',
      quotation_number: {},
      tracking_note: [],
      decision_note: 3,
      delivery: 'nonsense',
      specs: 5,
    }),
  );
  assert.equal(r.company, '');
  assert.equal(r.contactName, '');
  assert.equal(r.contactEmail, '');
  assert.equal(r.contactPhone, '');
  assert.equal(r.website, '7');
  assert.equal(r.summary, '');
  assert.equal(r.replyExcerpt, '12.5');
  assert.equal(r.reason, '');
  assert.equal(r.status, '42');
  assert.equal(r.deliveryReceivedAt, null);
  assert.equal(r.postedAt, null);
  assert.equal(r.decidedAt, null);
  assert.equal(r.createdAt, null);
  assert.equal(r.updatedAt, null);
  assert.equal(r.assignedTo, null);
  assert.equal(r.decidedBy, null);
  assert.equal(r.addressRequestsSent, 0);
  assert.equal(r.quotationNumber, '');
  assert.equal(r.trackingNote, '');
  assert.equal(r.decisionNote, '3');
  assert.equal(r.delivery, null);
  assert.deepEqual(r.specs, emptySpecs());
});

test('toRequest: the address count is a small whole number', () => {
  for (const [input, want] of [[0, 0], [3, 3], ['4', 4], [2.9, 2], [-5, 0], [1e9, 99], ['1000000', 0], [Number.NaN, 0], [null, 0], [undefined, 0]]) {
    assert.equal(toRequest(contractRow({ address_requests_sent: input })).addressRequestsSent, want, String(input));
  }
});

test('toRequest: the status is kept (lower case) even when this build does not know it', () => {
  assert.equal(toRequest(contractRow({ status: 'Awaiting_Review' })).status, 'awaiting_review');
  assert.equal(toRequest(contractRow({ status: '  NEW ' })).status, 'new');
  assert.equal(toRequest(contractRow({ status: null })).status, '');
});

test('toRequest: an enormous row is cut down, and an odd one stays whole', () => {
  const huge = 'x'.repeat(2_000_000);
  const r = toRequest(contractRow({ company: huge, summary: huge, reply_excerpt: huge, contact_name: huge, reason: huge, website: huge }));
  assert.ok(r.company.length <= 200);
  assert.ok(r.summary.length <= 1000);
  assert.ok(r.replyExcerpt.length <= 4000);
  assert.ok(r.contactName.length <= 200);
  assert.ok(r.reason.length <= 600);
  assert.ok(r.website.length <= 300);
  assert.ok(r.company.endsWith('…'));
});

test('toRequestFromRpc: the row, a one-row list, or nothing', () => {
  assert.equal(toRequestFromRpc(contractRow()).id, ID);
  assert.equal(toRequestFromRpc([contractRow()]).id, ID);
  assert.equal(toRequestFromRpc([]), null);
  assert.equal(toRequestFromRpc(null), null);
  assert.equal(toRequestFromRpc('x'), null);
});

test('cleanText: strings and finite numbers only', () => {
  assert.equal(cleanText('  hi  ', 10), 'hi');
  assert.equal(cleanText(42, 10), '42');
  assert.equal(cleanText(0, 10), '0');
  for (const v of [null, undefined, true, false, {}, [], ['a'], Number.NaN, Infinity, -Infinity, Symbol('x'), () => 'x', 10n]) {
    assert.equal(cleanText(v, 10), '', String(typeof v));
  }
});

test('cleanText: control characters and direction overrides are dropped, line breaks follow the mode', () => {
  assert.equal(cleanText('a\u0000b\u0007c\u001Fd\u007Fe\u0085f', 50), 'abcdef');
  assert.equal(cleanText('safe\u202Egpj.exe\u202C and \u2066hidden\u2069', 50), 'safegpj.exe and hidden');
  assert.equal(cleanText('\uFEFFbom', 50), 'bom');
  assert.equal(cleanText('one\ntwo\r\nthree\tfour', 50), 'one two three four');
  assert.equal(cleanText('one\ntwo\r\nthree\tfour', 50, true), 'one\ntwo\nthree four');
  assert.equal(cleanText('a\n\n\n\n\nb', 50, true), 'a\n\nb');
  assert.equal(cleanText('a \n  b', 50, true), 'a\nb');
  assert.equal(cleanText('a\u2028b\u2029c', 50, true), 'a\nb\nc');
});

test('cleanText: emoji and combined characters are kept whole, even at the cut', () => {
  assert.equal(cleanText('👨‍👩‍👧 family', 50), '👨‍👩‍👧 family');
  assert.equal(cleanText('🇳🇵 Nepal', 50), '🇳🇵 Nepal');
  for (let max = 2; max < 40; max += 1) {
    const out = cleanText('🖤'.repeat(60), max);
    assert.ok(out.length <= max, `max ${max} gave ${out.length}`);
    assert.ok(!halfEmoji.test(out), `max ${max} cut an emoji in half`);
  }
});

test('cleanText: long text is cut to the limit with an ellipsis', () => {
  const out = cleanText('word '.repeat(1000), 100);
  assert.ok(out.length <= 100);
  assert.ok(out.endsWith('…'));
  assert.equal(cleanText('short', 100), 'short');
  assert.equal(cleanText('exactly10!', 10), 'exactly10!');
});

test('toSpecs: the contract shape', () => {
  const s = toSpecs(contractRow().specs);
  assert.equal(s.items.length, 2);
  assert.deepEqual(s.items[1], { name: 'Cap', quantity: '50', colour: '', size: '', notes: '' });
  assert.equal(s.logoOrEmbroidery, 'Chest logo, embroidered');
  assert.equal(s.deadline, 'End of March');
  assert.equal(s.budget, '£3,000');
  assert.equal(s.destinationCountry, 'United Kingdom');
  assert.equal(s.other, 'Needs labels sewn in');
});

test('toSpecs: every key is optional, and a json string is parsed', () => {
  assert.deepEqual(toSpecs({}), emptySpecs());
  assert.deepEqual(toSpecs({ deadline: 'Friday' }), { ...emptySpecs(), deadline: 'Friday' });
  assert.deepEqual(toSpecs(JSON.stringify({ budget: '£100', items: [{ name: 'Tee' }] })).items, [{ name: 'Tee', quantity: '', colour: '', size: '', notes: '' }]);
  assert.deepEqual(toSpecs({ logoOrEmbroidery: 'camel', destinationCountry: 'camel too' }), { ...emptySpecs(), logoOrEmbroidery: 'camel', destinationCountry: 'camel too' });
  assert.equal(toSpecs({ items: [{ name: 'Tee', color: 'red', sizes: 'S-L' }] }).items[0].colour, 'red');
});

test('toSpecs: anything that is not an object is no specs', () => {
  for (const v of [null, undefined, 5, true, [], ['x'], '', 'not json', '[1,2]', '"str"', 'null', JSON.stringify('x'), '{broken']) {
    assert.deepEqual(toSpecs(v), emptySpecs(), String(v));
  }
  assert.deepEqual(toSpecs('x'.repeat(200_000)), emptySpecs());
});

test('toSpecs: items that are not objects are dropped, a bare string becomes a name, and the list is capped', () => {
  const s = toSpecs({ items: [null, undefined, 5, true, [], {}, { name: '' }, 'a bare string', { name: 'Real' }] });
  assert.deepEqual(s.items.map((i) => i.name), ['a bare string', 'Real']);
  assert.deepEqual(toSpecs({ items: 'hoodies' }).items, []);
  assert.deepEqual(toSpecs({ items: { name: 'one' } }).items, []);
  const many = toSpecs({ items: Array.from({ length: MAX_SPEC_ITEMS * 3 }, (_, i) => ({ name: `Item ${i}` })) });
  assert.equal(many.items.length, MAX_SPEC_ITEMS);
});

test('toSpecs: hostile and odd values are tamed', () => {
  const s = toSpecs({
    items: [{ name: '<script>alert(1)</script>', quantity: '1e999', colour: 'x'.repeat(10_000), size: '\u202Eevil', notes: 'a\u0000b' }],
    other: 'z'.repeat(10_000),
    __proto__: { polluted: true },
    constructor: { prototype: { polluted: true } },
  });
  assert.equal(s.items[0].name, '<script>alert(1)</script>'); // plain text: drawn as text, never run
  assert.equal(s.items[0].quantity, '1e999');
  assert.ok(s.items[0].colour.length <= 60);
  assert.equal(s.items[0].size, 'evil');
  assert.equal(s.items[0].notes, 'ab');
  assert.ok(s.other.length <= 600);
  assert.equal({}.polluted, undefined);
});

test('toDelivery: the contract shape, or null', () => {
  const d = toDelivery(contractRow().delivery);
  assert.deepEqual(d, {
    name: 'Maya Lindqvist',
    line1: '12 Quay Street',
    line2: 'Unit 4',
    city: 'Manchester',
    region: 'Greater Manchester',
    postalCode: 'M3 4LZ',
    country: 'United Kingdom',
    phone: '+44 161 496 0000',
    raw: '',
  });
  for (const v of [null, undefined, {}, [], 5, 'x', '{}', '{"name":""}', { name: '  ', line1: null, city: {}, raw: '   ' }]) assert.equal(toDelivery(v), null, JSON.stringify(v));
  assert.equal(toDelivery(JSON.stringify({ name: 'A', country: 'B' })).country, 'B');
  assert.equal(toDelivery({ postalCode: 'camel' }).postalCode, 'camel');
});

test('toDelivery: an address that holds only what they wrote (raw) is kept, line breaks and all, not dropped', () => {
  const d = toDelivery({ raw: '  Marta Schneider\r\nBahnhofstrasse 12 \n\n\n\n8001 Zürich\nSwitzerland  ' });
  assert.notEqual(d, null);
  assert.equal(d.raw, 'Marta Schneider\nBahnhofstrasse 12\n\n8001 Zürich\nSwitzerland');
  assert.equal(d.line1, '');
  assert.equal(d.phone, '');
  // raw beside a phone, and raw as a json string (an old row or a text column)
  assert.equal(toDelivery({ raw: 'Unit 4, Mill Lane, Manchester M4 5BA', phone: '+44 161 555 0100' }).phone, '+44 161 555 0100');
  assert.equal(toDelivery(JSON.stringify({ raw: 'Unit 4\nMill Lane' })).raw, 'Unit 4\nMill Lane');
});

test('toDelivery: raw is plain text, bounded to the database limit, and anything that is not text is no raw', () => {
  assert.equal(toDelivery({ raw: 'a\u0000b\u202Ec\u2066d' }).raw, 'abcd');
  assert.ok(toDelivery({ raw: 'x'.repeat(5000) }).raw.length <= 600);
  assert.equal(toDelivery({ raw: 'x'.repeat(600) }).raw.length, 600);
  for (const v of [5, true, ['a'], { a: 1 }]) assert.equal(toDelivery({ line1: 'Y', raw: v }).raw, v === 5 ? '5' : '', JSON.stringify(v));
});

test('toRequest: delivery_source says who wrote the address; anything the database does not use is empty', () => {
  for (const source of ['rules', 'ai', 'team']) assert.equal(toRequest(contractRow({ delivery_source: source })).deliverySource, source);
  for (const v of [null, undefined, '', 'TEAM', 'robot', 5, {}, ['team']]) assert.equal(toRequest(contractRow({ delivery_source: v })).deliverySource, '', JSON.stringify(v));
  assert.equal(toRequest(contractRow()).deliverySource, 'team'); // the contract row's address was typed in
  assert.equal(toRequest(contractRow({ delivery_source: undefined })).deliverySource, '');
});

test('toRequest: a sample whose delivery holds only raw has an address (so delivery is not null)', () => {
  const r = toRequest(contractRow({ status: 'new', delivery: { raw: 'Marta Schneider\nBahnhofstrasse 12\n8001 Zürich\nSwitzerland' }, delivery_source: 'rules' }));
  assert.notEqual(r.delivery, null);
  assert.equal(r.delivery.raw, 'Marta Schneider\nBahnhofstrasse 12\n8001 Zürich\nSwitzerland');
  assert.equal(r.deliverySource, 'rules');
});

test('isUuid', () => {
  assert.equal(isUuid(ID), true);
  assert.equal(isUuid(ID.toUpperCase()), true);
  for (const v of ['', 'x', ID + ' ', ' ' + ID, ID.slice(1), null, undefined, 5, {}]) assert.equal(isUuid(v), false, String(v));
});
