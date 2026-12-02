import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';

import { Icon, type IconName } from './icon';

export interface SwitcherButtonProps {
  /** What is being chosen — "Section", "Filter". Shown small, before the value. */
  label: string;
  /** What is chosen right now. */
  value: string;
  count?: number;
  icon?: IconName;
  /** Lit when something other than the default is chosen (an active filter). */
  lit?: boolean;
  onPress: () => void;
}

/**
 * The one control that stands in for a long row of pills: a glass bar that says
 * what is showing and opens the full list on a press. It never scrolls and
 * never hides a choice off the edge of the screen — the choices live in an
 * `OptionSheet`.
 */
export function SwitcherButton({ label, value, count, icon, lit = false, onPress }: SwitcherButtonProps) {
  const theme = useTheme();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      style={({ pressed }) => [
        styles.bar,
        {
          backgroundColor: lit ? theme.accentWash : theme.surface,
          boxShadow: theme.shadows.card,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      {icon ? <Icon name={icon} size={16} color={lit ? theme.accentWashText : theme.textSecondary} /> : null}
      <Text style={[styles.label, { color: theme.textSecondary }]}>{label}</Text>
      <Text style={[styles.value, { color: lit ? theme.accentWashText : theme.textPrimary }]} numberOfLines={1}>
        {value}
      </Text>
      {typeof count === 'number' && count > 0 ? (
        <View style={[styles.count, { backgroundColor: theme.draftWash }]}>
          <Text style={[styles.countText, tabularNums, { color: theme.textSecondary }]}>{count}</Text>
        </View>
      ) : null}
      <View style={styles.spacer} />
      <Icon name="chevron-down" size={17} color={theme.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 14 },
  label: { fontFamily: fontFamily.medium, fontSize: 12.5 },
  value: { fontFamily: fontFamily.semibold, fontSize: 14.5, flexShrink: 1 },
  count: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  countText: { fontFamily: fontFamily.semibold, fontSize: 11.5 },
  spacer: { flex: 1 },
});
