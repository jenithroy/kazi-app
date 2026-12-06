import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import type { NotificationRecord } from './types';

/**
 * Which kinds of notification the person wants to see.
 *
 * A kind is a group of related events (every `order.*` event is "Orders & production"). The choice is kept on this phone
 * and only hides rows: a switched-off kind keeps arriving in the database, and switching it back on shows everything that
 * came in meanwhile. The in-app list and the bell badge both read through `isKindShown`.
 *
 * A change to your own access is never hidden.
 */
export interface NotificationKind {
  id: string;
  label: string;
  hint: string;
}

export const NOTIFICATION_KINDS: NotificationKind[] = [
  { id: 'tasks', label: 'Tasks', hint: 'Assigned to you, status changes, notes, due soon and overdue' },
  { id: 'orders', label: 'Orders & production', hint: 'New orders, stage moves, dispatch, cancellations, batches' },
  { id: 'invoices', label: 'Invoices', hint: 'Created, sent, paid, overdue or cancelled' },
  { id: 'money', label: 'Expenses, purchases & bank', hint: 'Expenses and purchases logged, bank transactions, large spend, journal entries' },
  { id: 'budget', label: 'Budget requests', hint: 'Submitted for approval, approved or rejected' },
  { id: 'people', label: 'Attendance, payroll & staff', hint: 'Late or absent, salary slips, payroll approval, staff added or removed' },
  { id: 'marketing', label: 'Marketing calendar', hint: 'Entries added, changed or waiting for approval' },
  { id: 'system', label: 'System & bug reports', hint: 'Bug reports and production stage settings' },
];

/** Event-type prefix (the part before the dot) to the kind it belongs to. */
const KIND_OF_PREFIX: Record<string, string> = {
  task: 'tasks',
  order: 'orders',
  production: 'orders',
  invoice: 'invoices',
  expense: 'money',
  purchase: 'money',
  purchase_order: 'money',
  journal: 'money',
  bank: 'money',
  finance: 'money',
  budget_request: 'budget',
  attendance: 'people',
  payroll: 'people',
  employee: 'people',
  marketing: 'marketing',
  bug_report: 'system',
  stage_config: 'system',
};

/**
 * Chat notices are never shown: team-chat (`message.*`) and lead-chat (`lead.*`) messages do not notify anyone. The old rows
 * stay in the database and are only left out of the list.
 */
const NEVER_SHOWN_PREFIXES = new Set(['message', 'lead']);

/** The kind a notification belongs to, or null when it can never be switched off. */
export function kindOf(r: Pick<NotificationRecord, 'eventType' | 'type'>): string | null {
  return KIND_OF_PREFIX[r.eventType.split('.')[0] ?? ''] ?? null;
}

const KEY = 'kazi-notification-kinds-off';

let off: ReadonlySet<string> = new Set();
let touched = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

void AsyncStorage.getItem(KEY)
  .then((raw) => {
    // A choice made before the stored value came back wins over it.
    if (touched || !raw) return;
    try {
      const ids = JSON.parse(raw);
      if (Array.isArray(ids)) off = new Set(ids.filter((x): x is string => typeof x === 'string'));
      emit();
    } catch {
      /* a damaged value means "everything on" */
    }
  })
  .catch(() => {});

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setKindShown(id: string, shown: boolean) {
  touched = true;
  const next = new Set(off);
  if (shown) next.delete(id);
  else next.add(id);
  off = next;
  void AsyncStorage.setItem(KEY, JSON.stringify([...next]));
  emit();
}

export function setAllKindsShown(shown: boolean) {
  touched = true;
  off = shown ? new Set() : new Set(NOTIFICATION_KINDS.map((k) => k.id));
  void AsyncStorage.setItem(KEY, JSON.stringify([...off]));
  emit();
}

/** The kinds that are switched off. A new set each time one changes, so it works as a dependency. */
export function useKindsOff(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => off, () => off);
}

export function isKindShown(r: Pick<NotificationRecord, 'eventType' | 'type'>, kindsOff: ReadonlySet<string>): boolean {
  if (NEVER_SHOWN_PREFIXES.has(r.eventType.split('.')[0] ?? '')) return false;
  const kind = kindOf(r);
  return kind === null || !kindsOff.has(kind);
}
