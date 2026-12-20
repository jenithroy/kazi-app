import { useEffect, useRef } from 'react';
import type { NotificationResponse } from 'expo-notifications';
import { useRootNavigationState } from 'expo-router';

import { markOneRead } from '@/data/notifications/supabase';
import { openNotificationLink } from '@/data/notifications/open-notification';

import { Notifications } from './notifications-module';

function handle(response: NotificationResponse, onNotificationsScreen: boolean): void {
  const data = response.notification.request.content.data as { deepLink?: unknown; id?: unknown } | undefined;
  if (typeof data?.id === 'string' && data.id) void markOneRead(data.id);

  // A request link (/requests/<uuid>) opens the request sheet, a link the app cannot follow opens the Notifications screen, and
  // everything else is followed as it always was (see openNotificationLink). A deepLink that is not text is no link.
  openNotificationLink(typeof data?.deepLink === 'string' ? data.deepLink : null, { onNotificationsScreen });
}

/** The name of the screen that is showing, found by following the focused route down through the navigators. */
function focusedRouteName(state: unknown): string | undefined {
  let node = state as { index?: number; routes?: { name: string; state?: unknown }[] } | undefined;
  let name: string | undefined;
  while (node?.routes?.length) {
    const route = node.routes[node.index ?? node.routes.length - 1];
    if (!route) break;
    name = route.name;
    node = route.state as typeof node;
  }
  return name;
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
  const navState = useRootNavigationState();

  // Whether the Notifications screen is already the one showing, for a link that only means "go to Notifications". Kept in a ref so
  // the listener, which is registered once, always reads the latest.
  const onNotificationsScreen = useRef(false);
  useEffect(() => {
    onNotificationsScreen.current = focusedRouteName(navState) === 'notifications';
  });

  useEffect(() => {
    if (!Notifications) return;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => handle(response, onNotificationsScreen.current));
    return () => sub.remove();
  }, []);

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
          handle(response, onNotificationsScreen.current);
        })
        .catch((err) => console.warn('[push] cold-start response check failed', err));
    }, 600);
    return () => clearTimeout(timer);
  }, [navState?.key]);
}
