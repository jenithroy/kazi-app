/**
 * The Leaderboard's numbers: everyone still Active ranked by the hours they were credited in a stretch of days — the website's
 * `src/lib/workHours.js`, asking the same database function (migration 0064, `work_hours_leaderboard`).
 *
 * The ranking is done by the database because it has to count everyone's clock-ins, which a person cannot read for themselves. A person is
 * credited the time between clocking in and out that falls inside THEIR OWN hours that day (their weekday's hours, else their usual
 * hours, else the memo's 10:00 to 18:00) plus overtime approved before they clocked in, and nothing else: time beyond their hours or
 * beyond an approval counts for nothing, so the board cannot be climbed by staying late unasked. A day marked by hand with no clock-in
 * counts as its hours, never more than their own.
 *
 * It only ever returns what the board shows. A database without the function yet reads as "not switched on". Without a database behind
 * it (the mock build) a small made-up board stands in, so the screen can be seen.
 */

import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';

export interface BoardRow {
  rank: number;
  personId: string;
  name: string;
  /** Minutes credited, overtime included. */
  minutes: number;
  /** The part of `minutes` that was approved overtime. */
  overtime: number;
  /** Days on which anything was credited. */
  days: number;
}

interface DbRow {
  rank: number | string;
  person_id: string;
  name: string;
  minutes: number | string | null;
  overtime_minutes: number | string | null;
  days: number | string | null;
}

/** True when the error just means the leaderboard function has not been added yet. */
export function boardNotSetUp(err: unknown): boolean {
  const text = String((err as { message?: string } | null)?.message ?? err ?? '');
  return /could not find the function|PGRST202|42883|does not exist|schema cache/i.test(text);
}

/** The board for the days from `from` to `to` (`YYYY-MM-DD`, both included), best first. */
export async function fetchBoard({ from, to, limit = 50 }: { from: string; to: string; limit?: number }): Promise<BoardRow[]> {
  if (!isSupabaseConfigured) return MOCK_BOARD;
  const { data, error } = await getSupabase().rpc('work_hours_leaderboard', { p_from: from, p_to: to, p_limit: limit });
  if (error) throw error;
  return ((data ?? []) as DbRow[]).map((r) => ({
    rank: Number(r.rank),
    personId: r.person_id,
    name: r.name,
    minutes: Number(r.minutes) || 0,
    overtime: Number(r.overtime_minutes) || 0,
    days: Number(r.days) || 0,
  }));
}

/** `HH:MM` worth of hours for a figure of minutes: `4410` → `73h 30m`. */
export function hoursLabel(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

const MOCK_BOARD: BoardRow[] = [
  { rank: 1, personId: 'mock-3', name: 'Rabin Bhandari', minutes: 4410, overtime: 270, days: 22 },
  { rank: 2, personId: 'mock-1', name: 'Anil Karki', minutes: 4260, overtime: 120, days: 22 },
  { rank: 3, personId: 'mock-2', name: 'Pramila Thapa', minutes: 4140, overtime: 0, days: 21 },
  { rank: 4, personId: 'mock-4', name: 'Manisha Gurung', minutes: 3900, overtime: 90, days: 20 },
  { rank: 5, personId: 'mock-6', name: 'Sunita Rai', minutes: 3540, overtime: 0, days: 18 },
  { rank: 6, personId: 'mock-5', name: 'Deepak Shrestha', minutes: 2880, overtime: 0, days: 15 },
];
