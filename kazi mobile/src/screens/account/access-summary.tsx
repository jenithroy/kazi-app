import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import { ALL_SECTIONS, FINANCE_TABS, type FinanceTabId, type SectionId } from '@/auth/permissions';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

const SECTION_LABEL: Record<SectionId, string> = {
  dashboard: 'Dashboard',
  tasks: 'Tasks',
  inventory: 'Inventory',
  library: 'Product library',
  finance: 'Finance',
  sales: 'Sales',
  'order-management': 'Orders',
  customers: 'Customers',
  billing: 'Billing',
  purchases: 'Purchases',
  production: 'Production',
  accounting: 'Accounting',
  'budget-requirements': 'Budget & Requirements',
  'employees-hr': 'Employees & HR',
  attendance: 'Attendance',
  marketing: 'Marketing',
  messenger: 'Chat',
  'admin-panel': 'Admin Panel',
  changelog: 'Changelog',
  'bug-report': 'Bug Report',
  usage: 'Usage & Activity',
};

const FINANCE_LABEL: Record<FinanceTabId, string> = {
  expenses: 'Expenses',
  payroll: 'Payroll',
  purchases: 'Purchases',
  'vat-bills': 'VAT bills',
  journal: 'Journal',
  ledger: 'Ledger',
  pnl: 'P&L',
  'balance-sheet': 'Balance sheet',
  bank: 'Bank',
  'order-pnl': 'Order P&L',
  kpi: 'KPI',
  'day-book': 'Day Book',
};

function Chips({ items, muted }: { items: string[]; muted?: boolean }) {
  const theme = useTheme();
  if (items.length === 0) {
    return <Text style={[styles.empty, { color: theme.textSecondary }]}>None</Text>;
  }
  return (
    <View style={styles.chips}>
      {items.map((label) => (
        <View
          key={label}
          style={[
            styles.chip,
            {
              borderColor: theme.border,
              backgroundColor: muted ? 'transparent' : theme.draftWash,
            },
          ]}
        >
          <Text style={[styles.chipText, { color: muted ? theme.textSecondary : theme.textPrimary }]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

/** One row of the list: a label over its pills, with a hairline above it. */
function AccessGroup({ label, items, muted }: { label: string; items: string[]; muted?: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.group, { borderTopColor: theme.border }]}>
      <Text style={[styles.groupLabel, { color: theme.textSecondary }]}>{label}</Text>
      <Chips items={items} muted={muted} />
    </View>
  );
}

/** What the signed-in person can open and edit, as a bordered list with no card around it. */
export function AccessSummary() {
  const theme = useTheme();
  const { canView, can, financeTab, profile } = useAuth();

  const visible = useMemo(
    () => ALL_SECTIONS.filter((s) => canView(s)).map((s) => SECTION_LABEL[s]),
    [canView],
  );
  const editable = useMemo(
    () => ALL_SECTIONS.filter((s) => can(s)).map((s) => SECTION_LABEL[s]),
    [can],
  );
  const financeTabs = useMemo(
    () => (canView('finance') ? FINANCE_TABS.filter((t) => financeTab(t)).map((t) => FINANCE_LABEL[t]) : []),
    [canView, financeTab],
  );

  const hasOverrides = profile?.permissions && Object.keys(profile.permissions).length > 0;

  return (
    <View>
      <AccessGroup label="Can open" items={visible} />
      <AccessGroup label="Can edit" items={editable} muted />
      {canView('finance') ? <AccessGroup label="Finance tabs" items={financeTabs} muted /> : null}

      <Text style={[styles.footnote, { color: theme.textSecondary, borderTopColor: theme.border }]}>
        {hasOverrides
          ? 'Some access is set individually on your profile by an administrator.'
          : 'Access follows your role. An administrator can adjust it per person.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 14, gap: 10 },
  groupLabel: {
    fontFamily: fontFamily.medium,
    fontSize: 11.5,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  chipText: { fontFamily: fontFamily.semibold, fontSize: 11.5 },
  empty: { fontFamily: fontFamily.medium, fontSize: 12.5 },
  footnote: { fontSize: 11.5, lineHeight: 11.5 * 1.5, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14 },
});
