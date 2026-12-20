import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

export interface ConfirmSheetProps {
  visible: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  /** `danger` for anything that takes access away. */
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  /** Extra content under the text, such as a switch ("Also tell them"). */
  children?: ReactNode;
}

/**
 * The `window.confirm` the web page leans on, as a small box in the middle of the screen: the question, then the two answers as
 * text along the foot, split by a hairline. Every delete and removal in the app asks through it (`ask-confirm.tsx`).
 *
 * A long question (or a large text size) scrolls inside the box instead of running off the screen, and `children` sit under the text.
 */
export function ConfirmSheet({ visible, title, body, confirmLabel, tone = 'danger', busy = false, onCancel, onConfirm, children }: ConfirmSheetProps) {
  const theme = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(0);

  // Mounting is adjusted during render rather than from the effect: by the time
  // an effect ran the sheet would already have missed a frame of its entrance.
  // Unmounting is the opposite — it waits for the exit animation's callback.
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    if (visible) {
      progress.value = withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) });
    } else if (mounted) {
      progress.value = withTiming(0, { duration: 160, easing: Easing.in(Easing.cubic) }, (finished) => {
        if (finished) runOnJS(setMounted)(false);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const cardStyle = useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ translateY: (1 - progress.value) * 22 }] }));

  if (!mounted) return null;

  /** One of the two answers along the foot of the box: text only. */
  const choice = (label: string, color: string, onPress: () => void, disabled?: boolean) => (
    <Pressable
      key={label}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.choice, pressed && { backgroundColor: theme.draftWash }]}
    >
      <Text style={[styles.choiceLabel, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <Modal visible transparent animationType="none" onRequestClose={onCancel} statusBarTranslucent>
      <View style={[styles.root, { padding: 40 }]}>
        <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
          <Pressable style={[StyleSheet.absoluteFill, styles.backdrop]} onPress={onCancel} />
        </Animated.View>

        <Animated.View style={[cardStyle, styles.card, { backgroundColor: theme.background, boxShadow: theme.shadows.floating }]}>
          <View style={{ backgroundColor: theme.surfaceRaised }}>
            <ScrollView style={{ maxHeight: windowHeight * 0.55 }} contentContainerStyle={styles.textWrap} bounces={false}>
              <Text style={[styles.title, { color: theme.textPrimary }]}>{title}</Text>
              <Text style={[styles.body, { color: theme.textSecondary }]}>{body}</Text>
              {children}
            </ScrollView>
            <View style={[styles.buttonRow, { borderTopColor: theme.borderStrong }]}>
              {choice('Cancel', theme.accent, onCancel)}
              <View key="divider" style={[styles.divider, { backgroundColor: theme.borderStrong }]} />
              {choice(busy ? '\u2026' : confirmLabel, tone === 'danger' ? theme.dangerWashText : theme.accent, onConfirm, busy)}
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  backdrop: { backgroundColor: 'rgba(10,21,18,0.6)' },
  card: { width: '100%', maxWidth: 300, borderRadius: 18, overflow: 'hidden' },
  textWrap: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 18, gap: 8 },
  title: { fontFamily: fontFamily.semibold, fontSize: 17, textAlign: 'center' },
  body: { fontSize: 13, lineHeight: 19, textAlign: 'center' },
  buttonRow: { flexDirection: 'row', borderTopWidth: 1 },
  divider: { width: 1 },
  choice: { flex: 1, minHeight: 50, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  choiceLabel: { fontFamily: fontFamily.medium, fontSize: 15 },
});
