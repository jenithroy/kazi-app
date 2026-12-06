import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type CameraType, type FlashMode } from 'expo-camera';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/icon';
import { fontFamily } from '@/theme';

import { CropEditor } from './crop-editor';

export interface CameraCaptureProps {
  /** The kept photo's local URI, or null when the person backs out. */
  onDone: (uri: string | null) => void;
}

const FLASH_CYCLE: FlashMode[] = ['off', 'auto', 'on'];
const FLASH_LABEL: Record<FlashMode, string> = { off: 'Flash off', auto: 'Flash auto', on: 'Flash on', screen: 'Flash' };

/**
 * The camera, inside the app: a live preview with rounded top corners, a back button, the shutter in the middle and a
 * flip button, with the flash on the preview. After the shutter the photo opens in the crop screen, where it can be
 * cropped, retaken or kept. It is always dark, whatever the app's theme: a bright screen around a viewfinder spoils it.
 */
export function CameraCapture({ onDone }: CameraCaptureProps) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const askable = permission && !permission.granted && permission.canAskAgain;
  useEffect(() => {
    if (askable) void requestPermission();
  }, [askable, requestPermission]);

  const take = async () => {
    if (busy || !ready || !cameraRef.current) return;
    setBusy(true);
    setError(null);
    try {
      const picture = await cameraRef.current.takePictureAsync({ quality: 1 });
      setShot(picture.uri);
    } catch {
      setError('The photo could not be taken. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const cycleFlash = () => setFlash((f) => FLASH_CYCLE[(FLASH_CYCLE.indexOf(f) + 1) % FLASH_CYCLE.length]!);

  return (
    <Modal visible animationType="slide" statusBarTranslucent onRequestClose={() => (shot ? setShot(null) : onDone(null))}>
      <GestureHandlerRootView style={styles.root}>
        {shot ? (
          <CropEditor uri={shot} onRetake={() => setShot(null)} onDone={onDone} />
        ) : (
          <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
            {permission?.granted ? (
              <View style={styles.preview}>
                <CameraView
                  ref={cameraRef}
                  style={StyleSheet.absoluteFill}
                  facing={facing}
                  flash={flash}
                  onCameraReady={() => setReady(true)}
                />
                <Pressable onPress={cycleFlash} accessibilityRole="button" accessibilityLabel={FLASH_LABEL[flash]} style={styles.flash} hitSlop={8}>
                  <Icon name={flash === 'off' ? 'zap-off' : 'zap'} size={16} color="#FFFFFF" />
                  <Text style={styles.flashText}>{flash === 'off' ? 'Off' : flash === 'auto' ? 'Auto' : 'On'}</Text>
                </Pressable>
                {error ? <Text style={styles.error}>{error}</Text> : null}
              </View>
            ) : (
              <View style={[styles.preview, styles.center]}>
                {permission && !permission.canAskAgain ? (
                  <>
                    <Text style={styles.message}>Kazi needs permission to use your camera.</Text>
                    <Pressable onPress={() => void Linking.openSettings()} style={styles.settingsBtn} accessibilityRole="button">
                      <Text style={styles.settingsText}>Open settings</Text>
                    </Pressable>
                  </>
                ) : (
                  <ActivityIndicator color="#FFFFFF" />
                )}
              </View>
            )}

            <View style={[styles.controls, { paddingBottom: insets.bottom + 18 }]} pointerEvents="box-none">
              <Pressable onPress={() => onDone(null)} accessibilityRole="button" accessibilityLabel="Back" style={styles.side}>
                <Icon name="chevron-left" size={24} color="#FFFFFF" />
              </Pressable>
              <Pressable
                onPress={take}
                disabled={busy || !ready || !permission?.granted}
                accessibilityRole="button"
                accessibilityLabel="Take photo"
                style={[styles.shutterRing, (busy || !ready) && styles.dim]}
              >
                {busy ? <ActivityIndicator color="#000000" /> : <View style={styles.shutter} />}
              </Pressable>
              <Pressable
                onPress={() => {
                  setReady(false);
                  setFacing((f) => (f === 'back' ? 'front' : 'back'));
                }}
                accessibilityRole="button"
                accessibilityLabel="Switch camera"
                style={styles.side}
              >
                <Icon name="refresh-cw" size={20} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
        )}
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  preview: { flex: 1, borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: 'hidden', backgroundColor: '#111111' },
  center: { alignItems: 'center', justifyContent: 'center', gap: 16, paddingHorizontal: 32 },
  flash: {
    position: 'absolute',
    top: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  flashText: { color: '#FFFFFF', fontFamily: fontFamily.semibold, fontSize: 12.5 },
  error: { position: 'absolute', top: 64, alignSelf: 'center', color: '#FFFFFF', fontFamily: fontFamily.medium, fontSize: 13 },
  message: { color: '#FFFFFF', fontFamily: fontFamily.medium, fontSize: 15, textAlign: 'center' },
  settingsBtn: { height: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: '#FFFFFF', justifyContent: 'center' },
  settingsText: { color: '#000000', fontFamily: fontFamily.semibold, fontSize: 14 },
  controls: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingTop: 12,
  },
  side: { width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  shutterRing: {
    width: 82,
    height: 82,
    borderRadius: 41,
    borderWidth: 4,
    borderColor: 'rgba(255,255,255,0.85)',
    backgroundColor: 'rgba(0,0,0,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutter: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#FFFFFF' },
  dim: { opacity: 0.6 },
});
