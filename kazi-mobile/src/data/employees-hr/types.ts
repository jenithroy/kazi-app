import type { AvatarTint } from '@/components/ui/avatar';

/** The Employees screen's tabs. "workers" is the people paid per piece (migration 0085): not employees, so it has no records of its own here. */
export type EmployeeView = 'directory' | 'payroll' | 'workers';
export type SheetMode = 'add' | 'edit' | null;
/**
 * A payroll period. `YYYY-MM` for a stored run — `payroll` rows carry an AD
 * English month name plus an AD integer year, which the reference app sorts on
 * `${year}-MM-01` (`utils/fiscalYear.js`) — and the mock's own short keys
 * offline.
 */
export type MonthKey = string;
/** `people.location` — the Nepal factory or the UK arm. '' when never set. */
export type EmployeeLocation = 'nepal' | 'uk' | '';

/** A row of the live `positions` table — the only thing that grants access. */
export interface Position {
  id: string;
  label: string;
  tier: number;
}

/** A different start/end on one weekday — the reference app's "day exceptions". */
export type ScheduleOverrides = Record<string, { start: string; end: string }>;

/** The shift kept on the employee record; drives Attendance's late-arrival flag. */
export interface EmployeeSchedule {
  start: string;
  end: string;
  workingDays: string[];
  dayOverrides: ScheduleOverrides;
}

export interface Employee {
  id: number;
  code: string;
  name: string;
  /** The position's display label. Derived from `positionId`; never written. */
  role: string;
  /** `positions.id` — what the permission matrix is keyed on. */
  positionId: string;
  dept: string;
  active: boolean;
  joined: string;
  left?: string;
  /** Manager's employee id — the reporting line, editable from the sheet. */
  reportsTo?: number;
  email: string;
  phone: string;
  address: string;
  pan: string;
  location: EmployeeLocation;
  productionWorker: boolean;
  schedule?: EmployeeSchedule;
  bank: string;
  acct: string;
  branch: string;
  basic: number;
  allow: number;
  otH: number;
  otR: number;
  bonus: number;
  adv: number;
  absent: number;
  late: number;
  /** NPR forfeited to 25% late cuts, priced off the real salary by Attendance. */
  cutNPR?: number;
  /** The old rule's quarter-day cuts this month (the days before the switch), from the roll call. */
  cutDays?: number;
  /** Absences from the switch day this month: the ones that count towards a day of salary (`attendance/work-rules.ts`). */
  absencesCounted?: number;
  /** Approved overtime this month, in lengths of the person's own shift (minutes over that day's shift minutes). */
  otShifts?: number;
  tax: number;
  avatarInitials: string;
  avatarTint: AvatarTint;
}

export interface PayMonth {
  key: MonthKey;
  label: string;
  period: string;
  days: number;
  /**
   * Scales the attendance-derived figures in `pay()`. Always 1 for a real
   * period: a stored payroll run is what it is, and the old mock multipliers
   * were invented.
   */
  factor: number;
  open: boolean;
  payDate: string;
}

/**
 * One person's month of pay, as the accountant's salary-slip sheets lay it out (`payroll-math.ts`): the pay lines, the attendance
 * deduction, advance, "other", and TDS. `saved` says whether this is the record the accountant filed (what the slip prints) or the
 * phone's own working-out from the month's attendance so far.
 */
export interface PayResult {
  basic: number;
  /** Allowances and any bonus: the slip's one "Allowances" line. */
  allowances: number;
  ot: number;
  otHours: number;
  receivable: number;
  /** What attendance took off: late cuts, absences and leave days. */
  cut: number;
  advance: number;
  /** The slip's "Other Payment" (the provident-fund slot). */
  other: number;
  tdsRatePct: number | null;
  tds: number;
  gross: number;
  ded: number;
  net: number;
  absent: number;
  late: number;
  saved: boolean;
}

/** One stored payroll record (`finance_payroll`), as the accountant filed it from the website. */
export interface SavedPay {
  id: string;
  /** `people.id`; '' for an old record that only carries a name. */
  personId: string;
  staffName: string;
  /** English month name as stored, e.g. `November`. */
  month: string;
  year: number;
  basic: number;
  bonus: number;
  overtime: number;
  receivable: number;
  /** The attendance deduction as filed (`lateDeductionNPR`: late cuts, absences and leave days together). */
  late: number;
  advance: number;
  /** `pfDeductionNPR`: the slip's "Other Payment". */
  other: number;
  tds: number;
  /** `null` for an older record that has no TDS in it. */
  tdsRatePct: number | null;
  gross: number;
  deductions: number;
  net: number;
  /** Unapproved absences counted (new rule) and leave days typed. */
  absences: number;
  leaveDays: number;
  overtimeMinutes: number;
}

export interface EmployeeDraft {
  id: number | null;
  name: string;
  positionId: string;
  dept: string;
  email: string;
  phone: string;
  /** AD ISO `YYYY-MM-DD`, matching the reference app's date input. */
  joinDate: string;
  pan: string;
  address: string;
  location: EmployeeLocation;
  /** Manager's employee id, or null for "no manager". */
  reportsTo: number | null;
  productionWorker: boolean;
  /** 24-hour `HH:MM`; blank leaves the column unset. */
  scheduleStart: string;
  scheduleEnd: string;
  scheduleWorkingDays: string[];
  scheduleOverrides: ScheduleOverrides;
  bank: string;
  acct: string;
  branch: string;
  basic: string;
  active: boolean;
}
