/**
 * Overtime that is approved first — the website's `src/lib/overtime.js` on a phone, and the same two tables (migrations 0064 and 0065).
 *
 * Someone who may edit Attendance (tier 2 or above) approves a person's overtime for a day (from, until, and why), and it has to be done
 * BEFORE the person clocks in: the database refuses to add or change an approval once they have. Only the time inside the approved
 * window, after the person's own shift ends, counts as overtime (the `overtime_days` view reads it off the approval and the clock
 * times), so time beyond the window, or on a day nothing was approved, is never paid or counted.
 *
 * A person can ask for it themselves (a request, before they clock in, that an approver then approves or declines). A request is
 * "pending" or "declined" in the database; "approved" is not stored, it is an approval existing for that person and day
 * (`requestState`), so approving a request and approving the day from the form are one and the same.
 *
 * Everything here fails quietly into "not switched on" when the tables are not on the database yet. Without a database behind it (the
 * mock build) a small in-memory copy stands in, so the screens can be seen working.
 */

import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';

import { nepalToday, shiftDate } from './live-shared';
import { DEFAULT_SHIFT, OT_REASONS } from './work-rules';

export { OT_REASONS };

export type OvertimeReason = (typeof OT_REASONS)[number]['value'];

/** An approval, with what it came to (`overtime_days`). */
export interface OvertimeDay {
  id: string;
  personId: string;
  /** `YYYY-MM-DD`. */
  date: string;
  /** `HH:MM`. */
  from: string;
  until: string;
  reason: string;
  note: string;
  /** The overtime that counted: 0 until they have clocked out, or if they left before the shift ended or the window began. */
  minutes: number;
  clockedIn: boolean;
  clockedOut: boolean;
  /** The length of the person's shift that day, in minutes (migration 0066); 0 until the database has it. Overtime is priced on it. */
  shiftMinutes: number;
}

/** What a person asked for. */
export interface OvertimeRequest {
  id: string;
  personId: string;
  date: string;
  from: string;
  until: string;
  reason: string;
  note: string;
  status: 'pending' | 'declined';
  decisionNote: string;
}

/** What the form sends, to ask or to approve. */
export interface OvertimeInput {
  personId: string;
  date: string;
  from: string;
  until: string;
  reason: string;
  note: string;
}

export interface OvertimeRange {
  from?: string;
  to?: string;
  personId?: string;
}

export type RequestStateName = 'waiting' | 'approved' | 'declined' | 'late';

const day = (v: unknown): string => String(v ?? '').slice(0, 10);
const hm = (v: unknown): string => String(v ?? '').slice(0, 5);

export const reasonLabel = (value: string): string => OT_REASONS.find((r) => r.value === value)?.label ?? 'Other';

/** `90` → `1h 30m`. */
export function fmtMinutes(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}m` : ''}` : `${m}m`;
}

/** `HH:MM` as minutes after midnight (0 for anything unreadable). */
export function toMinutes(hhmm: string): number {
  const [h, m] = String(hhmm).split(':').map((n) => parseInt(n, 10));
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

/** Minutes after midnight as `HH:MM`, kept inside the day. */
export function fromMinutes(mins: number): string {
  const c = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
  return `${String(Math.floor(c / 60)).padStart(2, '0')}:${String(c % 60).padStart(2, '0')}`;
}

/** True when the error just means the overtime table or view has not been added yet. */
export function overtimeNotSetUp(err: unknown): boolean {
  const text = String((err as { message?: string } | null)?.message ?? err ?? '');
  return /does not exist|schema cache|could not find the table|PGRST205|42P01/i.test(text);
}

/** True when the error just means the requests table has not been added yet (migration 0065). */
export const requestsNotSetUp = (err: unknown): boolean =>
  overtimeNotSetUp(err) && /overtime_requests/i.test(String((err as { message?: string } | null)?.message ?? err ?? ''));

/**
 * What went wrong with an overtime write, in a sentence. `self` is a person acting on their own request (so "you", not "they").
 */
export function overtimeProblem(err: unknown, { self = false }: { self?: boolean } = {}): string {
  const text = String((err as { message?: string } | null)?.message ?? err ?? '');
  const who = self ? 'You have' : 'They have';
  if (requestsNotSetUp(err)) return 'Asking for overtime is not switched on in the database yet (it needs migration 0065).';
  if (overtimeNotSetUp(err)) return 'Overtime is not switched on in the database yet (it needs migration 0064).';
  if (/already clocked in|before the person clocks in|overtime_before_clock_in|overtime_request_before_clock_in/i.test(text)) {
    return `${who} already clocked in that day, so overtime can no longer be ${self ? 'asked for' : 'asked for or approved'}. It has to be before ${self ? 'you clock' : 'they clock'} in.`;
  }
  if (/overtime_request_past_day|today or a coming day/i.test(text)) return 'Overtime can only be asked for today or a coming day.';
  if (/duplicate key|overtime_request_once|23505/i.test(text)) return 'There is already a request for that day. Change that one instead.';
  if (/row-level security|permission denied|nothing was changed/i.test(text)) return self ? 'You are not allowed to do that.' : 'You are not allowed to approve overtime.';
  if (/overtime_window|overtime_request_window/i.test(text)) return 'The end time has to be after the start time.';
  if (/overtime_reason|overtime_request_reason/i.test(text)) return 'Choose one of the reasons.';
  if (/overtime_note_len|overtime_request_note_len/i.test(text)) return 'The note can be at most 280 characters.';
  return 'Not saved. Check your connection and try again.';
}

/**
 * Where a request stands, for showing: 'approved' (an approval exists for that person and day, whoever made it), 'declined', 'late'
 * (still pending but its day has passed, so it can no longer be approved), or 'waiting'.
 */
export function requestState(
  request: OvertimeRequest,
  approvals: OvertimeDay[],
  today: string,
): { state: RequestStateName; approval: OvertimeDay | null } {
  const approval = approvals.find((a) => a.personId === request.personId && a.date === request.date) ?? null;
  if (approval) return { state: 'approved', approval };
  if (request.status === 'declined') return { state: 'declined', approval: null };
  if (request.date < today) return { state: 'late', approval: null };
  return { state: 'waiting', approval: null };
}

// ---------------------------------------------------------------------------
// The mock build: a small in-memory copy, so the sheet can be seen working without a database behind it.

const mockApprovals: OvertimeDay[] = [];
const mockRequests: OvertimeRequest[] = [];
let mockSeeded = false;
let mockId = 0;

function seedMock(): void {
  if (mockSeeded) return;
  mockSeeded = true;
  const today = nepalToday();
  const ask = (personId: string, date: string, from: string, until: string, reason: string, note: string): void => {
    mockRequests.push({ id: `mock-r${(mockId += 1)}`, personId, date, from, until, reason, note, status: 'pending', decisionNote: '' });
  };
  ask('mock-2', shiftDate(today, 1), '18:00', '20:00', 'rework', 'Finish the rejected batch');
  ask('mock-4', shiftDate(today, 2), '18:00', '19:30', 'late_client_change', '');
  mockApprovals.push({
    id: `mock-a${(mockId += 1)}`, personId: 'mock-1', date: shiftDate(today, 1), from: '18:00', until: '20:00',
    reason: 'bottleneck', note: '', minutes: 0, clockedIn: false, clockedOut: false, shiftMinutes: 480,
  });
}

const inRange = (date: string, personId: string, { from, to, personId: who }: OvertimeRange): boolean =>
  (!from || date >= from) && (!to || date <= to) && (!who || personId === who);

// ---------------------------------------------------------------------------
// Reads

interface DbApproval {
  id: string;
  person_id: string;
  date: string;
  from_time: string;
  until_time: string;
  reason: string | null;
  note: string | null;
  minutes?: number | string | null;
  clocked_in_at?: string | null;
  clocked_out_at?: string | null;
  shift_minutes?: number | string | null;
}

interface DbRequest extends Omit<DbApproval, 'minutes' | 'clocked_in_at' | 'clocked_out_at'> {
  status: string | null;
  decision_note: string | null;
}

/**
 * What each approval came to, in a range of days (or for one person): the approval with `minutes`, the overtime that counted. A person
 * reads their own; an editor of Attendance reads everyone's.
 */
export async function fetchOvertimeDays(range: OvertimeRange = {}): Promise<OvertimeDay[]> {
  if (!isSupabaseConfigured) {
    seedMock();
    return mockApprovals.filter((a) => inRange(a.date, a.personId, range)).sort((a, b) => a.date.localeCompare(b.date));
  }
  let q = getSupabase().from('overtime_days').select('*').order('date', { ascending: true });
  if (range.from) q = q.gte('date', range.from);
  if (range.to) q = q.lte('date', range.to);
  if (range.personId) q = q.eq('person_id', range.personId);
  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as DbApproval[]).map((r) => ({
    id: String(r.id),
    personId: r.person_id,
    date: day(r.date),
    from: hm(r.from_time),
    until: hm(r.until_time),
    reason: r.reason || 'other',
    note: r.note || '',
    minutes: Number(r.minutes) || 0,
    clockedIn: Boolean(r.clocked_in_at),
    clockedOut: Boolean(r.clocked_out_at),
    shiftMinutes: Number(r.shift_minutes) || 0,
  }));
}

/** The requests in a range of days (or for one person). A person reads their own; an approver reads everyone's. */
export async function fetchRequests(range: OvertimeRange = {}): Promise<OvertimeRequest[]> {
  if (!isSupabaseConfigured) {
    seedMock();
    return mockRequests.filter((r) => inRange(r.date, r.personId, range)).sort((a, b) => a.date.localeCompare(b.date));
  }
  let q = getSupabase().from('overtime_requests').select('*').order('date', { ascending: true });
  if (range.from) q = q.gte('date', range.from);
  if (range.to) q = q.lte('date', range.to);
  if (range.personId) q = q.eq('person_id', range.personId);
  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as DbRequest[]).map(requestOf);
}

const requestOf = (r: DbRequest): OvertimeRequest => ({
  id: String(r.id),
  personId: r.person_id,
  date: day(r.date),
  from: hm(r.from_time),
  until: hm(r.until_time),
  reason: r.reason || 'other',
  note: r.note || '',
  status: r.status === 'declined' ? 'declined' : 'pending',
  decisionNote: r.decision_note || '',
});

/**
 * The hours the DATABASE counts as a person's normal day on a day: `{ start, end }` as "HH:MM" (their saved hours for that weekday, else
 * the memo's 10:00 to 18:00). Overtime is only ever the time AFTER `end`; the sheet says so beside the times, from this, so what it says
 * is what is counted. Rejects when the database cannot say, and the sheet keeps the memo's hours.
 */
export async function fetchShift(personId: string, date: string): Promise<{ start: string; end: string }> {
  if (!isSupabaseConfigured) return { start: DEFAULT_SHIFT.start, end: DEFAULT_SHIFT.end };
  const { data, error } = await getSupabase().rpc('work_shift', { p_person: personId, p_date: date });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as { s_start?: string; s_end?: string } | null;
  if (!row?.s_start || !row?.s_end) throw new Error('The database gave no hours for that day.');
  return { start: hm(row.s_start), end: hm(row.s_end) };
}

// ---------------------------------------------------------------------------
// Writes

const rowOf = ({ personId, date, from, until, reason, note }: OvertimeInput) => ({
  person_id: personId,
  date,
  from_time: from,
  until_time: until,
  reason: reason || 'other',
  note: note.trim() || null,
});

/** Add an approval, or change the one that person already has for that day. Rejects when they have already clocked in. */
export async function saveApproval(input: OvertimeInput): Promise<void> {
  if (!isSupabaseConfigured) {
    seedMock();
    const at = mockApprovals.findIndex((a) => a.personId === input.personId && a.date === input.date);
    const next: OvertimeDay = {
      id: at >= 0 ? mockApprovals[at].id : `mock-a${(mockId += 1)}`,
      personId: input.personId, date: input.date, from: input.from, until: input.until, reason: input.reason || 'other',
      note: input.note.trim(), minutes: 0, clockedIn: false, clockedOut: false, shiftMinutes: 480,
    };
    if (at >= 0) mockApprovals[at] = next;
    else mockApprovals.push(next);
    return;
  }
  const { error } = await getSupabase().from('overtime_approvals').upsert(rowOf(input), { onConflict: 'person_id,date' });
  if (error) throw error;
}

/** Take an approval back. A delete the database does not allow removes nothing and says nothing, so no row back is an error. */
export async function removeApproval(id: string): Promise<void> {
  if (!isSupabaseConfigured) {
    const at = mockApprovals.findIndex((a) => a.id === id);
    if (at >= 0) mockApprovals.splice(at, 1);
    return;
  }
  const { data, error } = await getSupabase().from('overtime_approvals').delete().eq('id', id).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('row-level security: nothing was changed');
}

/** Ask for overtime, or change the request that person already has for that day (which also asks again after a decline). Rejects after they have clocked in, and for a day that has passed. */
export async function saveRequest(input: OvertimeInput): Promise<void> {
  if (!isSupabaseConfigured) {
    seedMock();
    const at = mockRequests.findIndex((r) => r.personId === input.personId && r.date === input.date);
    const next: OvertimeRequest = {
      id: at >= 0 ? mockRequests[at].id : `mock-r${(mockId += 1)}`,
      personId: input.personId, date: input.date, from: input.from, until: input.until, reason: input.reason || 'other',
      note: input.note.trim(), status: 'pending', decisionNote: '',
    };
    if (at >= 0) mockRequests[at] = next;
    else mockRequests.push(next);
    return;
  }
  const { error } = await getSupabase()
    .from('overtime_requests')
    .upsert({ ...rowOf(input), status: 'pending' }, { onConflict: 'person_id,date' });
  if (error) throw error;
}

export async function withdrawRequest(id: string): Promise<void> {
  if (!isSupabaseConfigured) {
    const at = mockRequests.findIndex((r) => r.id === id);
    if (at >= 0) mockRequests.splice(at, 1);
    return;
  }
  const { data, error } = await getSupabase().from('overtime_requests').delete().eq('id', id).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('row-level security: nothing was changed');
}

/** Decline a request, with a word on why. Only an approver may; a refused write comes back as no row, which is said as a sentence. */
export async function declineRequest(id: string, note: string): Promise<void> {
  if (!isSupabaseConfigured) {
    const r = mockRequests.find((x) => x.id === id);
    if (r) {
      r.status = 'declined';
      r.decisionNote = note.trim();
    }
    return;
  }
  const { data, error } = await getSupabase()
    .from('overtime_requests')
    .update({ status: 'declined', decision_note: note.trim() || null })
    .eq('id', id)
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('row-level security: nothing was changed');
}

/** The window's end, two hours after where it starts (what the sheet offers until the person picks their own). */
export const defaultUntil = (from: string): string => fromMinutes(toMinutes(from) + 120);
