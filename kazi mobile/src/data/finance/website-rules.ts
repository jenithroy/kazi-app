/**
 * The website's money rules, ported as they are. The accountant has validated
 * the website's figures, so the phone must show the same numbers: the Finance
 * tiles and P&L, the owner dashboard's Revenue and Still owed, and the payable
 * count. Each rule names the website file it comes from.
 *
 * The defaults are the website's: Nepal, and every year (no fiscal year and no
 * date range picked). Amounts are NPR; every invoice on the website is NPR.
 */
import type { RegionId } from '@/lib/region-store';
import type { Invoice } from '@/data/billing/types';
import type { PurchaseEntry } from '@/data/purchases/types';

import type { Account, Expense, JournalEntry, PayrollRun } from './types';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const sum = <T,>(rows: readonly T[], pick: (row: T) => number): number =>
  rows.reduce((total, row) => total + (Number(pick(row)) || 0), 0);

// ---- regions (website: src/utils/region.js)

/** Anything that names a region becomes 'nepal' or 'uk'; anything else is '' (untagged). */
export function normaliseRegion(value: unknown): RegionId | '' {
  if (!value) return '';
  const v = String(value).trim().toLowerCase();
  if (v === 'uk' || v === 'gb' || v === 'united kingdom' || v === 'britain') return 'uk';
  if (v === 'nepal' || v === 'np' || v === 'np-ktm' || v === 'kathmandu') return 'nepal';
  return '';
}

/** A row is on screen for a region when it is tagged with it, or untagged (untagged rows show under both). */
export function inRegion(row: { region?: unknown }, region: RegionId): boolean {
  const tagged = normaliseRegion(row.region);
  return !tagged || tagged === region;
}

export function filterByRegion<T extends { region?: unknown }>(rows: readonly T[], region: RegionId): T[] {
  return rows.filter((row) => inRegion(row, region));
}

// ---- dates (the website keys its days and months on the local clock)

const pad2 = (n: number) => String(n).padStart(2, '0');

export const localDay = (d: Date): string => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export const localMonth = (d: Date): string => localDay(d).slice(0, 7);
export const monthBefore = (d: Date): string => localMonth(new Date(d.getFullYear(), d.getMonth() - 1, 1));

// ---- invoices (website: src/pages/dash/shared.jsx `invoiceSummary`; src/pages/dash/OwnerDash.jsx revenue)

export interface InvoiceBucket {
  n: number;
  npr: number;
}

export interface Receivables {
  paid: InvoiceBucket;
  draft: InvoiceBucket;
  open: InvoiceBucket;
  overdue: InvoiceBucket;
  /** "Still owed": the full total of every open and overdue invoice, as the website's dashboard counts it. */
  outstandingNPR: number;
  overdueNPR: number;
  /** How many open and overdue invoices there are, and how many customers they belong to. */
  owingInvoices: number;
  owingCustomers: number;
}

const storedTotal = (i: Invoice): number => i.storedTotalNPR ?? 0;

export function receivables(invoices: readonly Invoice[], today: string): Receivables {
  const live = invoices.filter((i) => i.storedStatus !== 'Cancelled');
  const isPaid = (i: Invoice) => i.storedStatus === 'Paid';
  const isDraft = (i: Invoice) => i.storedStatus === 'Draft';
  const isLate = (i: Invoice) => !isPaid(i) && !isDraft(i) && !!i.storedDueDate && i.storedDueDate < today;
  const bucket = (rows: Invoice[]): InvoiceBucket => ({ n: rows.length, npr: sum(rows, storedTotal) });

  const overdueRows = live.filter(isLate);
  const openRows = live.filter((i) => !isPaid(i) && !isDraft(i) && !isLate(i));
  const owing = [...openRows, ...overdueRows];
  const overdue = bucket(overdueRows);
  const open = bucket(openRows);

  return {
    paid: bucket(live.filter(isPaid)),
    draft: bucket(live.filter(isDraft)),
    open,
    overdue,
    outstandingNPR: open.npr + overdue.npr,
    overdueNPR: overdue.npr,
    owingInvoices: owing.length,
    owingCustomers: new Set(owing.map((i) => (i.clientName ?? '').trim().toLowerCase())).size,
  };
}

/**
 * Revenue on the owner dashboard: this month's paid invoices, or last month's
 * when nothing is paid yet this month. Website: `OwnerDash.jsx`.
 */
export function paidRevenue(invoices: readonly Invoice[], now: Date): { totalPaidNPR: number; isLastMonth: boolean } {
  const paidIn = (month: string) =>
    invoices.filter((i) => i.storedStatus === 'Paid' && (i.storedDate ?? '').slice(0, 7) === month);
  const thisMonth = paidIn(localMonth(now));
  const rows = thisMonth.length > 0 ? thisMonth : paidIn(monthBefore(now));
  return { totalPaidNPR: sum(rows, storedTotal), isLastMonth: thisMonth.length === 0 };
}

// ---- payroll (website: src/pages/Finance.jsx via `summarise`; `profitAndLoss` for the P&L)

const payOf = (r: PayrollRun): number => r.grossNPR || r.netNPR || 0;

export interface PayrollTile {
  npr: number;
  /** The month the figure is for, e.g. "July 2026". Null when nothing has been filed. */
  monthLabel: string | null;
}

/**
 * The Finance page's Payroll tile: the current month's records if there are
 * any, otherwise the latest month that has records, and it says which.
 */
export function payrollTile(payroll: readonly PayrollRun[], now: Date): PayrollTile {
  const curName = MONTHS[now.getMonth()];
  const curYear = now.getFullYear();
  const current = payroll.filter((r) => r.month === curName && r.year === curYear);
  if (current.length > 0) return { npr: sum(current, payOf), monthLabel: `${curName} ${curYear}` };

  let latest: { year: number; index: number; month: string } | null = null;
  for (const r of payroll) {
    const index = MONTHS.indexOf(r.month);
    if (!r.year || index < 0) continue;
    if (!latest || r.year > latest.year || (r.year === latest.year && index > latest.index)) {
      latest = { year: r.year, index, month: r.month };
    }
  }
  if (!latest) return { npr: 0, monthLabel: null };
  const rows = payroll.filter((r) => r.month === latest!.month && r.year === latest!.year);
  return { npr: sum(rows, payOf), monthLabel: `${latest.month} ${latest.year}` };
}

// ---- profit and loss (website: src/lib/finance.js `profitAndLoss`)

export interface WebsitePnl {
  salesRevenue: number;
  otherIncome: number;
  totalIncome: number;
  operatingExpenses: number;
  purchases: number;
  payroll: number;
  journalExpenses: number;
  totalExpenses: number;
  netProfit: number;
}

export interface PnlInput {
  invoices: readonly Invoice[];
  entries: readonly JournalEntry[];
  accounts: readonly Account[];
  expenses: readonly Expense[];
  purchases: readonly PurchaseEntry[];
  payroll: readonly PayrollRun[];
  now: Date;
}

/**
 * Income against everything spent. Income is the full total of paid invoices
 * plus journal entries credited to an Income account. Spending is expenses,
 * purchases, this year's payroll and journal entries debited to an Expense
 * account.
 */
export function profitAndLoss(input: PnlInput): WebsitePnl {
  const typeOf = (name: string) => input.accounts.find((a) => a.name === name)?.type;

  const salesRevenue = sum(
    input.invoices.filter((i) => i.storedStatus === 'Paid'),
    storedTotal,
  );
  const otherIncome = sum(
    input.entries.filter((e) => typeOf(e.creditAccount) === 'Income'),
    (e) => e.amountNPR,
  );
  const totalIncome = salesRevenue + otherIncome;

  const operatingExpenses = sum(input.expenses, (e) => e.amountNPR);
  const purchases = sum(input.purchases, (p) => p.amountNPR);
  const year = input.now.getFullYear();
  const payroll = sum(input.payroll.filter((r) => r.year === year), payOf);
  const journalExpenses = sum(
    input.entries.filter((e) => typeOf(e.debitAccount) === 'Expense'),
    (e) => e.amountNPR,
  );
  const totalExpenses = operatingExpenses + purchases + payroll + journalExpenses;

  return {
    salesRevenue,
    otherIncome,
    totalIncome,
    operatingExpenses,
    purchases,
    payroll,
    journalExpenses,
    totalExpenses,
    netProfit: totalIncome - totalExpenses,
  };
}

// ---- expenses (website: src/lib/finance.js `expenseStats`)

/** Expenses not marked paid, which is what the website calls unpaid. */
export function payableExpenses(expenses: readonly Expense[]): { count: number; npr: number } {
  const unpaid = expenses.filter((e) => e.status !== 'Paid');
  return { count: unpaid.length, npr: sum(unpaid, (e) => e.amountNPR) };
}

// ---- the Billing page's top row (website: src/lib/billing.js `summarise`, `creditDue`, `isOverdue`)

/** Statuses that have been paid, delivered or accepted: nothing is still owed on them. */
const SETTLED = new Set(['Paid', 'Delivered', 'Accepted', 'Rejected']);

/** What is still owed on an invoice in NPR: its total less what has been paid, never below zero. */
const creditOf = (i: Invoice): number => Math.max(0, storedTotal(i) - (i.storedAmountPaid ?? 0));

export interface BillingSummary {
  /** "Invoiced": every live invoice's total. */
  invoiced: number;
  /** "Collected": the totals of paid invoices, plus what has been paid on part-paid ones. */
  collected: number;
  /** "Credit outstanding": what is still owed on every invoice that is not settled, drafts included. */
  creditOutstanding: number;
  /** Live invoices that still owe money (the website's "Credit due" filter), and the customers they belong to. */
  creditDueCount: number;
  creditDueCustomers: number;
  /** "Overdue": what is owed on invoices whose due day has passed. */
  overdueNPR: number;
  overdueCount: number;
  /** VAT on live invoices, and the VAT collected: all of it on paid invoices, its share on part-paid ones. */
  vatInvoiced: number;
  vatCollected: number;
  liveCount: number;
}

export function billingSummary(invoices: readonly Invoice[], today: string): BillingSummary {
  const live = invoices.filter((i) => i.storedStatus !== 'Cancelled');
  const paidLike = (i: Invoice) => SETTLED.has(i.storedStatus ?? '') && i.storedStatus !== 'Rejected';
  const creditDue = live.filter((i) => creditOf(i) > 0.005);
  const overdue = live.filter((i) => creditOf(i) > 0.5 && !!i.storedDueDate && i.storedDueDate < today);
  const partial = live.filter((i) => i.storedStatus === 'Partial');
  const vatCollected = sum(
    live.filter((i) => i.storedStatus === 'Paid' || i.storedStatus === 'Partial'),
    (i) => {
      const vatNpr = i.storedVatNPR ?? 0;
      if (i.storedStatus === 'Paid') return vatNpr;
      const t = storedTotal(i);
      return vatNpr * (t > 0 ? (i.storedAmountPaid ?? 0) / t : 0);
    },
  );
  return {
    invoiced: sum(live, storedTotal),
    collected: sum(live.filter(paidLike), storedTotal) + sum(partial, (i) => i.storedAmountPaid ?? 0),
    creditOutstanding: sum(live.filter((i) => !SETTLED.has(i.storedStatus ?? '')), creditOf),
    creditDueCount: creditDue.length,
    creditDueCustomers: new Set(creditDue.map((i) => (i.clientName ?? '').trim().toLowerCase())).size,
    overdueNPR: sum(overdue, creditOf),
    overdueCount: overdue.length,
    vatInvoiced: sum(live, (i) => i.storedVatNPR ?? 0),
    vatCollected,
    liveCount: live.length,
  };
}
