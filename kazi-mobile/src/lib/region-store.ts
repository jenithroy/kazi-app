/**
 * The business arm the money screens show: Nepal or UK. It is the switch the
 * website has in its page header. Nepal is the default, as on the website.
 *
 * A module-level store, like the currency preference, so plain functions can
 * read the current region without a provider. Screens call `useRegion()` so
 * they re-render when it changes. The choice is remembered on the phone.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

export type RegionId = 'nepal' | 'uk';

const KEY = 'kazi-region';
const DEFAULT_REGION: RegionId = 'nepal';

let current: RegionId = DEFAULT_REGION;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The region on screen right now, for code that is not a component. */
export function currentRegion(): RegionId {
  return current;
}

export function setRegion(next: RegionId): void {
  if (next === current) return;
  current = next;
  emit();
  AsyncStorage.setItem(KEY, next).catch(() => {});
}

/** The region, and a re-render whenever it changes. */
export function useRegion(): RegionId {
  return useSyncExternalStore(subscribe, () => current, () => DEFAULT_REGION);
}

// Read back the saved choice once, when the app loads.
AsyncStorage.getItem(KEY)
  .then((saved) => {
    if (saved === 'nepal' || saved === 'uk') {
      current = saved;
      emit();
    }
  })
  .catch(() => {});
