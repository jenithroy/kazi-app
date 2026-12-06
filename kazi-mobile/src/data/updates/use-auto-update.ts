import { useEffect } from 'react';
import { AppState } from 'react-native';

type UpdatesModule = typeof import('expo-updates');

/**
 * Keeps an installed build on the newest JavaScript published to the team's update channel.
 *
 * It checks when the app starts and each time the app comes back to the foreground. When a new update has been
 * downloaded, it restarts into it. A failed check is harmless: the phone keeps running the update it already has.
 *
 * Does nothing in development builds, in Expo Go or on the web, where expo-updates is not running. Native changes
 * (new permissions, new native modules) still need a new APK or TestFlight build; this only carries JavaScript,
 * styles and images.
 */
export function useAutoUpdate(): void {
  useEffect(() => {
    if (__DEV__) return;
    // Loaded here, not at the top of the file: a development build made before expo-updates was added has no native
    // module for it, and importing it would throw and take the whole root layout down.
    const Updates = require('expo-updates') as UpdatesModule;
    if (!Updates.isEnabled) return;

    let busy = false;
    const checkAndApply = async () => {
      if (busy) return;
      busy = true;
      try {
        const check = await Updates.checkForUpdateAsync();
        if (!('isAvailable' in check) || !check.isAvailable) return;
        const fetched = await Updates.fetchUpdateAsync();
        if ('isNew' in fetched && fetched.isNew) await Updates.reloadAsync();
      } catch (error) {
        console.warn('[updates] could not check for an update', error);
      } finally {
        busy = false;
      }
    };

    void checkAndApply();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkAndApply();
    });
    return () => subscription.remove();
  }, []);
}
