// node --test scripts/requests/*.test.mjs        (Node 23.6 or newer, which reads TypeScript directly)
import test from 'node:test';
import assert from 'node:assert/strict';

import { toDelivery } from '../../src/data/requests/normalise.ts';
import { EMPTY_ADDRESS, FIELD_MAX, REQUIRED_FIELDS, addressLines, addressText, initialAddress, validateAddress } from '../../src/data/requests/address.ts';

const GOOD = {
  name: 'Maya Lindqvist',
  line1: '12 Quay Street',
  line2: 'Unit 4',
  city: 'Manchester',
  region: 'Greater Manchester',
  postalCode: 'M3 4LZ',
  country: 'United Kingdom',
  phone: '+44 161 496 0000',
};

test('validateAddress: a full address is ok and becomes the payload the database takes', () => {
  const check = validateAddress(GOOD);
  assert.equal(check.ok, true);
  assert.deepEqual(check.errors, {});
  assert.deepEqual(check.value, {
    name: 'Maya Lindqvist',
    line1: '12 Quay Street',
    line2: 'Unit 4',
    city: 'Manchester',
    region: 'Greater Manchester',
    postal_code: 'M3 4LZ',
    country: 'United Kingdom',
    phone: '+44 161 496 0000',
  });
});

test('validateAddress: only name, street, town and country are required', () => {
  assert.deepEqual([...REQUIRED_FIELDS].sort(), ['city', 'country', 'line1', 'name']);
  const minimal = validateAddress({ ...EMPTY_ADDRESS, name: 'A', line1: 'B', city: 'C', country: 'D' });
  assert.equal(minimal.ok, true);
  assert.deepEqual(minimal.value, { name: 'A', line1: 'B', line2: '', city: 'C', region: '', postal_code: '', country: 'D', phone: '' });
});

test('validateAddress: each missing required field is named, and nothing is sent', () => {
  for (const field of REQUIRED_FIELDS) {
    const check = validateAddress({ ...GOOD, [field]: '' });
    assert.equal(check.ok, false, field);
    assert.equal(check.value, null);
    assert.deepEqual(Object.keys(check.errors), [field]);
    assert.match(check.errors[field], /^Add /);
  }
  const none = validateAddress(EMPTY_ADDRESS);
  assert.deepEqual(Object.keys(none.errors).sort(), ['city', 'country', 'line1', 'name']);
});

test('validateAddress: spaces and line breaks do not count as filled in', () => {
  const check = validateAddress({ ...GOOD, name: '   ', line1: '\n\t ', city: '\u00a0', country: '\r\n' });
  assert.equal(check.ok, false);
  assert.deepEqual(Object.keys(check.errors).sort(), ['city', 'country', 'line1', 'name']);
});

test('validateAddress: a pasted address with line breaks is tidied onto one line per field', () => {
  const check = validateAddress({ ...GOOD, line1: '  12   Quay\nStreet  ', city: ' Man\tchester ' });
  assert.equal(check.ok, true);
  assert.equal(check.value.line1, '12 Quay Street');
  assert.equal(check.value.city, 'Man chester');
});

test('validateAddress: the phone is optional, but a typed one needs five digits', () => {
  assert.equal(validateAddress({ ...GOOD, phone: '' }).ok, true);
  assert.equal(validateAddress({ ...GOOD, phone: '   ' }).ok, true);
  assert.equal(validateAddress({ ...GOOD, phone: '12345' }).ok, true);
  assert.equal(validateAddress({ ...GOOD, phone: '(0161) 496-0000 ext 12' }).ok, true);
  for (const bad of ['1234', 'call me', '+--()', '12 34']) {
    const check = validateAddress({ ...GOOD, phone: bad });
    assert.equal(check.ok, false, bad);
    assert.deepEqual(Object.keys(check.errors), ['phone']);
  }
});

test('validateAddress: each field has a length limit, counted in characters (an emoji is one)', () => {
  for (const field of Object.keys(FIELD_MAX)) {
    const long = 'x'.repeat(FIELD_MAX[field] + 1);
    const check = validateAddress({ ...GOOD, [field]: long, phone: field === 'phone' ? '1'.repeat(FIELD_MAX.phone + 1) : GOOD.phone });
    assert.equal(check.ok, false, field);
    assert.match(check.errors[field], /Too long/);
    const exact = validateAddress({ ...GOOD, [field]: field === 'phone' ? '1'.repeat(FIELD_MAX.phone) : 'x'.repeat(FIELD_MAX[field]) });
    assert.equal(exact.ok, true, `${field} at its limit`);
  }
  const emoji = validateAddress({ ...GOOD, name: '🙂'.repeat(FIELD_MAX.name) });
  assert.equal(emoji.ok, true, 'a name of exactly the limit in emoji');
  assert.equal(validateAddress({ ...GOOD, name: '🙂'.repeat(FIELD_MAX.name + 1) }).ok, false);
});

test('validateAddress: a missing, null or strange draft is simply not ok', () => {
  for (const v of [undefined, null, {}, { name: 5, line1: [], city: {}, country: null }]) {
    const check = validateAddress(v);
    assert.equal(check.ok, false);
    assert.equal(check.value, null);
  }
});

test('initialAddress: the address we have, or a blank one that borrows their name and phone', () => {
  const delivery = toDelivery({ name: 'X', line1: 'Y', city: 'Z', country: 'W', postal_code: 'P' });
  assert.deepEqual(initialAddress(delivery), { ...EMPTY_ADDRESS, name: 'X', line1: 'Y', city: 'Z', country: 'W', postalCode: 'P' });
  assert.deepEqual(initialAddress(null, { name: ' Maya L ', phone: '+44 20 7946 0958' }), { ...EMPTY_ADDRESS, name: 'Maya L', phone: '+44 20 7946 0958' });
  assert.deepEqual(initialAddress(undefined), EMPTY_ADDRESS);
  assert.deepEqual(initialAddress(null, { name: undefined }), EMPTY_ADDRESS);
});

test('addressLines and addressText: label order, empty lines left out, the phone last', () => {
  const delivery = toDelivery({
    name: 'Maya Lindqvist',
    line1: '12 Quay Street',
    line2: '',
    city: 'Manchester',
    region: 'Greater Manchester',
    postal_code: 'M3 4LZ',
    country: 'United Kingdom',
    phone: '+44 161 496 0000',
  });
  assert.deepEqual(addressLines(delivery), ['Maya Lindqvist', '12 Quay Street', 'Manchester, Greater Manchester', 'M3 4LZ', 'United Kingdom']);
  assert.equal(
    addressText(delivery),
    'Maya Lindqvist\n12 Quay Street\nManchester, Greater Manchester\nM3 4LZ\nUnited Kingdom\nPhone: +44 161 496 0000',
  );
  assert.equal(addressText(toDelivery({ name: 'A', city: 'B' })), 'A\nB');
  assert.equal(addressText(null), '');
  assert.deepEqual(addressLines(undefined), []);
  assert.deepEqual(addressLines({}), []);
});

// ---- the address as they wrote it (raw), and who wrote it ----
// The web dashboard makes the same choice in src/lib/outreach/requestView.js (addressLines(delivery, source)).

const WRITTEN = 'Marta Schneider\nBahnhofstrasse 12\n8001 Zürich\nSwitzerland';

test('addressLines and addressText: an address that is only raw (the reader could not split it) is shown and copied as they wrote it', () => {
  const delivery = toDelivery({ raw: WRITTEN, phone: '+41 44 555 01 23' });
  assert.notEqual(delivery, null);
  for (const source of ['rules', 'ai', '']) {
    assert.deepEqual(addressLines(delivery, source), ['Marta Schneider', 'Bahnhofstrasse 12', '8001 Zürich', 'Switzerland'], `source ${source}`);
    assert.equal(addressText(delivery, source), `${WRITTEN}\nPhone: +41 44 555 01 23`, `source ${source}`);
  }
  // with no source given at all (an old caller), the same: the address is theirs, not ours
  assert.deepEqual(addressLines(delivery), ['Marta Schneider', 'Bahnhofstrasse 12', '8001 Zürich', 'Switzerland']);
  // no phone, no phone line
  assert.equal(addressText(toDelivery({ raw: WRITTEN }), 'rules'), WRITTEN);
});

test('addressLines and addressText: raw with a postcode and a country but no street shows what they wrote, not the guessed fields', () => {
  const delivery = toDelivery({ raw: 'Unit 4, Mill Lane\nManchester M4 5BA', postal_code: 'M4 5BA', country: 'United Kingdom' });
  assert.equal(delivery.line1, '');
  assert.equal(delivery.postalCode, 'M4 5BA');
  assert.deepEqual(addressLines(delivery, 'rules'), ['Unit 4, Mill Lane', 'Manchester M4 5BA']);
  assert.equal(addressText(delivery, 'rules'), 'Unit 4, Mill Lane\nManchester M4 5BA');
  // the reader's AI source is the same, and so is an unknown one
  assert.deepEqual(addressLines(delivery, 'ai'), ['Unit 4, Mill Lane', 'Manchester M4 5BA']);
  assert.deepEqual(addressLines(delivery, ''), ['Unit 4, Mill Lane', 'Manchester M4 5BA']);
});

test('addressLines and addressText: an address a teammate typed in is shown as the fields they filled in', () => {
  const typed = toDelivery({
    name: 'Marta Schneider',
    line1: 'Bahnhofstrasse 12',
    line2: '',
    city: 'Zürich',
    region: '',
    postal_code: '8001',
    country: 'Switzerland',
    phone: '+41 44 555 01 23',
  });
  assert.deepEqual(addressLines(typed, 'team'), ['Marta Schneider', 'Bahnhofstrasse 12', 'Zürich', '8001', 'Switzerland']);
  assert.equal(addressText(typed, 'team'), 'Marta Schneider\nBahnhofstrasse 12\nZürich\n8001\nSwitzerland\nPhone: +41 44 555 01 23');
  // no raw to prefer: the fields, whoever wrote them
  assert.deepEqual(addressLines(typed, 'rules'), addressLines(typed, 'team'));
  assert.deepEqual(addressLines(typed), addressLines(typed, 'team'));
  // a typed address that still carries the reply's raw text beside it shows the typed fields: the correction wins over the reply
  const corrected = toDelivery({ name: 'Marta Schneider', line1: 'Bahnhofstrasse 14', city: 'Zürich', country: 'Switzerland', raw: WRITTEN });
  assert.deepEqual(addressLines(corrected, 'team'), ['Marta Schneider', 'Bahnhofstrasse 14', 'Zürich', 'Switzerland']);
  // while the same fields from a reply show the reply
  assert.deepEqual(addressLines(corrected, 'rules'), ['Marta Schneider', 'Bahnhofstrasse 12', '8001 Zürich', 'Switzerland']);
  // a typed address with no street (it cannot be saved from the phone, but it can arrive) falls back to its raw text
  assert.deepEqual(addressLines(toDelivery({ name: 'M', raw: 'Somewhere in Zürich' }), 'team'), ['Somewhere in Zürich']);
});

test('addressText: the phone is added once, and not again when what they wrote already has it', () => {
  const phone = '+41 44 555 01 23';
  assert.equal(addressText(toDelivery({ raw: `Marta\nBahnhofstrasse 12\nTel ${phone}`, phone }), 'rules'), `Marta\nBahnhofstrasse 12\nTel ${phone}`);
  assert.equal(addressText(toDelivery({ raw: 'Marta\nBahnhofstrasse 12', phone }), 'rules'), `Marta\nBahnhofstrasse 12\nPhone: ${phone}`);
  assert.equal(addressText(toDelivery({ raw: 'A\r\n\r\n  B   C \n', }), 'rules'), 'A\nB C');
});

test('initialAddress: the form starts from the fields only (raw stays out), borrowing their name and phone where the address has none', () => {
  const delivery = toDelivery({ name: 'X', line1: 'Y', city: 'Z', country: 'W', postal_code: 'P', raw: 'X, Y, Z, W P' });
  assert.deepEqual(initialAddress(delivery), { ...EMPTY_ADDRESS, name: 'X', line1: 'Y', city: 'Z', country: 'W', postalCode: 'P' });
  assert.equal('raw' in initialAddress(delivery), false);
  // an address that is only what they wrote: nothing typed yet, so the form borrows the contact as for a new one
  const rawOnly = toDelivery({ raw: WRITTEN });
  assert.deepEqual(initialAddress(rawOnly, { name: 'Marta S', phone: '+41 44 555 01 23' }), { ...EMPTY_ADDRESS, name: 'Marta S', phone: '+41 44 555 01 23' });
  // what the address does have is not replaced
  assert.deepEqual(initialAddress(delivery, { name: 'Someone else', phone: '12345' }), { ...EMPTY_ADDRESS, name: 'X', line1: 'Y', city: 'Z', country: 'W', postalCode: 'P', phone: '12345' });
});
