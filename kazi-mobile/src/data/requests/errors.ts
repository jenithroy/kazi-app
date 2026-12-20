/**
 * The words for a request action that did not work.
 *
 * The database's own sentence is the useful one ("This request is already accepted", "Only people with Billing edit access can change
 * a request"), so it is shown as it came. What is replaced is only what a person cannot act on: a dropped connection, an expired
 * session, an action the database does not have yet. No imports: tested on its own (`scripts/requests/errors.test.mjs`).
 */

const NETWORK = /network request failed|failed to fetch|fetch failed|networkerror|load failed|enotfound|econnrefused|timed? ?out|offline/i;
const SESSION = /\bjwt\b|invalid token|token (?:is )?expired|pgrst30[0-9]|no suitable key|unauthori[sz]ed/i;
const MISSING_FUNCTION = /could not find the function|pgrst202|42883|function .* does not exist|schema cache/i;
const PERMISSION = /^permission denied|42501.*permission denied|row-level security/i;

/** The most characters of the database's sentence that is shown. */
const MAX_MESSAGE = 240;

/** What went wrong, as a sentence for the sheet and the toast. Never empty, never a stack trace. */
export function plainError(error: unknown): string {
  let raw = '';
  if (typeof error === 'string') raw = error;
  else if (error && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') raw = message;
    else if (typeof (error as { error?: unknown }).error === 'string') raw = (error as { error: string }).error;
  }
  const text = raw.replace(/\s+/g, ' ').trim();

  if (!text) return 'That did not work. Try again.';
  if (NETWORK.test(text)) return "Couldn't reach the server. Check your connection and try again.";
  if (SESSION.test(text)) return 'Your session has expired. Sign out and sign in again, then try again.';
  if (MISSING_FUNCTION.test(text)) return "The database doesn't have this action yet. Ask whoever set it up to apply the latest update.";
  if (PERMISSION.test(text)) return "You don't have permission to do that. It needs Billing edit access.";
  return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE - 1).trimEnd()}…` : text;
}

/** A failure to act on a request, carrying the sentence to show. */
export class RequestActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RequestActionError';
  }
}
