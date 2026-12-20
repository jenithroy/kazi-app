/**
 * The `outreach_request_*` database functions, and exactly what each one is sent.
 *
 * PostgREST finds a function by its NAME and the NAMES of the arguments it is given, so a spelling slip here would answer "could not
 * find the function" at the worst moment. This is the one place the names live, and `scripts/requests/rpc.test.mjs` pins every one
 * to the contract. Arguments with a default in the database are left out when there is nothing to say.
 * No imports but types.
 */

import type { RequestActionCall } from './types';

export interface RpcCall {
  fn: string;
  params: Record<string, unknown>;
}

/** Text to send for an optional argument, or undefined to leave the argument out. */
function optionalText(value: string | undefined): string | undefined {
  const text = (value ?? '').trim();
  return text ? text : undefined;
}

function withoutUndefined(params: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined));
}

export function rpcFor(call: RequestActionCall): RpcCall {
  switch (call.type) {
    case 'assign':
      return { fn: 'outreach_request_assign', params: { p_request: call.id } };
    case 'decide':
      return {
        fn: 'outreach_request_decide',
        params: withoutUndefined({
          p_request: call.id,
          p_accept: call.accept,
          p_tell_them: call.tellThem,
          p_note: optionalText(call.note),
        }),
      };
    case 'set_address':
      return { fn: 'outreach_request_set_address', params: { p_request: call.id, p_address: call.address } };
    case 'mark_posted':
      return {
        fn: 'outreach_request_mark_posted',
        params: withoutUndefined({ p_request: call.id, p_tracking: optionalText(call.tracking), p_tell_them: call.tellThem }),
      };
    case 'dismiss':
      return { fn: 'outreach_request_dismiss', params: withoutUndefined({ p_request: call.id, p_reason: optionalText(call.reason) }) };
  }
}
