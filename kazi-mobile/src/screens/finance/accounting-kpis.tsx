import { StyleSheet, Text } from 'react-native';

import { Money } from '@/components/ui/money';
import { StatGrid, StatTile } from '@/components/ui/stat-grid';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';

export interface AccountingKpisProps {
  totalIncome: number;
  totalExpenses: number;
  netProfit: number;
  entryCount: number;
}

/**
 * The four summary stats from the reference `Accounting.jsx` — Total Income /
 * Total Expenses / Net Profit-Loss / Journal entry count. Sits above the shared
 * Finance section switcher when it renders in `variant="accounting"`, two to a
 * row so all four are in view (see `StatGrid`).
 */
export function AccountingKpis({ totalIncome, totalExpenses, netProfit, entryCount }: AccountingKpisProps) {
  const theme = useTheme();
  const profitColor = netProfit >= 0 ? theme.accentWashText : theme.dangerWashText;

  return (
    <StatGrid inset={false}>
      <StatTile label="Total income">
        <Money npr={totalIncome} compact size={18} />
      </StatTile>
      <StatTile label="Total expenses">
        <Money npr={totalExpenses} compact size={18} />
      </StatTile>
      <StatTile label={`Net ${netProfit >= 0 ? 'profit' : 'loss'}`}>
        <Money npr={Math.abs(netProfit)} compact size={18} primaryStyle={{ color: profitColor }} />
      </StatTile>
      <StatTile label="Journal entries">
        <Text style={[styles.count, tabularNums, { color: theme.textPrimary }]}>{entryCount}</Text>
      </StatTile>
    </StatGrid>
  );
}

const styles = StyleSheet.create({
  count: { fontFamily: fontFamily.semibold, fontSize: 18 },
});
