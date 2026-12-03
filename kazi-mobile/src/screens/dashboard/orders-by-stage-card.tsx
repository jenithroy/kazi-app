import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { SegmentedProportionBar } from '@/components/ui/segmented-proportion-bar';
import { useTheme } from '@/theme/theme-provider';
import { tabularNums } from '@/theme';
import { stageRampDark, stageRampLight } from '@/data/dashboard/stage-ramp';
import type { StageDatum } from '@/data/dashboard/types';

import { DashboardCard } from './dashboard-card';

export interface OrdersByStageCardProps {
  stages: StageDatum[];
  total: number;
}

/**
 * Active orders by stage, in the same shape as the invoices card: a bar showing where the work is, and one row of figures under it,
 * each in its stage's colour. It is the website's five-stage dashboard tile, so it is the same height as the cards beside it.
 */
export function OrdersByStageCard({ stages, total }: OrdersByStageCardProps) {
  const theme = useTheme();
  const ramp = theme.scheme === 'dark' ? stageRampDark : stageRampLight;

  return (
    <DashboardCard title="Active orders by stage" meta={`${total} total`} onPress={() => router.push('/module/production')}>
      <SegmentedProportionBar segments={stages.map((s, i) => ({ weight: s.count, color: ramp[i % ramp.length] }))} height={8} />
      <View style={styles.legend}>
        {stages.map((stage, i) => (
          <View key={stage.id} style={styles.legendCell}>
            <Text style={[styles.legendValue, tabularNums, { color: theme.textPrimary }]}>{stage.count}</Text>
            <View style={styles.legendLabelRow}>
              <View style={[styles.dot, { backgroundColor: ramp[i % ramp.length] }]} />
              <Text style={[styles.legendLabel, { color: theme.textSecondary }]} numberOfLines={1}>
                {stage.label}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </DashboardCard>
  );
}

const styles = StyleSheet.create({
  legend: {
    flexDirection: 'row',
    gap: 6,
  },
  legendCell: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  legendValue: {
    fontSize: 22,
    fontWeight: '600',
    letterSpacing: -0.02 * 22,
  },
  legendLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },
  legendLabel: {
    flexShrink: 1,
    fontSize: 11.5,
  },
});
