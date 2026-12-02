import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import { DualDate } from '@/components/ui/dual-date';
import { EmptyState } from '@/components/ui/empty-state';
import { Money } from '@/components/ui/money';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';
import { expenseCategory } from '@/data/finance/mock';
import type { Expense } from '@/data/finance/types';

import { AmountRange, BookChips, ChipScroll } from './book-filters';

export interface ExpensesViewProps {
  /** This region's expenses. */
  expenses: Expense[];
  canEdit: boolean;
  onTogglePaid: (e: Expense) => void;
  onDelete: (e: Expense) => void;
  /** VAT bill exists → jump to the VAT Bills tab focused on this expense. */
  onViewBill: (e: Expense) => void;
  /** No VAT bill yet → open the upload sheet for this expense. */
  onAttachBill: (e: Expense) => void;
}

const ANY = '__any__';
const NONE = '__none__';
const PAYMENT_ITEMS = [
  { value: 'all', label: 'All' },
  { value: 'unpaid', label: 'Not paid' },
  { value: 'paid', label: 'Paid' },
] as const;
const VAT_ITEMS = [
  { value: 'any', label: 'Any' },
  { value: 'yes', label: 'Has a VAT bill' },
  { value: 'no', label: 'No VAT bill' },
] as const;

/** How an expense was paid, as the website names it: the bank's name, Credit (on account), or Cash. */
export const paidWith = (e: Expense): string => (e.source === 'Bank' ? e.bankName || 'Bank' : e.source === 'Payable' ? 'Credit' : 'Cash');
/** The category as the website stores it (free text), or the app's own label when there is none. */
const categoryOf = (e: Expense): string => (e.categoryLabel || expenseCategory(e.category).label).trim();
const loggerOf = (e: Expense): string => (e.loggedBy || '').trim();
const has = (hay: unknown, q: string): boolean => String(hay ?? '').toLowerCase().includes(q);
const uniqueSorted = (values: string[]): string[] => [...new Set(values)].sort((a, b) => a.localeCompare(b));

/**
 * The Expenses list, as the website has it: newest first, one line each with its category, what it was for, how it was paid, whether it
 * has a VAT bill, who logged it and the amount. Search, then the filters: payment (not paid or paid), category, paid with, VAT bill, who
 * logged it and an amount range. The total is for the expenses that pass.
 */
export function ExpensesView({ expenses, canEdit, onTogglePaid, onDelete, onViewBill, onAttachBill }: ExpensesViewProps) {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [payment, setPayment] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [category, setCategory] = useState(ANY);
  const [via, setVia] = useState(ANY);
  const [vat, setVat] = useState<'any' | 'yes' | 'no'>('any');
  const [by, setBy] = useState(ANY);
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');

  const q = query.trim().toLowerCase();
  const lo = min.trim() === '' ? null : Number(min);
  const hi = max.trim() === '' ? null : Number(max);

  const categories = useMemo(() => uniqueSorted(expenses.map(categoryOf).filter(Boolean)), [expenses]);
  const someNoCategory = expenses.some((e) => !categoryOf(e));
  const ways = useMemo(() => uniqueSorted(expenses.map(paidWith)), [expenses]);
  const loggers = useMemo(() => uniqueSorted(expenses.map(loggerOf).filter(Boolean)), [expenses]);
  const someNoLogger = expenses.some((e) => !loggerOf(e));

  const rows = useMemo(() => {
    const kept = expenses.filter((e) => {
      if (q && !has(categoryOf(e), q) && !has(e.note, q) && !has(loggerOf(e), q) && !has(paidWith(e), q) && !has(e.amountNPR, q)) return false;
      if (payment === 'unpaid' && e.status === 'Paid') return false;
      if (payment === 'paid' && e.status !== 'Paid') return false;
      if (category !== ANY && (category === NONE ? categoryOf(e) !== '' : categoryOf(e) !== category)) return false;
      if (via !== ANY && paidWith(e) !== via) return false;
      if (vat === 'yes' && !e.vatBill) return false;
      if (vat === 'no' && e.vatBill) return false;
      if (by !== ANY && (by === NONE ? loggerOf(e) !== '' : loggerOf(e) !== by)) return false;
      if (lo !== null && e.amountNPR < lo) return false;
      if (hi !== null && e.amountNPR > hi) return false;
      return true;
    });
    // Newest first, as the website sorts the Expenses by date.
    return kept.sort((a, b) => b.date.localeCompare(a.date));
  }, [expenses, q, payment, category, via, vat, by, lo, hi]);

  const total = rows.reduce((n, e) => n + e.amountNPR, 0);

  return (
    <View style={styles.wrap}>
      <View style={[styles.search, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TextInput
          accessibilityLabel="Search expenses by category, note, who logged it, how it was paid or amount"
          value={query}
          onChangeText={setQuery}
          placeholder="Search expenses"
          placeholderTextColor={theme.textSecondary}
          style={[styles.searchInput, { color: theme.textPrimary }]}
        />
      </View>

      <View style={[styles.filters, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <BookChips items={PAYMENT_ITEMS} value={payment} onChange={setPayment} />
        <Label text="Category" />
        <ChipScroll
          items={[
            { value: ANY, label: 'Any category' },
            ...(someNoCategory ? [{ value: NONE, label: 'No category' }] : []),
            ...categories.map((name) => ({ value: name, label: name })),
          ]}
          value={category}
          onChange={setCategory}
        />
        <Label text="Paid with" />
        <ChipScroll
          items={[{ value: ANY, label: 'Any way of paying' }, ...ways.map((name) => ({ value: name, label: name }))]}
          value={via}
          onChange={setVia}
        />
        <BookChips items={VAT_ITEMS} value={vat} onChange={setVat} />
        <Label text="Logged by" />
        <ChipScroll
          items={[
            { value: ANY, label: 'Anyone' },
            ...(someNoLogger ? [{ value: NONE, label: 'Not recorded' }] : []),
            ...loggers.map((name) => ({ value: name, label: name })),
          ]}
          value={by}
          onChange={setBy}
        />
        <AmountRange min={min} max={max} onMin={setMin} onMax={setMax} />
      </View>

      <View style={styles.totalRow}>
        <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>
          {rows.length} {rows.length === 1 ? 'expense' : 'expenses'}
          {rows.length !== expenses.length ? ` of ${expenses.length}` : ''}
        </Text>
        <Money npr={total} compact inline size={12} />
      </View>

      {expenses.length === 0 ? (
        <EmptyState icon="shopping-bag" title="Nothing here" message="Clear the filter to see every expense this month." />
      ) : rows.length === 0 ? (
        <Text style={[styles.none, { color: theme.textSecondary }]}>Nothing matches that.</Text>
      ) : (
        rows.map((e, i) => {
          const cat = expenseCategory(e.category);
          const paid = e.status === 'Paid';
          return (
            <Animated.View key={e.id} entering={FadeInUp.delay(Math.min(i, 6) * 25).duration(200)}>
              <Pressable
                onLongPress={canEdit ? () => onDelete(e) : undefined}
                style={[styles.row, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}
              >
                <View style={[styles.tag, { backgroundColor: cat.bg }]}>
                  <Text style={[styles.tagText, { color: cat.fg }]}>{cat.tag}</Text>
                </View>

                <View style={styles.textWrap}>
                  <Text style={[styles.name, { color: theme.textPrimary }]} numberOfLines={1}>
                    {e.name}
                  </Text>
                  <DualDate iso={e.date} inline size={10} bsStyle="numeric" />
                  <View style={styles.metaRow}>
                    <Pressable
                      onPress={() => (e.vatBill ? onViewBill(e) : canEdit ? onAttachBill(e) : undefined)}
                      style={[styles.vatChip, { backgroundColor: e.vatBill ? theme.accentWash : theme.draftWash, borderColor: e.vatBill ? 'transparent' : theme.border }]}
                    >
                      <Text style={[styles.vatChipText, { color: e.vatBill ? theme.accentWashText : theme.textSecondary }]}>
                        {e.vatBill ? 'VAT bill ↗' : canEdit ? '+ VAT bill' : 'No VAT bill'}
                      </Text>
                    </Pressable>
                    <Text style={[styles.loggedBy, tabularNums, { color: theme.textSecondary }]} numberOfLines={1}>
                      {paidWith(e)}
                      {loggerOf(e) ? ` · ${loggerOf(e)}` : ''}
                    </Text>
                  </View>
                </View>

                <View style={styles.right}>
                  <Money npr={e.amountNPR} size={15} align="right" />
                  <Pressable
                    onPress={canEdit ? () => onTogglePaid(e) : undefined}
                    style={[styles.statusPill, { backgroundColor: paid ? theme.accentWash : theme.dangerWash }]}
                  >
                    <Text style={[styles.statusPillText, { color: paid ? theme.accentWashText : theme.dangerWashText }]}>
                      {paid ? 'Paid' : 'Not paid'}
                    </Text>
                  </Pressable>
                </View>
              </Pressable>
            </Animated.View>
          );
        })
      )}

      {canEdit && rows.length > 0 ? (
        <Text style={[styles.hint, { color: theme.textSecondary }]}>Tap the status to mark paid · long-press a row to delete</Text>
      ) : null}
    </View>
  );
}

function Label({ text }: { text: string }) {
  const theme = useTheme();
  return <Text style={[styles.label, { color: theme.textSecondary }]}>{text}</Text>;
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  search: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 13, height: 42, justifyContent: 'center' },
  searchInput: { fontSize: 13.5, padding: 0 },
  filters: { borderRadius: 16, borderWidth: 1, padding: 13, gap: 8 },
  label: { fontFamily: fontFamily.medium, fontSize: 11.5, marginTop: 4 },
  totalRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 2 },
  totalLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  none: { fontSize: 12.5, textAlign: 'center', paddingVertical: 14 },
  row: { flexDirection: 'row', gap: 12, borderRadius: 16, padding: 13 },
  tag: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  tagText: { fontFamily: fontFamily.medium, fontSize: 11.5, letterSpacing: 0.04 * 10.5 },
  textWrap: { flex: 1, gap: 4, minWidth: 0 },
  name: { fontSize: 14, fontWeight: '600' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  vatChip: { height: 21, paddingHorizontal: 8, borderRadius: 999, borderWidth: 1, justifyContent: 'center' },
  vatChipText: { fontSize: 10.5, fontWeight: '600' },
  loggedBy: { fontFamily: fontFamily.medium, fontSize: 11.5, flexShrink: 1 },
  right: { alignItems: 'flex-end', gap: 5, flexShrink: 0 },
  statusPill: { height: 22, paddingHorizontal: 9, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  statusPillText: { fontSize: 11, fontWeight: '600' },
  hint: { fontSize: 11, textAlign: 'center', paddingTop: 2 },
});
