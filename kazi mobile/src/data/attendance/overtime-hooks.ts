import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { attendanceKeys } from './keys';
import { nepalToday, shiftDate } from './live-shared';
import {
  declineRequest,
  fetchOvertimeDays,
  fetchRequests,
  fetchShift,
  overtimeNotSetUp,
  removeApproval,
  requestState,
  saveApproval,
  saveRequest,
  withdrawRequest,
  type OvertimeDay,
  type OvertimeInput,
  type OvertimeRequest,
} from './overtime';

/** The days the sheet looks at: a fortnight back (what was counted) to two months ahead (what is lined up). */
export function overtimeRange(today: string): { from: string; to: string } {
  return { from: shiftDate(today, -14), to: shiftDate(today, 60) };
}

/** An approver reads everyone's; a person reads only their own (the database says the same: `read_own`, `read_team`). */
const scopeOf = (everyone: boolean, personId: string | undefined): string => (everyone ? 'everyone' : (personId ?? 'nobody'));

// A table the database does not have yet will not appear by asking twice.
const retry = (count: number, err: unknown): boolean => !overtimeNotSetUp(err) && count < 1;

/** The approvals, with what each came to. */
export function useOvertimeDays(everyone: boolean, personId: string | undefined, enabled = true) {
  const today = nepalToday();
  return useQuery({
    queryKey: attendanceKeys.overtimeDays(scopeOf(everyone, personId)),
    queryFn: () => fetchOvertimeDays({ ...overtimeRange(today), ...(everyone ? {} : { personId }) }),
    enabled: enabled && (everyone || !!personId),
    refetchOnMount: 'always',
    retry,
  });
}

/** What people have asked for. */
export function useOvertimeRequests(everyone: boolean, personId: string | undefined, enabled = true) {
  const today = nepalToday();
  return useQuery({
    queryKey: attendanceKeys.overtimeRequests(scopeOf(everyone, personId)),
    queryFn: () => fetchRequests({ ...overtimeRange(today), ...(everyone ? {} : { personId }) }),
    enabled: enabled && (everyone || !!personId),
    refetchOnMount: 'always',
    retry,
  });
}

/** A person's normal day on a day, as the database counts it. Quiet when it cannot say: the sheet keeps the memo's hours. */
export function useWorkShift(personId: string | undefined, date: string, enabled = true) {
  return useQuery({
    queryKey: attendanceKeys.overtimeShift(personId ?? '', date),
    queryFn: () => fetchShift(personId as string, date),
    enabled: enabled && !!personId && !!date,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Everything the sheet does to the database; each one re-reads the lists when it is done. */
export function useOvertimeActions() {
  const queryClient = useQueryClient();
  const done = () => queryClient.invalidateQueries({ queryKey: attendanceKeys.overtime() });
  return {
    approve: useMutation({ mutationFn: (input: OvertimeInput) => saveApproval(input), onSettled: done }),
    ask: useMutation({ mutationFn: (input: OvertimeInput) => saveRequest(input), onSettled: done }),
    remove: useMutation({ mutationFn: (id: string) => removeApproval(id), onSettled: done }),
    withdraw: useMutation({ mutationFn: (id: string) => withdrawRequest(id), onSettled: done }),
    decline: useMutation({ mutationFn: ({ id, note }: { id: string; note: string }) => declineRequest(id, note), onSettled: done }),
  };
}

export interface OvertimeSummary {
  /** Requests an approver still has to decide (0 for anyone else). */
  waiting: number;
  /** Where today's overtime stands for this person, in a sentence; empty when nothing was approved or asked for. */
  todayNote: string;
  /** The tables are not on the database yet. */
  unavailable: boolean;
}

/**
 * What the Attendance screen says about overtime without opening the sheet: how many requests wait for an approver, and where the
 * person's own overtime for today stands (`clockedAlready`: they have clocked in today, so a request still waiting can no longer be approved).
 */
export function useOvertimeSummary(args: { canManage: boolean; personId: string | undefined; clockedAlready: boolean; enabled?: boolean }): OvertimeSummary {
  const { canManage, personId, clockedAlready, enabled = true } = args;
  const days = useOvertimeDays(canManage, personId, enabled);
  const asks = useOvertimeRequests(canManage, personId, enabled);
  const today = nepalToday();

  const approvals: OvertimeDay[] = days.data ?? [];
  const requests: OvertimeRequest[] = asks.data ?? [];

  const waiting = canManage ? requests.filter((r) => requestState(r, approvals, today).state === 'waiting').length : 0;

  const mine = (x: { personId: string; date: string }) => x.date === today && (!personId || x.personId === personId);
  const approval = approvals.find(mine);
  const asked = requests.find(mine);
  const todayNote = !personId
    ? ''
    : approval
      ? `Overtime approved ${approval.from} to ${approval.until}.`
      : !asked
        ? ''
        : asked.status === 'declined'
          ? 'Overtime request declined.'
          : clockedAlready
            ? `Overtime asked for ${asked.from} to ${asked.until} was not approved before you clocked in, so it will not count.`
            : `Overtime asked for ${asked.from} to ${asked.until}, waiting for approval.`;

  return { waiting, todayNote, unavailable: days.isError && overtimeNotSetUp(days.error) };
}
