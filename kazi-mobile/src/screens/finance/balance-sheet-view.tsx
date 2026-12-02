import { StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/ui/card';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';
import { balances, type BalanceLine, type BalanceSheetW } from '@/data/finance/website-books';
import { money, useMoneySignature } from '@/lib/money';

export interface BalanceSheetViewProps {
  sheet: BalanceSheetW;
}

const npr = (n: number) => money(n, { grouping: 'en-IN' });

/**
 * The balance sheet, as the website has it: what the business has, owes and what is left for its owners, every account of each
 * kind (a zero balance included), as the position at the end of the chosen period.
 */
export function BalanceSheetView({ sheet }: BalanceSheetViewProps) {
  const theme = useTheme();
  // These figures come from plain formatters, so the view subscribes to the currency itself.
  useMoneySignature();
  const level = balances(sheet);
  const outBy = Math.abs(sheet.totalAssets - sheet.totalLiabilities - sheet.totalEquity);

  return (
    <View style={styles.wrap}>
      <Text style={[styles.note, { color: theme.textSecondary }]}>As of today</Text>
      <Group title="Assets" lines={sheet.assets} total={sheet.totalAssets} tone={theme.accentWashText} />
      <Group title="Liabilities" lines={sheet.liabilities} total={sheet.totalLiabilities} tone={theme.dangerWashText} />
      <Group title="Equity" lines={sheet.equity} total={sheet.totalEquity} tone={theme.textPrimary} />

      <Card elevation="raised" style={styles.checkCard}>
        <View style={styles.checkRow}>
          <Text style={[styles.checkLabel, { color: theme.textSecondary }]}>Assets</Text>
          <Text style={[styles.checkValue, tabularNums, { color: theme.textPrimary }]}>{npr(sheet.totalAssets)}</Text>
        </View>
        <View style={styles.checkRow}>
          <Text style={[styles.checkLabel, { color: theme.textSecondary }]}>Liabilities + equity</Text>
          <Text style={[styles.checkValue, tabularNums, { color: theme.textPrimary }]}>
            {npr(sheet.totalLiabilities + sheet.totalEquity)}
          </Text>
        </View>
        <View style={[styles.checkResult, { backgroundColor: level ? theme.accentWash : theme.warningWash }]}>
          <Text style={[styles.checkResultText, { color: level ? theme.accentWashText : theme.warningWashText }]}>
            {level ? 'Balances' : `Out by ${npr(outBy)}`}
          </Text>
        </View>
      </Card>
    </View>
  );
}

function Group({ title, lines, total, tone }: { title: string; lines: BalanceLine[]; total: number; tone: string }) {
  const theme = useTheme();
  return (
    <Card elevation="raised" style={styles.section}>
      <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>{title}</Text>
      {lines.length === 0 ? (
        <Text style={[styles.empty, { color: theme.textSecondary }]}>No accounts</Text>
      ) : (
        lines.map((l) => (
          <View key={l.id ?? l.name} style={styles.row}>
            <Text style={[styles.rowName, { color: theme.textPrimary }]} numberOfLines={1}>
              {l.name}
            </Text>
            <Text style={[styles.rowValue, tabularNums, { color: l.balance < 0 ? theme.dangerWashText : theme.textPrimary }]}>
              {npr(l.balance)}
            </Text>
          </View>
        ))
      )}
      <View style={[styles.totalRow, { borderTopColor: theme.border }]}>
        <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>Total {title.toLowerCase()}</Text>
        <Text style={[styles.totalValue, tabularNums, { color: tone }]}>{npr(total)}</Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  note: { fontSize: 12, paddingHorizontal: 2 },
  section: { padding: 16, gap: 8 },
  sectionTitle: { fontFamily: fontFamily.semibold, fontSize: 15 },
  empty: { fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  rowName: { flex: 1, fontSize: 13, minWidth: 0 },
  rowValue: { fontSize: 12.5, fontFamily: fontFamily.mono, flexShrink: 0 },
  totalRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', borderTopWidth: 1.5, paddingTop: 8, marginTop: 3 },
  totalLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  totalValue: { fontSize: 13.5, fontWeight: '700', fontFamily: fontFamily.mono },
  checkCard: { padding: 16, gap: 9 },
  checkRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  checkLabel: { fontSize: 13 },
  checkValue: { fontSize: 13, fontFamily: fontFamily.mono, fontWeight: '600' },
  checkResult: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, marginTop: 2 },
  checkResultText: { fontSize: 12, fontWeight: '600', textAlign: 'center' },
});
