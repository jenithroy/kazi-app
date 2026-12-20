/**
 * Who is calling an Outreach route, and what they may do.
 *
 * The caller's own session token goes to PostgREST with the anon key, so the database answers for the real signed-in person (the same way
 * worker/lib/marketingAccess.js does it): outreach_can_view() / outreach_can_edit() / outreach_is_admin() (migration 0084) are the
 * Marketing section AND the Outreach tab, and me() says who they are. The service key is never used to decide who somebody is.
 */
import { AuthError } from "../metaAuth.js";

function bearerToken(request) {
  const header = request.headers.get("Authorization");
  if (!header || !header.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length).trim() || null;
}

async function rpc(env, token, name) {
  let res;
  try {
    res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}",
    });
  } catch {
    throw new AuthError(503, "Could not verify your session. Try again.");
  }
  if (res.status === 401) throw new AuthError(401, "Your session has expired. Sign in again.");
  if (!res.ok) throw new AuthError(503, "Could not verify your permissions. Try again.");
  return res.json();
}

/** { token, personId, fullName, email, canView, canEdit, isAdmin }. Throws AuthError (401 signed out, 503 could not be checked). */
export async function checkOutreachAccess(request, env) {
  const token = bearerToken(request);
  if (!token) throw new AuthError(401, "Sign in to use Outreach.");
  const [canView, canEdit, isAdmin, me] = await Promise.all([
    rpc(env, token, "outreach_can_view"),
    rpc(env, token, "outreach_can_edit"),
    rpc(env, token, "outreach_is_admin"),
    rpc(env, token, "me"),
  ]);
  const who = Array.isArray(me) ? me[0] : me;
  return {
    token,
    personId: who?.person_id ?? null,
    fullName: who?.full_name ?? null,
    email: who?.email ?? "",
    canView: canView === true,
    canEdit: canEdit === true,
    isAdmin: isAdmin === true,
  };
}
