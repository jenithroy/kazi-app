import { useSyncExternalStore } from 'react';

import { isUuid } from '@/data/requests/normalise';

/**
 * Which request's sheet is open: its id, or null. Anything can open it (a notification row, a tap on a push notification) and the
 * sheet itself is mounted once, at the root (`request-sheet.tsx`), the same way as the person sheet.
 *
 * A tap that arrives before anyone is signed in just waits here: the sheet only shows once there is a session.
 */
let current: string | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

/** Opens the sheet for a request. An id that is not a uuid opens nothing. */
export function openRequest(id: string): void {
  if (!isUuid(id)) return;
  const next = id.toLowerCase();
  if (next === current) return;
  current = next;
  emit();
}

export function closeRequest(): void {
  if (current === null) return;
  current = null;
  emit();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useOpenRequestId(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}
