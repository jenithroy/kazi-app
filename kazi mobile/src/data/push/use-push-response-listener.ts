import { useEffect } from 'react';
import type { NotificationResponse } from 'expo-notifications';
import { useRootNavigationState } from 'expo-router';

import { markOneRead } from '@/data/notifications/supabase';
import { openNotificationLink } from '@/data/notifications/open-notification';

import { Notifications } from './notifications-module';

function handle(response: NotificationResponse): void {
  const data = response.notification.request.content.data as { deepLink?: string; id?: string } | undefined;
  if (data?.id) void markOneRead(data.id);

  openNotificationLink(data?.deepLink);
}

/**
 * Tap-through for OS push notifications — the system-tray equivalent of
 * notifications.tsx's onPressRow. Covers a warm/backgrounded tap (the
 * listener) and a cold start where tapping the notification launched the
 * app (getLastNotificationResponseAsync, checked once the router is ready —
 * calling router.push before expo-router's navigator has mounted is a known
 * flaky failure mode for "deep link on cold start").
 */
export function usePushResponseListener(): void {
  useEffect(() => {
    if (!Notifications) return;
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    return () => sub.remove();
  }, []);

  const navState = useRootNavigationState();
  useEffect(() => {
    const notifications = Notifications;
    if (!notifications || !navState?.key) return;
    // The root Stack resolving (auth) vs (app) is not the same moment the
    // (app) group's own tab navigator has finished mounting underneath it —
    // routerReady here can fire a beat before the link's screen has anywhere
    // real to land, which is what a blank screen on a cold-start tap was.
    // Same fix, same reasoning as `use-push-registration.ts`'s 600ms wait.
    const timer = setTimeout(() => {
      notifications.getLastNotificationResponseAsync()
        .then((response) => {
          if (!response) return;
          handle(response);
        })
        .catch((err) => console.warn('[push] cold-start response check failed', err));
    }, 600);
    return () => clearTimeout(timer);
  }, [navState?.key]);
}
