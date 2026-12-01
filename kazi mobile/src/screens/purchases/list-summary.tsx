import { StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/ui/card';
import { FilterChips } from '@/components/ui/filter-chips';
import { Money } from '@/components/ui/money';
import { SearchField } from '@/components/ui/search-field';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';
import type { PurchaseFilter } from '@/data/purchases/types';

export interface ListSummaryProps {
  /** NPR. */
  monthTotal: number;
  /** NPR. */
  unpaidTotal: number;
  cashShare: string;
  filters: { id: PurchaseFilter; label: string; count: number }[];
  activeFilter: PurchaseFilter;
  onFilterChange: (f: PurchaseFilter) => void;
  search: string;
  onSearchChange: (v: string) => void;
  /** Hide the "spend this month" hero card (Finance's Purchases tab has its own KPIs). */
  showSummary?: boolean;
  /** `false` when the parent already pads the sides — see `PurchasesPane`. */
  inset?: boolean;
}

export function ListSummary({
  monthTotal,
  unpaidTotal,
  cashShare,
  filters,
  activeFilter,
  onFilterChange,
  search,
  onSearchChange,
  showSummary = true,
  inset = true,
}: ListSummaryProps) {
  const theme = useTheme();

  return (
    <View style={[styles.wrap, inset && styles.wrapInset]}>
      {showSummary ? (
        <Card elevation="hero" style={styles.summaryCard}>
          <View style={styles.gap5}>
            <Text style={[styles.eyebrow, { color: theme.onHero.textMuted }]}>Spend this month</Text>
            <Money npr={monthTotal} compact hero size={28} primaryStyle={styles.monthValue} />
          </View>
          <View style={styles.statsRow}>
            <View style={styles.statCell}>
              <Money npr={unpaidTotal} compact hero size={16} align="right" primaryStyle={{ color: theme.onHero.dangerWashText }} />
              <Text style={[styles.statLabel, { color: theme.onHero.textMuted }]}>Unpaid</Text>
            </View>
            <View style={styles.statCell}>
              <Text style={[styles.statValue, tabularNums, { color: theme.onHero.accent }]}>{cashShare}</Text>
              <Text style={[styles.statLabel, { color: theme.onHero.textMuted }]}>Cash</Text>
            </View>
          </View>
        </Card>
      ) : null}

      <SearchField value={search} onChange={onSearchChange} placeholder="Search party, category or EXP id" />

      <FilterChips chips={filters} active={activeFilter} onChange={onFilterChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 10,
    paddingBottom: 12,
  },
  wrapInset: { paddingHorizontal: 20 },
  summaryCard: { padding: 17, gap: 14, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  // `flex: 1`: the headline amount gets the room left beside the stats as a definite width. Shrink-wrapped, the column came out
  // narrower than the amount and "रु 23.6L" was cut to "रु 23…." with 400px of the card empty beside it.
  gap5: { gap: 5, flex: 1, minWidth: 0 },
  eyebrow: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  // No negative letter-spacing or tight line height here: with them Android measured this headline narrower than it drew, and
  // "रु 23.6L" was cut to "रु 23…." inside a card that was mostly empty (checked on the phone: without them it is whole).
  monthValue: { fontFamily: fontFamily.semibold, fontSize: 28 },
  statsRow: { flexDirection: 'row', gap: 16, flexShrink: 0 },
  statCell: { alignItems: 'flex-end', gap: 3 },
  statValue: { fontSize: 16, fontWeight: '600', lineHeight: 16 },
  statLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
});
