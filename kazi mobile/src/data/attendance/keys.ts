export const attendanceKeys = {
  all: ['attendance'] as const,
  clock: () => [...attendanceKeys.all, 'clock'] as const,
  team: () => [...attendanceKeys.all, 'team'] as const,
  punches: () => [...attendanceKeys.all, 'punches'] as const,
  myMonth: () => [...attendanceKeys.all, 'my-month'] as const,
  dayRosters: () => [...attendanceKeys.all, 'day-roster'] as const,
  dayRoster: (dateISO: string) => [...attendanceKeys.dayRosters(), dateISO] as const,
  /** Overtime approvals, requests and the hours they are measured against (`overtime.ts`). */
  overtime: () => [...attendanceKeys.all, 'overtime'] as const,
  overtimeDays: (scope: string) => [...attendanceKeys.overtime(), 'days', scope] as const,
  overtimeRequests: (scope: string) => [...attendanceKeys.overtime(), 'requests', scope] as const,
  overtimeShift: (personId: string, date: string) => [...attendanceKeys.overtime(), 'shift', personId, date] as const,
  memberMonths: () => [...attendanceKeys.all, 'member-month'] as const,
  memberMonth: (staffId: string, monthISO: string) => [...attendanceKeys.memberMonths(), staffId, monthISO] as const,
};
