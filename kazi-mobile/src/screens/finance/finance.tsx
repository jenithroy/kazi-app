import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { useAuth } from '@/auth/auth-context';
import { useToast } from '@/components/toast/toast-provider';
import { askConfirm } from '@/components/ui/ask-confirm';
import { Icon } from '@/components/ui/icon';
import { isoDay } from '@/lib/date-display';
import { BS_MONTHS_EN, bsFromAD, currentFiscalYear } from '@/lib/nepaliDate';
import { PermissionNotice } from '@/components/ui/permission-notice';
import { isBlocked, ScreenGate } from '@/components/ui/screen-gate';
import { ScreenHeader } from '@/components/ui/screen-header';
import { TabStrip, type TabDef } from '@/components/ui/tab-strip';
import { useModulePresentation } from '@/components/tab-bar/use-own-tab';
import { useBackHandler } from '@/lib/use-back-handler';
import { useScrollTop } from '@/lib/use-scroll-top';
import { useTheme } from '@/theme/theme-provider';
import * as haptics from '@/lib/haptics';
import { fontFamily } from '@/theme';
import { useInvoices } from '@/data/billing/hooks';
import { balance as invoiceBalance, isOverdue, nprOf, paid as invoicePaid } from '@/data/billing/utils';
import { useEmployees } from '@/data/employees-hr/hooks';
import { MONTHS } from '@/data/employees-hr/mock';
import { pay } from '@/data/employees-hr/utils';
import { useEntries as usePurchaseEntries } from '@/data/purchases/hooks';
import { useOrders } from '@/data/sales/hooks';
import {
  useAccounts,
  useAddBankTransaction,
  useAddExpense,
  useAddJournalEntry,
  useAddVatBill,
  useBankTransactions,
  useDeleteBankTransaction,
  useDeleteExpense,
  useDeleteJournalEntry,
  useDeleteOrderCosts,
  useDeleteVatBill,
  useExpenses,
  useJournalEntries,
  useOrderCosts,
  usePayroll,
  useUndoBankTransactions,
  useUndoExpenses,
  useUndoJournalEntries,
  useUndoOrderCosts,
  useUndoVatBills,
  useUpdateAccountOpening,
  useUpdateBankTransaction,
  useUpdateExpense,
  useUpdateJournalEntry,
  useUpsertOrderCosts,
  useVatBills,
  useBooksPayments,
  useProductionOutput,
} from '@/data/finance/hooks';
import { buildBooks } from '@/data/finance/book-rows';
import { buildFiscalYearEntries, groupByBSMonth, summariseFiscalYears, totalFiscalYear } from '@/data/finance/fiscal-years';
import type { DayBookRowW, LedgerRowW } from '@/data/finance/website-books';
import { expenseCategory } from '@/data/finance/mock';
import { buildOrderPnl, labourRatePerUnit, summariseOrderPnl, type OrderPnlRow } from '@/data/finance/order-pnl';
import { billingSummary, filterByRegion, localDay, payableExpenses, payrollTile, profitAndLoss } from '@/data/finance/website-rules';
import { RegionSwitch } from '@/components/ui/region-switch';
import { useRegion } from '@/lib/region-store';
import { lakh } from '@/data/finance/utils';
import { toCSV } from '@/lib/export/csv';
import type { Expense, ExpenseCategoryId, JournalEntry, LedgerRowType, OrderCosts, VatBill } from '@/data/finance/types';

import { PurchasesPane } from '@/screens/purchases/purchases-pane';
import { money, useMoneySignature } from '@/lib/money';
import { mockUndo } from '@/lib/supabase/undo';

import { AccountLedgerView } from './account-ledger-view';
import { AccountingKpis } from './accounting-kpis';
import { AddExpenseSheet, type ExpenseDraft } from './add-expense-sheet';
import { BalanceSheetView } from './balance-sheet-view';
import { BankTxSheet, type BankTxDraft } from './bank-tx-sheet';
import { BankView } from './bank-view';
import { DayBookView } from './day-book-view';
import { ExpensesView } from './expenses-view';
import { JournalSheet, isAdvanceAccount, type JournalDraft } from './journal-sheet';
import { JournalView } from './journal-view';
import { KpiStrip } from './kpi-strip';
import { LedgerEntrySheet, type LedgerDraft } from './ledger-entry-sheet';
import { LedgerView, type LedgerFilter, type LedgerViewMonth } from './ledger-view';
import { OpeningBalanceSheet } from './opening-balance-sheet';
import { OrderCostsSheet, type OrderCostsDraft } from './order-costs-sheet';
import { OrderPnlView, type OrderPnlFilter } from './order-pnl-view';
import { Overview } from './overview';
import { PnlView, type PnlSection } from './pnl-view';
import { VatBillSheet, type VatBillDraft } from './vat-bill-sheet';
import { VatBillsView } from './vat-bills-view';
import { YearsView } from './years-view';

type FinanceTabId = 'overview' | 'expenses' | 'vat-bills' | 'purchases' | 'journal' | 'ledger' | 'day-book' | 'bank' | 'pnl' | 'balance-sheet' | 'order-pnl';
type Drill = 'years' | 'fy-transactions' | null;
type VatSheet = { mode: 'upload' | 'view' | null; bill: VatBill | null };
type OpeningSheet = { open: boolean; account: string; current: number };

const today = () => new Date().toISOString().slice(0, 10);

function emptyExpenseDraft(): ExpenseDraft {
  // The website's defaults: paid from cash, Nabil Bank if it is a bank payment, and not paid until someone says it is.
  return { amount: '', categoryId: 'utilities', note: '', source: 'Cash', bankName: 'Nabil Bank', paid: false, date: today(), hasReceipt: false };
}
function emptyBillDraft(expenseId = ''): VatBillDraft {
  return { expenseId, fileName: '', kind: 'image', date: today() };
}
function emptyJournalDraft(): JournalDraft {
  return { id: null, date: today(), amount: '', debitAccount: '', creditAccount: '', description: '', reference: '', partyName: '' };
}
function emptyBankDraft(): BankTxDraft {
  return { bankChoice: 'Bank - NIC Asia', otherBank: '', date: today(), description: '', amount: '', direction: 'Credit', category: 'Customer receipt', reference: '' };
}
function emptyOrderCostsDraft(): OrderCostsDraft {
  return { material: '', labour: '', overhead: '', shipping: '' };
}
function orderCostsDraftFrom(c: OrderCosts): OrderCostsDraft {
  return {
    material: c.material ? String(c.material) : '',
    labour: c.labour ? String(c.labour) : '',
    overhead: c.overhead ? String(c.overhead) : '',
    shipping: c.shipping ? String(c.shipping) : '',
  };
}
function journalDraftFrom(e: JournalEntry): JournalDraft {
  return {
    id: e.id,
    date: e.date,
    amount: String(e.amountNPR),
    debitAccount: e.debitAccount,
    creditAccount: e.creditAccount,
    description: e.description,
    reference: e.reference,
    partyName: e.partyName ?? '',
  };
}

export interface FinanceProps {
  /**
   * `'accounting'` renders the journal / ledger / P&L / balance-sheet subset
   * with an Accounting header — the reference `Accounting.jsx` is literally
   * `Finance.jsx` minus 5 tabs, sharing the same `journal_entries` + `accounts`
   * collections (plan item 12).
   */
  variant?: 'finance' | 'accounting';
}

/** The BS month we are actually in — the header used to hardcode "Bhadra 2083". */
function currentBSMonth(): string {
  const { year, month } = bsFromAD(isoDay(new Date()));
  return `${BS_MONTHS_EN[month - 1]} ${year}`;
}

export function Finance({ variant = 'finance' }: FinanceProps = {}) {
  const theme = useTheme();
  // Money is formatted by plain functions (`@/lib/money`), so this is what
  // re-renders the screen when the currency preference or the rate changes.
  useMoneySignature();
  const toast = useToast();
  const router = useRouter();
  const { profile, can, financeTab } = useAuth();
  const isAccounting = variant === 'accounting';
  const section = isAccounting ? 'accounting' : 'finance';
  // Accounting is always a pushed route of its own — `accounting` is nobody's
  // tab section, so asking about it yields the pushed presentation, which is
  // exactly right for a screen that lives outside `(tabs)`.
  const { showBack, bottomInset } = useModulePresentation(section);

  const expensesQuery = useExpenses();
  const { data: rawExpenses } = expensesQuery;
  const vatBillsQuery = useVatBills();
  const { data: rawVatBills } = vatBillsQuery;
  const accountsQuery = useAccounts();
  const { data: accounts } = accountsQuery;
  const journalQuery = useJournalEntries();
  const { data: rawJournal } = journalQuery;
  const bankTransactionsQuery = useBankTransactions();
  const { data: rawBankTransactions } = bankTransactionsQuery;
  const { data: rawBooksPayments } = useBooksPayments();
  const purchasesQuery = usePurchaseEntries();
  const { data: rawPurchases } = purchasesQuery;
  const invoicesQuery = useInvoices();
  const { data: rawInvoices } = invoicesQuery;
  const employeesQuery = useEmployees();
  const { data: employees } = employeesQuery;
  const ordersQuery = useOrders();
  const { data: orders } = ordersQuery;
  const orderCostsQuery = useOrderCosts();
  const { data: orderCosts } = orderCostsQuery;
  // Only the fiscal-year drill reads payroll, so it stays out of the screen gate
  // below — the tabs that are always on show must not wait on it.
  const { data: rawPayroll } = usePayroll();
  // The output the automatic labour rate is worked out from.
  const { data: rawProduction } = useProductionOutput();
  // The Nepal / UK switch: every figure and list on this screen follows the region chosen. Nepal is the website's default.
  const region = useRegion();
  const expenses = useMemo(() => filterByRegion(rawExpenses ?? [], region), [rawExpenses, region]);
  const purchases = useMemo(() => filterByRegion(rawPurchases ?? [], region), [rawPurchases, region]);
  const journal = useMemo(() => filterByRegion(rawJournal ?? [], region), [rawJournal, region]);
  const invoices = useMemo(() => filterByRegion(rawInvoices ?? [], region), [rawInvoices, region]);
  const payroll = useMemo(() => filterByRegion(rawPayroll ?? [], region), [rawPayroll, region]);
  // Bank lines follow the region too: the website's books and Bank tab read only this region's lines.
  const bankTransactions = useMemo(() => filterByRegion(rawBankTransactions ?? [], region), [rawBankTransactions, region]);
  const vatBills = useMemo(() => filterByRegion(rawVatBills ?? [], region), [rawVatBills, region]);
  // Purchases that say they have a VAT bill and have none filed against them: the website's "needs a bill" list.
  const vatNeeds = useMemo(() => {
    const filed = new Set(vatBills.map((b) => b.purchaseId).filter(Boolean));
    return purchases
      .filter((p) => p.vatBill === true && !filed.has(p.id))
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.expenseId || '').localeCompare(a.expenseId || ''));
  }, [purchases, vatBills]);

  const addExpense = useAddExpense();
  const updateExpense = useUpdateExpense();
  const deleteExpense = useDeleteExpense();
  const undoExpenses = useUndoExpenses();
  const addVatBill = useAddVatBill();
  const deleteVatBill = useDeleteVatBill();
  const undoVatBills = useUndoVatBills();
  const addJournal = useAddJournalEntry();
  const updateJournal = useUpdateJournalEntry();
  const deleteJournal = useDeleteJournalEntry();
  const undoJournal = useUndoJournalEntries();
  const updateOpening = useUpdateAccountOpening();
  const addBankTx = useAddBankTransaction();
  const updateBankTx = useUpdateBankTransaction();
  const deleteBankTx = useDeleteBankTransaction();
  const undoBankTx = useUndoBankTransactions();
  const upsertOrderCosts = useUpsertOrderCosts();
  const deleteOrderCosts = useDeleteOrderCosts();
  const undoOrderCosts = useUndoOrderCosts();

  const canEdit = can(section);
  const loggedBy = profile?.name ?? 'You';

  const [tab, setTab] = useState<FinanceTabId>(isAccounting ? 'journal' : 'overview');
  const [drill, setDrill] = useState<Drill>(null);
  // One ref for all three bodies below — only ever one of them is mounted,
  // and the drill-downs reuse the hub's ScrollView instance rather than
  // getting a fresh one, so the key has to name the drill as well as the tab.
  const scrollRef = useScrollTop(`${drill ?? 'hub'}:${tab}`);
  const [yearId, setYearId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<LedgerFilter>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState<ExpenseDraft>(emptyExpenseDraft());
  const [vatSheet, setVatSheet] = useState<VatSheet>({ mode: null, bill: null });
  const [billDraft, setBillDraft] = useState<VatBillDraft>(emptyBillDraft());
  const [vatFocusExpenseId, setVatFocusExpenseId] = useState<string | null>(null);
  const [purchasesAddNonce, setPurchasesAddNonce] = useState(0);
  const [purchasesSearch, setPurchasesSearch] = useState({ term: '', nonce: 0 });
  const [journalSheetOpen, setJournalSheetOpen] = useState(false);
  const [journalDraft, setJournalDraft] = useState<JournalDraft>(emptyJournalDraft());
  const [openingSheet, setOpeningSheet] = useState<OpeningSheet>({ open: false, account: '', current: 0 });
  const [ledgerAccount, setLedgerAccount] = useState('Cash');
  const [ledgerDraft, setLedgerDraft] = useState<LedgerDraft | null>(null);
  const [bankSheetOpen, setBankSheetOpen] = useState(false);
  const [bankDraft, setBankDraft] = useState<BankTxDraft>(emptyBankDraft());
  const [oplFilter, setOplFilter] = useState<OrderPnlFilter>('all');
  const [oplOrderId, setOplOrderId] = useState<string | null>(null);
  const [oplDraft, setOplDraft] = useState<OrderCostsDraft>(emptyOrderCostsDraft());

  // Two drill-downs and a tab strip, all inside this route. Back unwinds them
  // in the order they were opened before it gives up the screen.
  const homeTab: FinanceTabId = isAccounting ? 'journal' : 'overview';
  // A link such as a bank notification's (`/finance?tab=bank`) opens that tab, for someone who may open it.
  const { tab: linkedTab } = useLocalSearchParams<{ tab?: string }>();
  const mayOpenBank = !isAccounting && financeTab('bank');
  const linkKey = `${linkedTab ?? ''}:${mayOpenBank}`;
  const [appliedLink, setAppliedLink] = useState('');
  if (appliedLink !== linkKey) {
    setAppliedLink(linkKey);
    if (linkedTab === 'bank' && mayOpenBank) {
      setDrill(null);
      setTab('bank');
    }
  }
  useBackHandler(() => {
    if (drill === 'fy-transactions') {
      setDrill('years');
      return true;
    }
    if (drill === 'years') {
      setDrill(null);
      return true;
    }
    if (tab !== homeTab) {
      setTab(homeTab);
      return true;
    }
    return false;
  });

  // The books, read the way the website reads them (src/data/finance/book-rows.ts): this region's rows, every year.
  const books = useMemo(
    () =>
      buildBooks({
        purchases,
        invoices,
        expenses,
        bankTransactions,
        journal,
        accounts: accounts ?? [],
        payments: rawBooksPayments ?? [],
      }),
    [purchases, invoices, expenses, bankTransactions, journal, accounts, rawBooksPayments],
  );

  // The figures the website's accountant has validated, read the same way: see src/data/finance/website-rules.ts.
  const website = useMemo(() => {
    const now = new Date();
    return {
      pnl: profitAndLoss({ invoices, entries: journal, accounts: accounts ?? [], expenses, purchases, payroll, now }),
      payrollTile: payrollTile(payroll, now),
      billing: billingSummary(invoices, localDay(now)),
      payable: payableExpenses(expenses),
    };
  }, [invoices, journal, accounts, expenses, purchases, payroll]);
  const pnl = website.pnl;

  const labourRate = useMemo(
    () => labourRatePerUnit({ payroll: rawPayroll ?? [], employees: employees ?? [], production: rawProduction ?? [] }),
    [rawPayroll, employees, rawProduction],
  );
  const costsByOrder = useMemo(
    () => Object.fromEntries((orderCosts ?? []).map((c) => [c.orderId, c])),
    [orderCosts],
  );
  const orderPnlRows = useMemo(
    () => buildOrderPnl(orders ?? [], costsByOrder, labourRate),
    [orders, costsByOrder, labourRate],
  );
  const oplFilteredRows = useMemo(
    () =>
      orderPnlRows.filter((r) =>
        oplFilter === 'all' ? true : oplFilter === 'delivered' ? r.order.stage === 'delivered' : r.order.stage !== 'delivered',
      ),
    [orderPnlRows, oplFilter],
  );
  const fyEntries = useMemo(
    () =>
      buildFiscalYearEntries({
        expenses: expenses ?? [],
        purchases: purchases ?? [],
        payroll: payroll ?? [],
        journal: journal ?? [],
        bankTransactions: bankTransactions ?? [],
        invoices: invoices ?? [],
      }),
    [expenses, purchases, payroll, journal, bankTransactions, invoices],
  );
  const fiscalYears = useMemo(() => summariseFiscalYears(fyEntries), [fyEntries]);
  const overviewTotals = useMemo(() => {
    // Mobile recomputes totals from line items, so a settled invoice can keep a
    // sub-rupee balance; anything under 1 NPR is paid, not outstanding.
    const b = website.billing;
    return {
      receivable: { total: b.creditOutstanding, overdue: b.overdueNPR, invoices: b.creditDueCount, customers: b.creditDueCustomers },
      payable: { total: website.payable.npr, bills: website.payable.count },
      fiscalYears: fiscalYears.length,
    };
  }, [website, fiscalYears]);
  const oplSummary = useMemo(() => summariseOrderPnl(oplFilteredRows), [oplFilteredRows]);
  const oplFilterCounts = useMemo<Record<OrderPnlFilter, number>>(
    () => ({
      all: orderPnlRows.length,
      active: orderPnlRows.filter((r) => r.order.stage !== 'delivered').length,
      delivered: orderPnlRows.filter((r) => r.order.stage === 'delivered').length,
    }),
    [orderPnlRows],
  );

  if (isBlocked(expensesQuery, vatBillsQuery, accountsQuery, journalQuery, bankTransactionsQuery, purchasesQuery, invoicesQuery, employeesQuery, ordersQuery, orderCostsQuery) || !expenses || !vatBills || !accounts || !journal || !bankTransactions || !purchases || !invoices || !employees || !orders || !orderCosts) return (
      <ScreenGate
        queries={[expensesQuery, vatBillsQuery, accountsQuery, journalQuery, bankTransactionsQuery, purchasesQuery, invoicesQuery, employeesQuery, ordersQuery, orderCostsQuery]}
        header={<ScreenHeader title={isAccounting ? 'Accounting' : 'Finance'} showBack={showBack} />}
      />
    );

  const year = fiscalYears.find((y) => y.id === yearId) ?? null;

  const tabs: TabDef<FinanceTabId>[] = isAccounting
    ? [
        { id: 'journal' as const, label: 'Journal', count: journal.length },
        { id: 'ledger' as const, label: 'Ledger' },
        { id: 'pnl' as const, label: 'P&L' },
        { id: 'balance-sheet' as const, label: 'Balance sheet' },
      ]
    : [
        // Grouped by what you are doing: money coming and going, the books it is
        // written into, and the reports read off them. There are up to ten, so
        // the strip is a section list (see `TabStrip`) and these are its headings.
        { id: 'overview', label: 'Overview', group: 'Money' },
        ...(financeTab('expenses') ? [{ id: 'expenses' as const, label: 'Expenses', group: 'Money', count: expenses.filter((e) => e.status === 'Unpaid').length }] : []),
        ...(financeTab('purchases') ? [{ id: 'purchases' as const, label: 'Purchases', group: 'Money' }] : []),
        ...(financeTab('vat-bills') ? [{ id: 'vat-bills' as const, label: 'VAT bills', group: 'Money', count: vatBills.length }] : []),
        ...(financeTab('journal') ? [{ id: 'journal' as const, label: 'Journal', group: 'Books', count: journal.length }] : []),
        ...(financeTab('ledger') ? [{ id: 'ledger' as const, label: 'Ledger', group: 'Books' }] : []),
        ...(financeTab('day-book') ? [{ id: 'day-book' as const, label: 'Day Book', group: 'Books', count: books.dayBook.length }] : []),
        ...(financeTab('bank') ? [{ id: 'bank' as const, label: 'Bank', group: 'Books', count: bankTransactions.length }] : []),
        ...(financeTab('pnl') ? [{ id: 'pnl' as const, label: 'P&L', group: 'Reports' }] : []),
        ...(financeTab('balance-sheet') ? [{ id: 'balance-sheet' as const, label: 'Balance sheet', group: 'Reports' }] : []),
        ...(financeTab('order-pnl') ? [{ id: 'order-pnl' as const, label: 'Order P&L', group: 'Reports' }] : []),
      ];

  // ---- FY transactions drill-down (item 18): 6 sources + breakdown + in/out/net + year nav ----
  const LEDGER_TYPES: LedgerRowType[] = ['bank', 'journal', 'expense', 'purchase', 'payroll', 'sales'];
  const TYPE_LABELS: Record<LedgerRowType, string> = {
    bank: 'Bank',
    journal: 'Journal',
    expense: 'Expenses',
    purchase: 'Purchases',
    payroll: 'Payroll',
    sales: 'Sales',
  };
  const allRows = year ? fyEntries.filter((e) => e.fiscalYear === year.id) : [];
  const typeCount = (t: LedgerRowType) => allRows.filter((r) => r.type === t).length;
  const presentTypes = LEDGER_TYPES.filter((t) => typeCount(t) > 0);

  const ledgerFilters: { id: LedgerFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: allRows.length },
    ...presentTypes.map((t) => ({ id: t as LedgerFilter, label: TYPE_LABELS[t], count: typeCount(t) })),
  ];

  const ledgerBreakdown = presentTypes.map((t) => {
    const totals = totalFiscalYear(allRows.filter((r) => r.type === t));
    return {
      type: t,
      label: TYPE_LABELS[t],
      count: totals.records,
      inSum: lakh(totals.moneyIn),
      outSum: lakh(totals.moneyOut),
    };
  });

  const filteredRows = typeFilter === 'all' ? allRows : allRows.filter((r) => r.type === typeFilter);
  const { moneyIn: moneyInSum, moneyOut: moneyOutSum, net: netSum } = totalFiscalYear(filteredRows);

  const fyMonths = groupByBSMonth(filteredRows);

  const exportLedgerCsv = async () => {
    const rows = fyMonths.flatMap((m) => m.entries.map((e) => ({ month: m.month, gregorian: m.gregorian, ...e })));
    const csv = toCSV(rows, [
      { header: 'Date', value: (r) => r.date },
      { header: 'Month', value: (r) => r.month },
      { header: 'Period', value: (r) => r.gregorian },
      { header: 'Type', value: (r) => r.type },
      { header: 'Description', value: (r) => r.title },
      { header: 'Reference', value: (r) => r.meta },
      { header: 'Direction', value: (r) => (r.sign > 0 ? 'Money in' : r.sign < 0 ? 'Money out' : '—') },
      { header: 'Amount NPR', value: (r) => Math.round(r.amountNPR) },
    ]);
    await Clipboard.setStringAsync(csv);
    toast.show({ message: `${rows.length} ${rows.length === 1 ? 'row' : 'rows'} copied as CSV`, tone: 'ok' });
  };

  const yearIndex = fiscalYears.findIndex((y) => y.id === yearId);
  const goYear = (delta: number) => {
    const next = fiscalYears[yearIndex + delta];
    if (next) {
      setYearId(next.id);
      setTypeFilter('all');
    }
  };

  const months: LedgerViewMonth[] = fyMonths.map((m) => {
    const net = m.entries.reduce((n, e) => n + e.sign * e.amountNPR, 0);
    return {
      title: m.month,
      gregorian: m.gregorian,
      net: `${net >= 0 ? '+' : '−'}${lakh(Math.abs(net))}`,
      netPositive: net >= 0,
      rows: m.entries.map((e) => ({
        type: e.type,
        title: e.title,
        meta: e.meta,
        // A journal entry and an unpaid invoice move no money, so neither gets a
        // sign — showing one would claim the year's figures include it.
        amount: `${e.sign > 0 ? '+' : e.sign < 0 ? '−' : ''}${money(e.amountNPR)}`,
        positive: e.sign > 0,
      })),
    };
  });

  // ---- Expense actions ----
  const openAdd = () => {
    setDraft(emptyExpenseDraft());
    setAddOpen(true);
  };

  const handleSaveExpense = () => {
    const amount = parseInt(draft.amount.replace(/[^0-9]/g, ''), 10);
    if (!amount) {
      toast.show({ message: 'Enter an amount to post this expense', tone: 'bad' });
      return;
    }
    const category: ExpenseCategoryId = draft.categoryId;
    const before = expenses;
    const name = draft.note.trim() || `${expenseCategory(category).label} expense`;
    const entry: Expense = {
      id: `n${Date.now()}`,
      category,
      name,
      note: draft.note.trim() || '—',
      amountNPR: amount,
      date: draft.date,
      source: draft.source,
      bankName: draft.source === 'Bank' ? draft.bankName.trim() || 'Nabil Bank' : null,
      vatBill: draft.hasReceipt,
      status: draft.paid ? 'Paid' : 'Unpaid',
      loggedBy,
    };
    addExpense.mutate(entry);
    setAddOpen(false);
    toast.show({
      message: `${name} · ${lakh(amount)} posted`,
      tone: 'ok',
      action: mockUndo(() => undoExpenses.mutate(before)),
    });
  };

  const togglePaid = (e: Expense) => {
    const next = e.status === 'Paid' ? 'Unpaid' : 'Paid';
    updateExpense.mutate({ id: e.id, updates: { status: next } });
    toast.show({ message: `${e.name} marked ${next.toLowerCase()}`, tone: 'ok' });
  };

  const removeExpense = (e: Expense) => askConfirm({ title: `Delete ${e.name}?`, body: 'It is removed from the web app too.' }, () => removeExpenseNow(e));
  const removeExpenseNow = (e: Expense) => {
    haptics.committed();
    const beforeExpenses = expenses;
    const beforeBills = vatBills;
    deleteExpense.mutate(e.id);
    toast.show({
      message: `${e.name} deleted`,
      tone: 'ok',
      action: mockUndo(() => {
        undoExpenses.mutate(beforeExpenses);
        undoVatBills.mutate(beforeBills);
      }),
    });
  };

  // ---- VAT bill actions ----
  const openUpload = (expenseId = '') => {
    setBillDraft(emptyBillDraft(expenseId));
    setVatSheet({ mode: 'upload', bill: null });
  };

  const handleSaveBill = () => {
    const expense = expenses.find((e) => e.id === billDraft.expenseId);
    if (!expense || !billDraft.fileName.trim()) return;
    const bill: VatBill = {
      id: `vb${Date.now()}`,
      expenseId: expense.id,
      item: expense.name,
      fileName: billDraft.fileName.trim(),
      kind: billDraft.kind,
      uploadedBy: loggedBy,
      date: billDraft.date,
    };
    addVatBill.mutate(bill);
    setVatSheet({ mode: null, bill: null });
    toast.show({ message: `VAT bill attached to ${expense.name}`, tone: 'ok' });
  };

  const removeBill = (bill: VatBill) => askConfirm({ title: `Delete ${bill.fileName}?`, body: 'It is removed from the web app too.' }, () => removeBillNow(bill));
  const removeBillNow = (bill: VatBill) => {
    haptics.committed();
    const before = vatBills;
    deleteVatBill.mutate(bill.id);
    setVatSheet({ mode: null, bill: null });
    toast.show({
      message: `${bill.fileName} deleted`,
      tone: 'ok',
      action: mockUndo(() => undoVatBills.mutate(before)),
    });
  };

  const jumpToBillFor = (e: Expense) => {
    setVatFocusExpenseId(e.id);
    setTab('vat-bills');
  };

  // ---- Journal actions ----
  const openAddJournal = () => {
    setJournalDraft(emptyJournalDraft());
    setJournalSheetOpen(true);
  };
  const openEditJournal = (e: JournalEntry) => {
    setJournalDraft(journalDraftFrom(e));
    setJournalSheetOpen(true);
  };

  const handleSaveJournal = () => {
    const amount = parseInt(journalDraft.amount.replace(/[^0-9]/g, ''), 10) || 0;
    const needsParty = isAdvanceAccount(journalDraft.debitAccount) || isAdvanceAccount(journalDraft.creditAccount);
    if (
      amount <= 0 ||
      !journalDraft.debitAccount ||
      !journalDraft.creditAccount ||
      journalDraft.debitAccount === journalDraft.creditAccount ||
      !journalDraft.description.trim() ||
      (needsParty && !journalDraft.partyName.trim())
    ) {
      toast.show({ message: 'Check the entry — Dr ≠ Cr, amount, description all required', tone: 'bad' });
      return;
    }
    const editing = journalDraft.id !== null;
    const before = journal;
    const payload: JournalEntry = {
      id: journalDraft.id ?? `j${Date.now()}`,
      date: journalDraft.date,
      description: journalDraft.description.trim(),
      debitAccount: journalDraft.debitAccount,
      creditAccount: journalDraft.creditAccount,
      amountNPR: amount,
      reference: journalDraft.reference.trim() || `JV-${String(before.length + 332).padStart(4, '0')}`,
      partyName: needsParty ? journalDraft.partyName.trim() : undefined,
      createdBy: loggedBy,
    };
    if (editing) updateJournal.mutate({ id: payload.id, updates: payload });
    else addJournal.mutate(payload);
    setJournalSheetOpen(false);
    toast.show({
      message: `${payload.reference} ${editing ? 'updated' : 'posted'}`,
      tone: 'ok',
      action: mockUndo(() => undoJournal.mutate(before)),
    });
  };

  const removeJournal = () => askConfirm({ title: 'Delete this journal entry?', body: 'It is removed from the web app too.' }, () => removeJournalNow());
  const removeJournalNow = () => {
    if (!journalDraft.id) return;
    const before = journal;
    const ref = journal.find((e) => e.id === journalDraft.id)?.reference ?? 'Entry';
    deleteJournal.mutate(journalDraft.id);
    setJournalSheetOpen(false);
    toast.show({
      message: `${ref} deleted`,
      tone: 'ok',
      action: mockUndo(() => undoJournal.mutate(before)),
    });
  };

  // ---- Cash/Bank ledger row actions ----
  // The reference edits a bank / journal row in place and sends purchase rows
  // off to the Purchases page; expense rows are mobile's own extra source and
  // edit the same two fields.
  // A Ledger line: a purchase opens in Purchases, a sale in Billing, and a bank, journal or expense line opens its editor.
  const openLedgerRow = (account: string, row: LedgerRowW) => {
    if (!canEdit) return;
    if (row.sourceType === 'purchase') {
      setPurchasesSearch((p) => ({ term: row.searchKey ?? '', nonce: p.nonce + 1 }));
      setTab('purchases');
      toast.show({ message: `${row.searchKey ?? 'This purchase'} — tap it in Purchases to edit`, tone: 'ok' });
      return;
    }
    if (row.sourceType === 'invoice') {
      router.push({ pathname: '/module/billing', params: { focus: row.searchKey ?? '', autoEdit: '1' } });
      return;
    }
    if (row.sourceType === 'bank' || row.sourceType === 'journal' || row.sourceType === 'expense') {
      if (!row.sourceId) return;
      setLedgerDraft({
        kind: row.sourceType,
        id: row.sourceId,
        account,
        // The editor works on the calendar day; a bank line's date also carries its time.
        date: isoDay(row.date) ?? '',
        ref: row.searchKey ?? '',
        side: row.dr ? 'dr' : 'cr',
        particulars: row.particulars,
        amount: String(row.dr || row.cr),
      });
    }
  };

  // A profit and loss line opens the section it comes from; Sales opens Billing, as the website's line does.
  const openPnlSection = (section: PnlSection) => {
    if (section === 'billing') {
      router.push('/module/billing');
      return;
    }
    setTab(section);
  };

  // A Bank line opens its editor, as a Ledger line does: its description and amount change there.
  const openBankTx = (t: (typeof bankTransactions)[number]) => {
    if (!canEdit) return;
    setLedgerDraft({
      kind: 'bank',
      id: t.id,
      account: t.bankAccount,
      date: isoDay(t.dateTime ?? t.date) ?? '',
      ref: '',
      side: t.direction === 'Credit' ? 'dr' : 'cr',
      particulars: t.description,
      amount: String(t.amountNPR),
    });
  };

  // A Day Book line opens the section that owns it, as the website's does.
  const openDayBookRow = (row: DayBookRowW) => {
    if (row.sourceType === 'purchase') {
      setPurchasesSearch((p) => ({ term: row.searchKey ?? '', nonce: p.nonce + 1 }));
      setTab('purchases');
    } else if (row.sourceType === 'invoice') {
      router.push({ pathname: '/module/billing', params: { focus: row.searchKey ?? '', autoEdit: '1' } });
    } else if (row.sourceType === 'expense') {
      setTab('expenses');
    } else if (row.sourceType === 'bank') {
      setTab('bank');
    } else {
      setTab('journal');
    }
  };

  const saveLedgerRow = () => {
    if (!ledgerDraft) return;
    const amount = parseInt(ledgerDraft.amount.replace(/[^0-9]/g, ''), 10) || 0;
    const particulars = ledgerDraft.particulars.trim();
    if (amount <= 0 || !particulars) {
      toast.show({ message: 'Particulars and an amount are required', tone: 'bad' });
      return;
    }
    if (ledgerDraft.kind === 'bank') {
      updateBankTx.mutate({ id: ledgerDraft.id, updates: { description: particulars, amountNPR: amount } });
    } else if (ledgerDraft.kind === 'journal') {
      updateJournal.mutate({ id: ledgerDraft.id, updates: { description: particulars, amountNPR: amount } });
    } else {
      updateExpense.mutate({ id: ledgerDraft.id, updates: { name: particulars, note: particulars, amountNPR: amount } });
    }
    setLedgerDraft(null);
    toast.show({ message: `${particulars} updated`, tone: 'ok' });
  };

  /**
   * The figure the sheet shows is the raw `accounts.openingBalanceNPR`, because
   * this Ledger has no fiscal-year filter: nothing is ever brought forward into
   * it. Should one be added, the shown figure becomes opening + every earlier
   * year's movement, and that movement has to be backed out here before writing
   * — saving the combined number would double-count those years on the next load
   * (the web app's `earlierMovementNPR`).
   */
  const saveOpening = (value: number) => {
    const acct = accounts.find((a) => a.name === openingSheet.account);
    if (acct) updateOpening.mutate({ id: acct.id, openingBalanceNPR: value });
    setOpeningSheet({ open: false, account: '', current: 0 });
    toast.show({ message: `${openingSheet.account} opening set`, tone: 'ok' });
  };

  // ---- Bank actions ----
  const openAddBank = () => {
    setBankDraft(emptyBankDraft());
    setBankSheetOpen(true);
  };

  const handleSaveBank = () => {
    const amount = parseInt(bankDraft.amount.replace(/[^0-9]/g, ''), 10) || 0;
    const bankAccount = bankDraft.bankChoice === 'Other' ? bankDraft.otherBank.trim() : bankDraft.bankChoice;
    if (amount <= 0 || !bankAccount || !bankDraft.description.trim()) {
      toast.show({ message: 'Bank, amount and description are required', tone: 'bad' });
      return;
    }
    const before = bankTransactions;
    const tx = {
      id: `bt${Date.now()}`,
      bankAccount,
      date: bankDraft.date,
      description: bankDraft.description.trim(),
      amountNPR: amount,
      direction: bankDraft.direction,
      category: bankDraft.category,
      reference: bankDraft.reference.trim(),
      loggedBy,
    };
    addBankTx.mutate(tx);
    setBankSheetOpen(false);
    toast.show({
      message: `${tx.direction === 'Credit' ? '+' : '−'}रु ${amount.toLocaleString('en-IN')} logged`,
      tone: 'ok',
      action: mockUndo(() => undoBankTx.mutate(before)),
    });
  };

  const removeBankTx = (tx: (typeof bankTransactions)[number]) =>
    askConfirm({ title: `Delete ${tx.description}?`, body: 'It is removed from the web app too.' }, () => removeBankTxNow(tx));
  const removeBankTxNow = (tx: (typeof bankTransactions)[number]) => {
    haptics.committed();
    const before = bankTransactions;
    deleteBankTx.mutate(tx.id);
    toast.show({
      message: `${tx.description} deleted`,
      tone: 'ok',
      action: mockUndo(() => undoBankTx.mutate(before)),
    });
  };

  // ---- Order P&L actions ----
  const openOplCosts = (row: OrderPnlRow) => {
    setOplOrderId(row.order.id);
    const existing = costsByOrder[row.order.id] as OrderCosts | undefined;
    setOplDraft(existing ? orderCostsDraftFrom(existing) : emptyOrderCostsDraft());
  };

  const oplOrder = oplOrderId ? (orders.find((o) => o.id === oplOrderId) ?? null) : null;
  const oplHasRecord = oplOrderId ? oplOrderId in costsByOrder : false;

  const handleSaveOplCosts = () => {
    if (!oplOrderId) return;
    const n = (s: string) => parseInt(s.replace(/[^0-9]/g, ''), 10) || 0;
    const before = orderCosts;
    upsertOrderCosts.mutate({
      orderId: oplOrderId,
      material: n(oplDraft.material),
      labour: n(oplDraft.labour),
      overhead: n(oplDraft.overhead),
      shipping: n(oplDraft.shipping),
      updatedBy: loggedBy,
      updatedAt: today(),
    });
    const ref = oplOrder?.ref ?? 'Order';
    setOplOrderId(null);
    toast.show({
      message: `${ref} costs saved`,
      tone: 'ok',
      action: mockUndo(() => undoOrderCosts.mutate(before)),
    });
  };

  const handleClearOplCosts = () =>
    askConfirm({ title: `Clear the costs for ${oplOrder?.ref ?? 'this order'}?`, body: 'It is removed from the web app too.', confirmLabel: 'Clear' }, () => handleClearOplCostsNow());
  const handleClearOplCostsNow = () => {
    if (!oplOrderId) return;
    const before = orderCosts;
    const ref = oplOrder?.ref ?? 'Order';
    deleteOrderCosts.mutate(oplOrderId);
    setOplOrderId(null);
    toast.show({
      message: `${ref} costs cleared`,
      tone: 'ok',
      action: mockUndo(() => undoOrderCosts.mutate(before)),
    });
  };

  // ---- Drill-down views ----
  if (drill === 'years') {
    return (
      <View style={[styles.flex, { backgroundColor: theme.screen }]}>
        <ScreenHeader title="Browse by fiscal year" onBack={() => setDrill(null)} />
        <ScrollView ref={scrollRef} contentContainerStyle={styles.content}>
          <YearsView
            years={fiscalYears}
            onOpen={(y) => {
              setYearId(y.id);
              setTypeFilter('all');
              setDrill('fy-transactions');
            }}
          />
        </ScrollView>
      </View>
    );
  }

  if (drill === 'fy-transactions') {
    return (
      <View style={[styles.flex, { backgroundColor: theme.screen }]}>
        <ScreenHeader
          title={year?.label ?? ''}
          onBack={() => setDrill('years')}
          rightSlot={
            <Pressable
              onPress={exportLedgerCsv}
              hitSlop={8}
              style={[styles.headerAction, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <Icon name="download" size={16} color={theme.textPrimary} />
            </Pressable>
          }
        />
        <ScrollView ref={scrollRef} contentContainerStyle={styles.content}>
          <LedgerView
            filters={ledgerFilters}
            activeFilter={typeFilter}
            onFilterChange={setTypeFilter}
            months={months}
            totalEntries={year?.records ?? 0}
            moneyIn={money(moneyInSum)}
            moneyOut={money(moneyOutSum)}
            net={`${netSum >= 0 ? '+' : '−'}${money(Math.abs(netSum))}`}
            netPositive={netSum >= 0}
            breakdown={ledgerBreakdown}
            yearLabel={year?.label ?? ''}
            onPrevYear={() => goYear(1)}
            onNextYear={() => goYear(-1)}
            hasPrevYear={yearIndex >= 0 && yearIndex < fiscalYears.length - 1}
            hasNextYear={yearIndex > 0}
          />
        </ScrollView>
      </View>
    );
  }

  // ---- Tabbed hub ----
  return (
    <View style={[styles.flex, { backgroundColor: theme.screen }]}>
      <ScreenHeader
        showBack={showBack}
        title={isAccounting ? 'Accounting' : 'Finance'}
      />
      {isAccounting ? null : (
        <View style={styles.regionWrap}>
          <RegionSwitch />
        </View>
      )}
      <View style={styles.kpiWrap}>
        {isAccounting ? (
          <AccountingKpis
            totalIncome={pnl.totalIncome}
            totalExpenses={pnl.totalExpenses}
            netProfit={pnl.netProfit}
            entryCount={journal.length}
          />
        ) : (
          <KpiStrip
            income={pnl.totalIncome}
            purchases={pnl.purchases}
            expenses={pnl.operatingExpenses}
            payroll={website.payrollTile.npr}
            payrollMonth={website.payrollTile.monthLabel}
            netProfit={pnl.netProfit}
            onPressPayroll={() => router.push('/employees-hr')}
            onPressPurchases={() => financeTab('purchases') && setTab('purchases')}
          />
        )}
      </View>
      <TabStrip tabs={tabs} active={tab} onChange={setTab} />

      <ScrollView ref={scrollRef} contentContainerStyle={[styles.content, { paddingBottom: 110 + bottomInset }]}>
        {!canEdit ? <PermissionNotice section={section} /> : null}

        {tab === 'overview' ? (
          <Overview expenses={expenses} totals={overviewTotals} netProfit={pnl.netProfit} onBrowseYears={() => setDrill('years')} />
        ) : tab === 'expenses' ? (
          <ExpensesView
            expenses={expenses}
            canEdit={canEdit}
            onTogglePaid={togglePaid}
            onDelete={removeExpense}
            onViewBill={jumpToBillFor}
            onAttachBill={(e) => openUpload(e.id)}
          />
        ) : tab === 'vat-bills' ? (
          <VatBillsView
            bills={vatBills}
            needs={vatNeeds}
            canEdit={canEdit}
            focusExpenseId={vatFocusExpenseId}
            onOpen={(bill) => setVatSheet({ mode: 'view', bill })}
            onDelete={removeBill}
            onUpload={() => openUpload()}
          />
        ) : tab === 'journal' ? (
          <JournalView entries={journal} canEdit={canEdit} onOpen={openEditJournal} />
        ) : tab === 'ledger' ? (
          <AccountLedgerView
            accountNames={['Cash', ...books.bankNames]}
            cashBank={books.cashBank}
            otherAccounts={books.otherAccounts}
            latestStatement={books.latestStatement}
            canEdit={canEdit}
            selected={ledgerAccount}
            onSelect={setLedgerAccount}
            onEditOpening={(account, current) => setOpeningSheet({ open: true, account, current })}
            onOpenRow={openLedgerRow}
          />
        ) : tab === 'day-book' ? (
          <DayBookView rows={books.dayBook} onOpenRow={openDayBookRow} />
        ) : tab === 'bank' ? (
          <BankView transactions={bankTransactions} canEdit={canEdit} onDelete={removeBankTx} onOpen={openBankTx} />
        ) : tab === 'pnl' ? (
          <PnlView pnl={pnl} purchases={purchases} onOpen={openPnlSection} />
        ) : tab === 'balance-sheet' ? (
          <BalanceSheetView sheet={books.sheet} />
        ) : tab === 'order-pnl' ? (
          <OrderPnlView
            rows={oplFilteredRows}
            summary={oplSummary}
            labourRate={labourRate}
            filter={oplFilter}
            filterCounts={oplFilterCounts}
            onFilterChange={setOplFilter}
            canEdit={canEdit}
            onOpenCosts={openOplCosts}
          />
        ) : (
          <PurchasesPane
            showSummary={false}
            showFab={false}
            inset={false}
            addNonce={purchasesAddNonce}
            searchSeed={purchasesSearch.term}
            searchNonce={purchasesSearch.nonce}
          />
        )}
      </ScrollView>

      <AddExpenseSheet
        visible={addOpen}
        draft={draft}
        onClose={() => setAddOpen(false)}
        onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
        onSave={handleSaveExpense}
        banks={books.bankNames}
      />

      <JournalSheet
        visible={journalSheetOpen}
        draft={journalDraft}
        accounts={accounts}
        onClose={() => setJournalSheetOpen(false)}
        onChange={(patch) => setJournalDraft((d) => ({ ...d, ...patch }))}
        onSave={handleSaveJournal}
        onDelete={journalDraft.id ? removeJournal : undefined}
      />

      <LedgerEntrySheet
        visible={ledgerDraft !== null}
        draft={ledgerDraft}
        canEdit={canEdit}
        onChange={(patch) => setLedgerDraft((d) => (d ? { ...d, ...patch } : d))}
        onClose={() => setLedgerDraft(null)}
        onSave={saveLedgerRow}
      />

      <OpeningBalanceSheet
        visible={openingSheet.open}
        accountName={openingSheet.account}
        current={openingSheet.current}
        onClose={() => setOpeningSheet({ open: false, account: '', current: 0 })}
        onSave={saveOpening}
      />

      <BankTxSheet
        visible={bankSheetOpen}
        draft={bankDraft}
        banks={books.bankNames}
        onClose={() => setBankSheetOpen(false)}
        onChange={(patch) => setBankDraft((d) => ({ ...d, ...patch }))}
        onSave={handleSaveBank}
      />

      <OrderCostsSheet
        visible={oplOrderId !== null}
        order={oplOrder}
        hasRecord={oplHasRecord}
        draft={oplDraft}
        canEdit={canEdit}
        labourRate={labourRate}
        onChange={(patch) => setOplDraft((d) => ({ ...d, ...patch }))}
        onSave={handleSaveOplCosts}
        onClear={handleClearOplCosts}
        onClose={() => setOplOrderId(null)}
      />

      {vatSheet.mode === 'view' && vatSheet.bill ? (
        <VatBillSheet visible mode="view" bill={vatSheet.bill} onClose={() => setVatSheet({ mode: null, bill: null })} onDelete={() => removeBill(vatSheet.bill!)} />
      ) : (
        <VatBillSheet
          visible={vatSheet.mode === 'upload'}
          mode="upload"
          candidates={expenses.filter((e) => !e.vatBill)}
          draft={billDraft}
          onChange={(patch) => setBillDraft((d) => ({ ...d, ...patch }))}
          onSave={handleSaveBill}
          onClose={() => setVatSheet({ mode: null, bill: null })}
        />
      )}

      {canEdit && (tab === 'overview' || tab === 'expenses') ? <FinanceFab label="Add expense" onPress={openAdd} bottom={bottomInset} /> : null}
      {canEdit && tab === 'purchases' ? <FinanceFab label="Add purchase" onPress={() => setPurchasesAddNonce((n) => n + 1)} bottom={bottomInset} /> : null}
      {canEdit && tab === 'journal' ? <FinanceFab label="Post entry" onPress={openAddJournal} bottom={bottomInset} /> : null}
      {canEdit && tab === 'bank' ? <FinanceFab label="Log transaction" onPress={openAddBank} bottom={bottomInset} /> : null}
    </View>
  );
}

function FinanceFab({ label, onPress, bottom }: { label: string; onPress: () => void; bottom: number }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.fab,
        {
          bottom: 24 + bottom,
          backgroundColor: theme.accent,
          boxShadow: theme.scheme === 'light' ? '0 12px 26px -12px rgba(20,122,87,0.95)' : undefined,
        },
      ]}
    >
      <Icon name="plus" size={18} color={theme.accentText} />
      <Text style={[styles.fabLabel, { color: theme.accentText }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  regionWrap: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 10 },
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  kpiWrap: { paddingBottom: 8 },
  headerAction: { width: 36, height: 36, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, paddingTop: 4, paddingBottom: 110, gap: 12 },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    height: 52,
    paddingLeft: 17,
    paddingRight: 20,
    borderRadius: 17,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  fabLabel: { fontFamily: fontFamily.semibold, fontSize: 14.5 },
});
