import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';

import { BottomSheet } from './bottom-sheet';
import { Icon } from './icon';

export interface SheetOption<T extends string> {
  id: T;
  label: string;
  /** Right-aligned count (rows, unpaid bills…). 0 is shown; omit for none. */
  count?: number;
  /** A line under the label, for choices that need a word of explanation. */
  hint?: string;
  /** Names the heading this option sits under. Options with the same group must be next to each other. */
  group?: string;
}

export interface OptionSheetProps<T extends string> {
  visible: boolean;
  onClose: () => void;
  title: string;
  options: SheetOption<T>[];
  active: T;
  onSelect: (id: T) => void;
}

/**
 * Pick one of several, from a list that is always fully on screen.
 *
 * This is what replaces a row of pills that scrolled sideways: the choices
 * sit under the one control that opens them, grouped under small headings, so
 * nothing is ever hidden off the edge. Used for module sections (Finance has
 * ten) and for filters.
 */
export function OptionSheet<T extends string>({ visible, onClose, title, options, active, onSelect }: OptionSheetProps<T>) {
  const theme = useTheme();

  return (
    <BottomSheet visible={visible} onClose={onClose} title={title} maxHeight={700}>
      <View style={styles.list}>
        {options.map((opt, i) => {
          const on = opt.id === active;
          const heading = opt.group && opt.group !== options[i - 1]?.group ? opt.group : null;
          return (
            <View key={opt.id}>
              {heading ? (
                <Text style={[styles.heading, { color: theme.textSecondary }, i > 0 && styles.headingGap]}>{heading}</Text>
              ) : null}
              <Pressable
                onPress={() => {
                  onSelect(opt.id);
                  onClose();
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={({ pressed }) => [
                  styles.row,
                  { backgroundColor: on ? theme.accentWash : pressed ? theme.draftWash : 'transparent' },
                ]}
              >
                <View style={styles.text}>
                  <Text
                    style={[
                      styles.label,
                      { color: on ? theme.accentWashText : theme.textPrimary, fontFamily: on ? fontFamily.semibold : fontFamily.medium },
                    ]}
                    numberOfLines={1}
                  >
                    {opt.label}
                  </Text>
                  {opt.hint ? <Text style={[styles.hint, { color: theme.textSecondary }]}>{opt.hint}</Text> : null}
                </View>
                {typeof opt.count === 'number' ? (
                  <Text style={[styles.count, tabularNums, { color: on ? theme.accentWashText : theme.textSecondary }]}>{opt.count}</Text>
                ) : null}
                <View style={styles.tick}>{on ? <Icon name="check" size={17} color={theme.accentWashText} /> : null}</View>
              </Pressable>
            </View>
          );
        })}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: 2 },
  // The web's group label: tiny, uppercase, tracked — the one place caps belong.
  heading: {
    fontFamily: fontFamily.semibold,
    fontSize: 11.5,
    letterSpacing: 0.05 * 11.5,
    textTransform: 'uppercase',
    paddingHorizontal: 12,
    paddingBottom: 4,
  },
  headingGap: { paddingTop: 14 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  text: { flex: 1, minWidth: 0, gap: 2, paddingVertical: 4 },
  label: { fontSize: 15 },
  hint: { fontFamily: fontFamily.regular, fontSize: 12.5, lineHeight: 12.5 * 1.35 },
  count: { fontFamily: fontFamily.medium, fontSize: 13 },
  tick: { width: 18, alignItems: 'center' },
});
