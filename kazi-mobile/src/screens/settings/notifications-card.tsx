import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { Icon } from '@/components/ui/icon';
import { Switch } from '@/components/ui/switch';
import { ClockReminderRows } from './clock-reminders-card';
import {
  NOTIFICATION_KINDS,
  setAllKindsShown,
  setKindShown,
  useKindsOff,
} from '@/data/notifications/preferences';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';
import { duration, easeOut } from '@/theme/motion';

/**
 * Pick which kinds of notification you want. The card is a dropdown: closed it is one line, open it lists every kind with
 * its switch. A switched-off kind is hidden from the Notifications list and the bell's count; it is hidden, not deleted,
 * so switching it back on brings everything back.
 */
export function NotificationsCard() {
  const theme = useTheme();
  const off = useKindsOff();
  const [open, setOpen] = useState(false);
  // Judged from the kinds that exist, so an id stored by an older version cannot throw it off.
  // The arrow turns over while the card grows or shrinks to fit the list, on the app's one ease-out.
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.value = withTiming(open ? 1 : 0, { duration: duration.base, easing: easeOut });
  }, [open, turn]);
  const arrowStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 180}deg` }] }));
  const allOn = NOTIFICATION_KINDS.every((k) => !off.has(k.id));

  return (
    <Animated.View
      layout={LinearTransition.duration(duration.base).easing(easeOut)}
      style={[styles.card, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}
    >
      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel="Notifications"
        style={styles.head}
      >
        <View style={styles.headText}>
          <Text style={[styles.label, { color: theme.textPrimary }]}>Notifications</Text>
        </View>
        <View style={styles.headSide}>
          {open ? (
            <Pressable onPress={() => setAllKindsShown(!allOn)} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.toggleAll, { color: theme.accentDeep }]}>{allOn ? 'Turn all off' : 'Turn all on'}</Text>
            </Pressable>
          ) : null}
          <Animated.View style={arrowStyle}>
            <Icon name="chevron-down" size={20} color={theme.textSecondary} />
          </Animated.View>
        </View>
      </Pressable>

      {open ? (
        <Animated.View entering={FadeIn.duration(duration.base)} exiting={FadeOut.duration(duration.fast)}>
          {NOTIFICATION_KINDS.map((k) => {
            const on = !off.has(k.id);
            return (
              <View key={k.id} style={[styles.row, { borderTopColor: theme.border }]}>
                <View style={styles.rowText}>
                  <Text style={[styles.rowLabel, { color: theme.textPrimary }]}>{k.label}</Text>
                  <Text style={[styles.meta, { color: theme.textSecondary }]}>{k.hint}</Text>
                </View>
                <Switch value={on} onValueChange={() => setKindShown(k.id, !on)} />
              </View>
            );
          })}
          <ClockReminderRows />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, padding: 15, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  headText: { flex: 1, gap: 3 },
  // "Turn all off" on top, the arrow under it, both on the right.
  headSide: { alignItems: 'flex-end', gap: 8 },
  label: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  toggleAll: { fontFamily: fontFamily.semibold, fontSize: 12.5 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontFamily: fontFamily.medium, fontSize: 14 },
  meta: { fontSize: 12, lineHeight: 12 * 1.4 },
});
