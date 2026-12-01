import { useQuery } from '@tanstack/react-query';

import { daysInMonth } from '@/data/attendance/live-shared';

import { boardNotSetUp, fetchBoard } from './work-hours';

/** People clock out all day, so the board looks again every couple of minutes while it is on screen. */
const LOOK_AGAIN_MS = 120_000;

/** The board for a month (`YYYY-MM`). */
export function useWorkHours(monthISO: string) {
  const from = `${monthISO}-01`;
  const to = `${monthISO}-${String(daysInMonth(Number(monthISO.slice(0, 4)), Number(monthISO.slice(5, 7)))).padStart(2, '0')}`;
  return useQuery({
    queryKey: ['leaderboard', 'hours', from, to] as const,
    queryFn: () => fetchBoard({ from, to }),
    refetchInterval: LOOK_AGAIN_MS,
    refetchOnMount: 'always',
    // A function the database does not have yet will not appear by asking twice.
    retry: (count, err) => !boardNotSetUp(err) && count < 1,
  });
}
