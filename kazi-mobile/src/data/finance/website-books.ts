/**
 * The books the accountant keeps, ported one to one from the website's `src/lib/finance.js`: the Cash and bank ledger, the
 * bank-feed matching that stops one payment being counted twice, the day book, the journal's account totals and the balance sheet.
 *
 * Nothing is stored. Every line is worked out from purchases, paid or part-paid sales, paid expenses, bank lines and journal
 * entries, exactly as the website does. The field names are the website's (`paymentType`, `bankName`, `amountNPR`, `status`,
 * `createdAt`...), so the same rows give the same figures on both.
 *
 * Website sources: cashBankLedger, matchBankFeed, dayBookRows, journalTotals, balanceSheet, bankAccountNamesFrom, isBankCredit,
 * bankText, latestStatementLine (src/lib/finance.js); isoDay and tsDate (src/utils/fiscalYear.js, src/utils/date.js); toNPR
 * (src/utils/currency.js); BANK_NAMES (src/utils/billing.jsx).
 */

export const CASH = 'Cash';

/** The bank names the website always offers, before any found in the records (`BANK_NAMES`). */
export const BUILT_IN_BANKS: readonly string[] = ['Nabil Bank', 'Sanima Bank'];

/** Where a bank movement with no bank of its own lands (the website hard-codes Nabil for this). */
const DEFAULT_BANK = 'Nabil Bank';

/** How many days apart the date typed on a record and the bank's own date may be and still be the same payment. */
export const BANK_MATCH_DAYS = 3;

/** A date or timestamp in any shape the rows carry: text, a number of milliseconds, a Date, or a Firestore-style object. */
export type When =
  | string
  | number
  | Date
  | { seconds?: number; toDate?: () => Date; toMillis?: () => number }
  | null
  | undefined;

// ---- dates and money (website: src/utils/date.js, src/utils/fiscalYear.js, src/utils/currency.js)

export function tsMillis(ts: When): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

export function tsDate(ts: When): Date | null {
  const ms = tsMillis(ts);
  return ms ? new Date(ms) : null;
}

/** The calendar day (YYYY-MM-DD, local clock) a value falls on, or null when it has no date. */
export function isoDay(value: When): string | null {
  if (!value) return null;
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    if (/^\d{4}-\d{2}-\d{2} /.test(value)) return value.slice(0, 10);
  }
  const d = tsDate(value);
  if (!d) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * NPR per one unit of each foreign currency: the website's offline stand-ins (src/utils/currency.js). GBP is the long-standing 200.
 * The website prefers live rates when it has them; the phone does not fetch them yet, so foreign amounts use these.
 */
export const NPR_PER_UNIT: Readonly<Record<string, number>> = {
  GBP: 200, USD: 133.5, EUR: 145, AUD: 86, INR: 1.6, CNY: 18.4, SGD: 99, AED: 36.3, CAD: 97, JPY: 0.89,
};

/** Units of each currency per 1 NPR, as the website stores its rates (the inverse of NPR_PER_UNIT). */
const UNITS_PER_NPR: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(NPR_PER_UNIT).map(([code, nprPerUnit]) => [code, 1 / nprPerUnit]),
);

/** An amount in `currency` as NPR: divided by the stored rate, the way the website does it. Unknown currencies read as NPR. */
export function toNPR(amount: unknown, currency?: string | null): number {
  const n = Number(amount) || 0;
  if (!currency || currency === 'NPR') return n;
  const unitsPerNpr = Number(UNITS_PER_NPR[currency]);
  return unitsPerNpr > 0 ? n / unitsPerNpr : n;
}

// ---- the rows the books read (field names as the website's views give them)

export interface BookPurchase {
  id: string;
  expenseId: string;
  expenseItem?: string | null;
  paymentType?: string | null;
  bankName?: string | null;
  amountNPR: number;
  date?: string | null;
  createdAt?: When;
}

export interface BookInvoice {
  id: string;
  status?: string | null;
  currency?: string | null;
  amountPaid?: number | null;
  paymentType?: string | null;
  bankName?: string | null;
  clientName?: string | null;
  invoiceNumber?: string | null;
  date?: string | null;
  createdAt?: When;
}

export interface BookPayment {
  id: string;
  invoiceId: string;
  amount: number;
  /** The raw method as stored: 'Bank', 'CASH', 'Cash' or null. */
  method?: string | null;
  bankName?: string | null;
  paidOn?: string | null;
}

export interface BookExpense {
  id: string;
  status?: string | null;
  amountNPR: number;
  date?: string | null;
  createdAt?: When;
  category?: string | null;
  note?: string | null;
  paymentType?: string | null;
  bankName?: string | null;
  bankTxnId?: string | null;
}

export interface BookBankLine {
  id: string;
  date?: string | null;
  timestamp?: When;
  createdAt?: When;
  /** 'Credit' (money in) or 'Debit' (money out). */
  type?: string | null;
  amount?: number | null;
  amountNPR?: number | null;
  /** The bank's own running balance, present only on lines the bank sent. */
  balance?: number | null;
  description?: string | null;
  remarks?: string | null;
  accountName?: string | null;
}

export interface BookEntry {
  id: string;
  date?: string | null;
  createdAt?: When;
  debitAccount: string;
  creditAccount: string;
  amountNPR: number;
  description?: string | null;
  bankTxnId?: string | null;
}

export interface BookAccount {
  id?: string;
  name: string;
  type: string;
  openingBalanceNPR?: number | null;
  openingBalanceDate?: string | null;
}

export interface FiscalRange {
  startAD: string;
  endAD: string;
}

// ---- bank lines (website: isBankCredit, bankText, isStatementLine, latestStatementLine)

export const isBankCredit = (t: { type?: string | null }): boolean => String(t?.type || '').toLowerCase() === 'credit';

const cleanRemark = (text: unknown): string => String(text || '').replace(/\s+/g, ' ').trim();

/** A bank statement line arrives with its text in `remarks` and often nothing in `description`. */
export const bankText = (t: BookBankLine): string => t.description || cleanRemark(t.remarks) || '';

/** A line the bank sent (it carries the bank's running balance), as against one typed in by hand. */
export const isStatementLine = (t: BookBankLine | null | undefined): boolean => t?.balance != null;

/** The newest bank line dated up to `upTo` (any date when not given): its `balance` is the bank's own figure. */
export function latestStatementLine(bankTxns: readonly BookBankLine[], upTo?: string | null): BookBankLine | null {
  return bankTxns
    .filter((t) => isStatementLine(t) && (!upTo || (isoDay(t.date) || '9999') <= upTo))
    .reduce<BookBankLine | null>((best, t) => (!best || (t.date || '').localeCompare(best.date || '') > 0 ? t : best), null);
}

const dayNumber = (value: When): number | null => {
  const d = isoDay(value);
  return d ? Date.parse(`${d}T00:00:00Z`) / 86400000 : null;
};

// ---- one payment, counted once (website: matchBankFeed)

export interface BankMatch {
  /** Bank line id -> the label of the record it settles. */
  byTxn: Map<string, string>;
  /** Record key -> how much of that record (NPR) the bank lines already account for. */
  taken: Map<string, number>;
}

const NO_MATCH: BankMatch = { byTxn: new Map(), taken: new Map() };

interface FeedRecord {
  key: string;
  account: string | null;
  moneyIn: boolean;
  amount: number;
  day: number | null;
  label: string;
  txnId: string | null;
}

export interface BankFeedSources {
  bankTxns: readonly BookBankLine[];
  purchases: readonly BookPurchase[];
  invoices: readonly BookInvoice[];
  expenses: readonly BookExpense[];
  entries: readonly BookEntry[];
  payments?: readonly BookPayment[];
}

/**
 * A payment by bank reaches the books twice: as the bank's alert, and as the invoice, purchase, expense or journal entry somebody
 * recorded for it. This pairs them one to one: same bank, same direction, the same amount to the paisa, dates no more than
 * BANK_MATCH_DAYS apart, the closest dates first. The ledger and the day book then count the money once, on the bank's line.
 */
export function matchBankFeed({ bankTxns, purchases, invoices, expenses, entries, payments = [] }: BankFeedSources): BankMatch {
  const records: FeedRecord[] = [];
  const add = (
    key: string,
    account: string | null,
    moneyIn: boolean,
    amount: number,
    date: When,
    label: string,
    txnId?: string | null,
  ) => {
    const day = dayNumber(date);
    if (account && amount > 0 && (day != null || txnId)) {
      records.push({ key, account, moneyIn, amount, day, label, txnId: txnId || null });
    }
  };
  const bankOf = (r: { paymentType?: string | null; bankName?: string | null }) =>
    (r.paymentType === 'Bank' ? r.bankName || DEFAULT_BANK : null);

  purchases.forEach((p) =>
    add(`purchase:${p.id}`, bankOf(p), false, Number(p.amountNPR || 0), p.date, `Purchase — ${p.expenseItem || p.expenseId}`));
  expenses
    .filter((x) => x.status === 'Paid')
    .forEach((x) =>
      add(
        `expense:${x.id}`,
        bankOf(x),
        false,
        Number(x.amountNPR || 0),
        x.date,
        `Expense — ${x.category || ''}${x.note ? ': ' + x.note : ''}`,
        x.bankTxnId,
      ));
  invoices
    .filter((i) => i.status === 'Paid' || i.status === 'Partial')
    .forEach((i) => {
      const key = `invoice:${i.id}`;
      const label = `Sales — ${i.clientName || i.invoiceNumber || ''}`;
      const own = payments.filter((p) => p.invoiceId === i.id);
      if (!own.length) {
        add(key, bankOf(i), true, toNPR(Number(i.amountPaid || 0), i.currency), i.date, label);
        return;
      }
      own.forEach((p) => {
        const account = p.method ? (p.method === 'Bank' ? p.bankName || i.bankName || DEFAULT_BANK : null) : bankOf(i);
        add(key, account, true, toNPR(Number(p.amount || 0), i.currency), p.paidOn, label);
      });
    });
  entries.forEach((e) => {
    const amount = Number(e.amountNPR || 0);
    const label = e.description || 'Journal entry';
    add(`journal:${e.id}:${e.debitAccount}`, e.debitAccount, true, amount, e.date, label, e.bankTxnId);
    add(`journal:${e.id}:${e.creditAccount}`, e.creditAccount, false, amount, e.date, label, e.bankTxnId);
  });

  const byTxn = new Map<string, string>();
  const taken = new Map<string, number>();
  const used = new Set<number>();
  const take = (t: BookBankLine, i: number, r: FeedRecord) => {
    used.add(i);
    byTxn.set(t.id, r.label);
    taken.set(r.key, (taken.get(r.key) || 0) + r.amount);
  };

  // A record made from a bank line says which one (bankTxnId): that pairing is certain, whatever the dates.
  const lines = new Map<string, BookBankLine>(bankTxns.filter(isStatementLine).map((t) => [t.id, t]));
  records.forEach((r, i) => {
    const t = r.txnId ? lines.get(r.txnId) : undefined;
    if (t && !byTxn.has(t.id) && r.account === (t.accountName || DEFAULT_BANK) && r.moneyIn === isBankCredit(t)) take(t, i, r);
  });

  type Pair = { t: BookBankLine; i: number; r: FeedRecord; apart: number; day: number };
  const pairs: Pair[] = [];
  lines.forEach((t) => {
    if (byTxn.has(t.id)) return;
    const day = dayNumber(t.date);
    if (day == null) return;
    const account = t.accountName || DEFAULT_BANK;
    const amount = Number(t.amount ?? t.amountNPR ?? 0);
    records.forEach((r, i) => {
      if (r.txnId) return;
      const apart = Math.abs((r.day as number) - day);
      if (r.account === account && r.moneyIn === isBankCredit(t) && Math.abs(r.amount - amount) < 0.005 && apart <= BANK_MATCH_DAYS) {
        pairs.push({ t, i, r, apart, day });
      }
    });
  });
  pairs.sort(
    (a, b) =>
      a.apart - b.apart ||
      a.day - b.day ||
      String(a.t.date).localeCompare(String(b.t.date)) ||
      a.i - b.i,
  );
  pairs.forEach(({ t, i, r }) => {
    if (!byTxn.has(t.id) && !used.has(i)) take(t, i, r);
  });

  return { byTxn, taken };
}

/** What is left of a record's amount once the bank lines that are the same money are taken off. */
const unmatched = (match: BankMatch, key: string, amount: number): number => {
  const left = amount - (match.taken.get(key) || 0);
  return Math.abs(left) < 0.005 ? 0 : left;
};

const bankParticulars = (match: BankMatch, t: BookBankLine): string =>
  [bankText(t) || 'Bank transaction', match.byTxn.get(t.id)].filter(Boolean).join(' · ');

/** Credit purchases and credit sales do not move cash or bank: they wait on Accounts Payable or Receivable. */
const sideOfPurchase = (p: { paymentType?: string | null; bankName?: string | null }): string | null =>
  (p.paymentType === 'Bank' ? p.bankName || DEFAULT_BANK : p.paymentType === 'Credit' ? null : CASH);

export type SourceType = 'purchase' | 'invoice' | 'expense' | 'bank' | 'journal';

// ---- the Cash and bank ledger (website: cashBankLedger)

export interface LedgerRowW {
  date: string;
  sortKey: number;
  particulars: string;
  dr: number;
  cr: number;
  balance: number;
  sourceType: SourceType;
  sourceId: string | null;
  searchKey: string | null;
  docId?: string;
}

export interface CashBankAccount {
  accountId: string | null;
  openingBalanceNPR: number;
  baseOpeningNPR: number;
  openingBalanceDate: string | null;
  rows: LedgerRowW[];
  closingBalance: number;
  totalRows: number;
}

export interface CashBankSources {
  purchases: readonly BookPurchase[];
  invoices: readonly BookInvoice[];
  expenses: readonly BookExpense[];
  bankTxns: readonly BookBankLine[];
  entries: readonly BookEntry[];
  accounts: readonly BookAccount[];
  bankNames: readonly string[];
  fyRange?: FiscalRange | null;
  match?: BankMatch;
}

type RawRow = Omit<LedgerRowW, 'balance'>;

/** The running Cash / bank ledger, in the format of the accountant's notebook: every line, what is brought forward, the closing balance. */
export function cashBankLedger({
  purchases,
  invoices,
  expenses,
  bankTxns,
  entries,
  accounts,
  bankNames,
  fyRange = null,
  match = NO_MATCH,
}: CashBankSources): Record<string, CashBankAccount> {
  const ACCOUNTS = [CASH, ...bankNames];
  const rowsFor: Record<string, RawRow[]> = Object.fromEntries(ACCOUNTS.map((name) => [name, []]));

  purchases.forEach((p) => {
    const acct = sideOfPurchase(p);
    const amt = unmatched(match, `purchase:${p.id}`, Number(p.amountNPR || 0));
    if (!acct || !rowsFor[acct] || (match.taken.has(`purchase:${p.id}`) && !amt)) return;
    rowsFor[acct].push({
      date: p.date || '',
      sortKey: tsMillis(p.createdAt),
      particulars: `Purchase — ${p.expenseItem || p.expenseId}`,
      dr: 0,
      cr: amt,
      sourceType: 'purchase',
      sourceId: p.id,
      searchKey: p.expenseId,
    });
  });

  // Paid and part-paid sales both carry real receipts. `amountPaid` is what arrived, so it is used for both.
  invoices
    .filter((i) => i.status === 'Paid' || i.status === 'Partial')
    .forEach((i) => {
      const amt = unmatched(match, `invoice:${i.id}`, toNPR(Number(i.amountPaid || 0), i.currency));
      const acct = i.paymentType === 'Bank' ? i.bankName || DEFAULT_BANK : i.paymentType === 'Credit' ? null : CASH;
      if (!acct || !rowsFor[acct] || (match.taken.has(`invoice:${i.id}`) && !amt)) return;
      rowsFor[acct].push({
        date: i.date || '',
        sortKey: tsMillis(i.createdAt),
        particulars: `Sales — ${i.clientName || i.invoiceNumber || ''}`,
        dr: amt,
        cr: 0,
        sourceType: 'invoice',
        sourceId: null,
        searchKey: i.invoiceNumber || i.clientName || null,
        docId: i.id,
      });
    });

  // Only a PAID expense is a real cash or bank movement.
  expenses
    .filter((x) => x.status === 'Paid')
    .forEach((x) => {
      const acct = x.paymentType === 'Bank' ? x.bankName || DEFAULT_BANK : x.paymentType === 'Credit' ? null : CASH;
      const amt = unmatched(match, `expense:${x.id}`, Number(x.amountNPR || 0));
      if (!acct || !rowsFor[acct] || (match.taken.has(`expense:${x.id}`) && !amt)) return;
      rowsFor[acct].push({
        date: x.date || '',
        sortKey: tsMillis(x.createdAt),
        particulars: `Expense — ${x.category || ''}${x.note ? ': ' + x.note : ''}`,
        dr: 0,
        cr: amt,
        sourceType: 'expense',
        sourceId: x.id,
        searchKey: null,
      });
    });

  bankTxns.forEach((t) => {
    const acct = t.accountName || DEFAULT_BANK;
    if (!rowsFor[acct]) return;
    const amt = Number(t.amount ?? t.amountNPR ?? 0);
    rowsFor[acct].push({
      date: t.date || '',
      sortKey: tsMillis(t.timestamp || t.createdAt),
      particulars: bankParticulars(match, t),
      dr: isBankCredit(t) ? amt : 0,
      cr: isBankCredit(t) ? 0 : amt,
      sourceType: 'bank',
      sourceId: t.id,
      searchKey: null,
    });
  });

  entries.forEach((e) => {
    const amt = Number(e.amountNPR || 0);
    const side = (account: string, dr: boolean) => {
      const key = `journal:${e.id}:${account}`;
      const left = unmatched(match, key, amt);
      if (!rowsFor[account] || (match.taken.has(key) && !left)) return;
      rowsFor[account].push({
        date: e.date || '',
        sortKey: tsMillis(e.createdAt),
        particulars: e.description || 'Journal entry',
        dr: dr ? left : 0,
        cr: dr ? 0 : left,
        sourceType: 'journal',
        sourceId: e.id,
        searchKey: null,
      });
    };
    side(e.debitAccount, true);
    side(e.creditAccount, false);
  });

  const result: Record<string, CashBankAccount> = {};
  for (const name of ACCOUNTS) {
    const accountRow = accounts.find((a) => a.name === name);
    const baseOpening = Number(accountRow?.openingBalanceNPR) || 0;
    const sorted = rowsFor[name].sort((a, b) => a.date.localeCompare(b.date) || a.sortKey - b.sortKey);
    let opening = baseOpening;
    let shown = sorted;
    if (fyRange) {
      // Earlier years fold into the brought-forward opening; this year's rows are listed; later rows are left out.
      shown = [];
      for (const r of sorted) {
        const day = isoDay(r.date);
        if (!day) continue;
        if (day < fyRange.startAD) opening += r.dr - r.cr;
        else if (day <= fyRange.endAD) shown.push(r);
      }
    }
    let balance = opening;
    const rows: LedgerRowW[] = shown.map((r) => {
      balance += r.dr - r.cr;
      return { ...r, balance };
    });
    result[name] = {
      accountId: accountRow?.id || null,
      openingBalanceNPR: opening,
      baseOpeningNPR: baseOpening,
      openingBalanceDate: accountRow?.openingBalanceDate || null,
      rows,
      closingBalance: balance,
      totalRows: sorted.length,
    };
  }
  return result;
}

/** The bank names the books offer: the built-in ones, then any other bank named on a purchase, sale, expense or bank line. */
export function bankAccountNamesFrom({
  builtIn = BUILT_IN_BANKS,
  purchases,
  invoices,
  expenses,
  bankTxns,
}: {
  builtIn?: readonly string[];
  purchases: readonly BookPurchase[];
  invoices: readonly BookInvoice[];
  expenses: readonly BookExpense[];
  bankTxns: readonly BookBankLine[];
}): string[] {
  const set = new Set<string>(builtIn);
  purchases.forEach((p) => {
    if (p.paymentType === 'Bank' && p.bankName) set.add(p.bankName);
  });
  invoices.forEach((i) => {
    if (i.paymentType === 'Bank' && i.bankName) set.add(i.bankName);
  });
  expenses.forEach((x) => {
    if (x.paymentType === 'Bank' && x.bankName) set.add(x.bankName);
  });
  bankTxns.forEach((t) => {
    if (t.accountName) set.add(t.accountName);
  });
  return [...builtIn, ...[...set].filter((n) => !builtIn.includes(n)).sort()];
}

// ---- the day book (website: dayBookRows, DayBookTab)

export interface DayBookRowW {
  date: string;
  sortKey: number;
  account: string;
  particulars: string;
  dr: number;
  cr: number;
  sourceType: SourceType;
  sourceId: string | null;
  searchKey: string | null;
  docId?: string;
}

export interface DayBookSources {
  purchases: readonly BookPurchase[];
  invoices: readonly BookInvoice[];
  expenses: readonly BookExpense[];
  bankTxns: readonly BookBankLine[];
  entries: readonly BookEntry[];
  match?: BankMatch;
}

/** Every movement in one chronological list, before it is posted into the ledger. Each bank line is counted once, on its own line. */
export function dayBookRows({ purchases, invoices, expenses, bankTxns, entries, match = NO_MATCH }: DayBookSources): DayBookRowW[] {
  const rows: DayBookRowW[] = [];

  purchases.forEach((p) => {
    const acct = sideOfPurchase(p);
    const amt = unmatched(match, `purchase:${p.id}`, Number(p.amountNPR || 0));
    if (!acct || (match.taken.has(`purchase:${p.id}`) && !amt)) return;
    rows.push({
      date: p.date || '',
      sortKey: tsMillis(p.createdAt),
      account: acct,
      particulars: `Purchase — ${p.expenseItem || p.expenseId}`,
      dr: 0,
      cr: amt,
      sourceType: 'purchase',
      sourceId: p.id,
      searchKey: p.expenseId,
    });
  });

  invoices
    .filter((i) => i.status === 'Paid' || i.status === 'Partial')
    .forEach((i) => {
      const amt = unmatched(match, `invoice:${i.id}`, toNPR(Number(i.amountPaid || 0), i.currency));
      const acct = i.paymentType === 'Bank' ? i.bankName || DEFAULT_BANK : i.paymentType === 'Credit' ? null : CASH;
      if (!acct || (match.taken.has(`invoice:${i.id}`) && !amt)) return;
      rows.push({
        date: i.date || '',
        sortKey: tsMillis(i.createdAt),
        account: acct,
        particulars: `Sales — ${i.clientName || i.invoiceNumber || ''}`,
        dr: amt,
        cr: 0,
        sourceType: 'invoice',
        sourceId: null,
        searchKey: i.invoiceNumber || i.clientName || null,
        docId: i.id,
      });
    });

  expenses
    .filter((x) => x.status === 'Paid')
    .forEach((x) => {
      const acct = x.paymentType === 'Bank' ? x.bankName || DEFAULT_BANK : x.paymentType === 'Credit' ? null : CASH;
      const amt = unmatched(match, `expense:${x.id}`, Number(x.amountNPR || 0));
      if (!acct || (match.taken.has(`expense:${x.id}`) && !amt)) return;
      rows.push({
        date: x.date || '',
        sortKey: tsMillis(x.createdAt),
        account: acct,
        particulars: `Expense — ${x.category || ''}${x.note ? ': ' + x.note : ''}`,
        dr: 0,
        cr: amt,
        sourceType: 'expense',
        sourceId: x.id,
        searchKey: null,
      });
    });

  bankTxns.forEach((t) => {
    const amt = Number(t.amount ?? t.amountNPR ?? 0);
    rows.push({
      // The day alone: a bank row carries a time, which would give each one a day heading of its own.
      date: isoDay(t.date) || t.date || '',
      sortKey: tsMillis(t.timestamp || t.createdAt),
      account: t.accountName || DEFAULT_BANK,
      particulars: bankParticulars(match, t),
      dr: isBankCredit(t) ? amt : 0,
      cr: isBankCredit(t) ? 0 : amt,
      sourceType: 'bank',
      sourceId: t.id,
      searchKey: null,
    });
  });

  entries.forEach((e) => {
    const amt = Number(e.amountNPR || 0);
    const particulars = e.description || 'Journal entry';
    const side = (account: string, dr: boolean) => {
      const key = `journal:${e.id}:${account}`;
      const left = unmatched(match, key, amt);
      if (match.taken.has(key) && !left) return;
      rows.push({
        date: e.date || '',
        sortKey: tsMillis(e.createdAt),
        account,
        particulars,
        dr: dr ? left : 0,
        cr: dr ? 0 : left,
        sourceType: 'journal',
        sourceId: e.id,
        searchKey: null,
      });
    };
    side(e.debitAccount, true);
    side(e.creditAccount, false);
  });

  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.sortKey - b.sortKey);
}

// ---- the journal's account totals, the Other accounts grid and the balance sheet (website: journalTotals, balanceSheet)

export interface AccountTotals {
  debits: number;
  credits: number;
  entryCount: number;
}

/** Every journal entry's debit and credit, per account. Each entry counts on both of its sides. */
export function journalTotals(list: readonly BookEntry[]): Record<string, AccountTotals> {
  const map: Record<string, AccountTotals> = {};
  for (const entry of list) {
    [entry.debitAccount, entry.creditAccount].forEach((acc) => {
      if (!map[acc]) map[acc] = { debits: 0, credits: 0, entryCount: 0 };
    });
    map[entry.debitAccount].debits += Number(entry.amountNPR || 0);
    map[entry.debitAccount].entryCount++;
    map[entry.creditAccount].credits += Number(entry.amountNPR || 0);
    map[entry.creditAccount].entryCount++;
  }
  return map;
}

/** The journal's own account balances, for the accounts the Ledger does not list: the Other accounts grid. */
export function otherAccountRows(
  ledger: Readonly<Record<string, AccountTotals>>,
  skip: readonly string[],
  accounts: readonly BookAccount[],
) {
  const skipped = new Set(skip);
  return Object.entries(ledger)
    .filter(([name]) => !skipped.has(name))
    .map(([name, d]) => {
      const type = accounts.find((a) => a.name === name)?.type || 'Unknown';
      const balance = type === 'Asset' ? d.debits - d.credits : d.credits - d.debits;
      return { key: name, name, type, dr: d.debits, cr: d.credits, balance, entries: d.entryCount };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface BalanceLine extends BookAccount {
  balance: number;
}

export interface BalanceSheetW {
  assets: BalanceLine[];
  liabilities: BalanceLine[];
  equity: BalanceLine[];
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
}

/** A position, not a period: every account of each type, with its balance from the journal's totals. */
export function balanceSheet({
  accounts,
  ledgerAsOf,
}: {
  accounts: readonly BookAccount[];
  ledgerAsOf: Readonly<Record<string, AccountTotals>>;
}): BalanceSheetW {
  const balance = (name: string, type: string): number => {
    const d = ledgerAsOf[name] || { debits: 0, credits: 0, entryCount: 0 };
    return type === 'Asset' ? d.debits - d.credits : d.credits - d.debits;
  };
  const group = (type: string): BalanceLine[] =>
    accounts.filter((a) => a.type === type).map((a) => ({ ...a, balance: balance(a.name, type) }));
  const sum = (rows: BalanceLine[]) => rows.reduce((s, a) => s + a.balance, 0);
  const assets = group('Asset');
  const liabilities = group('Liability');
  const equity = group('Equity');
  return {
    assets,
    liabilities,
    equity,
    totalAssets: sum(assets),
    totalLiabilities: sum(liabilities),
    totalEquity: sum(equity),
  };
}

/** Does Liabilities + Equity equal Assets? Money has paisa and floats drift, so compare to half a paisa. */
export const balances = (bs: Pick<BalanceSheetW, 'totalAssets' | 'totalLiabilities' | 'totalEquity'>): boolean =>
  Math.abs(bs.totalLiabilities + bs.totalEquity - bs.totalAssets) < 0.005;
