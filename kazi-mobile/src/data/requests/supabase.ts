/**
 * The live side of requests: one read of `outreach_requests`, and the five `outreach_request_*` database functions.
 *
 * Reading follows the rest of the app (`getSupabase()`, the signed-in person's own token, so row-level security decides what comes
 * back: a request the person may not see is simply not returned). Acting goes through the functions only: the table has no write
 * grant, and each function checks Billing edit itself and answers with the updated row, so a phone can never do what the website
 * would refuse. A function that fails throws a `RequestActionError` carrying the database's own sentence.
 */

import { getSupabase } from '@/lib/supabase';

import { RequestActionError, plainError } from './errors';
import { isUuid, toRequest, toRequestFromRpc } from './normalise';
import { rpcFor } from './rpc';
import type { OutreachRequest, RequestActionCall } from './types';

/** One request, or null when there is no such row or this person may not see it. */
export async function fetchRequest(id: string): Promise<OutreachRequest | null> {
  // Not an id: nothing to ask. (Postgres would answer "invalid input syntax for type uuid".)
  if (!isUuid(id)) return null;
  const { data, error } = await getSupabase().from('outreach_requests').select('*').eq('id', id.toLowerCase()).maybeSingle();
  if (error) throw new Error(`outreach_requests/${id}: ${error.message}${error.code ? ` [${error.code}]` : ''}`);
  return data ? toRequest(data) : null;
}

/** Does one thing to a request and returns the request as it is now. Safe to repeat: the functions answer a repeat with the row. */
export async function performAction(call: RequestActionCall): Promise<OutreachRequest> {
  const { fn, params } = rpcFor(call);
  const { data, error } = await getSupabase().rpc(fn, params);
  if (error) throw new RequestActionError(plainError(error));

  const row = toRequestFromRpc(data);
  if (row) return row;

  // The function did its work but answered with something that is not a request: read the row again.
  const again = await fetchRequest(call.id);
  if (!again) throw new RequestActionError('That worked, but the request could not be read back. Close this and open it again.');
  return again;
}
