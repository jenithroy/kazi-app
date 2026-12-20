// node --test scripts/requests/*.test.mjs        (Node 23.6 or newer, which reads TypeScript directly)
import test from 'node:test';
import assert from 'node:assert/strict';

import { toSpecs } from '../../src/data/requests/normalise.ts';
import { MAX_ITEMS_SHOWN, describeSpecs, hasDetails, itemTitle } from '../../src/data/requests/specs.ts';
import { contractRow } from './fixtures.mjs';

test('itemTitle: "200 x Hoodie, black, sizes S-XL"', () => {
  assert.equal(itemTitle({ name: 'Hoodie', quantity: '200', colour: 'black', size: 'S-XL', notes: '' }), '200 x Hoodie, black, sizes S-XL');
  assert.equal(itemTitle({ name: 'Hoodie', quantity: '200', colour: '', size: '', notes: '' }), '200 x Hoodie');
  assert.equal(itemTitle({ name: 'Hoodie', quantity: '', colour: 'black', size: '', notes: '' }), 'Hoodie, black');
  assert.equal(itemTitle({ name: 'Hoodie', quantity: '', colour: '', size: '', notes: '' }), 'Hoodie');
});

test('itemTitle: one size is "size M", a list is "sizes S, M, L"', () => {
  assert.equal(itemTitle({ name: 'Tee', quantity: '10', size: 'M' }), '10 x Tee, size M');
  assert.equal(itemTitle({ name: 'Tee', quantity: '10', size: '42' }), '10 x Tee, size 42');
  assert.equal(itemTitle({ name: 'Tee', quantity: '10', size: 'S, M, L' }), '10 x Tee, sizes S, M, L');
  assert.equal(itemTitle({ name: 'Tee', quantity: '10', size: 'XXL' }), '10 x Tee, size XXL');
  assert.equal(itemTitle({ name: 'Tee', quantity: '10', size: 'kids 2-6' }), '10 x Tee, sizes kids 2-6');
});

test('itemTitle: a quantity with no name, and nothing at all', () => {
  assert.equal(itemTitle({ quantity: '200' }), '200 x item');
  assert.equal(itemTitle({ colour: 'red' }), 'red');
  assert.equal(itemTitle({}), '');
  assert.equal(itemTitle(null), '');
  assert.equal(itemTitle(undefined), '');
  assert.equal(itemTitle({ name: '   ', quantity: ' ' }), '');
});

test('itemTitle: numbers read as text, other values read as empty', () => {
  assert.equal(itemTitle({ name: 'Cap', quantity: 50 }), '50 x Cap');
  assert.equal(itemTitle({ name: 'Cap', quantity: Number.NaN }), 'Cap');
  assert.equal(itemTitle({ name: {}, quantity: [1], colour: true, size: null }), '');
});

test('describeSpecs: the contract example, items then facts in order', () => {
  const view = describeSpecs(toSpecs(contractRow().specs));
  assert.deepEqual(view.items, [
    { title: '200 x Hoodie, black, sizes S-XL', note: 'heavyweight, 400gsm' },
    { title: '50 x Cap', note: '' },
  ]);
  assert.deepEqual(view.facts, [
    { label: 'Logo / embroidery', value: 'Chest logo, embroidered' },
    { label: 'Deadline', value: 'End of March' },
    { label: 'Budget', value: '£3,000' },
    { label: 'Destination', value: 'United Kingdom' },
    { label: 'Other', value: 'Needs labels sewn in' },
  ]);
  assert.equal(view.hiddenItems, 0);
});

test('describeSpecs: nothing is shown for keys they did not fill in', () => {
  const view = describeSpecs(toSpecs({ deadline: 'ASAP', budget: '   ', other: '' }));
  assert.deepEqual(view.items, []);
  assert.deepEqual(view.facts, [{ label: 'Deadline', value: 'ASAP' }]);
});

test('describeSpecs: empty, missing and strange specs never throw and give nothing', () => {
  for (const v of [null, undefined, {}, { items: null }, { items: 'hoodies' }, { items: {} }, { items: [null, 5, true, [], {}] }, toSpecs(null), toSpecs('not json'), toSpecs([])]) {
    const view = describeSpecs(v);
    assert.deepEqual(view.items, []);
    assert.deepEqual(view.facts, []);
    assert.equal(view.hiddenItems, 0);
  }
});

test('describeSpecs: an item with only notes still shows', () => {
  const view = describeSpecs({ items: [{ name: '', quantity: '', colour: '', size: '', notes: 'something soft' }] });
  assert.deepEqual(view.items, [{ title: 'something soft', note: '' }]);
});

test('describeSpecs: a long list is cut and says how many were left out', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ name: `Item ${i + 1}`, quantity: String(i + 1) }));
  const view = describeSpecs({ items });
  assert.equal(view.items.length, MAX_ITEMS_SHOWN);
  assert.equal(view.hiddenItems, 40 - MAX_ITEMS_SHOWN);
  assert.equal(view.items[0].title, '1 x Item 1');
});

test('describeSpecs: very long text, emoji and odd values survive the whole trip from the row', () => {
  const row = contractRow({
    specs: {
      items: [
        { name: 'H'.repeat(100_000), quantity: 'Q'.repeat(5000), colour: '🖤'.repeat(500), size: '👕'.repeat(500), notes: 'n'.repeat(50_000) },
        { name: '🧥 Puffer jacket', quantity: 12, colour: 'navy 💙', size: 'M-XL', notes: 'family emoji 👨‍👩‍👧 stays whole' },
        { name: { nested: 'object' }, quantity: [1, 2], colour: true, size: null, notes: false },
        'a bare string item',
        null,
        7,
      ],
      logo_or_embroidery: 'L'.repeat(100_000),
      deadline: 12345,
      budget: { amount: 1 },
      destination_country: ['UK'],
      other: 'line one\n\n\n\n\nline two',
    },
  });
  const view = describeSpecs(toSpecs(row.specs));
  for (const line of view.items) {
    assert.ok(line.title.length <= 120 + 40 + 60 + 80 + 20, `title length ${line.title.length}`);
    assert.ok(line.note.length <= 300);
  }
  assert.ok(view.items.some((l) => l.title.startsWith('12 x 🧥 Puffer jacket, navy 💙, sizes M-XL')));
  assert.ok(view.items.some((l) => l.note.includes('👨‍👩‍👧 stays whole')));
  assert.ok(view.items.some((l) => l.title === 'a bare string item'));
  const facts = Object.fromEntries(view.facts.map((f) => [f.label, f.value]));
  assert.ok(facts['Logo / embroidery'].length <= 300);
  assert.equal(facts.Deadline, '12345');
  assert.equal(facts.Budget, undefined);
  assert.equal(facts.Destination, undefined);
  assert.equal(facts.Other, 'line one\n\nline two');
  // no half emoji anywhere: a lone surrogate would print as a broken character
  const all = JSON.stringify(view);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(all), 'a half emoji got through');
});

test('hasDetails: a summary or any spec counts; nothing does not', () => {
  assert.equal(hasDetails('Wants 200 hoodies', toSpecs(null)), true);
  assert.equal(hasDetails('', toSpecs({ items: [{ name: 'Hoodie' }] })), true);
  assert.equal(hasDetails('', toSpecs({ deadline: 'Friday' })), true);
  assert.equal(hasDetails('', toSpecs(null)), false);
  assert.equal(hasDetails('   ', toSpecs({ items: [], deadline: '  ' })), false);
  assert.equal(hasDetails(null, null), false);
  assert.equal(hasDetails(undefined, undefined), false);
  assert.equal(hasDetails(5, undefined), true);
});
