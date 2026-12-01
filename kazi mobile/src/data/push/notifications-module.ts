/**
 * The `expo-notifications` module, or `null` where it cannot load.
 *
 * Android Expo Go has had no push support since SDK 53, and the module throws
 * the moment it is imported there — which takes the whole root layout down, so
 * the app never renders. Every other place (a real build, a development build,
 * iOS Expo Go, web) gets the real module. Callers treat `null` as "no push
 * here" and do nothing.
 *
 * Import `expo-notifications` through this file, never directly; types alone
 * (`import type`) are fine because they are erased.
 */
import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';

type NotificationsModule = typeof import('expo-notifications');

const inAndroidExpoGo =
  Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export const Notifications: NotificationsModule | null = inAndroidExpoGo
  ? null
  : (require('expo-notifications') as NotificationsModule);
