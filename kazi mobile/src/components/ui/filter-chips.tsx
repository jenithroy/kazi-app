import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { OptionSheet } from './option-sheet';
import { fitsOnARow, Segmented } from './segmented';
import { SwitcherButton } from './switcher-button';

export interface FilterChip<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export interface FilterChipsProps<T extends string> {
  chips: FilterChip<T>[];
  active: T;
  onChange: (id: T) => void;
  /** What is being filtered, shown on the bar when the filters collapse into one ("Filter", "Status"). */
  label?: string;
  /** Title of the filter list. Defaults to `label`. */
  title?: string;
}

/**
 * Count-bearing filters, sitting under a search field.
 *
 * The same idea as `TabStrip`, for the same reason: a few short filters share
 * one row, and a longer set is one "Filter" bar that opens the full list. The
 * old row of chips scrolled sideways and put the "Unpaid" you were looking for
 * off the edge of the screen. The first chip is the unfiltered view, so the bar
 * lights up whenever something else is chosen.
 */
export function FilterChips<T extends string>({ chips, active, onChange, label = 'Filter', title = label }: FilterChipsProps<T>) {
  const [open, setOpen] = useState(false);

  const current = chips.find((c) => c.id === active) ?? chips[0];
  if (!current) return null;

  if (fitsOnARow(chips.map((c) => (c.count ? `${c.label} ${c.count}` : c.label)))) {
    return (
      <View style={styles.wrap}>
        <Segmented fill value={active} onChange={onChange} options={chips.map((c) => ({ value: c.id, label: c.label, count: c.count }))} />
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <SwitcherButton
        label={label}
        icon="sliders"
        value={current.label}
        count={current.count}
        lit={current.id !== chips[0]?.id}
        onPress={() => setOpen(true)}
      />
      <OptionSheet visible={open} onClose={() => setOpen(false)} title={title} options={chips} active={active} onSelect={onChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 0, flexShrink: 0 },
});
