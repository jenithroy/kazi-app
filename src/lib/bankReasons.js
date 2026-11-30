/**
 * Why money left the bank.
 *
 * The bank's alerts give the date and the amount of every payment; the one thing they cannot give is what it was for. A payment
 * "needs a reason" until one of these is true:
 *   - a record already in Finance is the same money (matchBankFeed in finance.js, including a record made from this very line);
 *   - somebody has said it is salary, a supplier bill already entered, or not spending (kept on the line, migration 0079).
 * Until then Profit & loss counts it on a line of its own, "Not yet explained". Money coming in is not asked about: income comes
 * from invoices.
 */
import { isBankCredit, isStatementLine } from "./finance";
import { normaliseRegion } from "../utils/region";
import { isoDay } from "../utils/fiscalYear";

/** The answers to "What was it?". `tab` is the part of Finance a person must be able to edit to give that answer. */
export const REASON_KINDS = [
  { id: "expense", label: "Expense", hint: "Something we spent on", tab: "expenses" },
  { id: "cash", label: "Cash taken out", hint: "Goes into Cash, not spending", tab: "journal" },
  { id: "salary", label: "Salary", hint: "Payroll already counts it", tab: "bank" },
  { id: "bill", label: "Supplier bill", hint: "Already entered in Purchases", tab: "bank" },
  { id: "not_spending", label: "Not spending", hint: "Tax, loan, owner, our other account", tab: "bank" },
];

export const kindLabel = (id) => REASON_KINDS.find((k) => k.id === id)?.label || "Reason";

/** What choosing each answer does to the books, said before it is saved. */
export function reasonEffect(kind, category) {
  switch (kind) {
    case "expense": return `Added to Expenses${category ? ` under ${category}` : ""}, paid from Nabil Bank. It moves out of “Not yet explained”.`;
    case "cash": return "Posted in the Journal from Nabil Bank to Cash. It is not counted as spending.";
    case "salary": return "No new record: Payroll already counts salaries. It is no longer counted a second time.";
    case "bill": return "No new record: Purchases already counts the bill. If that purchase says Paid by Cash, change it to Bank, or Cash goes down as well.";
    default: return "No new record, and it is not counted as spending.";
  }
}

// The bank feed's lines carry no region; the account is the Nepal side's, so that is where an unexplained payment is counted.
const sideOf = (t) => normaliseRegion(t.region) || "nepal";

export const needsReason = (t, match, region) =>
  isStatementLine(t) && !isBankCredit(t) && !t.purpose && !match.byTxn.has(t.id) && (!region || sideOf(t) === region);

/**
 * What is known about one bank line:
 *   need      asks for a reason
 *   given     somebody answered here: `kind`, `text`, and `expense` / `entry` when the answer made a record
 *   matched   a record entered elsewhere is the same money: `text`
 *   none      nothing to say (money in, a line typed by hand)
 */
export function reasonFor(t, { match, expenses, entries, region }) {
  const expense = expenses.find((x) => x.bankTxnId === t.id);
  if (expense) return { state: "given", kind: "expense", text: [expense.category, expense.note].filter(Boolean).join(" · "), by: expense.loggedBy, expense };
  const entry = entries.find((e) => e.bankTxnId === t.id);
  if (entry) return { state: "given", kind: "cash", text: entry.description || "", by: entry.createdBy, entry };
  if (t.purpose) return { state: "given", kind: t.purpose, text: t.purposeNote || "", by: t.explainedBy };
  if (match.byTxn.has(t.id)) return { state: "matched", text: match.byTxn.get(t.id) };
  return { state: needsReason(t, match, region) ? "need" : "none" };
}

/**
 * Records of the same amount, dated within two weeks, that are not already paired with a bank line: very likely this payment, typed
 * in as Cash or Credit or on a far-off date. Shown so that it is not entered a second time.
 */
export function sameAmountRecords(t, { match, expenses, purchases }) {
  const day = (v) => { const d = isoDay(v); return d ? Date.parse(`${d}T00:00:00Z`) / 86400000 : null; };
  const when = day(t.date);
  const near = (r) => Math.abs(Number(r.amountNPR || 0) - Number(t.amount)) < 0.005 && when != null && day(r.date) != null && Math.abs(day(r.date) - when) <= 14;
  const paid = (r) => (r.paymentType === "Bank" ? r.bankName || "Bank" : r.paymentType === "Credit" ? "Credit" : "Cash");
  return [
    ...purchases.filter((p) => !match.taken.has(`purchase:${p.id}`) && near(p)).map((p) => ({ id: `p${p.id}`, what: `Purchase · ${p.expenseItem || p.expenseId}`, date: p.date, paid: paid(p) })),
    ...expenses.filter((x) => !x.bankTxnId && !match.taken.has(`expense:${x.id}`) && near(x)).map((x) => ({ id: `e${x.id}`, what: `Expense · ${x.note || x.category}`, date: x.date, paid: paid(x) })),
  ].slice(0, 4);
}
