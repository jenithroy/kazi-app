import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import { Card } from '@/components/ui/card';
import { DualDate } from '@/components/ui/dual-date';
import { EmptyState } from '@/components/ui/empty-state';
import { Money } from '@/components/ui/money';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';
import type { BankTransaction } from '@/data/finance/types';
import { bankText, isBankCredit, isoDay } from '@/data/finance/website-books';

import { AmountRange, BookChips } from './book-filters';

export interface BankViewProps {
  /** This region's bank lines, as the books read them. */
  transactions: BankTransaction[];
  canEdit: boolean;
  onDelete: (tx: BankTransaction) => void;
  onOpen: (tx: BankTransaction) => void;
}

const MONEY_ITEMS = [
  { value: 'all', label: 'All' },
  { value: 'in', label: 'Money in' },
  { value: 'out', label: 'Money out' },
] as const;

/** The time the bank gave with its date ("2026-07-31 20:01" -> "20:01"), or nothing when it gave none. */
const timeOf = (t: BankTransaction): string => (t.dateTime && t.dateTime.length > 10 ? t.dateTime.slice(11) : '');

const has = (hay: unknown, q: string): boolean => String(hay ?? '').toLowerCase().includes(q);

/**
 * The Bank tab, as the website has it: the bank's own lines newest first, each with its date and time, what it was for, Money in or
 * out, the amount and the bank's balance. Search, a Money filter and an Amount range; the totals are for the lines that pass.
 */
export function BankView({ transactions, canEdit, onDelete, onOpen }: BankViewProps) {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [money, setMoney] = useState<'all' | 'in' | 'out'>('all');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');

  const q = query.trim().toLowerCase();
  const lo = min.trim() === '' ? null : Number(min);
  const hi = max.trim() === '' ? null : Number(max);

  const rows = useMemo(() => {
    const kept = transactions.filter((t) => {
      if (q && !has(bankText(t), q) && !has(t.remarks, q) && !has(t.amountNPR, q)) return false;
      if (money !== 'all' && (money === 'in') !== isBankCredit(t)) return false;
      if (lo !== null && t.amountNPR < lo) return false;
      if (hi !== null && t.amountNPR > hi) return false;
      return true;
    });
    // Newest first, by the bank's own date and time (the website sorts on the whole text).
    return kept.sort((a, b) => (b.dateTime ?? b.date).localeCompare(a.dateTime ?? a.date));
  }, [transactions, q, money, lo, hi]);

  const totalIn = rows.filter((t) => isBankCredit(t)).reduce((n, t) => n + t.amountNPR, 0);
  const totalOut = rows.filter((t) => !isBankCredit(t)).reduce((n, t) => n + t.amountNPR, 0);

  return (
    <View style={styles.wrap}>
      <View style={[styles.search, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TextInput
          accessibilityLabel="Search bank transactions by description, note or amount"
          value={query}
          onChangeText={setQuery}
          placeholder="Search the bank"
          placeholderTextColor={theme.textSecondary}
          style={[styles.searchInput, { color: theme.textPrimary }]}
        />
      </View>

      <View style={[styles.filters, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <BookChips items={MONEY_ITEMS} value={money} onChange={setMoney} />
        <AmountRange min={min} max={max} onMin={setMin} onMax={setMax} />
      </View>

      <Card elevation="hero" style={styles.strip}>
        <View style={styles.stripCell}>
          <Money npr={totalIn} compact hero size={16} primaryStyle={{ color: theme.onHero.accent }} />
          <Text style={[styles.stripLabel, { color: theme.onHero.textMuted }]}>In</Text>
        </View>
        <View style={styles.stripCell}>
          <Money npr={totalOut} compact hero size={16} primaryStyle={{ color: theme.onHero.dangerWashText }} />
          <Text style={[styles.stripLabel, { color: theme.onHero.textMuted }]}>Out</Text>
        </View>
        <View style={styles.stripCell}>
          <Money npr={totalIn - totalOut} compact hero size={16} />
          <Text style={[styles.stripLabel, { color: theme.onHero.textMuted }]}>Net</Text>
        </View>
      </Card>

      <Text style={[styles.count, { color: theme.textSecondary }]}>
        {rows.length} of {transactions.length} {transactions.length === 1 ? 'transaction' : 'transactions'}
      </Text>

      {transactions.length === 0 ? (
        <EmptyState icon="credit-card" title="No bank transactions" message="Log one manually, or wait for the bank feed." />
      ) : rows.length === 0 ? (
        <Text style={[styles.none, { color: theme.textSecondary }]}>Nothing matches that.</Text>
      ) : (
        rows.map((t, i) => {
          const inbound = isBankCredit(t);
          const remarks = t.remarks && t.description && t.description !== t.remarks ? bankText({ id: t.id, remarks: t.remarks }) : '';
          const time = timeOf(t);
          return (
            <Animated.View key={t.id} entering={FadeInUp.delay(Math.min(i, 6) * 25).duration(200)}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${inbound ? 'Money in' : 'Money out'}: ${bankText(t) || 'Bank transaction'}. Open it`}
                onPress={canEdit ? () => onOpen(t) : undefined}
                onLongPress={canEdit ? () => onDelete(t) : undefined}
                style={[styles.row, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}
              >
                <View style={styles.textWrap}>
                  <Text style={[styles.desc, { color: theme.textPrimary }]} numberOfLines={1}>
                    {bankText(t) || 'Bank transaction'}
                  </Text>
                  {remarks ? (
                    <Text style={[styles.meta, { color: theme.textSecondary }]} numberOfLines={1}>
                      {remarks}
                    </Text>
                  ) : null}
                  <View style={styles.metaRow}>
                    <DualDate iso={isoDay(t.dateTime ?? t.date) ?? t.date} inline size={10} bsStyle="numeric" secondary={false} />
                    {time ? <Text style={[styles.ref, tabularNums, { color: theme.textSecondary }]}>{time}</Text> : null}
                    <Text style={[styles.typeText, { color: inbound ? theme.accentWashText : theme.textSecondary }]}>
                      {inbound ? 'Money in' : 'Money out'}
                    </Text>
                  </View>
                </View>
                <View style={styles.right}>
                  <View style={styles.amountRow}>
                    <Text style={[styles.sign, { color: inbound ? theme.accentWashText : theme.dangerWashText }]}>{inbound ? '+' : '−'}</Text>
                    <Money npr={t.amountNPR} size={14} align="right" />
                  </View>
                  {t.balance != null ? <Money npr={t.balance} size={11} align="right" /> : <Text style={[styles.dash, { color: theme.textSecondary }]}>—</Text>}
                </View>
              </Pressable>
            </Animated.View>
          );
        })
      )}

      {canEdit && transactions.length > 0 ? (
        <Text style={[styles.hint, { color: theme.textSecondary }]}>Tap a transaction to change it. Long-press to delete it.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  search: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 13, height: 42, justifyContent: 'center' },
  searchInput: { fontSize: 13.5, padding: 0 },
  filters: { borderRadius: 16, borderWidth: 1, padding: 13, gap: 10 },
  strip: { flexDirection: 'row', padding: 15, gap: 12 },
  stripCell: { flex: 1, alignItems: 'center', gap: 4 },
  stripLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  count: { fontFamily: fontFamily.medium, fontSize: 11.5, paddingHorizontal: 2 },
  none: { fontSize: 12.5, textAlign: 'center', paddingVertical: 14 },
  row: { flexDirection: 'row', gap: 12, borderRadius: 16, padding: 13 },
  textWrap: { flex: 1, gap: 3, minWidth: 0 },
  desc: { fontSize: 14, fontWeight: '600' },
  meta: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  ref: { fontFamily: fontFamily.mono, fontSize: 9.5 },
  typeText: { fontFamily: fontFamily.medium, fontSize: 11 },
  right: { alignItems: 'flex-end', gap: 3, flexShrink: 0 },
  amountRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 3 },
  sign: { fontSize: 14, fontWeight: '700' },
  dash: { fontSize: 11 },
  hint: { fontSize: 11, textAlign: 'center', paddingTop: 2 },
});
