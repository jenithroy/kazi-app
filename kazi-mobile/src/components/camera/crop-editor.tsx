/* eslint-disable react-hooks/immutability -- the frame is kept in Reanimated shared values, which are written to by design */
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { fontFamily } from '@/theme';

export interface CropEditorProps {
  uri: string;
  onRetake: () => void;
  /** The kept photo (cropped, or whole if the frame was left alone). */
  onDone: (uri: string) => void;
}

interface Base {
  uri: string;
  width: number;
  height: number;
}

const MIN = 64;
/** Room around the picture, so the corner handles are never at the edge of the screen. */
const PAD = 26;
const HANDLE = 44;
const KEEP_QUALITY = 0.95;

const RATIOS = [
  { id: 'free', label: 'Free', value: 0 },
  { id: 'square', label: '1:1', value: 1 },
  { id: '4:3', label: '4:3', value: 4 / 3 },
  { id: '3:4', label: '3:4', value: 3 / 4 },
] as const;

type Corner = 'tl' | 'tr' | 'bl' | 'br';
const CORNERS: Corner[] = ['tl', 'tr', 'bl', 'br'];

/**
 * Crop a photo that was just taken. The picture is drawn as large as fits, with a frame over it: drag the frame to move
 * it, drag a corner to resize it (free, or held to a ratio picked below). "Use photo" keeps what is inside the frame;
 * "Retake" goes back to the camera. The frame starts around the whole picture, so keeping it without touching anything
 * keeps the photo as it was taken.
 */
export function CropEditor({ uri, onRetake, onDone }: CropEditorProps) {
  const insets = useSafeAreaInsets();
  const [base, setBase] = useState<Base | null>(null);
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const [ratio, setRatioState] = useState<(typeof RATIOS)[number]['id']>('free');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  // Frame, in the picture's own box (0..bw, 0..bh). Shared values so the gestures run on the UI thread.
  const bw = useSharedValue(0);
  const bh = useSharedValue(0);
  const rx = useSharedValue(0);
  const ry = useSharedValue(0);
  const rw = useSharedValue(0);
  const rh = useSharedValue(0);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);
  const sw = useSharedValue(0);
  const sh = useSharedValue(0);
  const lock = useSharedValue(0); // 0 = free, otherwise width / height

  // Read the picture once: the camera's file may carry a rotation flag, and the crop is worked out on the rotated picture.
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const rendered = await ImageManipulator.manipulate(uri).renderAsync();
        const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: KEEP_QUALITY });
        if (live) setBase({ uri: saved.uri, width: saved.width, height: saved.height });
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [uri]);

  // The picture's box: as large as fits in the area, centred.
  const box = useMemo(() => {
    if (!base || !area) return null;
    const maxW = Math.max(area.w - PAD * 2, 1);
    const maxH = Math.max(area.h - PAD * 2, 1);
    const scale = Math.min(maxW / base.width, maxH / base.height);
    return { w: base.width * scale, h: base.height * scale, scale };
  }, [base, area]);

  useEffect(() => {
    if (!box) return;
    bw.value = box.w;
    bh.value = box.h;
    rx.value = 0;
    ry.value = 0;
    rw.value = box.w;
    rh.value = box.h;
  }, [box, bw, bh, rx, ry, rw, rh]);

  const pickRatio = (id: (typeof RATIOS)[number]['id']) => {
    if (!box) return;
    setRatioState(id);
    const value = RATIOS.find((r) => r.id === id)!.value;
    lock.value = value;
    if (value === 0) return;
    // The largest frame of that shape that fits, centred.
    let w = box.w;
    let h = w / value;
    if (h > box.h) {
      h = box.h;
      w = h * value;
    }
    const config = { duration: 180 };
    rx.value = withTiming((box.w - w) / 2, config);
    ry.value = withTiming((box.h - h) / 2, config);
    rw.value = withTiming(w, config);
    rh.value = withTiming(h, config);
  };

  const move = Gesture.Pan()
    .onStart(() => {
      sx.value = rx.value;
      sy.value = ry.value;
    })
    .onUpdate((e) => {
      rx.value = Math.min(Math.max(sx.value + e.translationX, 0), bw.value - rw.value);
      ry.value = Math.min(Math.max(sy.value + e.translationY, 0), bh.value - rh.value);
    });

  const corner = (c: Corner) =>
    Gesture.Pan()
      .onStart(() => {
        sx.value = rx.value;
        sy.value = ry.value;
        sw.value = rw.value;
        sh.value = rh.value;
      })
      .onUpdate((e) => {
        const left = c === 'tl' || c === 'bl';
        const top = c === 'tl' || c === 'tr';
        // The opposite corner stays where it is.
        const ax = left ? sx.value + sw.value : sx.value;
        const ay = top ? sy.value + sh.value : sy.value;
        const movedX = (left ? sx.value : sx.value + sw.value) + e.translationX;
        const movedY = (top ? sy.value : sy.value + sh.value) + e.translationY;
        const roomW = left ? ax : bw.value - ax;
        const roomH = top ? ay : bh.value - ay;
        let w = left ? ax - movedX : movedX - ax;
        let h = top ? ay - movedY : movedY - ay;
        if (lock.value > 0) {
          const maxW = Math.min(roomW, roomH * lock.value);
          w = Math.min(Math.max(w, MIN), Math.max(maxW, MIN));
          h = w / lock.value;
        } else {
          w = Math.min(Math.max(w, MIN), Math.max(roomW, MIN));
          h = Math.min(Math.max(h, MIN), Math.max(roomH, MIN));
        }
        rx.value = left ? ax - w : ax;
        ry.value = top ? ay - h : ay;
        rw.value = w;
        rh.value = h;
      });

  const frameStyle = useAnimatedStyle(() => ({ left: rx.value, top: ry.value, width: rw.value, height: rh.value }));
  const dimTop = useAnimatedStyle(() => ({ left: 0, top: 0, width: bw.value, height: ry.value }));
  const dimBottom = useAnimatedStyle(() => ({ left: 0, top: ry.value + rh.value, width: bw.value, height: bh.value - ry.value - rh.value }));
  const dimLeft = useAnimatedStyle(() => ({ left: 0, top: ry.value, width: rx.value, height: rh.value }));
  const dimRight = useAnimatedStyle(() => ({ left: rx.value + rw.value, top: ry.value, width: bw.value - rx.value - rw.value, height: rh.value }));
  const tl = useAnimatedStyle(() => ({ left: rx.value - HANDLE / 2, top: ry.value - HANDLE / 2 }));
  const tr = useAnimatedStyle(() => ({ left: rx.value + rw.value - HANDLE / 2, top: ry.value - HANDLE / 2 }));
  const bl = useAnimatedStyle(() => ({ left: rx.value - HANDLE / 2, top: ry.value + rh.value - HANDLE / 2 }));
  const br = useAnimatedStyle(() => ({ left: rx.value + rw.value - HANDLE / 2, top: ry.value + rh.value - HANDLE / 2 }));
  const handleStyle: Record<Corner, typeof tl> = { tl, tr, bl, br };

  const keep = async () => {
    if (!base || !box || saving) return;
    setSaving(true);
    try {
      const k = 1 / box.scale;
      const originX = Math.max(0, Math.round(rx.value * k));
      const originY = Math.max(0, Math.round(ry.value * k));
      const width = Math.min(base.width - originX, Math.max(1, Math.round(rw.value * k)));
      const height = Math.min(base.height - originY, Math.max(1, Math.round(rh.value * k)));
      const whole = originX === 0 && originY === 0 && width >= base.width - 1 && height >= base.height - 1;
      if (whole) {
        onDone(base.uri);
        return;
      }
      const cropped = await ImageManipulator.manipulate(base.uri).crop({ originX, originY, width, height }).renderAsync();
      const saved = await cropped.saveAsync({ format: SaveFormat.JPEG, compress: KEEP_QUALITY });
      onDone(saved.uri);
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
      <View style={styles.area} onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {failed ? (
          <Text style={styles.message}>That photo could not be opened. Retake it.</Text>
        ) : box && base ? (
          <View style={{ width: box.w, height: box.h }}>
            <Image source={{ uri: base.uri }} style={StyleSheet.absoluteFill} resizeMode="stretch" />
            <Animated.View pointerEvents="none" style={[styles.dim, dimTop]} />
            <Animated.View pointerEvents="none" style={[styles.dim, dimBottom]} />
            <Animated.View pointerEvents="none" style={[styles.dim, dimLeft]} />
            <Animated.View pointerEvents="none" style={[styles.dim, dimRight]} />
            <GestureDetector gesture={move}>
              <Animated.View style={[styles.frame, frameStyle]}>
                <View pointerEvents="none" style={[styles.gridV, { left: '33.33%' }]} />
                <View pointerEvents="none" style={[styles.gridV, { left: '66.66%' }]} />
                <View pointerEvents="none" style={[styles.gridH, { top: '33.33%' }]} />
                <View pointerEvents="none" style={[styles.gridH, { top: '66.66%' }]} />
              </Animated.View>
            </GestureDetector>
            {CORNERS.map((c) => (
              <GestureDetector key={c} gesture={corner(c)}>
                <Animated.View style={[styles.handle, handleStyle[c]]}>
                  <View style={[styles.bracket, c === 'tl' && styles.tl, c === 'tr' && styles.tr, c === 'bl' && styles.bl, c === 'br' && styles.br]} />
                </Animated.View>
              </GestureDetector>
            ))}
          </View>
        ) : (
          <ActivityIndicator color="#FFFFFF" />
        )}
      </View>

      <View style={styles.ratios}>
        {RATIOS.map((r) => {
          const on = r.id === ratio;
          return (
            <Pressable
              key={r.id}
              onPress={() => pickRatio(r.id)}
              disabled={!box}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{r.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.bar, { paddingBottom: insets.bottom + 16 }]}>
        <Pressable onPress={onRetake} accessibilityRole="button" style={styles.retake}>
          <Text style={styles.retakeText}>Retake</Text>
        </Pressable>
        <Pressable onPress={keep} disabled={!box || saving} accessibilityRole="button" style={[styles.use, (!box || saving) && styles.dim]}>
          {saving ? <ActivityIndicator color="#000000" /> : <Text style={styles.useText}>Use photo</Text>}
        </Pressable>
      </View>
    </View>
  );
}

const BRACKET = 26;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  area: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: PAD },
  message: { color: '#FFFFFF', fontFamily: fontFamily.medium, fontSize: 15, textAlign: 'center' },
  dim: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.62)' },
  frame: { position: 'absolute', borderWidth: 1.5, borderColor: '#FFFFFF' },
  gridV: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.55)' },
  gridH: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.55)' },
  handle: { position: 'absolute', width: HANDLE, height: HANDLE, alignItems: 'center', justifyContent: 'center' },
  bracket: { position: 'absolute', width: BRACKET, height: BRACKET, borderColor: '#FFFFFF' },
  tl: { top: HANDLE / 2 - 3, left: HANDLE / 2 - 3, borderTopWidth: 4, borderLeftWidth: 4 },
  tr: { top: HANDLE / 2 - 3, right: HANDLE / 2 - 3, borderTopWidth: 4, borderRightWidth: 4 },
  bl: { bottom: HANDLE / 2 - 3, left: HANDLE / 2 - 3, borderBottomWidth: 4, borderLeftWidth: 4 },
  br: { bottom: HANDLE / 2 - 3, right: HANDLE / 2 - 3, borderBottomWidth: 4, borderRightWidth: 4 },
  ratios: { flexDirection: 'row', justifyContent: 'center', gap: 10, paddingVertical: 10 },
  chip: { height: 36, minWidth: 56, paddingHorizontal: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: '#FFFFFF' },
  chipText: { color: '#FFFFFF', fontFamily: fontFamily.medium, fontSize: 13 },
  chipTextOn: { color: '#000000', fontFamily: fontFamily.semibold },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingTop: 6, gap: 16 },
  retake: { height: 52, paddingHorizontal: 22, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.12)', justifyContent: 'center' },
  retakeText: { color: '#FFFFFF', fontFamily: fontFamily.semibold, fontSize: 15 },
  use: { flex: 1, height: 52, borderRadius: 26, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  useText: { color: '#000000', fontFamily: fontFamily.semibold, fontSize: 15 },
});
