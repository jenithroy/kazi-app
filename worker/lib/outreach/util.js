// Small helpers the outreach Worker code shares.
import { AsyncLocalStorage } from "node:async_hooks";
import { createClient } from "@supabase/supabase-js";

// Cloudflare caps the outgoing requests one run may make (50 on the free plan, 1000 on the paid one). A run that hit the cap between sending an
// email and writing that down would send it again half an hour later, so every outgoing request is counted and the run stops starting
// sends (and reading more mail) while it still has room to finish what it began. OUTREACH_SUBREQUEST_LIMIT: set it to 45 on the free plan.
//
// One isolate can serve several invocations at once (a page action, a scheduled run, a public QR scan), so the count belongs to the
// invocation, not to the module: withBudget() opens a count that only the code it runs, and what that code awaits, can see. Code outside
// withBudget shares one count between everything in the isolate, as it always did.
const budgets = new AsyncLocalStorage();
const shared = { used: 0, limit: 900 };
const limitOf = (env) => Number(env?.OUTREACH_SUBREQUEST_LIMIT) || 900;
const current = () => budgets.getStore() ?? shared;

/** What a run keeps back for what comes after its last real request: saving the result, counting the model calls, releasing the lease. */
export const REQUEST_RESERVE = 4;

/** Runs fn with a request count of its own, started at zero. Every entry point (a page action, a scheduled run) wraps itself in this. */
export function withBudget(env, fn) {
  return budgets.run({ used: 0, limit: limitOf(env) }, fn);
}

/** Starts the current count again from zero (inside withBudget, that run's own count). */
export function startBudget(env) {
  const budget = current();
  budget.used = 0;
  budget.limit = limitOf(env);
}

/** How many more outgoing requests this run may make. */
export const requestsLeft = () => {
  const budget = current();
  return budget.limit - budget.used;
};

/** fetch, counted against the run's allowance. */
export function countedFetch(input, init) {
  current().used++;
  return fetch(input, init);
}

/**
 * A client with full database access, for the worker's bookkeeping and the credentials table. Server side only.
 * SUPABASE_SERVICE_KEY may be a legacy service_role JWT or a newer sb_secret_ key; the latter is not a JWT and is
 * refused on Authorization: Bearer, so it is sent on apikey alone (the same rule as worker/lib/supabaseRest.js).
 * { counted: false } for requests that belong to no run (the public QR scan): they must not use up another run's allowance.
 */
export function serviceClient(env, { counted = true } = {}) {
  const key = env.SUPABASE_SERVICE_KEY;
  const opaque = typeof key === "string" && key.startsWith("sb_");
  return createClient(env.SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init = {}) => {
        const headers = new Headers(init.headers);
        if (opaque) headers.delete("Authorization");
        return (counted ? countedFetch : fetch)(input, { ...init, headers });
      },
    },
  });
}

/**
 * An error with an HTTP status: the outreach routes answer it as { error } with that status.
 * `kind` says why a 502 happened, so the letters pass knows whose fault it was: "busy" (OpenRouter or postcodes.io is down or rate
 * limited), "answer" (a model answered, but with something unusable) or "site" (the prospect's website didn't answer just now).
 * A 409 of kind "letter" says the letter itself can't go on as it is (as opposed to somebody having changed it first).
 */
export class HttpError extends Error {
  constructor(status, message, kind) {
    super(message);
    this.status = status;
    if (kind) this.kind = kind;
  }
}

/** Said when the platform's cap on outgoing requests stopped a run (fetch throws "Too many subrequests"). */
export const USED_ALL_REQUESTS = "This run used all its outgoing requests. Try again.";

export function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return String(error);
}

/**
 * Throws a Supabase/PostgREST error, so `const { data } = check(await …)` reads cleanly. The error keeps Postgres' code (when there is one) as
 * `error.code`, so a caller can tell a database that refused one piece of data (class 22, 23) from one that is down or missing a function.
 */
export function check(result) {
  if (result.error) {
    const error = new Error(errorMessage(result.error));
    if (result.error.code) error.code = String(result.error.code);
    throw error;
  }
  return result;
}
