import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { OptionSheet } from './option-sheet';
import { fitsOnARow, Segmented } from './segmented';
import { SwitcherButton } from './switcher-button';

export interface TabDef<T extends string> {
  id: T;
  label: string;
  /** Optional count badge (e.g. unpaid expenses, VAT bills). */
  count?: number;
  /** The heading this tab sits under in the section list, when there are too many to show side by side. */
  group?: string;
}

export interface TabStripProps<T extends string> {
  tabs: TabDef<T>[];
  active: T;
  onChange: (id: T) => void;
  /** Title of the section list. */
  title?: string;
}

/**
 * The tabs of a multi-tab hub screen — Finance, Inventory.
 *
 * These used to be a strip of pills that scrolled sideways, because the
 * reference page's tabs cannot fit across a phone; that left Finance with ten
 * pills of which three showed. Now a few short tabs share one row as a
 * segmented control, and anything longer collapses into one bar that names the
 * section you are in and opens the whole list, grouped, on a press.
 */
export function TabStrip<T extends string>({ tabs, active, onChange, title = 'Sections' }: TabStripProps<T>) {
  const [open, setOpen] = useState(false);

  const current = tabs.find((t) => t.id === active) ?? tabs[0];
  if (!current) return null;

  if (fitsOnARow(tabs.map((t) => (t.count ? `${t.label} ${t.count}` : t.label)))) {
    return (
      <View style={styles.wrap}>
        <Segmented fill value={active} onChange={onChange} options={tabs.map((t) => ({ value: t.id, label: t.label, count: t.count }))} />
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <SwitcherButton label="Section" value={current.label} count={current.count} onPress={() => setOpen(true)} />
      <OptionSheet
        visible={open}
        onClose={() => setOpen(false)}
        title={title}
        options={tabs}
        active={active}
        onSelect={onChange}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Sized to its content: as a flex sibling of the tab body's ScrollView it would
  // otherwise be squeezed and clip the bottom of the control.
  wrap: { flexGrow: 0, flexShrink: 0, paddingHorizontal: 20, paddingBottom: 12 },
});
