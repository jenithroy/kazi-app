/**
 * The phone's rows, read into the shapes the books take (website-books.ts), and every book built from them in one call.
 *
 * The lists passed in are already the region's, as the website's Finance page passes them; payments are passed whole, as the
 * website passes them. Nothing here reads or writes the database.
 */
import type { PurchaseEntry } from '../purchases/types';
import type { Invoice } from '../billing/types';

import type { BooksPayment } from './supabase';
import type { Account, BankTransaction, Expense, JournalEntry } from './types';
import {
  balanceSheet,
  bankAccountNamesFrom,
  cashBankLedger,
  dayBookRows,
  journalTotals,
  latestStatementLine,
  matchBankFeed,
  otherAccountRows,
  type BookAccount,
  type BookBankLine,
  type BookEntry,
  type BookExpense,
  type BookInvoice,
  type BookPayment,
  type BookPurchase,
} from './website-books';

export const toBookPurchase = (p: PurchaseEntry): BookPurchase => ({
  id: p.id,
  expenseId: p.expenseId,
  expenseItem: p.expenseItem ?? null,
  paymentType: p.paymentType ?? null,
  bankName: p.bankName ?? null,
  amountNPR: p.amountNPR,
  date: p.date,
  createdAt: p.createdAt ?? null,
});

export const toBookInvoice = (v: Invoice): BookInvoice => ({
  id: v.id,
  status: v.storedStatus ?? null,
  currency: v.cur,
  amountPaid: v.storedAmountPaid ?? 0,
  paymentType: v.paymentType ?? null,
  bankName: v.bankName ?? null,
  clientName: v.clientName ?? null,
  invoiceNumber: v.invoiceNumber ?? null,
  date: v.storedDate ?? null,
  createdAt: v.createdAt ?? null,
});

export const toBookExpense = (x: Expense): BookExpense => ({
  id: x.id,
  // The website counts a row as paid only when its status says so; anything else is unpaid.
  status: x.status === 'Paid' ? 'Paid' : null,
  amountNPR: x.amountNPR,
  date: x.date,
  createdAt: x.createdAt ?? null,
  category: x.categoryLabel || null,
  note: x.note || null,
  paymentType: x.paymentType ?? null,
  bankName: x.bankName ?? null,
  bankTxnId: x.bankTxnId ?? null,
});

export const toBookBankLine = (t: BankTransaction): BookBankLine => ({
  id: t.id,
  // The bank's date with its time: the books sort on the whole text, as the website does.
  date: t.dateTime ?? t.date,
  timestamp: t.timestamp ?? null,
  createdAt: t.createdAt ?? null,
  type: t.type ?? (t.direction === 'Credit' ? 'Credit' : 'Debit'),
  amount: t.amount ?? t.amountNPR,
  balance: t.balance ?? null,
  // `description` already holds the website's text for the line (description, or the cleaned remarks).
  description: t.description || null,
  remarks: null,
  accountName: t.bankAccount,
});

export const toBookEntry = (j: JournalEntry): BookEntry => ({
  id: j.id,
  date: j.date,
  createdAt: j.createdAt ?? null,
  debitAccount: j.debitAccount,
  creditAccount: j.creditAccount,
  amountNPR: j.amountNPR,
  description: j.description || null,
  bankTxnId: j.bankTxnId ?? null,
});

export const toBookAccount = (a: Account): BookAccount => ({
  id: a.id,
  name: a.name,
  type: a.type,
  openingBalanceNPR: a.openingBalanceNPR,
  openingBalanceDate: a.openingBalanceDate ?? null,
});

export const toBookPayment = (p: BooksPayment): BookPayment => ({
  id: p.id,
  invoiceId: p.invoiceId,
  amount: p.amount,
  method: p.method,
  bankName: p.bankName,
  paidOn: p.paidOn,
});

export interface BookInputs {
  purchases: PurchaseEntry[];
  invoices: Invoice[];
  expenses: Expense[];
  bankTransactions: BankTransaction[];
  journal: JournalEntry[];
  accounts: Account[];
  payments: BooksPayment[];
}

/** Every book the Finance page shows, worked out the way the website works them out. */
export function buildBooks(input: BookInputs) {
  const purchases = input.purchases.map(toBookPurchase);
  const invoices = input.invoices.map(toBookInvoice);
  const expenses = input.expenses.map(toBookExpense);
  const bankTxns = input.bankTransactions.map(toBookBankLine);
  const entries = input.journal.map(toBookEntry);
  const accounts = input.accounts.map(toBookAccount);
  const payments = input.payments.map(toBookPayment);

  const bankNames = bankAccountNamesFrom({ purchases, invoices, expenses, bankTxns });
  const match = matchBankFeed({ bankTxns, purchases, invoices, expenses, entries, payments });
  const cashBank = cashBankLedger({ purchases, invoices, expenses, bankTxns, entries, accounts, bankNames, fyRange: null, match });
  const dayBook = dayBookRows({ purchases, invoices, expenses, bankTxns, entries, match });
  const ledgerAsOf = journalTotals(entries);
  const sheet = balanceSheet({ accounts, ledgerAsOf });
  const otherAccounts = otherAccountRows(ledgerAsOf, ['Cash', ...bankNames], accounts);
  // The bank's own figure on its newest statement line: the Ledger shows it against the book's closing balance.
  const latestStatement = latestStatementLine(bankTxns, null);

  return { bankNames, cashBank, dayBook, sheet, otherAccounts, latestStatement };
}

export type Books = ReturnType<typeof buildBooks>;
