import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';
import type { PurchaseEntry } from '@/data/purchases/types';
import type { WebsitePnl as ProfitAndLoss } from '@/data/finance/website-rules';
import { money, moneyDigits, useMoneySignature } from '@/lib/money';

/** The section a profit and loss line comes from; a line opens it, as the website's lines link to their records. */
export type PnlSection = 'billing' | 'journal' | 'expenses' | 'purchases';

export interface PnlViewProps {
  pnl: ProfitAndLoss;
  purchases: PurchaseEntry[];
  onOpen: (section: PnlSection) => void;
}

interface Line {
  label: string;
  sub?: string;
  value: number;
  go?: PnlSection;
}

const npr = (n: number) => money(n, { grouping: 'en-IN' });

/** Category rows print bare digits under a heading that already names the currency. */
const num = (n: number) => moneyDigits(n, 'en-IN');

/**
 * Profit and loss, as the website has it: income against everything spent, with each line's own figure and what it is made of.
 * The three bars are the same three numbers set against each other. Lines that come from a record open that record's section.
 */
export function PnlView({ pnl, purchases, onOpen }: PnlViewProps) {
  const theme = useTheme();
  // These figures come from plain formatters, so the view subscribes to the currency itself.
  useMoneySignature();
  const loss = pnl.netProfit < 0;

  const incomeLines: Line[] = [
    { label: 'Sales', sub: 'paid invoices', value: pnl.salesRevenue, go: 'billing' },
    { label: 'Other income', sub: 'journal entries to an income account', value: pnl.otherIncome, go: 'journal' },
  ];
  const expenseLines: Line[] = [
    { label: 'Expenses', sub: 'the Expenses section', value: pnl.operatingExpenses, go: 'expenses' },
    { label: 'Purchases', sub: 'bills from suppliers', value: pnl.purchases, go: 'purchases' },
    { label: 'Payroll', sub: 'this calendar year', value: pnl.payroll },
    // The website shows this line only when there is something in it.
    ...(pnl.journalExpenses > 0
      ? [{ label: 'Journal expenses', sub: 'entries to an expense account', value: pnl.journalExpenses, go: 'journal' as const }]
      : []),
  ];

  const top = Math.max(pnl.totalIncome, pnl.totalExpenses, Math.abs(pnl.netProfit), 1);
  const bars = [
    { label: 'Income', value: pnl.totalIncome, color: theme.onHero.accent },
    { label: 'Expenses', value: pnl.totalExpenses, color: theme.onHero.danger },
    { label: loss ? 'Net loss' : 'Net profit', value: Math.abs(pnl.netProfit), color: loss ? theme.onHero.danger : theme.onHero.accent },
  ];

  const byCategory = new Map<string, number>();
  purchases.forEach((p) => byCategory.set(p.category, (byCategory.get(p.category) ?? 0) + p.amountNPR));
  const catRows = [...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const catMax = catRows[0]?.[1] ?? 1;

  return (
    <View style={styles.wrap}>
      <Card elevation="hero" style={styles.netCard}>
        <Text style={[styles.eyebrow, { color: theme.onHero.textMuted }]}>{loss ? 'Net loss' : 'Net profit'}</Text>
        <Money npr={Math.abs(pnl.netProfit)} size={30} hero primaryStyle={styles.netValue} />
        <View style={styles.bars}>
          {bars.map((b) => (
            <View key={b.label} style={styles.bar}>
              <View style={styles.barHead}>
                <Text style={[styles.barLabel, { color: theme.onHero.textMuted }]}>{b.label}</Text>
                <Text style={[styles.barValue, tabularNums, { color: theme.onHero.text }]}>{npr(b.value)}</Text>
              </View>
              <View style={[styles.track, { backgroundColor: theme.onHero.textMuted }]}>
                <View style={[styles.fill, { width: `${Math.max(2, (b.value / top) * 100)}%`, backgroundColor: b.color }]} />
              </View>
            </View>
          ))}
        </View>
      </Card>

      <Card elevation="raised" style={styles.section}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>Income</Text>
        {incomeLines.map((l) => (
          <LineRow key={l.label} line={l} onOpen={onOpen} />
        ))}
        <TotalLine label="Total income" value={pnl.totalIncome} />

        <View style={styles.gap} />
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>Expenses</Text>
        {expenseLines.map((l) => (
          <LineRow key={l.label} line={l} onOpen={onOpen} />
        ))}
        <TotalLine label="Total expenses" value={pnl.totalExpenses} />

        <View style={[styles.netRow, { borderTopColor: theme.border }]}>
          <Text style={[styles.netRowLabel, { color: theme.textPrimary }]}>{loss ? 'Net loss' : 'Net profit'}</Text>
          <Money npr={Math.abs(pnl.netProfit)} size={16} align="right" />
        </View>
      </Card>

      {catRows.length > 0 ? (
        <Card elevation="raised" style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>Purchases by category</Text>
          {catRows.map(([cat, val]) => (
            <View key={cat} style={styles.catRow}>
              <Text style={[styles.catName, { color: theme.textPrimary }]} numberOfLines={1}>
                {cat}
              </Text>
              <View style={[styles.catTrack, { backgroundColor: theme.draftWash }]}>
                <View style={[styles.catFill, { width: `${Math.max(4, (val / catMax) * 100)}%`, backgroundColor: theme.accent }]} />
              </View>
              <Text style={[styles.catVal, tabularNums, { color: theme.textSecondary }]}>{num(val)}</Text>
            </View>
          ))}
        </Card>
      ) : null}
    </View>
  );
}

function LineRow({ line, onOpen }: { line: Line; onOpen: (section: PnlSection) => void }) {
  const theme = useTheme();
  const open = line.go ? () => onOpen(line.go as PnlSection) : undefined;
  return (
    <Pressable
      disabled={!open}
      onPress={open}
      accessibilityRole={open ? 'button' : undefined}
      accessibilityLabel={open ? `${line.label}: open it` : undefined}
      style={styles.line}
    >
      <View style={styles.lineText}>
        <Text style={[styles.lineLabel, { color: theme.textPrimary }]}>{line.label}</Text>
        {line.sub ? <Text style={[styles.lineSub, { color: theme.textSecondary }]}>{line.sub}</Text> : null}
      </View>
      <Money npr={line.value} size={13} align="right" />
    </Pressable>
  );
}

function TotalLine({ label, value }: { label: string; value: number }) {
  const theme = useTheme();
  return (
    <View style={[styles.totalRow, { borderTopColor: theme.border }]}>
      <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>{label}</Text>
      <Money npr={value} size={14} align="right" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  netCard: { padding: 18, gap: 10 },
  eyebrow: { fontFamily: fontFamily.medium, fontSize: 12 },
  netValue: { fontWeight: '700' },
  bars: { gap: 10, marginTop: 4 },
  bar: { gap: 5 },
  barHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 },
  barLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  barValue: { fontFamily: fontFamily.mono, fontSize: 11.5 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', opacity: 0.35 },
  fill: { height: 8, borderRadius: 4 },
  section: { padding: 16, gap: 8 },
  sectionTitle: { fontFamily: fontFamily.semibold, fontSize: 15 },
  gap: { height: 8 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 6 },
  lineText: { flex: 1, gap: 2, minWidth: 0 },
  lineLabel: { fontSize: 13, fontWeight: '600' },
  lineSub: { fontSize: 11.5 },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, paddingTop: 8, marginTop: 4 },
  totalLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  netRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1.5, paddingTop: 10, marginTop: 6 },
  netRowLabel: { fontSize: 14, fontWeight: '700' },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  catName: { width: 110, fontSize: 12.5 },
  catTrack: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  catFill: { height: 8, borderRadius: 4 },
  catVal: { width: 84, textAlign: 'right', fontSize: 11.5 },
});
