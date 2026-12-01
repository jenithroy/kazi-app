import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

export const DEFAULT_CHANNEL_ID = 'default';


/**
 * Android requires a channel to exist before a notification can show with
 * correct importance/sound. Runs unconditionally on every app start,
 * independent of permission or sign-in state — Android 12 and below have no
 * runtime permission at all, yet still need this channel to exist.
 */
export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(DEFAULT_CHANNEL_ID, {
    name: 'General',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
  });
}
