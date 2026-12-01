import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import { DualDate } from '@/components/ui/dual-date';
import { EmptyState } from '@/components/ui/empty-state';
import { Money } from '@/components/ui/money';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';
import type { JournalEntry } from '@/data/finance/types';

import { AmountRange, ChipScroll } from './book-filters';

export interface JournalViewProps {
  /** This region's journal entries. */
  entries: JournalEntry[];
  canEdit: boolean;
  onOpen: (entry: JournalEntry) => void;
}

const ANY = '__any__';
const NONE = '__none__';

const has = (hay: unknown, q: string): boolean => String(hay ?? '').toLowerCase().includes(q);
const uniqueSorted = (values: string[]): string[] => [...new Set(values)].sort((a, b) => a.localeCompare(b));
const trimmed = (v: string | null | undefined): string => (v ?? '').trim();

/**
 * The Journal, as the website has it: every entry newest first, with its description, party and reference, the account it debits and
 * the account it credits, who posted it and the amount. Search, then the filters: an account on either side, a debit account, a credit
 * account, a customer or supplier, who posted it, and an amount. The total is for the entries that pass.
 */
export function JournalView({ entries, canEdit, onOpen }: JournalViewProps) {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [side, setSide] = useState(ANY);
  const [debit, setDebit] = useState(ANY);
  const [credit, setCredit] = useState(ANY);
  const [party, setParty] = useState(ANY);
  const [postedBy, setPostedBy] = useState(ANY);
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');

  const q = query.trim().toLowerCase();
  const lo = min.trim() === '' ? null : Number(min);
  const hi = max.trim() === '' ? null : Number(max);

  const accounts = useMemo(() => uniqueSorted(entries.flatMap((e) => [e.debitAccount, e.creditAccount])), [entries]);
  const debitAccounts = useMemo(() => uniqueSorted(entries.map((e) => e.debitAccount)), [entries]);
  const creditAccounts = useMemo(() => uniqueSorted(entries.map((e) => e.creditAccount)), [entries]);
  const parties = useMemo(() => uniqueSorted(entries.map((e) => trimmed(e.partyName)).filter(Boolean)), [entries]);
  const posters = useMemo(() => uniqueSorted(entries.map((e) => trimmed(e.createdBy)).filter(Boolean)), [entries]);
  const someNoParty = entries.some((e) => !trimmed(e.partyName));
  const someNoPoster = entries.some((e) => !trimmed(e.createdBy));

  const rows = useMemo(() => {
    const kept = entries.filter((e) => {
      if (q && !has(e.description, q) && !has(e.debitAccount, q) && !has(e.creditAccount, q) && !has(e.reference, q) && !has(e.partyName, q) && !has(e.amountNPR, q)) {
        return false;
      }
      if (side !== ANY && e.debitAccount !== side && e.creditAccount !== side) return false;
      if (debit !== ANY && e.debitAccount !== debit) return false;
      if (credit !== ANY && e.creditAccount !== credit) return false;
      if (party !== ANY && (party === NONE ? trimmed(e.partyName) !== '' : trimmed(e.partyName) !== party)) return false;
      if (postedBy !== ANY && (postedBy === NONE ? trimmed(e.createdBy) !== '' : trimmed(e.createdBy) !== postedBy)) return false;
      if (lo !== null && e.amountNPR < lo) return false;
      if (hi !== null && e.amountNPR > hi) return false;
      return true;
    });
    // Newest first, as the website sorts the Journal by date.
    return kept.sort((a, b) => b.date.localeCompare(a.date));
  }, [entries, q, side, debit, credit, party, postedBy, lo, hi]);

  const total = rows.reduce((n, e) => n + e.amountNPR, 0);

  return (
    <View style={styles.wrap}>
      <View style={[styles.search, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TextInput
          accessibilityLabel="Search the journal by description, account, reference or amount"
          value={query}
          onChangeText={setQuery}
          placeholder="Search entries"
          placeholderTextColor={theme.textSecondary}
          style={[styles.searchInput, { color: theme.textPrimary }]}
        />
      </View>

      <View style={[styles.filters, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Label text="Account, either side" />
        <ChipScroll
          items={[{ value: ANY, label: 'All accounts' }, ...accounts.map((name) => ({ value: name, label: name }))]}
          value={side}
          onChange={setSide}
        />
        <Label text="Debit account" />
        <ChipScroll
          items={[{ value: ANY, label: 'Any debit account' }, ...debitAccounts.map((name) => ({ value: name, label: name }))]}
          value={debit}
          onChange={setDebit}
        />
        <Label text="Credit account" />
        <ChipScroll
          items={[{ value: ANY, label: 'Any credit account' }, ...creditAccounts.map((name) => ({ value: name, label: name }))]}
          value={credit}
          onChange={setCredit}
        />
        <Label text="Customer or supplier" />
        <ChipScroll
          items={[
            { value: ANY, label: 'Anyone' },
            ...(someNoParty ? [{ value: NONE, label: 'Nobody named' }] : []),
            ...parties.map((name) => ({ value: name, label: name })),
          ]}
          value={party}
          onChange={setParty}
        />
        <Label text="Posted by" />
        <ChipScroll
          items={[
            { value: ANY, label: 'Anyone' },
            ...(someNoPoster ? [{ value: NONE, label: 'Not recorded' }] : []),
            ...posters.map((name) => ({ value: name, label: name })),
          ]}
          value={postedBy}
          onChange={setPostedBy}
        />
        <AmountRange min={min} max={max} onMin={setMin} onMax={setMax} />
      </View>

      <View style={styles.totalRow}>
        <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>
          {rows.length} {rows.length === 1 ? 'entry' : 'entries'}
          {rows.length !== entries.length ? ` of ${entries.length}` : ''}
        </Text>
        <Money npr={total} compact inline size={12} />
      </View>

      {entries.length === 0 ? (
        <EmptyState icon="book" title="No journal entries" message="Post a double-entry to see it here." />
      ) : rows.length === 0 ? (
        <Text style={[styles.none, { color: theme.textSecondary }]}>Nothing matches that.</Text>
      ) : (
        rows.map((e, i) => (
          <Animated.View key={e.id} entering={FadeInUp.delay(Math.min(i, 6) * 25).duration(200)}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Journal entry ${e.description || ''}: debit ${e.debitAccount}, credit ${e.creditAccount}. Open it`}
              onPress={canEdit ? () => onOpen(e) : undefined}
              style={[styles.row, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}
            >
              <View style={styles.headRow}>
                <Text style={[styles.desc, { color: theme.textPrimary }]} numberOfLines={1}>
                  {e.description || 'Journal entry'}
                </Text>
                <Money npr={e.amountNPR} size={14} align="right" style={styles.amount} />
              </View>
              <View style={styles.legs}>
                <View style={[styles.legChip, { backgroundColor: theme.accentWash }]}>
                  <Text style={[styles.legTag, { color: theme.accentWashText }]}>DR</Text>
                  <Text style={[styles.legName, { color: theme.accentWashText }]} numberOfLines={1}>
                    {e.debitAccount}
                  </Text>
                </View>
                <View style={[styles.legChip, { backgroundColor: theme.draftWash }]}>
                  <Text style={[styles.legTag, { color: theme.textSecondary }]}>CR</Text>
                  <Text style={[styles.legName, { color: theme.textSecondary }]} numberOfLines={1}>
                    {e.creditAccount}
                  </Text>
                </View>
              </View>
              <View style={styles.metaRow}>
                <DualDate iso={e.date} inline size={10} bsStyle="numeric" secondary={false} />
                <Text style={[styles.meta, tabularNums, { color: theme.textSecondary }]} numberOfLines={1}>
                  {[trimmed(e.partyName), e.reference, trimmed(e.createdBy)].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </Pressable>
          </Animated.View>
        ))
      )}
    </View>
  );
}

function Label({ text }: { text: string }) {
  const theme = useTheme();
  return <Text style={[styles.label, { color: theme.textSecondary }]}>{text}</Text>;
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  search: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 13, height: 42, justifyContent: 'center' },
  searchInput: { fontSize: 13.5, padding: 0 },
  filters: { borderRadius: 16, borderWidth: 1, padding: 13, gap: 8 },
  label: { fontFamily: fontFamily.medium, fontSize: 11.5, marginTop: 4 },
  totalRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 2 },
  totalLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  none: { fontSize: 12.5, textAlign: 'center', paddingVertical: 14 },
  row: { borderRadius: 16, padding: 14, gap: 9 },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  desc: { flex: 1, fontSize: 14, fontWeight: '600' },
  amount: { flexShrink: 0 },
  legs: { flexDirection: 'row', gap: 7 },
  legChip: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, height: 26, paddingHorizontal: 9, borderRadius: 8, minWidth: 0 },
  legTag: { fontFamily: fontFamily.medium, fontSize: 11.5, fontWeight: '700' },
  legName: { flex: 1, fontSize: 11.5, fontWeight: '600' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  meta: { flex: 1, fontFamily: fontFamily.medium, fontSize: 11.5 },
});
