import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { SegmentedProportionBar } from '@/components/ui/segmented-proportion-bar';
import { useTheme } from '@/theme/theme-provider';
import { tabularNums } from '@/theme';
import type { AttendanceBreakdown } from '@/data/dashboard/types';

import { DashboardCard } from './dashboard-card';

export interface AttendanceCardProps {
  breakdown: AttendanceBreakdown;
  onRoll: number;
}

/** Today's attendance. The whole card opens the attendance page, with the same arrow as the other cards. */
export function AttendanceCard({ breakdown, onRoll }: AttendanceCardProps) {
  const theme = useTheme();

  const segments = [
    { key: 'present', label: 'Present', value: breakdown.present, color: theme.accent },
    { key: 'late', label: 'Late', value: breakdown.late, color: theme.warningWashText },
    { key: 'absent', label: 'Absent', value: breakdown.absent, color: theme.danger },
    { key: 'leave', label: 'Leave', value: breakdown.leave, color: theme.draftDot },
  ];

  return (
    <DashboardCard title="Attendance today" meta={`${onRoll} on roll`} onPress={() => router.push('/attendance')}>
      <SegmentedProportionBar segments={segments.map((s) => ({ weight: s.value, color: s.color }))} height={8} />

      <View style={styles.grid}>
        {segments.map((s) => (
          <View key={s.key} style={styles.cell}>
            <Text style={[styles.value, tabularNums, { color: theme.textPrimary }]}>{s.value}</Text>
            <View style={styles.labelRow}>
              <View style={[styles.dot, { backgroundColor: s.color }]} />
              <Text style={[styles.label, { color: theme.textSecondary }]}>{s.label}</Text>
            </View>
          </View>
        ))}
      </View>
    </DashboardCard>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  cell: {
    flexBasis: '22%',
    flexGrow: 1,
    gap: 5,
  },
  value: {
    fontSize: 22,
    fontWeight: '600',
    letterSpacing: -0.02 * 22,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },
  label: {
    fontSize: 11.5,
  },
});
