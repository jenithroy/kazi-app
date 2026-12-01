/**
 * The attendance rules, in one place and free of React and the database so they can be read, and checked, on their own. The website's
 * `src/lib/workRules.js`, which owns them: the two have to agree to the minute, because both write the day's record.
 *
 * Two sets of rules sit side by side. Attendance dated BEFORE `NEW_RULES_FROM` follows the old rule: a clock-in 15 minutes or more after
 * the start is "Late" and flags a quarter-day cut. Attendance from that day on follows the management memo: a 10-minute grace, lateness
 * recorded in minutes with no pay cut, and every 7 unapproved absences in a month costing a day of salary.
 *
 * THE DAY decides which rule judged it, never the client that wrote it or the month it falls in: a cut flag on a day from the switch on
 * is ignored (a build that still grades by the old rule writes one), and an absence before it never counts toward the 7. So nothing
 * already recorded is judged again and no penalty is retroactive. A month that holds the switch day is "mixed" (see `rulesOfMonth`): it
 * takes the old cuts of the days before the switch and the absences of the days from it.
 *
 * The date is the website's `NEW_RULES_FROM`; change it in both places (`npm run check:work-rules` says whether they agree). There is no
 * over-the-air update for this app, so a build made before that day has to be in people's hands by it.
 */

import type { AttRow, PunchRow } from './live-shared';

/** The first day the memo's rules apply to (Kathmandu's calendar day). */
export const NEW_RULES_FROM = '2026-11-04';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** That day as a person reads it: "4 November 2026". */
export const NEW_RULES_LABEL = `${Number(NEW_RULES_FROM.slice(8, 10))} ${MONTH_NAMES[Number(NEW_RULES_FROM.slice(5, 7)) - 1]} ${NEW_RULES_FROM.slice(0, 4)}`;

/** Minutes after the start that still count as on time (a tolerance, not a new start time). */
export const GRACE_MIN = 10;
/** The old rule: this late or later flagged a quarter-day cut. */
export const OLD_CUT_AFTER_MIN = 15;
/** Unapproved absences in a month that cost one day of salary. */
export const ABSENCES_PER_DAY_CUT = 7;
/** A day's pay is the monthly basic over this: every slip and leave line in the accountant's sheets is built on it. */
export const PAY_DIVISOR = 30;
/** The hours of a shift when a person has none saved; otherwise an hour's pay is a day's over THEIR shift hours (as the sheets do). */
export const STANDARD_DAY_HOURS = 8;
/** Overtime pays this many times the hour's pay (the sheets only type amounts for it: confirm with the accountant). */
export const OT_RATE = 1.5;
/** "Income Tax (1%)" on every slip, taken on the basic salary and any bonus. */
export const DEFAULT_TDS_PCT = 1;
/** The one formula in the accountant's Dashain sheet: salary x 1.5 - salary. A shortcut; any bonus can be given. */
export const DASHAIN_PCT = 50;
/** Letters in what a bonus was for. */
export const BONUS_REASON_MAX = 60;
/** What a bonus is often for. Suggestions only: anything can be typed. */
export const BONUS_SUGGESTIONS = ['Dashain', 'Tihar', 'Performance', 'Attendance'];

/** The hours of someone with none of their own set: the memo's normal day. */
export const DEFAULT_SHIFT = { start: '10:00', end: '18:00' } as const;

/** Why overtime was needed, the memo's own list, so recurring causes can be found. */
export const OT_REASONS = [
  { value: 'late_client_change', label: 'Late client change' },
  { value: 'bottleneck', label: 'Bottleneck' },
  { value: 'rework', label: 'Rework' },
  { value: 'material_delay', label: 'Material delay' },
  { value: 'unrealistic_deadline', label: 'Unrealistic deadline' },
  { value: 'other', label: 'Other' },
] as const;

export type Rules = 'old' | 'new';
/** What a month follows: one rule, or both (the month that holds the switch day). */
export type MonthRules = Rules | 'mixed';

/** The rules that judge a day (`YYYY-MM-DD`). */
export const rulesOn = (iso: string): Rules => (iso >= NEW_RULES_FROM ? 'new' : 'old');

/**
 * The rules a month follows: 'old' (every day of it is before the switch), 'new' (every day is from it on), or 'mixed' (the month holds
 * the switch day: the days before it are judged by the old rule, the days from it by the new one, each by ITS day). `monthISO` is `YYYY-MM`.
 */
export function rulesOfMonth(monthISO: string): MonthRules {
  const ym = monthISO.slice(0, 7);
  const first = `${ym}-01`;
  const last = `${ym}-${String(new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`;
  if (last < NEW_RULES_FROM) return 'old';
  if (first >= NEW_RULES_FROM) return 'new';
  return 'mixed';
}

export interface Arrival {
  status: 'Present' | 'Late';
  lateMinutes: number;
  lateCutApplied: boolean;
}

/**
 * How an arrival is judged. `shift` is the person's start for that day (null when they have none), and `wall` the moment they clocked
 * in, shifted so that its UTC getters read the Kathmandu wall clock (how the rest of this module reads time: the office is there, and a
 * phone in the UK must not grade people on its own clock).
 *
 * New rules: up to `GRACE_MIN` minutes after the start is on time; later is "Late", the minutes counted from the START, and no cut is
 * ever flagged. Someone with no hours is judged against `DEFAULT_SHIFT`.
 * Old rules: as the clock-in always judged it. Someone with no hours is Late from 10:00 with no minutes and no cut.
 */
export function judgeArrival(shift: { start: string } | null, wall: Date): Arrival {
  const day = wall.toISOString().slice(0, 10);
  const startOf = (start: string): Date => {
    const [h, m] = start.split(':').map((n) => parseInt(n, 10));
    const at = new Date(wall);
    at.setUTCHours(Number.isFinite(h) ? h : 0, Number.isFinite(m) ? m : 0, 0, 0);
    return at;
  };

  if (rulesOn(day) === 'new') {
    const mins = Math.floor((wall.getTime() - startOf((shift ?? DEFAULT_SHIFT).start).getTime()) / 60_000);
    return mins <= GRACE_MIN
      ? { status: 'Present', lateMinutes: 0, lateCutApplied: false }
      : { status: 'Late', lateMinutes: mins, lateCutApplied: false };
  }

  if (!shift) return { status: wall.getUTCHours() >= 10 ? 'Late' : 'Present', lateMinutes: 0, lateCutApplied: false };
  const diffMins = (wall.getTime() - startOf(shift.start).getTime()) / 60_000;
  if (diffMins >= OLD_CUT_AFTER_MIN) return { status: 'Late', lateMinutes: Math.round(diffMins), lateCutApplied: true };
  if (diffMins > 0) return { status: 'Late', lateMinutes: Math.round(diffMins), lateCutApplied: false };
  return { status: 'Present', lateMinutes: 0, lateCutApplied: false };
}

/**
 * What a day reads as once it is over. A past day with a clock-in and no clock-out counts as Absent: nothing says it was worked
 * through (the website's `effectiveRecord`). Today is left alone, they may still be at work, and so is a record somebody set by hand:
 * the clock-in stamps its own record "GPS", and a person's decision stands. From the switch day these are the absences that count
 * towards a day's pay.
 */
export function effectiveAtt<T extends AttRow>(att: T | undefined, punch: PunchRow | undefined, date: string, today: string): T | AttRow | undefined {
  const byClock = !att || att.loggedBy === 'GPS';
  if (!(byClock && date < today && punch?.clockedInAt && !punch.clockedOutAt)) return att;
  return {
    personId: punch.personId,
    hours: 0,
    lateMinutes: 0,
    role: '',
    staffName: '',
    loggedBy: '',
    createdAt: '',
    ...att,
    status: 'absent',
    lateCutApplied: false,
    note: att?.note || 'No clock-out',
  };
}
