import { StyleSheet, View } from 'react-native';

import { FilterChips } from '@/components/ui/filter-chips';
import type { Priority } from '@/data/budget-requirements/types';

export interface ReviewFiltersProps {
  status: string;
  urgency: string;
  statusOptions: { id: string; label: string; count: number }[];
  onStatus: (id: string) => void;
  onUrgency: (id: string) => void;
}

const URGENCY: { id: 'all' | Priority; label: string }[] = [
  { id: 'all', label: 'Any urgency' },
  { id: 'High', label: 'High' },
  { id: 'Medium', label: 'Medium' },
  { id: 'Low', label: 'Low' },
];

/** Shared status + urgency filters for both Budget tabs (item 17), as the shared filter control. */
export function ReviewFilters({ status, urgency, statusOptions, onStatus, onUrgency }: ReviewFiltersProps) {
  return (
    <View style={styles.wrap}>
      <FilterChips label="Status" chips={statusOptions} active={status} onChange={onStatus} />
      <FilterChips label="Urgency" chips={URGENCY} active={urgency} onChange={onUrgency} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
});
