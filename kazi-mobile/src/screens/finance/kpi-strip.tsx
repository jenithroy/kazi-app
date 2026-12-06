import { Money } from '@/components/ui/money';
import { StatGrid, StatTile } from '@/components/ui/stat-grid';
import { useTheme } from '@/theme/theme-provider';

export interface KpiStripProps {
  income: number;
  purchases: number;
  expenses: number;
  payroll: number;
  /** The month the payroll figure is for, e.g. "July 2026". Null when nothing has been filed. */
  payrollMonth: string | null;
  netProfit: number;
  onPressPayroll: () => void;
  onPressPurchases: () => void;
}

/** Finance's five headline figures, the website's tiles: income, purchases, expenses, payroll and the net (see `StatGrid`). */
export function KpiStrip({
  income,
  purchases,
  expenses,
  payroll,
  payrollMonth,
  netProfit,
  onPressPayroll,
  onPressPurchases,
}: KpiStripProps) {
  const theme = useTheme();
  const profitColor = netProfit >= 0 ? theme.accentWashText : theme.dangerWashText;

  return (
    <StatGrid inset={false}>
      <StatTile label="Income">
        <Money npr={income} compact size={18} />
      </StatTile>
      <StatTile label="Purchases" onPress={onPressPurchases}>
        <Money npr={purchases} compact size={18} />
      </StatTile>
      <StatTile label="Expenses">
        <Money npr={expenses} compact size={18} />
      </StatTile>
      <StatTile label={payrollMonth ? `Payroll · ${payrollMonth}` : 'Payroll'} onPress={onPressPayroll}>
        <Money npr={payroll} compact size={18} />
      </StatTile>
      <StatTile label={netProfit < 0 ? 'Net loss' : 'Net profit'}>
        <Money npr={netProfit} compact size={18} primaryStyle={{ color: profitColor }} />
      </StatTile>
    </StatGrid>
  );
}
