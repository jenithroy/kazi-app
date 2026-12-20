/**
 * Shared tap-through: follow a notification's deep link. Used by the in-app
 * Notifications screen (`onPressRow`) and by the OS push response listener,
 * so a system-tray tap and an in-app row tap navigate identically.
 *
 * A request link (`/requests/<uuid>`) opens the request sheet over whatever is on screen, and a link that only looks like one opens the
 * Notifications screen (data/requests/link.ts). Every other link is pushed as it always was. Nothing here may throw: a tap on a link
 * the app cannot follow must not take the app down, so it lands on the Notifications screen instead.
 */
import { router } from 'expo-router';

import { openRequest } from '@/components/requests/request-sheet-store';
import { resolveNotificationLink } from '@/data/requests/link';

export interface OpenLinkOptions {
  /** The Notifications screen is already the one on top, so "go to Notifications" has nowhere to go. */
  onNotificationsScreen?: boolean;
}

export function openNotificationLink(deepLink: string | null | undefined, options: OpenLinkOptions = {}): void {
  const target = resolveNotificationLink(deepLink);
  const showNotifications = () => {
    if (options.onNotificationsScreen) return;
    try {
      router.push('/notifications');
    } catch (err) {
      console.warn('[notifications] could not open the Notifications screen', err);
    }
  };

  switch (target.kind) {
    case 'none':
      return;
    case 'request':
      openRequest(target.requestId);
      return;
    case 'notifications':
      showNotifications();
      return;
    case 'route':
      // A module opens as a pushed page, so it slides in; its bare path would only switch tabs (moduleHref).
      try {
        router.push(target.href as never);
      } catch (err) {
        console.warn('[notifications] could not follow', deepLink, err);
        showNotifications();
      }
  }
}
