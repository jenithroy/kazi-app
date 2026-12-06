import { useCameraOpen, finishCamera } from '@/lib/camera/request';

/**
 * Draws the in-app camera when something asks for a photo. Mounted once at the root, beside the other hosts.
 *
 * The camera screen is required only now, when it is wanted: `expo-camera` throws on import in a build that does not
 * contain its native module, and nothing asks for the screen unless `inAppCameraAvailable()` said it is there.
 */
export function CameraHost() {
  const open = useCameraOpen();
  if (!open) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded on demand, see above
  const { CameraCapture } = require('./camera-capture') as typeof import('./camera-capture');
  return <CameraCapture onDone={finishCamera} />;
}
