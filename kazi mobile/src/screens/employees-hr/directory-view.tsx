import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { Icon } from '@/components/ui/icon';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';

import { PersonRow, type PersonRowModel } from './person-row';

export interface DirectoryViewProps {
  activeCount: number;
  netPayrollTotal: string;
  rollNote: string;
  runStatusNote: string;
  query: string;
  onQueryChange: (v: string) => void;
  filters: { id: string; label: string; count: number }[];
  activeFilter: string;
  onFilterChange: (id: string) => void;
  people: PersonRowModel[];
  onOpenPerson: (id: number) => void;
}

export function DirectoryView({
  activeCount,
  netPayrollTotal,
  rollNote,
  runStatusNote,
  query,
  onQueryChange,
  filters,
  activeFilter,
  onFilterChange,
  people,
  onOpenPerson,
}: DirectoryViewProps) {
  const theme = useTheme();

  return (
    <View style={styles.wrap}>
      <Card elevation="hero" style={styles.summaryCard}>
        <View style={styles.summaryTopRow}>
          <View style={styles.gap6}>
            <Text style={[styles.eyebrow, { color: theme.onHero.textMuted }]}>Active staff</Text>
            <Text style={[styles.activeValue, tabularNums, { color: theme.onHero.text }]}>{activeCount}</Text>
          </View>
          <View style={[styles.gap6, styles.alignEnd]}>
            <Text style={[styles.eyebrow, { color: theme.onHero.textMuted }]}>Aug net payroll</Text>
            <Text style={[styles.netValue, tabularNums, { color: theme.onHero.text }]}>{netPayrollTotal}</Text>
          </View>
        </View>
        <View style={[styles.divider, { backgroundColor: theme.onHero.divider }]} />
        <View style={styles.rollRow}>
          <Text style={[styles.rollNote, { color: theme.onHero.textMuted }]}>{rollNote}</Text>
          <Text style={[styles.runStatus, { color: theme.onHero.accent }]}>{runStatusNote}</Text>
        </View>
      </Card>

      <View style={[styles.searchRow, { backgroundColor: theme.surface, borderColor: theme.border, boxShadow: theme.shadows.card }]}>
        <Icon name="search" size={17} color={theme.textSecondary} />
        <TextInput
          value={query}
          onChangeText={onQueryChange}
          placeholder="Search name, role or ID"
          placeholderTextColor={theme.textSecondary}
          style={[styles.searchInput, { color: theme.textPrimary }]}
        />
        {query.length > 0 ? (
          <Pressable onPress={() => onQueryChange('')} hitSlop={8} style={[styles.clearButton, { backgroundColor: theme.draftWash }]}>
            <Icon name="x" size={12} color={theme.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      <FilterChips title="Show staff" chips={filters} active={activeFilter} onChange={onFilterChange} />

      <View style={styles.peopleGroup}>
        {people.map((p, i) => (
          <PersonRow key={p.id} person={p} index={i} onPress={() => onOpenPerson(p.id)} />
        ))}
      </View>

      {people.length === 0 ? (
        <EmptyState icon="users" title="No one matches that" message="Try a department chip, or add the person as a new record." />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  summaryCard: { padding: 17, gap: 13 },
  summaryTopRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 14 },
  gap6: { gap: 6 },
  alignEnd: { alignItems: 'flex-end' },
  eyebrow: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  activeValue: { fontSize: 30, fontWeight: '600', letterSpacing: -0.03 * 30, lineHeight: 30 },
  netValue: { fontSize: 19, fontWeight: '600', letterSpacing: -0.02 * 19, lineHeight: 19 },
  divider: { height: 1 },
  rollRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rollNote: { flex: 1, fontFamily: fontFamily.medium, fontSize: 11.5, lineHeight: 11.5 * 1.4 },
  runStatus: { fontSize: 11.5, fontWeight: '600', flexShrink: 0 },

  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1 },
  searchInput: { flex: 1, fontSize: 14.5, padding: 0 },
  clearButton: { width: 26, height: 26, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },

  peopleGroup: { gap: 8 },

});
