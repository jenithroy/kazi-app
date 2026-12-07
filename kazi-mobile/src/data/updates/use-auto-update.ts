import { useEffect } from 'react';
import { AppState } from 'react-native';
import * as Updates from 'expo-updates';

import { markUpdateReady } from './update-state';

/**
 * Keeps an installed build on the newest JavaScript published to the team's update channel.
 *
 * It checks when the app starts and each time the app comes back to the foreground. When a new update has
 * been downloaded, it does not restart the app by itself: the Notifications page shows an "Update ready"
 * notice with a Restart button, and the update also runs the next time the app is opened. A failed check is
 * harmless: the phone keeps running the update it already has.
 *
 * Does nothing in development builds, in Expo Go or on the web, where expo-updates is not running. Native changes
 * (new permissions, new native modules) still need a new APK or TestFlight build; this only carries JavaScript,
 * styles and images.
 */
export function useAutoUpdate(): void {
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;

    let busy = false;
    const checkAndFetch = async () => {
      if (busy) return;
      busy = true;
      try {
        const check = await Updates.checkForUpdateAsync();
        if (!('isAvailable' in check) || !check.isAvailable) return;
        const fetched = await Updates.fetchUpdateAsync();
        if ('isNew' in fetched && fetched.isNew) markUpdateReady();
      } catch (error) {
        console.warn('[updates] could not check for an update', error);
      } finally {
        busy = false;
      }
    };

    void checkAndFetch();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkAndFetch();
    });
    return () => subscription.remove();
  }, []);
}

/** Restarts the app now so the downloaded update runs. Called only when the person taps Restart. */
export async function restartToApply(): Promise<void> {
  if (__DEV__ || !Updates.isEnabled) return;
  await Updates.reloadAsync();
}
