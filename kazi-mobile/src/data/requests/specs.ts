/**
 * What they want, as lines a person can read: "200 x Hoodie, black, sizes S-XL".
 *
 * Takes the cleaned `RequestSpecs` (`normalise.ts`) and returns plain strings, so the sheet only has to draw them as text. Nothing
 * is shown for a key they did not fill in. No imports but types: tested on its own (`scripts/requests/specs.test.mjs`).
 */

import type { RequestSpecs, SpecItem } from './types';

/** More items than this are summarised ("and 12 more") rather than drawn. */
export const MAX_ITEMS_SHOWN = 25;

/** Trimmed text from a value that should already be text; anything else (a number from an uncleaned row, null) reads safely. */
function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

/** "S-XL" and "S, M, L" are a list of sizes; "M" and "42" are one size. */
function sizeText(size: string): string {
  return /^[A-Za-z0-9]{1,4}$/.test(size) ? `size ${size}` : `sizes ${size}`;
}

/** "200 x Hoodie, black, sizes S-XL". Empty when the item says nothing. */
export function itemTitle(item: Partial<SpecItem> | null | undefined): string {
  const name = text(item?.name);
  const quantity = text(item?.quantity);
  const colour = text(item?.colour);
  const size = text(item?.size);
  const head = quantity && name ? `${quantity} x ${name}` : quantity ? `${quantity} x item` : name;
  return [head, colour, size ? sizeText(size) : ''].filter(Boolean).join(', ');
}

export interface SpecLine {
  /** "200 x Hoodie, black, sizes S-XL". */
  title: string;
  /** Anything they added about the item; empty when nothing. */
  note: string;
}

export interface SpecFact {
  label: string;
  value: string;
}

export interface SpecsView {
  items: SpecLine[];
  /** How many items were left out of `items` to keep the list short. */
  hiddenItems: number;
  /** Logo or embroidery, deadline, budget, destination, other: only the ones they filled in. */
  facts: SpecFact[];
}

export function describeSpecs(specs: Partial<RequestSpecs> | null | undefined): SpecsView {
  const all: SpecLine[] = [];
  const items: unknown = specs?.items;
  for (const item of Array.isArray(items) ? (items as Partial<SpecItem>[]) : []) {
    const title = itemTitle(item);
    const note = text(item?.notes);
    // An item with only a note still says something: show the note as its line.
    if (title) all.push({ title, note });
    else if (note) all.push({ title: note, note: '' });
  }
  const facts: SpecFact[] = [];
  const add = (label: string, value: unknown) => {
    const shown = text(value);
    if (shown) facts.push({ label, value: shown });
  };
  add('Logo / embroidery', specs?.logoOrEmbroidery);
  add('Deadline', specs?.deadline);
  add('Budget', specs?.budget);
  add('Destination', specs?.destinationCountry);
  add('Other', specs?.other);
  return { items: all.slice(0, MAX_ITEMS_SHOWN), hiddenItems: Math.max(0, all.length - MAX_ITEMS_SHOWN), facts };
}

/** Is there anything to show under "What they want"? When not, the sheet says "No details yet". */
export function hasDetails(summary: unknown, specs: Partial<RequestSpecs> | null | undefined): boolean {
  if (text(summary)) return true;
  const view = describeSpecs(specs);
  return view.items.length > 0 || view.facts.length > 0;
}
