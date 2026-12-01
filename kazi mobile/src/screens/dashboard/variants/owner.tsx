import { StyleSheet, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import { RegionSwitch } from '@/components/ui/region-switch';
import { ScreenGate } from '@/components/ui/screen-gate';
import { useDirectorDashboard } from '@/data/dashboard/hooks';

import { AttendanceCard } from '../attendance-card';
import { DashboardScroll } from '../dashboard-card';
import { KpiRow } from '../kpi-tile';
import { OrdersByStageCard } from '../orders-by-stage-card';
import { QuickLinks } from '../quick-links';

/**
 * The owners and the admins (`director`, `developer`, `system-admin`) — money
 * and the big picture.
 *
 * Their bar is Dashboard / Orders / Chat / Finance, so Production has no button
 * of its own: the orders-by-stage card below is how they watch the floor, and
 * the quick links reach everything else.
 */
export function OwnerDashboard() {
  const { canView } = useAuth();
  const { data, isLoading, isRefetching, refetch, isError, queries } = useDirectorDashboard();
  if (isError) return <ScreenGate queries={queries} />;

  const c = data.invoiceCounts;
  const invoiceTotal = c.paid + c.partial + c.overdue + c.draft;
  const nothingYet = invoiceTotal === 0 && data.activeOrdersTotal === 0 && data.attendanceOnRoll === 0;

  return (
    <DashboardScroll isRefetching={isRefetching} onRefresh={refetch} loading={isLoading && nothingYet}>
      {/* The Nepal / UK switch the website keeps on its owner dashboard: the figures below follow it. */}
      <View style={styles.regionWrap}>
        <RegionSwitch />
      </View>
      <KpiRow kpis={data.kpis} canView={canView} />

      {canView('order-management') ? <OrdersByStageCard stages={data.stages} total={data.activeOrdersTotal} /> : null}

      {canView('attendance') ? <AttendanceCard breakdown={data.attendance} onRoll={data.attendanceOnRoll} /> : null}

      <QuickLinks
        sections={[
          'order-management',
          'employees-hr',
          'sales',
          'customers',
          'attendance',
          'budget-requirements',
          'tasks',
          'inventory',
          'marketing',
        ]}
      />
    </DashboardScroll>
  );
}

const styles = StyleSheet.create({
  regionWrap: { paddingHorizontal: 20, paddingBottom: 4 },
});
