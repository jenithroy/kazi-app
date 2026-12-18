// Small helpers the outreach Worker code shares.
import { createClient } from "@supabase/supabase-js";

// Cloudflare caps the outgoing requests one run may make (50 on the free plan, 1000 on the paid one). A run that hit the cap between sending an
// email and writing that down would send it again half an hour later, so every outgoing request is counted and the run stops starting
// sends (and reading more mail) while it still has room to finish what it began. OUTREACH_SUBREQUEST_LIMIT: set it to 45 on the free plan.
const budget = { used: 0, limit: 900 };

export function startBudget(env) {
  budget.used = 0;
  budget.limit = Number(env?.OUTREACH_SUBREQUEST_LIMIT) || 900;
}

/** How many more outgoing requests this run may make. */
export const requestsLeft = () => budget.limit - budget.used;

/** fetch, counted against the run's allowance. */
export function countedFetch(input, init) {
  budget.used++;
  return fetch(input, init);
}

/**
 * A client with full database access, for the worker's bookkeeping and the credentials table. Server side only.
 * SUPABASE_SERVICE_KEY may be a legacy service_role JWT or a newer sb_secret_ key; the latter is not a JWT and is
 * refused on Authorization: Bearer, so it is sent on apikey alone (the same rule as worker/lib/supabaseRest.js).
 */
export function serviceClient(env) {
  const key = env.SUPABASE_SERVICE_KEY;
  const opaque = typeof key === "string" && key.startsWith("sb_");
  return createClient(env.SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init = {}) => {
        const headers = new Headers(init.headers);
        if (opaque) headers.delete("Authorization");
        return countedFetch(input, { ...init, headers });
      },
    },
  });
}

export function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return String(error);
}

/** Throws a Supabase/PostgREST error, so `const { data } = check(await …)` reads cleanly. */
export function check(result) {
  if (result.error) throw new Error(errorMessage(result.error));
  return result;
}
