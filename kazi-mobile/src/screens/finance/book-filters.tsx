import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

type Choice<T extends string> = { value: T; label: string };

/** One chip, filled when it is the chosen one. */
function Chip<T extends string>({ item, on, onPress }: { item: Choice<T>; on: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[
        styles.chip,
        { backgroundColor: on ? theme.selectedSurface : theme.surface, borderColor: on ? theme.selectedBorder : theme.border },
      ]}
    >
      <Text style={[styles.chipText, { color: on ? theme.selectedText : theme.textSecondary }]}>{item.label}</Text>
    </Pressable>
  );
}

/** One choice among a few: a row of chips that wraps. Used by the book filters, which read the same as the website's. */
export function BookChips<T extends string>({
  items,
  value,
  onChange,
}: {
  items: readonly Choice<T>[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.chipRow}>
      {items.map((item) => (
        <Chip key={item.value} item={item} on={item.value === value} onPress={() => onChange(item.value)} />
      ))}
    </View>
  );
}

/**
 * One choice among many (accounts, people), in a single row that scrolls sideways so a long list stays one line tall: the website
 * offers these in a drop-down.
 */
export function ChipScroll<T extends string>({
  items,
  value,
  onChange,
}: {
  items: readonly Choice<T>[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollRow}>
      {items.map((item) => (
        <Chip key={item.value} item={item} on={item.value === value} onPress={() => onChange(item.value)} />
      ))}
    </ScrollView>
  );
}

/**
 * A smallest and a largest amount, as the website's range filter reads them: both ends inclusive, a blank end means no limit,
 * and a row with no amount does not pass once either end is set.
 */
export function AmountRange({
  min,
  max,
  onMin,
  onMax,
}: {
  min: string;
  max: string;
  onMin: (v: string) => void;
  onMax: (v: string) => void;
}) {
  const theme = useTheme();
  const field = (value: string, onChange: (v: string) => void, placeholder: string, label: string) => (
    <TextInput
      accessibilityLabel={label}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={theme.textSecondary}
      keyboardType="numeric"
      style={[styles.input, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.surface }]}
    />
  );
  return (
    <View style={styles.rangeRow}>
      <Text style={[styles.rangeLabel, { color: theme.textSecondary }]}>Amount (NPR)</Text>
      {field(min, onMin, 'From', 'Smallest amount')}
      {field(max, onMax, 'To', 'Largest amount')}
    </View>
  );
}

const styles = StyleSheet.create({
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  scrollRow: { flexDirection: 'row', gap: 7, paddingRight: 4 },
  chip: { height: 30, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontFamily: fontFamily.semibold, fontSize: 12 },
  rangeRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
  rangeLabel: { fontFamily: fontFamily.medium, fontSize: 11.5, marginRight: 2 },
  input: { height: 34, width: 96, borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, fontSize: 12.5 },
});
