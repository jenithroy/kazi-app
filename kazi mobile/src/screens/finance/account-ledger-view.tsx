import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FilterChips } from '@/components/ui/filter-chips';
import { Money } from '@/components/ui/money';
import { isoDay, dateText } from '@/lib/date-display';
import { useCalendarPreference } from '@/lib/calendar-preference';
import { money, moneyDigits, useMoneySignature } from '@/lib/money';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums, type Theme } from '@/theme';
import type { BookBankLine, CashBankAccount, LedgerRowW, SourceType } from '@/data/finance/website-books';

import { AmountRange, BookChips } from './book-filters';

/** The choice for accounts the Ledger does not list: what the journal alone has posted to them. */
export const OTHER_ACCOUNTS = '__others__';

export interface OtherAccountLine {
  key: string;
  name: string;
  type: string;
  dr: number;
  cr: number;
  balance: number;
  entries: number;
}

export interface AccountLedgerViewProps {
  /** Cash first, then each bank, as the website's Ledger lists them. */
  accountNames: string[];
  cashBank: Record<string, CashBankAccount>;
  otherAccounts: OtherAccountLine[];
  /** The bank's own figure on its newest statement line, shown under the Nabil Bank ledger. */
  latestStatement: BookBankLine | null;
  selected: string;
  onSelect: (account: string) => void;
  canEdit: boolean;
  onEditOpening: (account: string, current: number) => void;
  onOpenRow: (account: string, row: LedgerRowW) => void;
}

const SOURCE: Record<SourceType, string> = { purchase: 'Purchase', invoice: 'Sale', expense: 'Expense', bank: 'Bank', journal: 'Journal' };
const SIDE_ITEMS = [
  { value: 'any', label: 'Both' },
  { value: 'dr', label: 'Debits (Dr)' },
  { value: 'cr', label: 'Credits (Cr)' },
] as const;
const FROM_ITEMS: { value: 'all' | SourceType; label: string }[] = [
  { value: 'all', label: 'All' },
  ...(Object.keys(SOURCE) as SourceType[]).map((value) => ({ value, label: SOURCE[value] })),
];

/** Table columns print the amount bare; the currency is named once, on the totals line. */
const num = (n: number) => moneyDigits(n, 'en-IN');
const npr = (n: number) => money(n, { grouping: 'en-IN' });
const shortDate = (iso: string) => {
  const day = isoDay(iso);
  return day ? dateText(day, { bsStyle: 'numeric' }) : '—';
};

function typeColor(theme: Theme, type: string, balance: number): string {
  if (type === 'Asset' || type === 'Expense') return balance >= 0 ? theme.textPrimary : theme.dangerWashText;
  return balance >= 0 ? theme.accentWashText : theme.dangerWashText;
}

/**
 * The Ledger, as the website has it: one account at a time (Cash, then each bank), its opening balance as the first line, every
 * movement with Dr, Cr and the running balance, the Side, From and Amount filters, and the totals under it. "Other accounts" lists
 * what the journal alone has posted to the accounts the Ledger does not show.
 */
export function AccountLedgerView({
  accountNames,
  cashBank,
  otherAccounts,
  latestStatement,
  selected,
  onSelect,
  canEdit,
  onEditOpening,
  onOpenRow,
}: AccountLedgerViewProps) {
  const theme = useTheme();
  // These figures come from plain formatters, so the view subscribes to the currency itself.
  useMoneySignature();
  // `shortDate` reads the calendar preference too.
  useCalendarPreference();

  const [side, setSide] = useState<'any' | 'dr' | 'cr'>('any');
  const [from, setFrom] = useState<'all' | SourceType>('all');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');

  const onOthers = selected === OTHER_ACCOUNTS;
  const account = accountNames.includes(selected) ? selected : accountNames[0] ?? 'Cash';
  const data = onOthers ? null : cashBank[account] ?? null;

  const lo = min.trim() === '' ? null : Number(min);
  const hi = max.trim() === '' ? null : Number(max);

  // The website's filters: a row passes each one that is set. Amounts are the larger of its Dr and Cr, both ends inclusive.
  const shown = useMemo(
    () =>
      (data?.rows ?? []).filter((r) => {
        if (side !== 'any' && !(side === 'dr' ? r.dr > 0 : r.cr > 0)) return false;
        if (from !== 'all' && r.sourceType !== from) return false;
        const amount = Math.max(Number(r.dr) || 0, Number(r.cr) || 0);
        if (lo !== null && amount < lo) return false;
        if (hi !== null && amount > hi) return false;
        return true;
      }),
    [data, side, from, lo, hi],
  );
  const totalDr = shown.reduce((s, r) => s + (Number(r.dr) || 0), 0);
  const totalCr = shown.reduce((s, r) => s + (Number(r.cr) || 0), 0);

  const chips = [
    ...accountNames.map((name) => ({ id: name, label: name, count: cashBank[name]?.rows.length ?? 0 })),
    { id: OTHER_ACCOUNTS, label: 'Other accounts', count: otherAccounts.length },
  ];

  return (
    <View style={styles.wrap}>
      <FilterChips chips={chips} active={onOthers ? OTHER_ACCOUNTS : account} onChange={onSelect} />

      {onOthers ? (
        <View style={[styles.card, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Other accounts</Text>
          <Text style={[styles.note, { color: theme.textSecondary }]}>Only what the journal has posted to them.</Text>
          {otherAccounts.length === 0 ? (
            <Text style={[styles.emptyRow, { color: theme.textSecondary }]}>No journal entries yet for other accounts.</Text>
          ) : (
            otherAccounts.map((s) => (
              <View key={s.key} style={[styles.otherRow, { borderBottomColor: theme.border }]}>
                <View style={styles.otherName}>
                  <Text style={[styles.rowTitle, { color: theme.textPrimary }]} numberOfLines={1}>
                    {s.name}
                  </Text>
                  <Text style={[styles.rowRef, tabularNums, { color: theme.textSecondary }]} numberOfLines={1}>
                    {s.type} · {s.entries} {s.entries === 1 ? 'entry' : 'entries'} · Dr {num(s.dr)} · Cr {num(s.cr)}
                  </Text>
                </View>
                <Text style={[styles.otherBalance, tabularNums, { color: typeColor(theme, s.type, s.balance) }]}>{npr(s.balance)}</Text>
              </View>
            ))
          )}
        </View>
      ) : data ? (
        <View style={[styles.card, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}>
          <View style={styles.cardHead}>
            <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>{account}</Text>
            <Money npr={data.closingBalance} size={16} align="right" />
          </View>
          <Pressable
            onPress={canEdit ? () => onEditOpening(account, data.openingBalanceNPR) : undefined}
            style={[styles.openingChip, { backgroundColor: theme.draftWash }]}
          >
            <Text style={[styles.openingText, tabularNums, { color: theme.textSecondary }]}>
              Opening {npr(data.openingBalanceNPR)}
              {canEdit ? ' · edit' : ''}
            </Text>
          </Pressable>

          <View style={styles.filters}>
            <BookChips items={SIDE_ITEMS} value={side} onChange={setSide} />
            <BookChips items={FROM_ITEMS} value={from} onChange={setFrom} />
            <AmountRange min={min} max={max} onMin={setMin} onMax={setMax} />
          </View>

          <View style={[styles.tableHead, { borderBottomColor: theme.border }]}>
            <Text style={[styles.thParticulars, { color: theme.textSecondary }]}>Particulars</Text>
            <Text style={[styles.thNum, { color: theme.textSecondary }]}>Dr</Text>
            <Text style={[styles.thNum, { color: theme.textSecondary }]}>Cr</Text>
            <Text style={[styles.thNum, { color: theme.textSecondary }]}>Balance</Text>
          </View>

          {/* The opening balance is the first line, whatever the filters are. */}
          <View style={[styles.tr, { borderBottomColor: theme.border }]}>
            <View style={styles.tdParticulars}>
              <Text style={[styles.rowTitle, { color: theme.textPrimary }]} numberOfLines={1}>
                Opening balance
              </Text>
              <Text style={[styles.rowRef, tabularNums, { color: theme.textSecondary }]} numberOfLines={1}>
                {data.openingBalanceDate ? shortDate(data.openingBalanceDate) : '—'}
              </Text>
            </View>
            <Text style={[styles.tdNum, { color: theme.textSecondary }]}>—</Text>
            <Text style={[styles.tdNum, { color: theme.textSecondary }]}>—</Text>
            <Text style={[styles.tdNum, tabularNums, { color: theme.textPrimary, fontWeight: '600' }]}>{num(data.openingBalanceNPR)}</Text>
          </View>

          {shown.length === 0 ? (
            <Text style={[styles.emptyRow, { color: theme.textSecondary }]}>
              {data.rows.length === 0 ? 'No transactions yet.' : 'Nothing matches those filters.'}
            </Text>
          ) : (
            shown.map((r, i) => (
              <Pressable
                key={`${r.sourceType}-${r.sourceId ?? r.docId ?? i}-${i}`}
                disabled={!canEdit}
                onPress={canEdit ? () => onOpenRow(account, r) : undefined}
                style={[styles.tr, { borderBottomColor: theme.border }]}
              >
                <View style={styles.tdParticulars}>
                  <Text style={[styles.rowTitle, { color: theme.textPrimary }]} numberOfLines={1}>
                    {r.particulars}
                  </Text>
                  <Text style={[styles.rowRef, tabularNums, { color: theme.textSecondary }]} numberOfLines={1}>
                    {shortDate(r.date)} · {SOURCE[r.sourceType]}
                    {r.searchKey ? ` · ${r.searchKey}` : ''}
                  </Text>
                </View>
                <Text style={[styles.tdNum, tabularNums, { color: r.dr ? theme.accentWashText : theme.textSecondary }]}>
                  {r.dr ? num(r.dr) : '—'}
                </Text>
                <Text style={[styles.tdNum, tabularNums, { color: r.cr ? theme.dangerWashText : theme.textSecondary }]}>
                  {r.cr ? num(r.cr) : '—'}
                </Text>
                <Text style={[styles.tdNum, tabularNums, { color: theme.textPrimary, fontWeight: '600' }]}>{num(r.balance)}</Text>
              </Pressable>
            ))
          )}

          <View style={[styles.totals, { borderTopColor: theme.border }]}>
            <TotalLine label="Dr" value={npr(totalDr)} tone={theme.accentWashText} />
            <TotalLine label="Cr" value={npr(totalCr)} tone={theme.dangerWashText} />
            <TotalLine label="Closing balance" value={npr(data.closingBalance)} tone={data.closingBalance < 0 ? theme.dangerWashText : theme.textPrimary} strong />
            {account === 'Nabil Bank' && latestStatement ? (
              <TotalLine
                label={`Bank's own balance, ${shortDate(latestStatement.date ?? '')}`}
                value={npr(Number(latestStatement.balance) || 0)}
                tone={theme.textPrimary}
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function TotalLine({ label, value, tone, strong }: { label: string; value: string; tone: string; strong?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.totalLine}>
      <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>{label}</Text>
      <Text style={[styles.totalValue, tabularNums, { color: tone, fontWeight: strong ? '700' : '600' }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  card: { borderRadius: 18, padding: 15, gap: 10 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cardTitle: { fontFamily: fontFamily.semibold, fontSize: 15 },
  note: { fontSize: 12 },
  openingChip: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  openingText: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  filters: { gap: 9 },
  tableHead: { flexDirection: 'row', borderBottomWidth: 1, paddingBottom: 6, marginTop: 2 },
  thParticulars: { flex: 1, fontFamily: fontFamily.medium, fontSize: 11.5 },
  thNum: { width: 64, textAlign: 'right', fontFamily: fontFamily.medium, fontSize: 11.5 },
  emptyRow: { fontSize: 12, paddingVertical: 8 },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1 },
  tdParticulars: { flex: 1, gap: 2, minWidth: 0, paddingRight: 6 },
  rowTitle: { fontSize: 12.5, fontWeight: '600' },
  rowRef: { fontFamily: fontFamily.mono, fontSize: 9.5 },
  tdNum: { width: 64, textAlign: 'right', fontSize: 11, fontFamily: fontFamily.mono },
  totals: { borderTopWidth: 1.5, paddingTop: 10, gap: 6 },
  totalLine: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  totalLabel: { fontFamily: fontFamily.medium, fontSize: 11.5, flexShrink: 1 },
  totalValue: { fontSize: 12.5, fontFamily: fontFamily.mono, flexShrink: 0 },
  otherRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderBottomWidth: 1, gap: 10 },
  otherName: { flex: 1, gap: 2, minWidth: 0 },
  otherBalance: { fontSize: 13, fontWeight: '600', fontFamily: fontFamily.mono, flexShrink: 0 },
});
