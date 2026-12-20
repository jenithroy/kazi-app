// Shared by the request tests: a row exactly as the contract describes it, and helpers to make odd ones.

export const ID = '3f2a9c1e-7b44-4d0a-9c55-0e1d2f3a4b5c';
export const PERSON_A = '11111111-2222-4333-8444-555555555555';
export const PERSON_B = '66666666-7777-4888-8999-aaaaaaaaaaaa';

/** A complete sample request row, snake_case, as `select * from outreach_requests` returns it. */
export function contractRow(over = {}) {
  return {
    id: ID,
    kind: 'sample',
    status: 'address_received',
    company: 'Northbound Apparel',
    contact_name: 'Maya Lindqvist',
    contact_email: 'maya@northbound.example',
    contact_phone: '+44 20 7946 0958',
    website: 'northbound.example',
    summary: 'Wants a sample hoodie before ordering 200.',
    specs: {
      items: [
        { name: 'Hoodie', quantity: 200, colour: 'black', size: 'S-XL', notes: 'heavyweight, 400gsm' },
        { name: 'Cap', quantity: '50', colour: '', size: '', notes: '' },
      ],
      logo_or_embroidery: 'Chest logo, embroidered',
      deadline: 'End of March',
      budget: '£3,000',
      destination_country: 'United Kingdom',
      other: 'Needs labels sewn in',
    },
    reply_excerpt: 'Yes please, send a sample. 200 black hoodies, sizes S-XL.',
    reason: 'Replied: "yes please send a sample" (detected: asked for samples)',
    delivery: {
      name: 'Maya Lindqvist',
      line1: '12 Quay Street',
      line2: 'Unit 4',
      city: 'Manchester',
      region: 'Greater Manchester',
      postal_code: 'M3 4LZ',
      country: 'United Kingdom',
      phone: '+44 161 496 0000',
    },
    delivery_source: 'team',
    delivery_received_at: '2026-03-04T09:30:00.000Z',
    tracking_note: null,
    posted_at: null,
    assigned_to: null,
    decided_by: PERSON_A,
    decided_at: '2026-03-03T10:00:00.000Z',
    decision_note: null,
    // The database keeps the doer's name beside the id, and its own columns for sending and dismissing.
    assigned_name: null,
    decided_by_name: null,
    sent_by_name: null,
    posted_by_name: null,
    dismissed_by_name: null,
    sent_at: null,
    dismissed_at: null,
    dismiss_reason: null,
    address_requests_sent: 1,
    quotation_number: null,
    created_at: '2026-03-03T08:00:00.000Z',
    updated_at: '2026-03-04T09:30:00.000Z',
    ...over,
  };
}

export const QUOTE_STATUSES = ['new', 'preparing', 'sent', 'dismissed'];
export const SAMPLE_STATUSES = ['new', 'accepted', 'awaiting_address', 'address_received', 'posted', 'declined', 'dismissed', 'needs_attention'];
