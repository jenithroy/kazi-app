import { StyleSheet, View } from 'react-native';

import { FilterChips } from '@/components/ui/filter-chips';
import type { FilterChipData, FilterKey } from '@/data/changelog/types';

export interface FilterChipsBarProps {
  filters: FilterChipData[];
  active: FilterKey;
  onPick: (key: FilterKey) => void;
}

/** The changelog's category filter: the shared filter control, not a row that scrolls sideways. */
export function FilterChipsBar({ filters, active, onPick }: FilterChipsBarProps) {
  return (
    <View style={styles.wrap}>
      <FilterChips
        title="Show changes"
        chips={filters.map((f) => ({ id: f.key, label: f.label, count: f.count }))}
        active={active}
        onChange={onPick}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 0, paddingHorizontal: 20, paddingVertical: 10 },
});
