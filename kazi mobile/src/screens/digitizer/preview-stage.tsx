/* eslint-disable react-hooks/immutability -- Reanimated shared values are written from gestures and effects by design; the rule reads them as React state. */
import { useEffect } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Button } from '@/components/ui/button';
import { GlassPane } from '@/components/ui/glass-pane';
import { Icon } from '@/components/ui/icon';
import { Spinner } from '@/components/ui/spinner';
import type { DesignView } from '@/lib/embroidery/types';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

export interface PreviewStageProps {
  view: DesignView | null;
  /** What the engine is doing right now, or null when it is idle. */
  stage: string | null;
  error: string | null;
  onDismissError: () => void;
  ready: boolean;
  failed: string | null;
  onAddPicture: () => void;
  onAddText: () => void;
  onOpenColours: () => void;
}

const MAX_ZOOM = 6;

/**
 * The stitched design, on its cloth, as the website draws it (thread by thread). Pinch and drag to look closer; two taps go
 * back to the whole design. Before there is a design it says how to start.
 */
export function PreviewStage({ view, stage, error, onDismissError, ready, failed, onAddPicture, onAddText, onOpenColours }: PreviewStageProps) {
  const theme = useTheme();
  const preview = view?.preview ?? null;
  // White letters on a cream cloth are not stitched (the cloth shows through). The website says so in its panel; here it is on
  // the picture, where the missing letters are noticed.
  const leftOut = view?.mode === 'picture' ? view.palette.filter((p) => p.sameAsCloth && p.skipped && !p.background) : [];

  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const width = useSharedValue(0);
  const height = useSharedValue(0);

  // A new picture of the design starts at the whole design.
  useEffect(() => {
    scale.value = 1;
    x.value = 0;
    y.value = 0;
  }, [preview?.url, scale, x, y]);

  const clampTo = (value: number, size: number, k: number) => {
    'worklet';
    const limit = (size * (k - 1)) / 2;
    return Math.min(limit, Math.max(-limit, value));
  };

  const pinch = Gesture.Pinch()
    .onStart(() => {
      startScale.value = scale.value;
    })
    .onUpdate((e) => {
      const k = Math.min(MAX_ZOOM, Math.max(1, startScale.value * e.scale));
      scale.value = k;
      x.value = clampTo(x.value, width.value, k);
      y.value = clampTo(y.value, height.value, k);
    });
  const pan = Gesture.Pan()
    .onStart(() => {
      startX.value = x.value;
      startY.value = y.value;
    })
    .onUpdate((e) => {
      x.value = clampTo(startX.value + e.translationX, width.value, scale.value);
      y.value = clampTo(startY.value + e.translationY, height.value, scale.value);
    });
  const twice = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      const next = scale.value > 1.05 ? 1 : 2.5;
      scale.value = withTiming(next, { duration: 200 });
      if (next === 1) {
        x.value = withTiming(0, { duration: 200 });
        y.value = withTiming(0, { duration: 200 });
      }
    });
  const gesture = Gesture.Simultaneous(pinch, pan, twice);

  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <GlassPane shadow="card" radius={22} style={[styles.pane, preview ? { backgroundColor: view?.fabricColor } : null]}>
      {preview ? (
        <GestureDetector gesture={gesture}>
          <Animated.View
            style={styles.fill}
            onLayout={(e) => {
              width.value = e.nativeEvent.layout.width;
              height.value = e.nativeEvent.layout.height;
            }}
          >
            <Animated.View style={[styles.fill, imageStyle]}>
              <Image source={{ uri: preview.url }} resizeMode="contain" style={styles.fill} accessibilityLabel="The stitched design" />
            </Animated.View>
          </Animated.View>
        </GestureDetector>
      ) : (
        <View style={styles.empty}>
          <View style={[styles.emptyIcon, { backgroundColor: theme.accentWash }]}>
            <Icon name="pen-tool" size={22} color={theme.accentWashText} />
          </View>
          <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>Make a machine file</Text>
          <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
            Choose the picture the client sent, or type some words. You get stitches you can save as DST and send to the machine.
          </Text>
          {failed ? (
            <Text style={[styles.emptyText, { color: theme.dangerWashText }]}>{failed}</Text>
          ) : (
            <View style={styles.emptyButtons}>
              <View style={styles.emptyButton}>
                <Button label="Choose a picture" onPress={onAddPicture} disabled={!ready || stage !== null} fullWidth />
              </View>
              <View style={styles.emptyButton}>
                <Button label="Type text" variant="secondary" onPress={onAddText} disabled={!ready || stage !== null} fullWidth />
              </View>
            </View>
          )}
          {!ready && !failed ? <Text style={[styles.emptyText, { color: theme.textSecondary }]}>Starting the stitch engine…</Text> : null}
        </View>
      )}

      {view ? (
        <View style={styles.hoopChip} pointerEvents="none">
          <GlassPane tone="strong" shadow="none" radius={999} style={styles.chip}>
            <Text style={[styles.chipText, { color: theme.textSecondary }]}>
              {view.hoop.w} × {view.hoop.h} mm hoop
            </Text>
          </GlassPane>
        </View>
      ) : null}

      {stage ? (
        <View style={styles.busy} pointerEvents="none">
          <GlassPane tone="strong" shadow="floating" radius={999} style={styles.busyChip}>
            <Spinner size={15} color={theme.accent} trackColor={theme.border} />
            <Text style={[styles.chipText, { color: theme.textPrimary }]}>{stage}</Text>
          </GlassPane>
        </View>
      ) : null}

      {leftOut.length > 0 && !error ? (
        <View style={styles.error}>
          <Pressable onPress={onOpenColours} accessibilityRole="button">
            <GlassPane tone="strong" shadow="floating" radius={16} style={styles.errorCard}>
              <Icon name="eye-off" size={16} color={theme.textSecondary} />
              <Text style={[styles.errorText, { color: theme.textPrimary }]}>
                {leftOut.map((p) => p.name).join(', ')} looks like the cloth, so it is not stitched. Tap to change.
              </Text>
              <Icon name="chevron-right" size={16} color={theme.textSecondary} />
            </GlassPane>
          </Pressable>
        </View>
      ) : null}

      {error ? (
        <View style={styles.error}>
          <GlassPane tone="terra" shadow="floating" radius={16} style={styles.errorCard}>
            <Icon name="alert-triangle" size={16} color={theme.dangerWashText} />
            <Text style={[styles.errorText, { color: theme.dangerWashText }]}>{error}</Text>
            <Pressable onPress={onDismissError} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dismiss">
              <Icon name="x" size={16} color={theme.dangerWashText} />
            </Pressable>
          </GlassPane>
        </View>
      ) : null}
    </GlassPane>
  );
}

const styles = StyleSheet.create({
  pane: { flex: 1, overflow: 'hidden' },
  fill: { flex: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  emptyIcon: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontFamily: fontFamily.semibold, fontSize: 18, letterSpacing: -0.015 * 18 },
  emptyText: { fontFamily: fontFamily.regular, fontSize: 13.5, lineHeight: 13.5 * 1.45, textAlign: 'center', maxWidth: 300 },
  emptyButtons: { alignSelf: 'stretch', gap: 10, marginTop: 8 },
  emptyButton: { alignSelf: 'stretch' },
  hoopChip: { position: 'absolute', left: 12, top: 12 },
  chip: { paddingHorizontal: 10, height: 26, justifyContent: 'center' },
  chipText: { fontFamily: fontFamily.medium, fontSize: 12 },
  busy: { position: 'absolute', left: 0, right: 0, top: 12, alignItems: 'center' },
  busyChip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, height: 34 },
  error: { position: 'absolute', left: 12, right: 12, bottom: 12 },
  errorCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12 },
  errorText: { flex: 1, fontFamily: fontFamily.medium, fontSize: 13, lineHeight: 13 * 1.4 },
});
