/**
 * What a notification's `deep_link` means.
 *
 * A request notification carries `/requests/<request uuid>`. That is not a screen: it opens the request sheet over whatever is on
 * screen. Every other link is followed exactly as before (`moduleHref` keeps the rule that sends a tab path to its pushed copy).
 *
 * A link that LOOKS like a request link but is not one (`/requests`, `/requests/`, `/requests/not-a-uuid`, `/requests/<uuid>/more`)
 * is never pushed as a route, because no such screen exists: it just opens the Notifications screen.
 *
 * Plain functions with no imports, so they can be tested on their own (`scripts/requests/link.test.mjs`).
 */

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

/** `/requests/<uuid>`, with an optional trailing slash, query or fragment. Nothing else. The path is case-sensitive; the id's hex digits are not. */
const REQUEST_LINK = new RegExp(`^/requests/(${UUID})/?(?:[?#].*)?$`);

/** Anything under `/requests`: the path itself, or a slash, query or fragment after it. `/requestsfoo` is some other path. */
const REQUESTS_PATH = /^\/requests(?:$|[/?#])/;

/** Longest link that is looked at. Real ones are under 100 characters. */
const MAX_LINK = 300;

/** The six tab modules open as a pushed page, so they slide in; their bare path would only switch tabs. */
const TAB_MODULE = /^\/(production|tasks|inventory|finance|billing|marketing)(?=$|[/?#])/;

export function moduleHref(path: string): string {
  return path.replace(TAB_MODULE, '/module/$1');
}

/** The request id in `/requests/<uuid>` (lower case), or null for anything that is not exactly that. */
export function parseRequestLink(deepLink: unknown): string | null {
  if (typeof deepLink !== 'string') return null;
  const link = deepLink.trim();
  if (link.length > MAX_LINK) return null;
  const match = REQUEST_LINK.exec(link);
  return match ? match[1].toLowerCase() : null;
}

/** Is this a path under `/requests`, valid or not? */
export function isRequestsPath(deepLink: unknown): boolean {
  return typeof deepLink === 'string' && REQUESTS_PATH.test(deepLink.trim());
}

export type LinkTarget =
  /** No link: nothing to open. */
  | { kind: 'none' }
  /** Open the request sheet for this request. */
  | { kind: 'request'; requestId: string }
  /** Looked like a request link and was not one: open the Notifications screen. */
  | { kind: 'notifications' }
  /** Any other link: push this route. */
  | { kind: 'route'; href: string };

export function resolveNotificationLink(deepLink: unknown): LinkTarget {
  if (typeof deepLink !== 'string') return { kind: 'none' };
  const link = deepLink.trim();
  if (!link) return { kind: 'none' };
  const requestId = parseRequestLink(link);
  if (requestId) return { kind: 'request', requestId };
  if (isRequestsPath(link)) return { kind: 'notifications' };
  return { kind: 'route', href: moduleHref(link) };
}
