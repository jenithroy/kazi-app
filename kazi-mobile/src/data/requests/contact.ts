/**
 * Safe links from what a prospect wrote: an email to write to, a number to ring, a website to open.
 *
 * The values are typed by a stranger, so each one is checked before it becomes a link, and anything odd (a `javascript:` address,
 * a number with letters in it, text with spaces) stays plain text instead: these return null and the sheet draws it unlinked.
 * No imports: tested on its own (`scripts/requests/contact.test.mjs`).
 */

// The characters an email's local part may hold (RFC 5322 "atext" and the dot), a domain with a dot and a 2+ letter ending.
const EMAIL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64}@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}$/;

/** `mailto:` link, or null when it is not an email address. */
export function mailtoUrl(email: unknown): string | null {
  if (typeof email !== 'string') return null;
  const value = email.trim();
  if (value.length > 254 || !EMAIL.test(value)) return null;
  const at = value.lastIndexOf('@');
  return `mailto:${encodeURIComponent(value.slice(0, at))}@${value.slice(at + 1)}`;
}

/**
 * `tel:` link, or null when it is not a phone number. Digits, spaces and `+ - ( ) . /` only (an extension such as "ext 12" is cut
 * off, so it is never dialled as part of the number), 5 to 15 digits. The "(0)" some people write after a country code ("+44 (0)20 ...")
 * is the digit dialled at home and dropped from abroad, so it is not part of the number.
 */
export function telUrl(phone: unknown): string | null {
  if (typeof phone !== 'string') return null;
  const head = (phone.trim().split(/[A-Za-z]/)[0]?.trim() ?? '').replace(/^(\+\s*\d{1,3}[\s.\-/]*)\(\s*0\s*\)/, '$1');
  if (!head || head.length > 40 || !/^\+?[0-9\s().\-/]+$/.test(head)) return null;
  const digits = head.replace(/\D/g, '');
  if (digits.length < 5 || digits.length > 15) return null;
  return `tel:${head.startsWith('+') ? '+' : ''}${digits}`;
}

// A website: an optional http(s) scheme, a host with at least one dot, then an optional port, path, query or fragment. The path is
// printable ASCII with no spaces (anything else, a control character included, stays plain text).
const WEBSITE = /^(?:https?:\/\/)?((?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,})(?::\d{1,5})?(?:[/?#][\u0021-\u007E]*)?$/i;

/** An `https://` address to open, or null. A missing scheme is added; anything but http and https is refused. */
export function webUrl(site: unknown): string | null {
  if (typeof site !== 'string') return null;
  const value = site.trim();
  if (!value || value.length > 300 || !WEBSITE.test(value)) return null;
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

/** What to print for a website: no scheme, no trailing slash. */
export function displayWebsite(site: unknown): string {
  if (typeof site !== 'string') return '';
  return site.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}
