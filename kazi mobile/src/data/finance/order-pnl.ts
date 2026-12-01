/**
 * Order P&L — per-order revenue vs material / labour / overhead / shipping cost,
 * with an auto labour rate derived from last month's production payroll. Orders
 * come from the Sales module (`src/data/sales`); cost records live in the
 * finance `order_costs` mock collection, keyed by `Order.id`.
 *
 * Reference: `Finance.jsx` "Order P&L" tab. The reference reads units-passed
 * from `production` batch counts; mobile's production mock has no monthly output
 * figure, so `unitsPassed` is passed in (seeded — `LAST_MONTH_UNITS_PASSED`).
 */

import type { Employee } from '../employees-hr/types';
import type { Order } from '../sales/types';
import type { OrderCosts, PayrollRun, ProductionDay } from './types';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * NPR per unit: last month's payroll over last month's pieces that passed QC (the website's labourRatePerUnit). The payroll is last
 * month's finance payroll records, the production workers' only when any are tagged; the pieces are the production batches dated last
 * month. Returns `null` when either is missing, so the tab shows no automatic rate rather than a bogus zero. It is company-wide, so the
 * unfiltered lists are used, as the website does.
 */
export function labourRatePerUnit({
  payroll,
  employees,
  production,
  now = new Date(),
}: {
  payroll: readonly PayrollRun[];
  employees: readonly Employee[];
  production: readonly ProductionDay[];
  now?: Date;
}): number | null {
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  // "YYYY-MM" from the local parts: toISOString() is UTC, which in Nepal turns the 1st's midnight into the month before.
  const lastMonthKey = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, '0')}`;
  const lastMonthName = MONTH_NAMES[lastMonth.getMonth()];
  const lastMonthYear = lastMonth.getFullYear();
  const productionWorkers = new Set(employees.filter((e) => e.productionWorker).map((e) => (e.name || '').toLowerCase()));
  const lastMonthPayroll = payroll
    .filter((r) => r.month === lastMonthName && Number(r.year) === lastMonthYear)
    .filter((r) => productionWorkers.size === 0 || productionWorkers.has((r.staffName || '').toLowerCase()))
    .reduce((s, r) => s + Number(r.grossNPR || r.netNPR || 0), 0);
  const lastMonthUnits = production
    .filter((b) => (b.date || '').slice(0, 7) === lastMonthKey)
    .reduce((s, b) => s + Number(b.passed || 0), 0);
  return lastMonthPayroll > 0 && lastMonthUnits > 0 ? lastMonthPayroll / lastMonthUnits : null;
}

export interface OrderPnlRow {
  order: Order;
  revenue: number;
  material: number;
  labour: number;
  /** Labour came from the auto rate (no saved cost record for this order). */
  labourIsAuto: boolean;
  overhead: number;
  shipping: number;
  totalCost: number;
  profit: number;
  /** null when revenue is 0. Callers show a "No costs" state when `!hasCosts`. */
  margin: number | null;
  hasCosts: boolean;
}

export function buildOrderPnl(
  orders: Order[],
  costsByOrder: Record<string, OrderCosts>,
  labourRate: number | null,
): OrderPnlRow[] {
  return orders.map((order) => {
    const costs = costsByOrder[order.id];
    const hasRecord = costs != null;
    const revenue = order.value;
    const material = costs?.material ?? 0;
    const autoLabour = !hasRecord && labourRate ? Math.round(labourRate * order.qty) : 0;
    const labour = hasRecord ? costs.labour : autoLabour;
    const labourIsAuto = !hasRecord && autoLabour > 0;
    const overhead = costs?.overhead ?? 0;
    const shipping = costs?.shipping ?? 0;
    const totalCost = material + labour + overhead + shipping;
    const profit = revenue - totalCost;
    return {
      order,
      revenue,
      material,
      labour,
      labourIsAuto,
      overhead,
      shipping,
      totalCost,
      profit,
      margin: revenue > 0 ? (profit / revenue) * 100 : null,
      hasCosts: totalCost > 0,
    };
  });
}

export interface OrderPnlSummary {
  revenue: number;
  cost: number;
  profit: number;
  /** Mean margin over rows that have both revenue and cost data. null if none. */
  avgMargin: number | null;
  withCostCount: number;
}

export function summariseOrderPnl(rows: OrderPnlRow[]): OrderPnlSummary {
  const revenue = rows.reduce((n, r) => n + r.revenue, 0);
  const cost = rows.reduce((n, r) => n + r.totalCost, 0);
  const withMargin = rows.filter((r) => r.revenue > 0 && r.hasCosts && r.margin != null);
  return {
    revenue,
    cost,
    profit: revenue - cost,
    avgMargin: withMargin.length ? withMargin.reduce((n, r) => n + (r.margin as number), 0) / withMargin.length : null,
    withCostCount: withMargin.length,
  };
}
