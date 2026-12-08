import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/**
 * How long before a shift starts (clock in) or ends (clock out) the reminder comes.
 * Never after: the smallest choice is 0, which means exactly at the shift time.
 * `null` means no reminder for that one.
 */
export const LEAD_CHOICES: { minutes: number | null; label: string }[] = [
  { minutes: null, label: 'Off' },
  { minutes: 0, label: 'At the time' },
  { minutes: 5, label: '5 min before' },
  { minutes: 10, label: '10 min before' },
  { minutes: 15, label: '15 min before' },
  { minutes: 30, label: '30 min before' },
  { minutes: 60, label: '1 hour before' },
];

export interface ReminderLeads {
  clockIn: number | null;
  clockOut: number | null;
}

export const DEFAULT_LEADS: ReminderLeads = { clockIn: 30, clockOut: 30 };

const KEY = 'kazi-clock-reminder-leads';
const ALLOWED = new Set(LEAD_CHOICES.map((c) => c.minutes));

let current: ReminderLeads = DEFAULT_LEADS;
let touched = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

function clean(value: unknown): ReminderLeads {
  const v = (value ?? {}) as Partial<Record<keyof ReminderLeads, unknown>>;
  const pick = (x: unknown, fallback: number | null) =>
    typeof x === 'number' && ALLOWED.has(x) ? x : x === null ? null : fallback;
  return { clockIn: pick(v.clockIn, DEFAULT_LEADS.clockIn), clockOut: pick(v.clockOut, DEFAULT_LEADS.clockOut) };
}

void AsyncStorage.getItem(KEY)
  .then((raw) => {
    // A choice made before the stored value came back wins over it.
    if (touched || !raw) return;
    try {
      current = clean(JSON.parse(raw));
      emit();
    } catch {
      /* a damaged value means the defaults */
    }
  })
  .catch(() => {});

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setReminderLead(which: keyof ReminderLeads, minutes: number | null) {
  touched = true;
  current = { ...current, [which]: minutes };
  void AsyncStorage.setItem(KEY, JSON.stringify(current));
  emit();
}

/** The reminder choices on this phone. Read by the scheduler; a new object each time one changes. */
export function useReminderLeads(): ReminderLeads {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

export function readReminderLeads(): ReminderLeads {
  return current;
}
