import { Money } from '@/components/ui/money';
import { StatGrid, StatTile } from '@/components/ui/stat-grid';
import { useTheme } from '@/theme/theme-provider';

export interface KpiStripProps {
  payrollMTD: number;
  totalExpenses: number;
  totalPurchases: number;
  netProfit: number;
  onPressPayroll: () => void;
  onPressPurchases: () => void;
}

/** Finance's four headline figures, two to a row so all four are in view (see `StatGrid`). */
export function KpiStrip({ payrollMTD, totalExpenses, totalPurchases, netProfit, onPressPayroll, onPressPurchases }: KpiStripProps) {
  const theme = useTheme();
  const profitColor = netProfit >= 0 ? theme.accentWashText : theme.dangerWashText;

  return (
    <StatGrid>
      <StatTile label="Payroll MTD" onPress={onPressPayroll}>
        <Money npr={payrollMTD} compact size={18} />
      </StatTile>
      <StatTile label="Total expenses">
        <Money npr={totalExpenses} compact size={18} />
      </StatTile>
      <StatTile label="Total purchases" onPress={onPressPurchases}>
        <Money npr={totalPurchases} compact size={18} />
      </StatTile>
      <StatTile label="Net profit / loss">
        <Money npr={netProfit} compact size={18} primaryStyle={{ color: profitColor }} />
      </StatTile>
    </StatGrid>
  );
}
