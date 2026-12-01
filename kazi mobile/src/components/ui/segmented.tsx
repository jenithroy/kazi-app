import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** A small count beside the label (e.g. unpaid bills). Omit, or 0, for none. */
  count?: number;
}

export interface SegmentedProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Each option takes an equal share of the row instead of hugging its label. */
  fill?: boolean;
}

/**
 * Would these labels sit side by side on a phone-width row without being cut
 * off? The segments are equal width, so the longest label sets the width of
 * all of them: about 7pt a character at 12.5px semibold, plus the segment's
 * own padding, inside the ~346pt a 390pt phone has left after its side margins.
 * Four segments hold labels up to nine characters ("Pending 3"), three up to
 * thirteen. Past that, use a `SwitcherButton`: a row that scrolls sideways hides half of its
 * own options, and one that squeezes cuts them off.
 */
export function fitsOnARow(labels: string[]): boolean {
  const n = labels.length;
  if (n < 2 || n > 4) return false;
  const longest = Math.max(...labels.map((l) => l.length));
  return n * (longest * 7 + 16) + 3 * (n - 1) + 6 <= 346;
}

/**
 * The pill-track segmented control: a recessed well with the active option
 * lifted onto a pane of glass. It is for a handful of short choices that fit on
 * one row — anything longer belongs in a `SwitcherButton`, because a row that
 * scrolls sideways hides half of its own options.
 */
export function Segmented<T extends string>({ options, value, onChange, fill = false }: SegmentedProps<T>) {
  const theme = useTheme();

  return (
    <View style={[styles.track, fill && styles.trackFill, { backgroundColor: theme.draftWash }]}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChange(opt.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[
              styles.item,
              fill && styles.itemFill,
              active && {
                backgroundColor: theme.segmentSurface,
                borderColor: theme.segmentBorder,
                boxShadow:
                  theme.scheme === 'light'
                    ? '0 1px 2px rgba(15,46,34,0.10), 0 4px 10px -5px rgba(15,46,34,0.28)'
                    : undefined,
              },
            ]}
          >
            <Text
              style={[styles.text, { color: active ? theme.segmentText : theme.textSecondary }]}
              numberOfLines={1}
            >
              {opt.label}
            </Text>
            {opt.count ? (
              <Text style={[styles.count, { color: active ? theme.segmentText : theme.textSecondary }]}>{opt.count}</Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 13, padding: 3, gap: 3 },
  trackFill: { alignSelf: 'stretch' },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  itemFill: { flex: 1, minWidth: 0, paddingHorizontal: 6 },
  text: { fontFamily: fontFamily.semibold, fontSize: 12.5, flexShrink: 1 },
  // 0.7 on top of the secondary colour measured 2.8:1 on the light track; 0.9 keeps it quieter than the label without losing it.
  count: { fontFamily: fontFamily.medium, fontSize: 11.5, opacity: 0.9 },
});
