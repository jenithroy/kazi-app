/**
 * Shared tap-through: follow a notification's deep link. Used by the in-app
 * Notifications screen (`onPressRow`) and by the OS push response listener,
 * so a system-tray tap and an in-app row tap navigate identically.
 */
import { router } from 'expo-router';

export function openNotificationLink(deepLink: string | null | undefined): void {
  // A module opens as a pushed page, so it slides in; its bare path would only switch tabs.
  if (deepLink) router.push(deepLink.replace(/^\/(production|tasks|inventory|finance|billing|marketing)(?=$|[/?#])/, '/module/$1') as never);
}
