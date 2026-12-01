/**
 * Payroll maths, free of React and the database — the website's `src/lib/payrollMath.js`, line for line (`npm run check:payroll-math`
 * says whether the two still agree). One person's pay for one month is built the way the accountant's salary-slip sheets build it:
 *
 *   day's pay   basic / 30, for every month whatever its length
 *   hour's pay  a day's pay over THAT PERSON'S OWN shift hours (25,000 over a 7.5 hour shift is 111.11 an hour, over 8 hours 104.17)
 *   gross       basic + allowances (a bonus of any kind goes here) + approved overtime + receivable due
 *   taken off   the attendance deduction (and any manual adjustment to it), advance, PF or other, and TDS
 *   TDS         a percentage (1% unless a person's is set otherwise, 0 for an exemption) of the basic salary and any bonus: the
 *               "Income Tax (1%)" on every slip is that, whatever else is added or taken off. Not of overtime, receivable due, or what
 *               the attendance took off.
 *   net         gross less everything taken off, never below nothing
 *
 * The attendance deduction follows the rules of the month (`attendance/work-rules.ts`). Before them: a quarter of a day's pay for each
 * late day flagged with the old cut. From them: one day of salary for every `ABSENCES_PER_DAY_CUT` unapproved absences. In both: each
 * LEAVE DAY typed costs a day's pay. A month that holds the switch day is 'mixed': the old cuts of the days before it and the absences
 * of the days from it.
 *
 * Amounts are kept to the paisa; screens and the slip round to the rupee when they show them.
 */

import { ABSENCES_PER_DAY_CUT, OT_RATE, PAY_DIVISOR, STANDARD_DAY_HOURS, type MonthRules } from '@/data/attendance/work-rules';

const num = (v: unknown): number => Number(v) || 0;

/** To the paisa, a half rounding away from zero (the same direction whole rupees are rounded elsewhere). */
export const round2 = (n: unknown): number => {
  const x = num(n);
  return (Math.sign(x) * Math.round((Math.abs(x) + 1e-9) * 100)) / 100;
};

/** A typed count (text from a box) when there is one, else the fallback. A blank box means "use what the attendance says". */
const typedOr = (typed: unknown, fallback: unknown): number =>
  typed === '' || typed == null || !Number.isFinite(Number(typed)) ? num(fallback) : Math.max(0, Number(typed));

export const dayRate = (basic: unknown): number => num(basic) / PAY_DIVISOR;

/** An hour's pay: a day's pay over the person's own shift hours (8 when none is known), as the sheets price an hour. */
export const hourRate = (basic: unknown, shiftHours: number = STANDARD_DAY_HOURS): number =>
  dayRate(basic) / (num(shiftHours) > 0 ? num(shiftHours) : STANDARD_DAY_HOURS);

/** What a month's attendance gave for one person when nothing has been read yet. */
export interface PayFacts {
  records: number;
  lateDays: number;
  /** The old rule's quarter-day cuts (the days before the switch). */
  cuts: number;
  /** The new rule's unapproved absences (the days from the switch). */
  absences: number;
  missedClockOuts: number;
  leaveRecorded: number;
  overtimeMinutes: number;
  /** Overtime in lengths of the person's own shift (minutes over that day's shift minutes). */
  overtimeShifts: number;
}

export const NO_FACTS: PayFacts = Object.freeze({
  records: 0, lateDays: 0, cuts: 0, absences: 0, missedClockOuts: 0, leaveRecorded: 0, overtimeMinutes: 0, overtimeShifts: 0,
});

export interface DeductionCounts {
  cuts?: number;
  absences?: number;
  leaveDays?: number;
}

export interface AttendanceDeduction {
  amount: number;
  days: number;
  parts: { cuts: number; absences: number; late: number; leave: number };
}

/**
 * What the month takes off the basic for attendance, under the rules of that month ('old', 'new', or 'mixed'). `counts` is
 * `{ cuts, absences, leaveDays }`; the old rule reads cuts, the new one absences, a mixed month both, and leave days always.
 */
export function attendanceDeduction(rules: MonthRules, counts: DeductionCounts | null | undefined, basic: unknown): AttendanceDeduction {
  const day = dayRate(basic);
  const leaveDays = num(counts?.leaveDays);
  const leave = round2(leaveDays * day);
  const cutCount = rules === 'new' ? 0 : num(counts?.cuts);
  const absentDays = rules === 'old' ? 0 : Math.floor(num(counts?.absences) / ABSENCES_PER_DAY_CUT);
  const cuts = Math.round(day * 0.25 * cutCount); // whole rupees, as the old rule always was
  const absences = round2(absentDays * day);
  return {
    amount: round2(cuts + absences + leave),
    days: cutCount / 4 + absentDays + leaveDays,
    parts: { cuts, absences, late: round2(cuts + absences), leave },
  };
}

/** Approved overtime pays the hour's pay times OT_RATE. `shifts` is the overtime in lengths of the person's own shift. */
export const overtimePay = (shifts: unknown, basic: unknown): number => round2(num(shifts) * dayRate(basic) * OT_RATE);

/**
 * A bonus for one person, of any kind: `value` per cent of their basic (basis 'percent', the default) or the same `value` in rupees
 * for everyone (basis 'amount'). Never below nothing.
 */
export const bonusAmount = (basic: unknown, basis: 'percent' | 'amount' | string, value: unknown): number =>
  Math.max(0, round2(basis === 'amount' ? num(value) : (num(basic) * num(value)) / 100));

export interface PayInputs {
  basicNPR?: unknown;
  bonusNPR?: unknown;
  overtimeNPR?: unknown;
  receivableDueNPR?: unknown;
  /** What the attendance gives. */
  autoLateNPR?: unknown;
  /** A manual amount on top, + more or - less. */
  lateAdjustmentNPR?: unknown;
  advanceNPR?: unknown;
  pfDeductionNPR?: unknown;
  /** `null` or '' for a record that has no TDS in it, as the older records have none. */
  tdsRatePct?: unknown;
}

export interface PayCalc {
  basic: number;
  bonus: number;
  overtime: number;
  receivable: number;
  gross: number;
  late: number;
  autoLate: number;
  adjustment: number;
  advance: number;
  pf: number;
  taxable: number;
  tdsRatePct: number | null;
  tds: number;
  totalDeductions: number;
  net: number;
  deductionsExceedGross: boolean;
}

/**
 * A record's maths. Takes the money lines as they are stored (basicNPR, bonusNPR, overtimeNPR, receivableDueNPR, advanceNPR,
 * pfDeductionNPR), `autoLateNPR` (what the attendance gives), `lateAdjustmentNPR` (a manual amount on top) and `tdsRatePct`.
 */
export function computePayroll(f: PayInputs): PayCalc {
  const basic = num(f.basicNPR);
  const bonus = num(f.bonusNPR);
  const overtime = num(f.overtimeNPR);
  const receivable = num(f.receivableDueNPR);
  const autoLate = num(f.autoLateNPR);
  const adjustment = num(f.lateAdjustmentNPR);
  const late = Math.max(0, round2(autoLate + adjustment));
  const advance = num(f.advanceNPR);
  const pf = num(f.pfDeductionNPR);

  const gross = round2(basic + bonus + overtime + receivable);
  const taxable = round2(basic + bonus); // the slips' "Income Tax (1%)": the basic salary and any bonus, whatever is added or taken off
  const rate = f.tdsRatePct === null || f.tdsRatePct === undefined || f.tdsRatePct === '' ? null : num(f.tdsRatePct);
  const tds = rate === null ? 0 : round2((taxable * rate) / 100);
  const totalDeductions = round2(late + advance + pf + tds);
  const rawNet = round2(gross - totalDeductions);

  return {
    basic, bonus, overtime, receivable, gross,
    late, autoLate, adjustment, advance, pf,
    taxable, tdsRatePct: rate, tds,
    totalDeductions, net: Math.max(0, rawNet), deductionsExceedGross: rawNet < 0,
  };
}

/** What somebody typed for one person (text from boxes; a blank means "use what the attendance says", or nothing). */
export interface PayManual {
  bonus?: unknown;
  receivable?: unknown;
  advance?: unknown;
  other?: unknown;
  adjustment?: unknown;
  tdsRate?: unknown;
  cuts?: unknown;
  absences?: unknown;
  leaveDays?: unknown;
}

export interface PayLine extends PayCalc {
  att: AttendanceDeduction;
  /** The counts used, so they can be kept with the record. */
  counts: { cuts: number; absences: number; leaveDays: number };
  rules: MonthRules;
  overtimeMinutes: number;
}

/**
 * One person's line of a month: what the attendance gives, plus what somebody typed. The phone and the website both build their
 * numbers here, so they cannot disagree.
 */
export function payLine({ basic, rules, facts, manual = {} }: { basic: unknown; rules: MonthRules; facts?: Partial<PayFacts> | null; manual?: PayManual }): PayLine {
  const f = { ...NO_FACTS, ...(facts ?? {}) };
  const counts = { cuts: typedOr(manual.cuts, f.cuts), absences: typedOr(manual.absences, f.absences), leaveDays: typedOr(manual.leaveDays, 0) };
  const att = attendanceDeduction(rules, counts, basic);
  const overtimeNPR = overtimePay(f.overtimeShifts, basic);
  const calc = computePayroll({
    basicNPR: basic,
    bonusNPR: manual.bonus,
    overtimeNPR,
    receivableDueNPR: manual.receivable,
    autoLateNPR: att.amount,
    lateAdjustmentNPR: manual.adjustment,
    advanceNPR: manual.advance,
    pfDeductionNPR: manual.other,
    tdsRatePct: manual.tdsRate,
  });
  return { ...calc, att, counts, rules, overtimeMinutes: num(f.overtimeMinutes) };
}

/** The sums a monthly run shows at its foot. */
export function runTotals(lines: PayCalc[]) {
  const sum = (pick: (l: PayCalc) => number): number => round2(lines.reduce((s, l) => s + num(pick(l)), 0));
  return {
    people: lines.length,
    basic: sum((l) => l.basic),
    bonus: sum((l) => l.bonus),
    overtime: sum((l) => l.overtime),
    receivable: sum((l) => l.receivable),
    gross: sum((l) => l.gross),
    attendance: sum((l) => l.late),
    advance: sum((l) => l.advance),
    pf: sum((l) => l.pf),
    tds: sum((l) => l.tds),
    deductions: sum((l) => l.totalDeductions),
    net: sum((l) => l.net),
  };
}
