import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/icon';
import { Switch } from '@/components/ui/switch';
import { fontFamily, tabularNums } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

/**
 * The few controls the Digitizer's sheets are made of. Every one of them is on screen in full: no row scrolls sideways, and a
 * choice from many wraps onto the next line instead.
 */

export function Section({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      {title ? <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>{title}</Text> : null}
      {children}
      {hint ? <Text style={[styles.hint, { color: theme.textSecondary }]}>{hint}</Text> : null}
    </View>
  );
}

export interface ChipOption<T extends string | number> {
  value: T;
  label: string;
}

/** One choice out of several, as chips that wrap. */
export function ChipGrid<T extends string | number>({
  options,
  value,
  onChange,
  disabled = false,
}: {
  options: ChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={styles.chips}>
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={String(option.value)}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: on, disabled }}
            style={[
              styles.chip,
              { backgroundColor: on ? theme.selectedSurface : theme.surface, borderColor: on ? theme.selectedBorder : theme.border },
              disabled && styles.disabled,
            ]}
          >
            <Text style={[styles.chipText, { color: on ? theme.selectedText : theme.textPrimary }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A choice from a list, one row each, with a tick on the current one. */
export function RadioRow({
  label,
  hint,
  selected,
  onPress,
  disabled = false,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        styles.radio,
        { backgroundColor: selected ? theme.accentWash : pressed ? theme.draftWash : 'transparent' },
        disabled && styles.disabled,
      ]}
    >
      <View style={styles.radioText}>
        <Text style={[styles.radioLabel, { color: selected ? theme.accentWashText : theme.textPrimary, fontFamily: selected ? fontFamily.semibold : fontFamily.medium }]}>
          {label}
        </Text>
        {hint ? <Text style={[styles.hint, { color: theme.textSecondary }]}>{hint}</Text> : null}
      </View>
      <View style={styles.tick}>{selected ? <Icon name="check" size={17} color={theme.accentWashText} /> : null}</View>
    </Pressable>
  );
}

/** A row that does something: an icon chip, a title, a line under it. */
export function ActionRow({ icon, title, hint, onPress, disabled = false }: { icon: IconName; title: string; hint?: string; onPress: () => void; disabled?: boolean }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.action, { backgroundColor: pressed ? theme.draftWash : theme.surface, boxShadow: theme.shadows.card }, disabled && styles.disabled]}
    >
      <View style={[styles.actionIcon, { backgroundColor: theme.accentWash }]}>
        <Icon name={icon} size={18} color={theme.accentWashText} />
      </View>
      <View style={styles.radioText}>
        <Text style={[styles.radioLabel, { color: theme.textPrimary, fontFamily: fontFamily.semibold }]}>{title}</Text>
        {hint ? <Text style={[styles.hint, { color: theme.textSecondary }]}>{hint}</Text> : null}
      </View>
      <Icon name="chevron-right" size={17} color={theme.textSecondary} />
    </Pressable>
  );
}

/**
 * Ways to bring in a picture, as one row of small tiles. The full `ActionRow`s (with a hint each) are for the first picture;
 * once there is one, changing it should not push the settings below the fold.
 */
export function SourceTiles({ items, disabled = false }: { items: { icon: IconName; label: string; onPress: () => void }[]; disabled?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.tiles}>
      {items.map((item) => (
        <Pressable
          key={item.label}
          onPress={item.onPress}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={item.label}
          style={({ pressed }) => [styles.tile, { backgroundColor: pressed ? theme.draftWash : theme.surface, boxShadow: theme.shadows.card }, disabled && styles.disabled]}
        >
          <View style={[styles.tileIcon, { backgroundColor: theme.accentWash }]}>
            <Icon name={item.icon} size={18} color={theme.accentWashText} />
          </View>
          <Text style={[styles.tileLabel, { color: theme.textPrimary }]} numberOfLines={1}>
            {item.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A number with a minus and a plus: easier on a thumb than typing. */
export function Stepper({
  label,
  value,
  min,
  max,
  step,
  digits = 0,
  unit,
  onChange,
  disabled = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  digits?: number;
  unit?: string;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const set = (next: number) => onChange(Math.min(max, Math.max(min, Math.round(next * 100) / 100)));
  const button = (icon: IconName, delta: number, name: string, off: boolean) => (
    <Pressable
      onPress={() => set(value + delta)}
      disabled={disabled || off}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`${name} ${label}`}
      style={({ pressed }) => [styles.stepButton, { backgroundColor: pressed ? theme.draftWash : theme.surface, boxShadow: theme.shadows.card }, (disabled || off) && styles.disabled]}
    >
      <Icon name={icon} size={18} color={theme.textPrimary} />
    </Pressable>
  );
  return (
    <View style={styles.stepper}>
      <Text style={[styles.stepLabel, { color: theme.textPrimary }]}>{label}</Text>
      <View style={styles.stepControls}>
        {button('minus', -step, 'Less', value <= min)}
        <Text style={[styles.stepValue, tabularNums, { color: theme.textPrimary }]}>
          {value.toFixed(digits)}
          {unit ? <Text style={{ color: theme.textSecondary }}> {unit}</Text> : null}
        </Text>
        {button('plus', step, 'More', value >= max)}
      </View>
    </View>
  );
}

/** A switch with its words. */
export function SwitchRow({ label, hint, value, onChange, disabled = false }: { label: string; hint?: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.switchRow, disabled && styles.disabled]}>
      <View style={styles.radioText}>
        <Text style={[styles.radioLabel, { color: theme.textPrimary }]}>{label}</Text>
        {hint ? <Text style={[styles.hint, { color: theme.textSecondary }]}>{hint}</Text> : null}
      </View>
      <Switch value={value} onValueChange={() => !disabled && onChange(!value)} />
    </View>
  );
}

/** A colour dot, on a ring so a pale one still shows on the glass. */
export function Dot({ hex, size = 22 }: { hex: string; size?: number }) {
  const theme = useTheme();
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: hex, borderWidth: 1, borderColor: theme.borderStrong }} />;
}

/** Colours to pick from, one tap each; `null` is the "choose for me" swatch. */
export function SwatchRow({
  swatches,
  value,
  onChange,
  autoLabel,
  disabled = false,
}: {
  swatches: { hex: string; label: string }[];
  value: string | null;
  onChange: (hex: string | null) => void;
  autoLabel?: string;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const pick = (hex: string | null, label: string, node: ReactNode) => {
    const on = (hex ?? null) === value;
    return (
      <Pressable
        key={label}
        disabled={disabled}
        onPress={() => onChange(hex)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: on }}
        style={[styles.swatch, { borderColor: on ? theme.selectedBorder : 'transparent', backgroundColor: on ? theme.selectedSurface : 'transparent' }, disabled && styles.disabled]}
      >
        {node}
      </Pressable>
    );
  };
  return (
    <View style={styles.swatches}>
      {autoLabel
        ? pick(
            null,
            autoLabel,
            <View style={[styles.autoSwatch, { borderColor: theme.borderStrong }]}>
              <Text style={[styles.autoText, { color: theme.textPrimary }]}>Auto</Text>
            </View>,
          )
        : null}
      {swatches.map((s) => pick(s.hex, s.label, <Dot hex={s.hex} size={30} />))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  sectionTitle: { fontFamily: fontFamily.semibold, fontSize: 14 },
  hint: { fontFamily: fontFamily.regular, fontSize: 12.5, lineHeight: 12.5 * 1.4 },
  disabled: { opacity: 0.45 },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 38, minWidth: 48, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontFamily: fontFamily.semibold, fontSize: 13.5 },

  radio: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 12 },
  radioText: { flex: 1, minWidth: 0, gap: 2 },
  radioLabel: { fontFamily: fontFamily.medium, fontSize: 15 },
  tick: { width: 18, alignItems: 'center' },

  action: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 16 },
  actionIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },

  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, minHeight: 84, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 6 },
  tileIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  tileLabel: { fontFamily: fontFamily.semibold, fontSize: 12.5 },

  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  stepLabel: { fontFamily: fontFamily.medium, fontSize: 15, flexShrink: 1 },
  stepControls: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepButton: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 74, textAlign: 'center', fontFamily: fontFamily.semibold, fontSize: 16 },

  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44 },

  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  swatch: { width: 46, height: 46, borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  autoSwatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  autoText: { fontFamily: fontFamily.semibold, fontSize: 10.5 },
});
