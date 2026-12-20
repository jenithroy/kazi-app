// node --test scripts/requests/*.test.mjs        (Node 23.6 or newer, which reads TypeScript directly)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  acceptConfirmBody,
  companyFromTitle,
  firstNameOf,
  isRequestEvent,
  kindBadge,
  requestBadge,
  sampleAskMessage,
  stateNote,
  statusLabel,
  statusTone,
  timesAsked,
  whoWeEmail,
} from '../../src/data/requests/labels.ts';
import { QUOTE_STATUSES, SAMPLE_STATUSES } from './fixtures.mjs';

test('isRequestEvent: only request.* events', () => {
  for (const e of ['request.quote.new', 'request.sample.new', 'request.sample.address', 'request.sample.attention', 'request.quote.sent', 'request.sample.posted', 'request.something.new', 'request.']) {
    assert.equal(isRequestEvent(e), true, e);
  }
  for (const e of ['bank.transaction', 'task.assigned', 'requests.x', 'Request.quote.new', ' request.quote.new', 'quote.requested', '', null, undefined, 5]) {
    assert.equal(isRequestEvent(e), false, String(e));
  }
});

test('requestBadge: the four action notifications each say what they are', () => {
  assert.deepEqual(requestBadge('request.quote.new'), { label: 'Quote request', tone: 'info', icon: 'file-text' });
  assert.deepEqual(requestBadge('request.sample.new'), { label: 'Sample request', tone: 'ok', icon: 'package' });
  assert.deepEqual(requestBadge('request.sample.address'), { label: 'Address received', tone: 'warn', icon: 'map-pin' });
  assert.deepEqual(requestBadge('request.sample.attention'), { label: 'Needs a look', tone: 'bad', icon: 'alert-circle' });
});

test('requestBadge: the follow-up notifications and unknown request events', () => {
  assert.equal(requestBadge('request.quote.sent').label, 'Quote sent');
  assert.equal(requestBadge('request.sample.posted').label, 'Sample posted');
  for (const e of ['request.meeting.new', 'request.', '', null, undefined, 3, '__proto__', 'constructor', 'toString']) {
    assert.deepEqual(requestBadge(e), { label: 'Request', tone: 'neutral', icon: 'file-text' }, String(e));
  }
});

test('kindBadge: quote and sample', () => {
  assert.equal(kindBadge('quote').label, 'Quote request');
  assert.equal(kindBadge('sample').label, 'Sample request');
  assert.equal(kindBadge('other').label, 'Request');
  assert.equal(kindBadge(undefined).label, 'Request');
});

test('companyFromTitle: the company in bold, whatever the title wraps around it', () => {
  assert.equal(companyFromTitle('Quote request: Northbound Apparel'), 'Northbound Apparel');
  assert.equal(companyFromTitle('Sample request: Studio Verde'), 'Studio Verde');
  assert.equal(companyFromTitle('Sample address received: Harbour & Pine'), 'Harbour & Pine');
  assert.equal(companyFromTitle('Needs a look: Northbound Apparel (sample)'), 'Northbound Apparel');
  assert.equal(companyFromTitle('Needs a look: Northbound Apparel (Quote)'), 'Northbound Apparel');
  assert.equal(companyFromTitle('Quote request: Acme: Textiles'), 'Acme: Textiles');
  assert.equal(companyFromTitle('  Quote request:   Spaced Out  '), 'Spaced Out');
});

test('companyFromTitle: titles without the pattern are kept whole, and nothing throws', () => {
  assert.equal(companyFromTitle('Northbound Apparel'), 'Northbound Apparel');
  assert.equal(companyFromTitle('Quote request:'), 'Quote request:');
  assert.equal(companyFromTitle('Quote request: '), 'Quote request:');
  assert.equal(companyFromTitle('Needs a look: (sample)'), 'Needs a look: (sample)');
  assert.equal(companyFromTitle(''), '');
  for (const v of [null, undefined, 5, {}]) assert.equal(companyFromTitle(v), '');
});

test('statusLabel and statusTone: every kind and status the contract names', () => {
  const quote = { new: ['New', 'info'], preparing: ['Preparing', 'warn'], sent: ['Sent', 'ok'], dismissed: ['Dismissed', 'neutral'] };
  const sample = {
    new: ['New', 'info'],
    accepted: ['Accepted', 'warn'],
    awaiting_address: ['Awaiting address', 'warn'],
    address_received: ['Address received', 'ok'],
    posted: ['Posted', 'ok'],
    declined: ['Declined', 'neutral'],
    dismissed: ['Dismissed', 'neutral'],
    needs_attention: ['Needs a look', 'bad'],
  };
  assert.deepEqual(Object.keys(quote).sort(), [...QUOTE_STATUSES].sort());
  assert.deepEqual(Object.keys(sample).sort(), [...SAMPLE_STATUSES].sort());
  for (const [status, [label, tone]] of Object.entries(quote)) {
    assert.equal(statusLabel('quote', status), label, `quote/${status}`);
    assert.equal(statusTone('quote', status), tone, `quote/${status}`);
  }
  for (const [status, [label, tone]] of Object.entries(sample)) {
    assert.equal(statusLabel('sample', status), label, `sample/${status}`);
    assert.equal(statusTone('sample', status), tone, `sample/${status}`);
  }
});

test('statusLabel: a status this build does not know reads as plain words, neutral', () => {
  assert.equal(statusLabel('sample', 'awaiting_review'), 'Awaiting review');
  assert.equal(statusLabel('quote', 'sending'), 'Sending');
  assert.equal(statusLabel('quote', 'accepted'), 'Accepted'); // a sample status on a quote: shown, not coloured
  assert.equal(statusTone('quote', 'accepted'), 'neutral');
  assert.equal(statusLabel('meeting', 'new'), 'New');
  assert.equal(statusTone('meeting', 'new'), 'neutral');
  for (const v of ['', null, undefined, 5, '__proto__', 'constructor']) {
    assert.equal(typeof statusLabel('sample', v), 'string');
    assert.equal(statusTone('sample', v), 'neutral');
  }
  assert.equal(statusLabel('sample', ''), 'Unknown');
});

test('timesAsked: in words', () => {
  assert.equal(timesAsked(0), 'not yet');
  assert.equal(timesAsked(-1), 'not yet');
  assert.equal(timesAsked(Number.NaN), 'not yet');
  assert.equal(timesAsked(1), 'once');
  assert.equal(timesAsked(2), 'twice');
  assert.equal(timesAsked(3), '3 times');
  assert.equal(timesAsked(12), '12 times');
});

test('stateNote: a sentence for every kind and status, and the waiting note counts the asks', () => {
  const base = { addressRequestsSent: 0, quotationNumber: '', trackingNote: '' };
  for (const status of QUOTE_STATUSES) assert.ok(stateNote({ ...base, kind: 'quote', status }, null), `quote/${status}`);
  for (const status of SAMPLE_STATUSES) assert.ok(stateNote({ ...base, kind: 'sample', status }, null), `sample/${status}`);
  assert.equal(stateNote({ ...base, kind: 'quote', status: 'preparing' }, 'Sita Rai'), 'Sita Rai is preparing this quote.');
  assert.equal(stateNote({ ...base, kind: 'quote', status: 'preparing' }, null), 'Someone is preparing this quote.');
  assert.equal(stateNote({ ...base, kind: 'quote', status: 'sent', quotationNumber: 'QT-0042' }, null), 'Quotation QT-0042 was emailed to them.');
  assert.equal(stateNote({ ...base, kind: 'quote', status: 'sent' }, null), 'The quotation was emailed to them.');
  assert.equal(
    stateNote({ ...base, kind: 'sample', status: 'awaiting_address', addressRequestsSent: 2 }, null),
    'Waiting for their address. We have asked twice.',
  );
  assert.equal(stateNote({ ...base, kind: 'sample', status: 'awaiting_address', addressRequestsSent: 0 }, null), 'Waiting for their address.');
  assert.equal(stateNote({ ...base, kind: 'sample', status: 'awaiting_address', addressRequestsSent: 1 }, null), 'Waiting for their address. We have asked once.');
});

test('stateNote: an unknown kind or status has nothing to say', () => {
  const base = { addressRequestsSent: 0, quotationNumber: '', trackingNote: '' };
  assert.equal(stateNote({ ...base, kind: 'sample', status: 'something_new' }, null), null);
  assert.equal(stateNote({ ...base, kind: 'quote', status: 'accepted' }, null), null);
  assert.equal(stateNote({ ...base, kind: 'meeting', status: 'new' }, null), null);
});

test('firstNameOf: the first word, without the marks round it, and never an email address', () => {
  assert.equal(firstNameOf('Maya Lindqvist'), 'Maya');
  assert.equal(firstNameOf('  Maya  '), 'Maya');
  assert.equal(firstNameOf('Maya, Northbound'), 'Maya');
  assert.equal(firstNameOf('(Maya) L.'), 'Maya');
  assert.equal(firstNameOf('Dr. Okafor'), 'Dr');
  assert.equal(firstNameOf('Zoë Ångström'), 'Zoë');
  assert.equal(firstNameOf('Søren'), 'Søren');
  assert.equal(firstNameOf('maya@northbound.example'), '');
  assert.equal(firstNameOf('Maya@x Lindqvist'), '');
  assert.equal(firstNameOf(''), '');
  assert.equal(firstNameOf('   '), '');
  assert.equal(firstNameOf('---'), '');
  for (const v of [null, undefined, 5, {}]) assert.equal(firstNameOf(v), '');
});

test('sampleAskMessage: the example text the person is shown before they confirm', () => {
  const tail =
    ' happy to send you a sample. Where should we post it? Please reply with the delivery address (name, street, town, postcode, country) and a phone number for the courier if you have one.';
  assert.equal(sampleAskMessage('Maya Lindqvist'), `Hello Maya,${tail}`);
  assert.equal(sampleAskMessage(''), `Hello,${tail}`);
  assert.equal(sampleAskMessage(null), `Hello,${tail}`);
  assert.equal(sampleAskMessage('info@northbound.example'), `Hello,${tail}`);
});

test('whoWeEmail: their name, else their company, else them', () => {
  assert.equal(whoWeEmail({ contactName: 'Maya Lindqvist', company: 'Northbound Apparel' }), 'Maya Lindqvist');
  assert.equal(whoWeEmail({ contactName: '  ', company: 'Northbound Apparel' }), 'Northbound Apparel');
  assert.equal(whoWeEmail({ contactName: '', company: '' }), 'them');
});

test('acceptConfirmBody: no address yet means an email asks for it, in a message like the real one (never promised word for word)', () => {
  const body = acceptConfirmBody({ contactName: 'Maya Lindqvist', company: 'Northbound Apparel', delivery: null });
  assert.match(body, /^We'll email Maya Lindqvist to ask where to post it\. A message like this:\n\n\u201CHello Maya, happy to send you a sample\./);
  assert.equal(body, `We'll email Maya Lindqvist to ask where to post it. A message like this:\n\n\u201C${sampleAskMessage('Maya Lindqvist')}\u201D`);
  assert.doesNotMatch(body, /They'll get this message|They will get this message/);
  assert.match(acceptConfirmBody({ contactName: '', company: '', delivery: null }), /^We'll email them to ask where to post it\./);
});

test('acceptConfirmBody: an address already in the reply, even one that is only what they wrote, means nobody is emailed', () => {
  const written = { name: '', line1: '', line2: '', city: '', region: '', postalCode: '', country: '', phone: '', raw: 'Marta Schneider\nBahnhofstrasse 12\n8001 Zürich\nSwitzerland' };
  const typed = { name: 'M', line1: 'L', line2: '', city: 'C', region: '', postalCode: '', country: 'K', phone: '', raw: '' };
  for (const delivery of [written, typed]) {
    const body = acceptConfirmBody({ contactName: 'Marta Schneider', company: 'Ivy Lane', delivery });
    assert.equal(body, 'Marta Schneider already gave an address in their reply, so no email is sent. The request goes straight to \u201CAddress received\u201D.');
    assert.doesNotMatch(body, /email .* to ask/);
  }
  assert.match(acceptConfirmBody({ contactName: '', company: 'Ivy Lane', delivery: written }), /^Ivy Lane already gave an address/);
});
