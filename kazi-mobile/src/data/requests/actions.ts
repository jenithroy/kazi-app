/**
 * What the team may do to a request, by what it is (kind), where it stands (status) and who is looking (may edit Billing).
 *
 * One table decides every button in the sheet, so the sheet draws no rule of its own. A kind or status this build does not know
 * offers nothing: the request is shown, read-only. No imports: tested on its own (`scripts/requests/actions.test.mjs`).
 */

export type RequestAction =
  /** Quote: take it ("I'll prepare this quote"). */
  | 'assign'
  /** Sample: say yes (an email asks them where to post it). */
  | 'accept'
  /** Sample: say no (optionally telling them). */
  | 'decline'
  /** Close it without doing anything. */
  | 'dismiss'
  /** Sample: type the delivery address in. */
  | 'enter_address'
  /** Sample: the parcel is on its way. */
  | 'mark_posted';

/** In the order the buttons show: the first is the main one. */
const ACTIONS: ReadonlyMap<string, ReadonlyMap<string, readonly RequestAction[]>> = new Map([
  [
    'quote',
    new Map<string, readonly RequestAction[]>([
      ['new', ['assign', 'dismiss']],
      ['preparing', []],
      ['sent', []],
      ['dismissed', []],
    ]),
  ],
  [
    'sample',
    new Map<string, readonly RequestAction[]>([
      ['new', ['accept', 'decline', 'dismiss']],
      ['accepted', ['enter_address']],
      ['awaiting_address', ['enter_address']],
      ['needs_attention', ['enter_address', 'dismiss']],
      ['address_received', ['mark_posted']],
      ['posted', []],
      ['declined', []],
      ['dismissed', []],
    ]),
  ],
]);

export interface ActionPlan {
  /** The buttons to show, in order. Empty when the sheet is read-only. */
  actions: readonly RequestAction[];
  /**
   * Why there are none, when there are none: `permission` (this person may not edit Billing, so the sheet says so quietly) or `state`
   * (nothing can be done in this status). Null when there are buttons.
   */
  readOnly: 'permission' | 'state' | null;
}

/** Does this request have a status the table knows? */
export function isKnownStatus(kind: string, status: string): boolean {
  return ACTIONS.get(kind)?.has(status) ?? false;
}

/**
 * `canEdit` is `useAuth().can('billing')`, which is `sectionCanEdit(profile, 'billing')` (src/auth/permissions.ts): the same
 * Billing edit grant the database checks inside every `outreach_request_*` function.
 */
export function planActions(kind: string, status: string, canEdit: boolean): ActionPlan {
  const available = ACTIONS.get(kind)?.get(status) ?? [];
  if (available.length === 0) return { actions: [], readOnly: 'state' };
  if (!canEdit) return { actions: [], readOnly: 'permission' };
  return { actions: available, readOnly: null };
}
