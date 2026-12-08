import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';

import { attendanceKeys } from './keys';
import * as api from './api';
import { syncShiftReminders } from './shift-reminders';
import { useReminderLeads } from './reminder-prefs';

/**
 * Keeps this phone's clock-in / clock-out reminders in step with the signed-in person's schedule
 * and their chosen lead times. Mounted once in the root layout. Signed out: clears any reminders
 * left from the last session.
 */
export function useShiftReminders(signedIn: boolean): void {
  const { data } = useQuery({
    queryKey: attendanceKeys.myMonth(),
    queryFn: api.fetchMyMonth,
    enabled: signedIn,
    staleTime: 5 * 60_000,
  });
  const schedule = data?.schedule ?? null;
  const leads = useReminderLeads();

  useEffect(() => {
    if (!signedIn) {
      void syncShiftReminders(null);
      return;
    }
    if (schedule) void syncShiftReminders(schedule, leads);
  }, [signedIn, schedule, leads]);
}
