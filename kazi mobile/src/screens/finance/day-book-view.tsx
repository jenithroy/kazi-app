import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { EmptyState } from '@/components/ui/empty-state';
import { isoDay, dateText } from '@/lib/date-display';
import { useCalendarPreference } from '@/lib/calendar-preference';
import { moneyDigits, useMoneySignature } from '@/lib/money';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';
import type { DayBookRowW, SourceType } from '@/data/finance/website-books';

import { AmountRange, BookChips } from './book-filters';

export interface DayBookViewProps {
  /** Every movement, oldest first, as the books give them. */
  rows: DayBookRowW[];
  /** Opens the section that owns the row: Purchases, Billing, Expenses, Bank or Journal. */
  onOpenRow: (row: DayBookRowW) => void;
}

const SOURCE: Record<SourceType, string> = { purchase: 'Purchase', invoice: 'Sale', expense: 'Expense', bank: 'Bank', journal: 'Journal' };
const ORDER_ITEMS = [
  { value: 'new', label: 'Newest first' },
  { value: 'old', label: 'Oldest first' },
] as const;
const FROM_ITEMS: { value: 'all' | SourceType; label: string }[] = [
  { value: 'all', label: 'All' },
  ...(Object.keys(SOURCE) as SourceType[]).map((value) => ({ value, label: SOURCE[value] })),
];
const SIDE_ITEMS = [
  { value: 'any', label: 'Both' },
  { value: 'dr', label: 'Debits (Dr)' },
  { value: 'cr', label: 'Credits (Cr)' },
] as const;

/** Columns print the amount bare; the currency is named once, on the totals line. */
const num = (n: number) => moneyDigits(n, 'en-IN');
const has = (hay: string, q: string) => String(hay || '').toLowerCase().includes(q);

interface DayGroup {
  date: string;
  rows: DayBookRowW[];
}

/**
 * The Day Book, as the website has it: every movement under a heading for its day with that day's Dr and Cr, newest day first by
 * default. A search box, and the Order, From, Account, Side and Amount filters. The totals under it are for the rows that pass.
 */
export function DayBookView({ rows, onOpenRow }: DayBookViewProps) {
  const theme = useTheme();
  // Both helpers below are plain functions, so the view subscribes itself.
  useMoneySignature();
  useCalendarPreference();

  const [query, setQuery] = useState('');
  const [order, setOrder] = useState<'new' | 'old'>('new');
  const [from, setFrom] = useState<'all' | SourceType>('all');
  const [account, setAccount] = useState('any');
  const [side, setSide] = useState<'any' | 'dr' | 'cr'>('any');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');

  const accounts = useMemo(() => [...new Set(rows.map((r) => r.account))].sort(), [rows]);
  const lo = min.trim() === '' ? null : Number(min);
  const hi = max.trim() === '' ? null : Number(max);
  const q = query.trim().toLowerCase();

  const matched = useMemo(
    () =>
      rows.filter((r) => {
        if (q && !has(r.particulars, q) && !has(r.account, q)) return false;
        if (from !== 'all' && r.sourceType !== from) return false;
        if (account !== 'any' && r.account !== account) return false;
        if (side !== 'any' && !(side === 'dr' ? r.dr > 0 : r.cr > 0)) return false;
        const amount = Math.max(Number(r.dr) || 0, Number(r.cr) || 0);
        if (lo !== null && amount < lo) return false;
        if (hi !== null && amount > hi) return false;
        return true;
      }),
    [rows, q, from, account, side, lo, hi],
  );

  // A heading for each day, its rows, then the day's total. Newest first reverses the days, not the rows within a day.
  const groups = useMemo(() => {
    const out: DayGroup[] = [];
    for (const r of matched) {
      const last = out[out.length - 1];
      if (last && last.date === r.date) last.rows.push(r);
      else out.push({ date: r.date, rows: [r] });
    }
    return order === 'new' ? out.reverse() : out;
  }, [matched, order]);

  const drTotal = matched.reduce((s, r) => s + (Number(r.dr) || 0), 0);
  const crTotal = matched.reduce((s, r) => s + (Number(r.cr) || 0), 0);

  if (rows.length === 0) {
    return (
      <EmptyState
        icon="book"
        title="Nothing recorded yet"
        message="Purchases, paid sales, paid expenses, bank lines and journal entries land here as they happen."
      />
    );
  }

  const dayLabel = (date: string) => {
    const day = isoDay(date);
    return day ? dateText(day, { bsStyle: 'long' }) : 'No date';
  };

  return (
    <View style={styles.wrap}>
      <View style={[styles.search, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TextInput
          accessibilityLabel="Search the day book by particulars or account"
          value={query}
          onChangeText={setQuery}
          placeholder="Search the day book"
          placeholderTextColor={theme.textSecondary}
          style={[styles.searchInput, { color: theme.textPrimary }]}
        />
      </View>

      <View style={[styles.filters, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <BookChips items={ORDER_ITEMS} value={order} onChange={setOrder} />
        <BookChips items={FROM_ITEMS} value={from} onChange={setFrom} />
        <BookChips items={[{ value: 'any', label: 'Any account' }, ...accounts.map((name) => ({ value: name, label: name }))]} value={account} onChange={setAccount} />
        <BookChips items={SIDE_ITEMS} value={side} onChange={setSide} />
        <AmountRange min={min} max={max} onMin={setMin} onMax={setMax} />
      </View>

      <View style={[styles.grand, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.grandLabel, { color: theme.textSecondary }]}>
          {matched.length} {matched.length === 1 ? 'entry' : 'entries'}
        </Text>
        <View style={styles.grandFigs}>
          <Text style={[styles.grandFig, tabularNums, { color: theme.accentWashText }]}>Dr {num(drTotal)}</Text>
          <Text style={[styles.grandFig, tabularNums, { color: theme.dangerWashText }]}>Cr {num(crTotal)}</Text>
        </View>
      </View>

      {groups.length === 0 ? (
        <Text style={[styles.none, { color: theme.textSecondary }]}>Nothing matches that.</Text>
      ) : (
        groups.map((g) => {
          const dr = g.rows.reduce((s, r) => s + (Number(r.dr) || 0), 0);
          const cr = g.rows.reduce((s, r) => s + (Number(r.cr) || 0), 0);
          return (
            <View key={g.date || 'none'} style={[styles.card, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}>
              <View style={styles.cardHead}>
                <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>{dayLabel(g.date)}</Text>
                <Text style={[styles.dayCount, { color: theme.textSecondary }]}>
                  {g.rows.length} {g.rows.length === 1 ? 'entry' : 'entries'}
                </Text>
              </View>

              <View style={[styles.tableHead, { borderBottomColor: theme.border }]}>
                <Text style={[styles.thParticulars, { color: theme.textSecondary }]}>Particulars</Text>
                <Text style={[styles.thNum, { color: theme.textSecondary }]}>Dr</Text>
                <Text style={[styles.thNum, { color: theme.textSecondary }]}>Cr</Text>
              </View>

              {g.rows.map((r, i) => (
                <Pressable
                  key={`${g.date}-${i}-${r.sourceType}-${r.sourceId ?? r.docId ?? i}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${SOURCE[r.sourceType]}: ${r.particulars}. Open it`}
                  onPress={() => onOpenRow(r)}
                  style={[styles.tr, { borderBottomColor: theme.border }]}
                >
                  <View style={styles.tdParticulars}>
                    <Text style={[styles.rowTitle, { color: theme.textPrimary }]} numberOfLines={1}>
                      {r.particulars}
                    </Text>
                    <Text style={[styles.rowRef, { color: theme.textSecondary }]} numberOfLines={1}>
                      {SOURCE[r.sourceType]} · {r.account}
                    </Text>
                  </View>
                  <Text style={[styles.tdNum, tabularNums, { color: r.dr ? theme.accentWashText : theme.textSecondary }]}>
                    {r.dr ? num(r.dr) : '—'}
                  </Text>
                  <Text style={[styles.tdNum, tabularNums, { color: r.cr ? theme.dangerWashText : theme.textSecondary }]}>
                    {r.cr ? num(r.cr) : '—'}
                  </Text>
                </Pressable>
              ))}

              <View style={[styles.dayTotal, { borderTopColor: theme.border }]}>
                <Text style={[styles.dayTotalLabel, { color: theme.textSecondary }]}>Day total</Text>
                <Text style={[styles.tdNum, styles.dayTotalFig, tabularNums, { color: theme.accentWashText }]}>{num(dr)}</Text>
                <Text style={[styles.tdNum, styles.dayTotalFig, tabularNums, { color: theme.dangerWashText }]}>{num(cr)}</Text>
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  search: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 13, height: 42, justifyContent: 'center' },
  searchInput: { fontSize: 13.5, padding: 0 },
  filters: { borderRadius: 16, borderWidth: 1, padding: 13, gap: 10 },
  grand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12 },
  grandLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  grandFigs: { alignItems: 'flex-end', gap: 2 },
  grandFig: { fontFamily: fontFamily.mono, fontSize: 11 },
  none: { fontSize: 12.5, textAlign: 'center', paddingVertical: 14 },
  card: { borderRadius: 18, padding: 15, gap: 8 },
  cardHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  cardTitle: { fontFamily: fontFamily.semibold, fontSize: 14 },
  dayCount: { fontFamily: fontFamily.medium, fontSize: 11, flexShrink: 0 },
  tableHead: { flexDirection: 'row', borderBottomWidth: 1, paddingBottom: 6 },
  thParticulars: { flex: 1, fontFamily: fontFamily.medium, fontSize: 11.5 },
  thNum: { width: 70, textAlign: 'right', fontFamily: fontFamily.medium, fontSize: 11.5 },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1 },
  tdParticulars: { flex: 1, gap: 2, minWidth: 0, paddingRight: 6 },
  rowTitle: { fontSize: 12.5, fontWeight: '600' },
  rowRef: { fontFamily: fontFamily.mono, fontSize: 9.5 },
  tdNum: { width: 70, textAlign: 'right', fontSize: 11, fontFamily: fontFamily.mono },
  dayTotal: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1.5, paddingTop: 8 },
  dayTotalLabel: { flex: 1, fontFamily: fontFamily.medium, fontSize: 11.5 },
  dayTotalFig: { fontWeight: '700' },
});
