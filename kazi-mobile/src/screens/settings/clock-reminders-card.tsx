import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { Icon } from '@/components/ui/icon';
import {
  LEAD_CHOICES,
  setReminderLead,
  useReminderLeads,
  type ReminderLeads,
} from '@/data/attendance/reminder-prefs';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';
import { duration, easeOut } from '@/theme/motion';

const ROWS: { key: keyof ReminderLeads; label: string }[] = [
  { key: 'clockIn', label: 'Clock-in reminder' },
  { key: 'clockOut', label: 'Clock-out reminder' },
];

/**
 * The clock-in and clock-out reminders, shown inside the Notifications card. Each row is its own dropdown: closed it shows
 * the current choice, open it lists every choice. The earliest choice is "At the time", never after the shift time.
 * Each choice is saved on this phone and applied the next time the reminders are set.
 */
export function ClockReminderRows() {
  const leads = useReminderLeads();

  return (
    <View style={styles.stack}>
      {ROWS.map((row) => (
        <ClockReminderRow key={row.key} label={row.label} which={row.key} current={leads[row.key]} />
      ))}
    </View>
  );
}

function ClockReminderRow({
  label,
  which,
  current,
}: {
  label: string;
  which: keyof ReminderLeads;
  current: number | null;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.value = withTiming(open ? 1 : 0, { duration: duration.base, easing: easeOut });
  }, [open, turn]);
  const arrowStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 180}deg` }] }));
  const currentLabel = LEAD_CHOICES.find((c) => c.minutes === current)?.label ?? 'Off';

  return (
    <View style={[styles.row, { borderTopColor: theme.border }]}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={label}
        style={styles.head}
      >
        <Text style={[styles.rowLabel, { color: theme.textPrimary }]}>{label}</Text>
        <View style={styles.headSide}>
          <Text style={[styles.current, { color: theme.textSecondary }]}>{currentLabel}</Text>
          <Animated.View style={arrowStyle}>
            <Icon name="chevron-down" size={18} color={theme.textSecondary} />
          </Animated.View>
        </View>
      </Pressable>

      {open ? (
        <Animated.View entering={FadeIn.duration(duration.base)} exiting={FadeOut.duration(duration.fast)} style={styles.chips}>
          {LEAD_CHOICES.map((c) => {
            const selected = current === c.minutes;
            return (
              <Pressable
                key={String(c.minutes)}
                onPress={() => setReminderLead(which, c.minutes)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${label}: ${c.label}`}
                style={[
                  styles.chip,
                  { borderColor: selected ? theme.accentDeep : theme.border },
                  selected && { backgroundColor: theme.accentDeep },
                ]}
              >
                <Text style={[styles.chipText, { color: selected ? theme.surface : theme.textPrimary }]}>{c.label}</Text>
              </Pressable>
            );
          })}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 0 },
  row: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 11, marginTop: 4 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowLabel: { fontFamily: fontFamily.medium, fontSize: 14 },
  headSide: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  current: { fontFamily: fontFamily.medium, fontSize: 12.5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { fontFamily: fontFamily.medium, fontSize: 12.5 },
});
