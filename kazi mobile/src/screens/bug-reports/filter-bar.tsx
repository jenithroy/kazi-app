import { StyleSheet, View } from 'react-native';

import { FilterChips } from '@/components/ui/filter-chips';
import { SEVERITY_META, SEVERITY_ORDER, STATUS_META, STATUS_ORDER } from '@/data/bug-reports/mock';
import type { BugReport, SeverityFilter, StatusFilter } from '@/data/bug-reports/types';

export interface FilterBarProps {
  reports: BugReport[];
  status: StatusFilter;
  severity: SeverityFilter;
  onStatusChange: (s: StatusFilter) => void;
  onSeverityChange: (s: SeverityFilter) => void;
}

export function FilterBar({ reports, status, severity, onStatusChange, onSeverityChange }: FilterBarProps) {
  const statusChips: { id: StatusFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: reports.length },
    ...STATUS_ORDER.map((s) => ({ id: s as StatusFilter, label: STATUS_META[s].label, count: reports.filter((r) => r.status === s).length })),
  ];

  const severityChips: { id: SeverityFilter; label: string }[] = [
    { id: 'all', label: 'Any severity' },
    ...SEVERITY_ORDER.map((s) => ({ id: s as SeverityFilter, label: SEVERITY_META[s].label })),
  ];

  return (
    <View style={styles.wrap}>
      <FilterChips label="Status" chips={statusChips} active={status} onChange={onStatusChange} />
      <FilterChips label="Severity" chips={severityChips} active={severity} onChange={onSeverityChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
});
