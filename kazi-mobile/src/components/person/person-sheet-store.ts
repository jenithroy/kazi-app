import { useSyncExternalStore } from 'react';

/** The person whose profile is open. `id` is null when only a name is known and no one matches it uniquely. */
export interface OpenPerson {
  id: string | null;
  name: string;
}

let current: OpenPerson | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

export function openPerson(person: OpenPerson): void {
  current = person;
  emit();
}

export function closePerson(): void {
  current = null;
  emit();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Lets any screen open a profile by name or id; the sheet itself is mounted once, at the root. */
export function useOpenPerson(): OpenPerson | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}
