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
  /** NPR: the VAT on the purchases that have a VAT bill (the website's "VAT paid"). */
  vatPaidTotal: number;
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
  vatPaidTotal,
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
            <Text style={[styles.eyebrow, { color: theme.onHero.textMuted }]}>Spent on purchases</Text>
            <Money npr={monthTotal} compact hero size={28} primaryStyle={styles.monthValue} />
          </View>
          <View style={styles.statsRow}>
            <View style={styles.statCell}>
              <Money npr={vatPaidTotal} compact hero size={16} align="right" />
              <Text style={[styles.statLabel, { color: theme.onHero.textMuted }]}>VAT paid</Text>
            </View>
            <View style={styles.statCell}>
              <Text style={[styles.statValue, tabularNums, { color: theme.onHero.accent }]}>{cashShare}</Text>
              <Text style={[styles.statLabel, { color: theme.onHero.textMuted }]}>Cash</Text>
            </View>
          </View>
        </Card>
      ) : null}

      <FilterChips chips={filters} active={activeFilter} onChange={onFilterChange} query={search} onQueryChange={onSearchChange} searchPlaceholder="Search party, category or EXP id" />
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
  gap5: { gap: 5 },
  eyebrow: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  monthValue: { fontFamily: fontFamily.semibold, fontSize: 28, letterSpacing: -0.025 * 28, lineHeight: 28 },
  statsRow: { flexDirection: 'row', gap: 16 },
  statCell: { alignItems: 'flex-end', gap: 3 },
  statValue: { fontSize: 16, fontWeight: '600', lineHeight: 16 },
  statLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
});
