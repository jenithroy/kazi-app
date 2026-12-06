import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { useSyncExternalStore } from 'react';

/**
 * Ask for a photo from the camera inside the app.
 *
 * `takePhotoInApp()` opens the full-screen camera (see `components/camera`) and resolves with the local URI of the photo
 * the person kept after cropping it, or null when they back out. `CameraHost`, mounted once at the root, draws it.
 *
 * `inAppCameraAvailable()` says whether this build has the native camera module at all. An installed app built before
 * `expo-camera` was added does not, and loading the module there throws; callers fall back to the phone's own camera app.
 */
let resolver: ((uri: string | null) => void) | null = null;
let open = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

export function inAppCameraAvailable(): boolean {
  return Platform.OS !== 'web' && requireOptionalNativeModule('ExpoCamera') != null;
}

export function takePhotoInApp(): Promise<string | null> {
  // A second request while one is open replaces it; the first caller is told the person backed out.
  resolver?.(null);
  return new Promise((resolve) => {
    resolver = resolve;
    open = true;
    emit();
  });
}

export function finishCamera(uri: string | null) {
  const done = resolver;
  resolver = null;
  open = false;
  emit();
  done?.(uri);
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useCameraOpen(): boolean {
  return useSyncExternalStore(subscribe, () => open, () => open);
}
