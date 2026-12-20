/**
 * Requests for a phone with no backend (no `.env`): one of every kind and status, so a developer can open every state of the sheet,
 * and the notification for each, so they show in the Notifications list too.
 *
 * The first rows are the everyday cases; the last few are awkward on purpose (nothing to show, a name that does not fit, emoji,
 * values of the wrong type) so the layout is seen under strain. The people named are made up.
 */

import { getActor } from '@/data/notifications/actor';
import type { NotificationRecord } from '@/data/notifications/types';

import type { OutreachRequest } from './types';

/** Who "you" are in the mock: actions taken in the mock are attributed to this id. */
export const MOCK_ME_ID = '99999999-0000-4000-8000-000000000001';
const MOCK_TEAMMATE_ID = '99999999-0000-4000-8000-000000000002';

/** A name for a mock person id, or null. "You" are whoever is signed in to the mock. */
export function mockPersonName(id: string): string | null {
  if (id === MOCK_ME_ID) return getActor()?.name ?? 'You';
  if (id === MOCK_TEAMMATE_ID) return 'Bikash Thapa';
  return null;
}

const idOf = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** A notification that points at a request that no longer exists: the sheet says it is not available. */
export const MOCK_MISSING_ID = idOf(90);
/** A request whose first two reads fail (the first try and the automatic retry), so the error state and its Retry button can be seen. */
export const MOCK_FLAKY_ID = idOf(91);

const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function row(over: Partial<OutreachRequest> & Pick<OutreachRequest, 'id' | 'kind' | 'status' | 'company'>): OutreachRequest {
  return {
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    website: '',
    summary: '',
    specs: { items: [], logoOrEmbroidery: '', deadline: '', budget: '', destinationCountry: '', other: '' },
    replyExcerpt: '',
    reason: '',
    delivery: null,
    deliverySource: '',
    deliveryReceivedAt: null,
    trackingNote: '',
    postedAt: null,
    assignedTo: null,
    decidedBy: null,
    decidedAt: null,
    decisionNote: '',
    assignedName: '',
    decidedByName: '',
    sentByName: '',
    postedByName: '',
    dismissedByName: '',
    sentAt: null,
    dismissedAt: null,
    dismissReason: '',
    addressRequestsSent: 0,
    quotationNumber: '',
    createdAt: ago(60),
    updatedAt: ago(60),
    ...over,
  };
}

/** The mock database's starting rows. Newest first. */
export function seedRequests(): OutreachRequest[] {
  return [
    // ---- quotes ----
    row({
      id: idOf(1),
      kind: 'quote',
      status: 'new',
      company: 'Northbound Apparel',
      contactName: 'Maya Lindqvist',
      contactEmail: 'maya@northbound.example',
      contactPhone: '+44 20 7946 0958',
      website: 'northbound.example',
      summary: 'Asking for prices on 200 black heavyweight hoodies with an embroidered chest logo.',
      specs: {
        items: [
          { name: 'Heavyweight hoodie', quantity: '200', colour: 'black', size: 'S-XL', notes: '400gsm, brushed back' },
          { name: 'Beanie', quantity: '200', colour: 'black', size: '', notes: 'Same logo, small' },
        ],
        logoOrEmbroidery: 'Chest logo, embroidered, about 8 cm wide',
        deadline: 'Needed by the end of April',
        budget: '£2,500 to £3,000',
        destinationCountry: 'United Kingdom',
        other: 'Please show the price per unit at 100, 200 and 500.',
      },
      replyExcerpt:
        "Hi, thanks for getting in touch. We're after prices for around 200 black hoodies with our logo embroidered on the chest, plus matching beanies if you do them. Could you send a quote? Ideally by the end of April.\n\nMaya",
      reason: 'Replied: "Could you send a quote?" (detected: asked for prices)',
      createdAt: ago(18),
      updatedAt: ago(18),
    }),
    row({
      id: idOf(2),
      kind: 'quote',
      status: 'preparing',
      company: 'Harbour & Pine',
      contactName: 'Tom Harker',
      contactEmail: 'tom@harbourandpine.example',
      contactPhone: '07700 900123',
      website: 'https://www.harbourandpine.example',
      summary: '500 organic cotton tees in two colours.',
      specs: {
        items: [{ name: 'Organic cotton tee', quantity: '500', colour: 'sand, navy', size: 'S-XXL', notes: '' }],
        logoOrEmbroidery: 'Small printed logo on the left chest',
        deadline: '',
        budget: '£6 a unit',
        destinationCountry: 'United Kingdom',
        other: '',
      },
      replyExcerpt: 'Yes please, send prices for 500 organic tees, sand and navy. Thanks, Tom',
      reason: 'Replied: "send prices for 500 organic tees" (detected: asked for prices)',
      assignedTo: MOCK_ME_ID,
      createdAt: ago(300),
      updatedAt: ago(120),
    }),
    row({
      id: idOf(3),
      kind: 'quote',
      status: 'sent',
      company: 'Alder & Finch',
      contactName: 'Priya Nair',
      contactEmail: 'priya@alderandfinch.example',
      summary: 'Wanted a quote for 120 fleece jackets.',
      specs: {
        items: [{ name: 'Fleece jacket', quantity: '120', colour: 'olive', size: 'M-XXL', notes: 'Zip pockets' }],
        logoOrEmbroidery: 'Back and sleeve embroidery',
        deadline: '',
        budget: '',
        destinationCountry: 'United Kingdom',
        other: '',
      },
      replyExcerpt: 'We need a quote for 120 olive fleece jackets with our logo on the back and the sleeve.',
      reason: 'Replied: "We need a quote for 120 olive fleece jackets" (detected: asked for a quote)',
      assignedTo: MOCK_TEAMMATE_ID,
      assignedName: 'Bikash Thapa',
      quotationNumber: 'QT-0042',
      sentAt: ago(60 * 20),
      sentByName: 'Bikash Thapa',
      createdAt: ago(60 * 26),
      updatedAt: ago(60 * 20),
    }),
    row({
      id: idOf(4),
      kind: 'quote',
      status: 'dismissed',
      company: 'Midtide Surf Co',
      contactName: 'Sam Rowe',
      contactEmail: 'sam@midtide.example',
      summary: 'Asked about prices, then said they had already found a supplier.',
      replyExcerpt: 'Thanks but we have just signed with someone else. Sorry!',
      reason: 'Replied: "price?" (detected: asked for prices)',
      dismissedAt: ago(60 * 48),
      dismissedByName: 'Bikash Thapa',
      dismissReason: 'They have already signed with another supplier',
      createdAt: ago(60 * 50),
      updatedAt: ago(60 * 48),
    }),
    // ---- awkward quotes ----
    row({
      id: idOf(5),
      kind: 'quote',
      status: 'new',
      company: 'Quiet Quarter',
      contactEmail: 'hello@quietquarter.example',
      replyExcerpt: 'Interested. Send prices.',
      reason: 'Replied: "Interested. Send prices." (detected: asked for prices)',
      createdAt: ago(7),
      updatedAt: ago(7),
    }),
    row({
      id: idOf(6),
      kind: 'quote',
      status: 'new',
      company: 'The Extraordinarily Long-Named Heritage Workwear & Outdoor Clothing Collective of North Yorkshire Ltd',
      contactName: 'Bartholomew Featherstonehaugh-Cholmondeley',
      contactEmail: 'bartholomew.featherstonehaugh-cholmondeley@heritage-workwear-collective.example',
      contactPhone: '+44 (0)1904 123456 ext. 7',
      website: 'https://www.heritage-workwear-collective.example/pages/wholesale-enquiries?utm_source=outreach',
      summary:
        'A long enquiry: waxed jackets, moleskin trousers, canvas aprons and enamel badges for a heritage workwear range, with a very detailed brief that goes on for quite a while so the layout is tried against a lot of text. 🧵🧥',
      specs: {
        items: [
          { name: 'Waxed cotton jacket 🧥', quantity: '60', colour: 'bark brown 🌰', size: 'S, M, L, XL, XXL', notes: 'Corduroy collar, two chest pockets, interior map pocket, storm flap' },
          { name: 'Moleskin trousers', quantity: 'about 120', colour: 'stone', size: '28-40 waist', notes: '' },
          { name: 'Canvas apron', quantity: '300', colour: 'natural', size: 'M', notes: 'Leather neck strap' },
          { name: 'Enamel badge', quantity: '1000', colour: '', size: '', notes: 'Not clothing, but do you know anyone?' },
          { name: 'Tote bag', quantity: '250', colour: 'navy', size: '', notes: '' },
          { name: 'Wool scarf', quantity: '80', colour: 'heather grey', size: '', notes: '' },
          { name: 'Fleece gilet', quantity: '40', colour: 'forest', size: 'M-XL', notes: '' },
          { name: 'Beanie', quantity: '200', colour: 'charcoal', size: '', notes: 'Folded cuff' },
        ],
        logoOrEmbroidery: 'Woven labels sewn into every piece, plus a hand-drawn crest embroidered on the jackets, the apron and the beanies.',
        deadline: 'Before the autumn trade fair in September, with samples a month earlier',
        budget: 'Open to suggestions, but we cannot go above £25,000 in total',
        destinationCountry: 'United Kingdom (Yorkshire), with a smaller shipment to Ireland',
        other: 'We would like to visit the workshop if that is possible.\n\nPlease also tell us your minimum order for each item.',
      },
      replyExcerpt:
        'Dear team,\n\nThank you for your note. We are a long-established workwear business 🧵 and are looking for a new maker for our autumn range. Please could you send prices for the list below, and tell us what you would need from us to begin.\n\n' +
        'We have attached nothing yet, as we wanted to hear from you first. Our budget is generous but not endless, and our deadline is fixed by the trade fair.\n\nWith best wishes,\nBartholomew',
      reason: 'Replied: "Please could you send prices for the list below" (detected: asked for prices)',
      createdAt: ago(3),
      updatedAt: ago(3),
    }),
    // ---- samples ----
    row({
      id: idOf(7),
      kind: 'sample',
      status: 'new',
      company: 'Studio Verde',
      contactName: 'Lucía Ortega',
      contactEmail: 'lucia@studioverde.example',
      contactPhone: '+34 612 345 678',
      website: 'studioverde.example',
      summary: 'Would like to see a sample of the zip hoodie before ordering 80.',
      specs: {
        items: [{ name: 'Zip hoodie', quantity: '1', colour: 'forest green', size: 'M', notes: 'To check the fabric weight and the zip' }],
        logoOrEmbroidery: '',
        deadline: '',
        budget: '',
        destinationCountry: 'Spain',
        other: 'If it is good we would order 80.',
      },
      replyExcerpt: 'Could you send me a sample of the zip hoodie, in green, size M? If it is good we would order about 80. Lucía',
      reason: 'Replied: "Could you send me a sample" (detected: asked for samples)',
      createdAt: ago(25),
      updatedAt: ago(25),
    }),
    row({
      id: idOf(8),
      kind: 'sample',
      status: 'accepted',
      company: 'Fernhill Outfitters',
      contactName: 'Jonas Becker',
      contactEmail: 'jonas@fernhill.example',
      summary: 'Wants a sample polo shirt.',
      specs: {
        items: [{ name: 'Polo shirt', quantity: '1', colour: 'white', size: 'L', notes: '' }],
        logoOrEmbroidery: 'Left chest embroidery',
        deadline: '',
        budget: '',
        destinationCountry: 'Germany',
        other: '',
      },
      replyExcerpt: 'Can we see a sample polo, white, size L?',
      reason: 'Replied: "Can we see a sample polo" (detected: asked for samples)',
      decidedBy: MOCK_ME_ID,
      decidedAt: ago(35),
      createdAt: ago(90),
      updatedAt: ago(35),
    }),
    row({
      id: idOf(9),
      kind: 'sample',
      status: 'awaiting_address',
      company: 'Copperfield Cycling Club',
      contactName: 'Elsa Brandt',
      contactEmail: 'secretary@copperfieldcc.example',
      contactPhone: '+44 7700 900456',
      summary: 'Wants a sample cycling jersey for the club kit.',
      specs: {
        items: [{ name: 'Cycling jersey', quantity: '1', colour: 'copper and black', size: 'M', notes: 'Full zip, three rear pockets' }],
        logoOrEmbroidery: 'Club crest, printed',
        deadline: '',
        budget: '',
        destinationCountry: 'United Kingdom',
        other: '',
      },
      replyExcerpt: 'We would love to see a sample jersey before the committee decides on the club kit.',
      reason: 'Replied: "We would love to see a sample jersey" (detected: asked for samples)',
      decidedBy: MOCK_TEAMMATE_ID,
      decidedAt: ago(60 * 30),
      addressRequestsSent: 2,
      createdAt: ago(60 * 31),
      updatedAt: ago(60 * 6),
    }),
    row({
      id: idOf(10),
      kind: 'sample',
      status: 'needs_attention',
      company: 'Tidewater Surf School',
      contactName: 'Kai Mercer',
      contactEmail: 'kai@tidewater.example',
      contactPhone: '01326 555 019',
      summary: 'Sample rash vest for the school.',
      specs: {
        items: [{ name: 'Rash vest', quantity: '1', colour: 'navy', size: 'M', notes: '' }],
        logoOrEmbroidery: '',
        deadline: '',
        budget: '',
        destinationCountry: 'United Kingdom',
        other: '',
      },
      replyExcerpt:
        "We've moved! Please send it to the new place: Unit 9, Dock Road, then the usual town, near the harbour. Postcode is on the tip of my tongue. Thanks! Kai",
      reason: 'Replied with something that looks like an address, but town and postcode could not be read.',
      decidedBy: MOCK_ME_ID,
      decidedAt: ago(60 * 5),
      addressRequestsSent: 1,
      createdAt: ago(60 * 6),
      updatedAt: ago(40),
    }),
    row({
      id: idOf(11),
      kind: 'sample',
      status: 'address_received',
      company: 'Northfold Streetwear',
      contactName: 'Ines Okafor',
      contactEmail: 'ines@northfold.example',
      contactPhone: '+44 161 496 0000',
      website: 'northfold.example',
      summary: 'Sample oversized tee in washed black.',
      specs: {
        items: [{ name: 'Oversized tee', quantity: '1', colour: 'washed black', size: 'L', notes: 'Boxy fit' }],
        logoOrEmbroidery: 'Back print',
        deadline: '',
        budget: '',
        destinationCountry: 'United Kingdom',
        other: '',
      },
      replyExcerpt: "Sure, it's Ines Okafor, 12 Quay Street, Unit 4, Manchester M3 4LZ. My number is 0161 496 0000.",
      reason: 'Replied with an address.',
      delivery: {
        name: 'Ines Okafor',
        line1: '12 Quay Street',
        line2: 'Unit 4',
        city: 'Manchester',
        region: 'Greater Manchester',
        postalCode: 'M3 4LZ',
        country: 'United Kingdom',
        phone: '+44 161 496 0000',
        // As she wrote it in her reply; the fields above are the reader's guess at where each part goes, so this is what is shown and copied.
        raw: 'Ines Okafor\n12 Quay Street, Unit 4\nManchester M3 4LZ\nUnited Kingdom',
      },
      deliverySource: 'rules',
      deliveryReceivedAt: ago(15),
      decidedBy: MOCK_ME_ID,
      decidedAt: ago(60 * 22),
      addressRequestsSent: 1,
      createdAt: ago(60 * 23),
      updatedAt: ago(15),
    }),
    row({
      id: idOf(12),
      kind: 'sample',
      status: 'posted',
      company: 'Lantern Row Studio',
      contactName: 'Hannah Whitlock',
      contactEmail: 'hannah@lanternrow.example',
      summary: 'Sample linen shirt.',
      specs: {
        items: [{ name: 'Linen shirt', quantity: '1', colour: 'ecru', size: 'S', notes: '' }],
        logoOrEmbroidery: '',
        deadline: '',
        budget: '',
        destinationCountry: 'United Kingdom',
        other: '',
      },
      replyExcerpt: 'A sample linen shirt in ecru would be great.',
      reason: 'Replied: "A sample linen shirt in ecru would be great" (detected: asked for samples)',
      delivery: {
        name: 'Hannah Whitlock',
        line1: '3 Lantern Row',
        line2: '',
        city: 'Bristol',
        region: '',
        postalCode: 'BS1 5QT',
        country: 'United Kingdom',
        phone: '',
        raw: '',
      },
      deliverySource: 'team',
      deliveryReceivedAt: ago(60 * 70),
      postedAt: ago(60 * 48),
      trackingNote: 'Royal Mail Tracked 24, AB123456789GB, posted Tuesday',
      postedByName: 'Bikash Thapa',
      decidedBy: MOCK_TEAMMATE_ID,
      decidedAt: ago(60 * 90),
      addressRequestsSent: 1,
      createdAt: ago(60 * 92),
      updatedAt: ago(60 * 48),
    }),
    row({
      id: idOf(13),
      kind: 'sample',
      status: 'declined',
      company: 'Grayling & Co',
      contactName: 'Oscar Grayling',
      contactEmail: 'oscar@grayling.example',
      summary: 'Asked for a free sample of a single sock.',
      replyExcerpt: 'Can we have a free sample of one sock to test?',
      reason: 'Replied: "Can we have a free sample" (detected: asked for samples)',
      decidedBy: MOCK_ME_ID,
      decidedAt: ago(60 * 100),
      decisionNote: 'Too small to be worth posting',
      createdAt: ago(60 * 101),
      updatedAt: ago(60 * 100),
    }),
    row({
      id: MOCK_FLAKY_ID,
      kind: 'quote',
      status: 'new',
      company: 'Flaky Connection Ltd',
      contactName: 'Rae Patel',
      contactEmail: 'rae@flaky.example',
      summary: 'Opens only after the first two tries fail: this is the sheet when the server cannot be reached.',
      replyExcerpt: 'Please send a quote.',
      createdAt: ago(2),
      updatedAt: ago(2),
    }),
    row({
      id: idOf(14),
      kind: 'sample',
      status: 'dismissed',
      company: 'Pip & Poppy',
      contactEmail: 'info@pipandpoppy.example',
      replyExcerpt: 'Do you do samples? (this was an out-of-office from the previous email)',
      reason: 'Replied: "Do you do samples?" (detected: asked for samples)',
      dismissedAt: ago(60 * 130),
      dismissedByName: 'Bikash Thapa',
      dismissReason: 'An out-of-office reply, not a request',
      createdAt: ago(60 * 131),
      updatedAt: ago(60 * 130),
    }),
  ];
}

// ------------------------------------------------------------- notifications

/** The notification the backend would have written for a request that is in this state. */
function eventFor(request: OutreachRequest): string {
  if (request.kind === 'quote') return request.status === 'sent' ? 'request.quote.sent' : 'request.quote.new';
  if (request.status === 'needs_attention') return 'request.sample.attention';
  if (request.status === 'address_received') return 'request.sample.address';
  if (request.status === 'posted') return 'request.sample.posted';
  return 'request.sample.new';
}

function titleFor(request: OutreachRequest, eventType: string): string {
  switch (eventType) {
    case 'request.quote.sent':
      return `Quote sent: ${request.company}`;
    case 'request.sample.address':
      return `Sample address received: ${request.company}`;
    case 'request.sample.attention':
      return `Needs a look: ${request.company} (sample)`;
    case 'request.sample.posted':
      return `Sample posted: ${request.company}`;
    case 'request.sample.new':
      return `Sample request: ${request.company}`;
    default:
      return `Quote request: ${request.company}`;
  }
}

/** Mock notifications that have been opened (the mock has no database to remember it). */
const readIds = new Set<string>(['mock-notification-' + idOf(2), 'mock-notification-' + idOf(3), 'mock-notification-' + idOf(4)]);

export function markMockRead(ids: string[]): void {
  for (const id of ids) readIds.add(id);
}

/** One notification per mock request, newest first, so the Notifications screen shows them. */
export function mockRequestNotifications(): NotificationRecord[] {
  const gone: NotificationRecord = {
    id: `mock-notification-${MOCK_MISSING_ID}`,
    recipientEmail: 'mock@kazi.com.np',
    type: 'info',
    eventType: 'request.quote.new',
    section: 'billing',
    title: 'Quote request: Removed Request Co',
    body: 'This request was deleted after it was announced.',
    deepLink: `/requests/${MOCK_MISSING_ID}`,
    actorName: 'Outreach',
    targetRef: null,
    matchedRule: '',
    read: readIds.has(`mock-notification-${MOCK_MISSING_ID}`),
    createdAtISO: ago(1),
  };
  return [
    gone,
    ...seedRequests().map((request) => {
      const eventType = eventFor(request);
      const id = `mock-notification-${request.id}`;
      return {
        id,
        recipientEmail: 'mock@kazi.com.np',
        type: 'info' as const,
        eventType,
        section: 'billing' as const,
        title: titleFor(request, eventType),
        body: request.summary || request.replyExcerpt.split('\n')[0] || 'Replied to your email',
        deepLink: `/requests/${request.id}`,
        actorName: 'Outreach',
        targetRef: null,
        matchedRule: '',
        read: readIds.has(id),
        createdAtISO: request.updatedAt ?? request.createdAt ?? new Date(NOW).toISOString(),
      };
    }),
  ].sort((a, b) => b.createdAtISO.localeCompare(a.createdAtISO));
}
