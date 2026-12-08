/**
 * Clock-in and clock-out reminders: a phone notification 30 minutes before each
 * rostered shift starts and 30 minutes before it ends.
 *
 * They are scheduled on the phone itself (expo-notifications' local schedule), so they
 * fire even when the app is closed and need no server. Times are Nepal time
 * (Asia/Kathmandu, fixed UTC+5:45), the same as the rest of attendance.
 *
 * Scheduled again each time the app opens or the person's schedule is read; a
 * new schedule takes effect at that point. Only the next 14 days are scheduled.
 */
import { DEFAULT_CHANNEL_ID } from '@/data/push/channel';
import { Notifications } from '@/data/push/notifications-module';

import type { WorkSchedule } from './types';
import { shiftForDay } from './live-shared';
import { DEFAULT_LEADS, type ReminderLeads } from './reminder-prefs';

/** How many days ahead to schedule. */
export const REMINDER_DAYS = 14;

/** Identifier prefix, so these can be found and cancelled without touching other notifications. */
const ID_PREFIX = 'shift-reminder-';

const KATHMANDU_OFFSET_MS = (5 * 60 + 45) * 60_000;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface ShiftReminder {
  /** Stable identifier, e.g. `shift-reminder-2026-12-09-in`. */
  id: string;
  /** When the notification fires (absolute instant). */
  at: Date;
  kind: 'in' | 'out';
  /** The shift time the reminder is about, "HH:MM". */
  shiftTime: string;
  /** Minutes before the shift time it fires; 0 means exactly at it. */
  leadMinutes: number;
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** The instant of `hhmm` on the Nepal calendar date `y-m-d`. */
function nepalInstant(y: number, m: number, d: number, hhmm: string): Date {
  const minutes = minutesOf(hhmm);
  return new Date(Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60) - KATHMANDU_OFFSET_MS);
}

/**
 * Every clock-in and clock-out reminder still to come, from `now` for `days` days.
 * Weekly offs and days without a rostered shift are skipped. Pure: no phone APIs.
 */
export function upcomingShiftReminders(
  schedule: WorkSchedule,
  leads: ReminderLeads = DEFAULT_LEADS,
  now: Date = new Date(),
  days: number = REMINDER_DAYS,
): ShiftReminder[] {
  const nepalNow = new Date(now.getTime() + KATHMANDU_OFFSET_MS);
  const y = nepalNow.getUTCFullYear();
  const m = nepalNow.getUTCMonth() + 1;
  const d = nepalNow.getUTCDate();

  const out: ShiftReminder[] = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(Date.UTC(y, m - 1, d + i));
    const dayName = DAY_NAMES[day.getUTCDay()];
    const shift = shiftForDay(schedule, dayName);
    if (!shift) continue;

    const dateISO = `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, '0')}-${String(day.getUTCDate()).padStart(2, '0')}`;
    const marks: { kind: 'in' | 'out'; time: string; lead: number | null }[] = [
      { kind: 'in', time: shift.start, lead: leads.clockIn },
      { kind: 'out', time: shift.end, lead: leads.clockOut },
    ];
    for (const { kind, time, lead } of marks) {
      if (lead === null) continue; // switched off
      const at = new Date(
        nepalInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), time).getTime() - lead * 60_000,
      );
      if (at.getTime() <= now.getTime()) continue;
      out.push({ id: `${ID_PREFIX}${dateISO}-${kind}`, at, kind, shiftTime: time, leadMinutes: lead });
    }
  }
  return out;
}

/** "30 minutes", "1 hour" — how far ahead the reminder is. */
function leadPhrase(minutes: number): string {
  if (minutes === 60) return '1 hour';
  return `${minutes} minutes`;
}

function textFor(r: ShiftReminder): { title: string; body: string } {
  const what = r.kind === 'in' ? 'clock in' : 'clock out';
  const title =
    r.leadMinutes === 0
      ? `Time to ${what}`
      : `${r.kind === 'in' ? 'Clock in' : 'Clock out'} in ${leadPhrase(r.leadMinutes)}`;
  const body =
    r.kind === 'in'
      ? `Your shift starts at ${r.shiftTime}. Clock in when you reach the workshop.`
      : `Your shift ends at ${r.shiftTime}. Don't forget to clock out.`;
  return { title, body };
}

/**
 * Replace this phone's shift reminders with ones for `schedule`. Pass `null` (on sign-out)
 * to clear them. Does nothing when notifications are unavailable or not allowed.
 */
export async function syncShiftReminders(
  schedule: WorkSchedule | null,
  leads: ReminderLeads = DEFAULT_LEADS,
  now: Date = new Date(),
): Promise<void> {
  const N = Notifications;
  if (!N) return;

  const pending = await N.getAllScheduledNotificationsAsync();
  await Promise.all(
    pending
      .filter((p) => p.identifier.startsWith(ID_PREFIX))
      .map((p) => N.cancelScheduledNotificationAsync(p.identifier)),
  );

  if (!schedule) return;
  const { status } = await N.getPermissionsAsync();
  if (status !== 'granted') return;

  for (const r of upcomingShiftReminders(schedule, leads, now)) {
    const { title, body } = textFor(r);
    await N.scheduleNotificationAsync({
      identifier: r.id,
      content: { title, body, data: { deepLink: '/attendance' } },
      trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: DEFAULT_CHANNEL_ID },
    });
  }
}
