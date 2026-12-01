import { DEFAULT_TDS_PCT, rulesOfMonth, type MonthRules } from '@/data/attendance/work-rules';
import { money } from '@/lib/money';

import { computePayroll, payLine } from './payroll-math';
import type { Employee, PayMonth, PayResult, SavedPay } from './types';

export function num(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** `NPR 1,234` / `GBP 6` — the display currency, spelled out as payroll paperwork does. */
export function npr(n: number): string {
  return money(n, { symbol: 'code' });
}

/** Masks all but the last 4 digits — bank details are the risky field, per the design's own callout. */
export function maskAccount(acct: string): string {
  return acct && acct.length > 4 ? `•••• •••• ${acct.slice(-4)}` : acct || '—';
}

export function acctDigits(acct: string): string {
  return acct.replace(/[^0-9]/g, '');
}

export function acctValid(acct: string): boolean {
  return acctDigits(acct).length === 13;
}

/** A typo here means an unpaid worker, not a rounding error — so the 13-digit check runs inline as you type. */
export function acctHint(acct: string): string {
  const digits = acctDigits(acct);
  if (digits.length === 0) return 'Salary is credited on the last working day';
  if (digits.length === 13) return `Checks out · ${maskAccount(digits)}`;
  return `${digits.length} of 13 digits`;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS_SHORT = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Join dates arrive ISO from Postgres (`join_date` is a `date`) but as
 * `12 Mar 2021` from the mock roster. The editor works in ISO, so normalise
 * on the way in; anything unrecognised is handed back untouched for the
 * person to correct rather than silently blanked.
 */
export function toISODate(raw: string): string {
  const v = raw.trim();
  if (!v || ISO_DATE.test(v)) return v;
  const m = /^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/.exec(v);
  if (!m) return v;
  const month = MONTHS_SHORT.indexOf(m[2].slice(0, 3).toLowerCase());
  if (month < 0) return v;
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/** Empty is allowed (the column is nullable); anything else must be a real ISO day. */
export function dateValid(raw: string): boolean {
  const v = raw.trim();
  if (!v) return true;
  if (!ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** 24-hour `HH:MM`, blank allowed — the shift columns are nullable `time`. */
export function timeValid(raw: string): boolean {
  const v = raw.trim();
  return !v || /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

/** A blank email is fine on an existing record; a typed one has to look like one. */
export function emailValid(raw: string): boolean {
  const v = raw.trim();
  return !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

/** `payroll.month` is one of these, spelled out in English (`fiscalYear.js`). */
export const EN_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** 0-based index of an AD English month name, or -1. */
export function monthIndexOf(name: string): number {
  return EN_MONTHS.findIndex((m) => m.toLowerCase() === name.trim().toLowerCase());
}

/**
 * A payroll period rebuilt from the calendar. `payroll` stores only a month name
 * and a year, so everything else here is derived: `days` counts the working days
 * of the app's default week (Sun–Fri, so Saturdays come off), and the pay date
 * is the last day of the month — the same convention the run card has always
 * shown. No multiplier, ever.
 */
export function payMonthOf(monthIndex: number, year: number, open: boolean): PayMonth {
  const days = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  let working = 0;
  for (let day = 1; day <= days; day += 1) {
    if (new Date(Date.UTC(year, monthIndex, day)).getUTCDay() !== 6) working += 1;
  }
  const short = EN_MONTHS[monthIndex].slice(0, 3);
  return {
    key: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
    label: `${short} ${year}`,
    period: `1 – ${days} ${short} ${year}`,
    days: working,
    factor: 1,
    open,
    payDate: `${days} ${short} ${year}`,
  };
}

/** Today's period — the fallback when no payroll run has been stored yet. */
export function currentPayMonth(): PayMonth {
  const now = new Date();
  return payMonthOf(now.getMonth(), now.getFullYear(), true);
}

/** The rules a pay month follows (`attendance/work-rules.ts`); a mock month key that is not a calendar month reads as this month. */
export function rulesOfPayMonth(m: PayMonth): MonthRules {
  return rulesOfMonth(/^\d{4}-\d{2}$/.test(m.key) ? m.key : currentPayMonth().key);
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The month name and year a stored period (`YYYY-MM`) is filed under, or null for a mock month. */
function periodOf(m: PayMonth): { month: string; year: number } | null {
  const hit = /^(\d{4})-(\d{2})$/.exec(m.key);
  return hit ? { month: EN_MONTHS[Number(hit[2]) - 1] ?? '', year: Number(hit[1]) } : null;
}

/** The record the accountant filed for this person and month, or null (matched on the name, as the older records carry no person). */
export function recordFor(records: SavedPay[], p: Employee, m: PayMonth): SavedPay | null {
  const period = periodOf(m);
  if (!period) return null;
  return records.find((r) => r.month === period.month && r.year === period.year && same(r.staffName, p.name)) ?? null;
}

/** The rate this person was last taxed at (their latest record that kept one), else the default: what an estimate starts from. */
export function lastTdsRate(records: SavedPay[], p: Employee): number {
  const rank = (r: SavedPay) => r.year * 12 + monthIndexOf(r.month);
  const had = records.filter((r) => r.tdsRatePct != null && same(r.staffName, p.name)).sort((a, b) => rank(b) - rank(a));
  return had.length ? Number(had[0].tdsRatePct) : DEFAULT_TDS_PCT;
}

/**
 * One person's month of pay the way the accountant's slips build it (`payroll-math.ts`, the website's own sums). A `saved` record is
 * what was filed and is what the slip prints; without one this is the phone's working-out from what the month's attendance has given
 * so far, with nothing typed (no bonus, advance or receivable due beyond what the profile holds) and TDS at `tdsRatePct`: an estimate.
 */
export function pay(p: Employee, m: PayMonth, saved?: SavedPay | null, tdsRatePct: number = DEFAULT_TDS_PCT): PayResult {
  if (saved) {
    // An older record may carry only its lines: add them up as the sheets do rather than show a zero.
    const bare = saved.gross === 0 && saved.net === 0 && saved.basic > 0;
    const calc = bare
      ? computePayroll({
          basicNPR: saved.basic, bonusNPR: saved.bonus, overtimeNPR: saved.overtime, receivableDueNPR: saved.receivable,
          autoLateNPR: saved.late, advanceNPR: saved.advance, pfDeductionNPR: saved.other, tdsRatePct: saved.tdsRatePct,
        })
      : null;
    return {
      basic: saved.basic,
      allowances: saved.bonus,
      ot: saved.overtime,
      otHours: Math.round(saved.overtimeMinutes / 60),
      receivable: saved.receivable,
      cut: saved.late,
      advance: saved.advance,
      other: saved.other,
      tdsRatePct: saved.tdsRatePct,
      tds: calc ? calc.tds : saved.tds,
      gross: calc ? calc.gross : saved.gross,
      ded: calc ? calc.totalDeductions : saved.deductions,
      net: calc ? calc.net : saved.net,
      absent: saved.absences,
      late: p.late,
      saved: true,
    };
  }
  const line = payLine({
    basic: p.basic,
    rules: rulesOfPayMonth(m),
    facts: { cuts: p.cutDays ?? 0, absences: p.absencesCounted ?? 0, overtimeShifts: p.otShifts ?? 0 },
    manual: { bonus: p.bonus + p.allow, advance: p.adv, tdsRate: tdsRatePct },
  });
  return {
    basic: line.basic,
    allowances: line.bonus,
    ot: line.overtime,
    otHours: Math.round(p.otH),
    receivable: line.receivable,
    cut: line.late,
    advance: line.advance,
    other: line.pf,
    tdsRatePct: line.tdsRatePct,
    tds: line.tds,
    gross: line.gross,
    ded: line.totalDeductions,
    net: line.net,
    absent: p.absent,
    late: p.late,
    saved: false,
  };
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function w3(n: number): string {
  let s = '';
  if (n > 99) {
    s += `${ONES[Math.floor(n / 100)]} hundred`;
    n %= 100;
    if (n) s += ' ';
  }
  if (n > 19) {
    s += TENS[Math.floor(n / 10)];
    if (n % 10) s += `-${ONES[n % 10]}`;
  } else if (n > 0) {
    s += ONES[n];
  }
  return s;
}

/** Amount-in-words for the salary slip, Nepali lakh/thousand grouping. */
export function inWords(n: number): string {
  const l = Math.floor(n / 100000);
  const k = Math.floor((n % 100000) / 1000);
  const r = n % 1000;
  const parts: string[] = [];
  if (l) parts.push(`${w3(l)} lakh`);
  if (k) parts.push(`${w3(k)} thousand`);
  if (r) parts.push(w3(r));
  const s = parts.join(' ') || 'zero';
  return s.charAt(0).toUpperCase() + s.slice(1);
}
