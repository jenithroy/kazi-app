/**
 * The delivery address of a sample: the form a teammate fills in when the prospect's reply did not give one clearly, the check
 * before it is sent, and the text that is copied for a courier label.
 *
 * Name, street, town and country are required (a courier cannot post to less). Everything is plain text and the lengths are
 * bounded. No imports but types: tested on its own (`scripts/requests/address.test.mjs`).
 */

import type { AddressPayload, DeliveryAddress } from './types';

/** What the form holds while it is being typed. */
export interface AddressDraft {
  name: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  phone: string;
}

export type AddressField = keyof AddressDraft;

export const EMPTY_ADDRESS: AddressDraft = { name: '', line1: '', line2: '', city: '', region: '', postalCode: '', country: '', phone: '' };

/** The fields that have to be filled in. */
export const REQUIRED_FIELDS: readonly AddressField[] = ['name', 'line1', 'city', 'country'];

/** The most characters each field takes: the database's own limits (outreach_address_clean in migration 0088), so a long entry is stopped here rather than refused on save. */
export const FIELD_MAX: Readonly<Record<AddressField, number>> = {
  name: 120,
  line1: 200,
  line2: 200,
  city: 100,
  region: 100,
  postalCode: 20,
  country: 100,
  phone: 40,
};

const FIELD_NAME: Readonly<Record<AddressField, string>> = {
  name: 'the name',
  line1: 'the street',
  line2: 'street line 2',
  city: 'the town',
  region: 'the region',
  postalCode: 'the postcode',
  country: 'the country',
  phone: 'the phone number',
};

export interface AddressCheck {
  ok: boolean;
  /** A short sentence for each field that is wrong; none for the fields that are fine. */
  errors: Partial<Record<AddressField, string>>;
  /** The address to send, tidied, when `ok`. */
  value: AddressPayload | null;
}

/** Folds every run of spaces, tabs and line breaks into one space and trims: a pasted address often arrives with its line breaks. */
function tidy(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function digitCount(text: string): number {
  let n = 0;
  for (const ch of text) if (ch >= '0' && ch <= '9') n += 1;
  return n;
}

export function validateAddress(draft: Partial<AddressDraft> | null | undefined): AddressCheck {
  const tidied: AddressDraft = {
    name: tidy(draft?.name),
    line1: tidy(draft?.line1),
    line2: tidy(draft?.line2),
    city: tidy(draft?.city),
    region: tidy(draft?.region),
    postalCode: tidy(draft?.postalCode),
    country: tidy(draft?.country),
    phone: tidy(draft?.phone),
  };
  const errors: Partial<Record<AddressField, string>> = {};

  for (const field of REQUIRED_FIELDS) {
    if (!tidied[field]) errors[field] = `Add ${FIELD_NAME[field]}.`;
  }
  for (const field of Object.keys(FIELD_MAX) as AddressField[]) {
    if (!errors[field] && Array.from(tidied[field]).length > FIELD_MAX[field]) {
      errors[field] = `Too long: ${FIELD_MAX[field]} characters at most.`;
    }
  }
  // A phone number is optional, but one that is typed has to be one: at least five digits (the courier rings it).
  if (!errors.phone && tidied.phone && digitCount(tidied.phone) < 5) errors.phone = 'Check the phone number: it needs at least 5 digits.';

  if (Object.keys(errors).length > 0) return { ok: false, errors, value: null };
  return {
    ok: true,
    errors,
    value: {
      name: tidied.name,
      line1: tidied.line1,
      line2: tidied.line2,
      city: tidied.city,
      region: tidied.region,
      postal_code: tidied.postalCode,
      country: tidied.country,
      phone: tidied.phone,
    },
  };
}

/**
 * The form's starting point: the address we already have, or a new one that borrows their name and phone to save typing. An address that holds
 * only what the prospect wrote (`raw`) has no name or phone of its own, so those two are borrowed there too.
 */
export function initialAddress(
  delivery: DeliveryAddress | null | undefined,
  contact: { name?: string; phone?: string } = {},
): AddressDraft {
  const draft: AddressDraft = { ...EMPTY_ADDRESS, name: tidy(contact.name), phone: tidy(contact.phone) };
  if (!delivery) return draft;
  // The form's own fields only: `raw` stays out of the draft.
  for (const field of Object.keys(EMPTY_ADDRESS) as AddressField[]) {
    if (typeof delivery[field] === 'string' && delivery[field]) draft[field] = delivery[field];
  }
  return draft;
}

/** What the prospect wrote, a line at a time: spaces folded, empty lines left out. */
function rawLines(raw: unknown): string[] {
  return typeof raw === 'string' ? raw.split(/\r?\n/).map(tidy).filter(Boolean) : [];
}

/**
 * The address as lines. What a teammate typed in (`source` is "team") is shown as the fields they filled in, in the order a label is written:
 * name, street, street 2, town (and region), postcode, country. What was read out of a reply (the rules or the AI, or a source that is not
 * known) is shown as the prospect wrote it, `raw`, because the fields are only a best guess at where each part goes; an address with no
 * `raw` is shown as its fields. The web dashboard makes the same choice (`addressLines` in src/lib/outreach/requestView.js).
 */
export function addressLines(delivery: Partial<DeliveryAddress> | null | undefined, source: string = ''): string[] {
  if (!delivery) return [];
  const written = rawLines(delivery.raw);
  if (written.length > 0 && !(source === 'team' && tidy(delivery.line1))) return written;
  const town = [tidy(delivery.city), tidy(delivery.region)].filter(Boolean).join(', ');
  return [tidy(delivery.name), tidy(delivery.line1), tidy(delivery.line2), town, tidy(delivery.postalCode), tidy(delivery.country)].filter(Boolean);
}

/** What "Copy address" puts on the clipboard: the lines shown, then the phone number the courier can ring (unless what they wrote already has it). */
export function addressText(delivery: Partial<DeliveryAddress> | null | undefined, source: string = ''): string {
  const lines = addressLines(delivery, source);
  const phone = tidy(delivery?.phone);
  if (phone && !lines.some((line) => line.includes(phone))) lines.push(`Phone: ${phone}`);
  return lines.join('\n');
}
