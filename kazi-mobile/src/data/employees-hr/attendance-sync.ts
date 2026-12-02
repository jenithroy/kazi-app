import type { TeamMember } from '@/data/attendance/types';
import type { OvertimeDay } from '@/data/attendance/overtime';
import { STANDARD_DAY_HOURS } from '@/data/attendance/work-rules';

import type { Employee } from './types';

/** Payroll attendance inputs derived from the month's roll-call (reference `autoCalculate`). */
export interface AttendancePrefill {
  /** Absent days this month. */
  absent: number;
  /** Late marks this month. */
  late: number;
  /** NPR forfeited to late cuts — only the marks that actually carried a 25% cut. */
  cutNPR: number;
  /** Overtime hours this month, rounded. */
  otH: number;
  /** The old rule's quarter-day cuts (days before the switch, `attendance/work-rules.ts`). */
  cutDays: number;
  /** Absences from the switch day: the ones that count towards a day of salary. */
  absencesCounted: number;
  /** Approved overtime, in lengths of the person's own shift: how the sheets price an hour. */
  otShifts: number;
}

/** "9h 20m" → 9.33 */
function hoursFromHm(hm: string): number {
  const h = /(\d+)\s*h/.exec(hm)?.[1];
  const m = /(\d+)\s*m/.exec(hm)?.[1];
  return (h ? Number(h) : 0) + (m ? Number(m) / 60 : 0);
}

/**
 * Match an employee to the Attendance roster by name and read their
 * month-to-date tallies (item 28). Returns null for anyone not on the
 * roll-call — those keep whatever figures the payroll record already holds.
 *
 * `overtime` is the month's approved overtime (everyone's): only time inside an approval made before the person clocked in is ever
 * priced, in lengths of their own shift.
 */
export function attendancePrefill(team: TeamMember[], e: Employee, overtime: OvertimeDay[] = []): AttendancePrefill | null {
  const member = team.find((t) => t.name.toLowerCase() === e.name.toLowerCase());
  if (!member) return null;
  const otShifts = overtime
    .filter((o) => o.personId === member.staffId)
    .reduce((sum, o) => sum + o.minutes / (o.shiftMinutes > 0 ? o.shiftMinutes : STANDARD_DAY_HOURS * 60), 0);
  return {
    absent: member.month.absent,
    late: member.month.late,
    cutNPR: member.month.cutNPR,
    otH: Math.round(hoursFromHm(member.month.otHours)),
    cutDays: member.month.cutDays,
    absencesCounted: member.month.absentCounted ?? 0,
    otShifts,
  };
}
