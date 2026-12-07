import { useSyncExternalStore } from 'react';

/**
 * What the updater has found, shared between the background check (`use-auto-update.ts`) and the
 * notice on the Notifications page. `ready` means a new version is downloaded and will run the next
 * time the app opens, or straight away if the person taps Restart.
 */
export type UpdateStatus = 'idle' | 'ready';

let current: UpdateStatus = 'idle';
const listeners = new Set<() => void>();

function emit(next: UpdateStatus): void {
  if (next === current) return;
  current = next;
  listeners.forEach((listener) => listener());
}

export function markUpdateReady(): void {
  emit('ready');
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUpdateStatus(): UpdateStatus {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

// Development builds only (not in a store build): lets a browser preview switch the notice on so it can be
// looked at without a real update. `__DEV__` is false in the app that people install.
if (__DEV__ && typeof window !== 'undefined') {
  (window as unknown as { __kaziUpdateDemo?: (status: UpdateStatus) => void }).__kaziUpdateDemo = emit;
}
