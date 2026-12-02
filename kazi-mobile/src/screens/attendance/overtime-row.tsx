import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { fontFamily, tabularNums } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

export interface OvertimeRowProps {
  /** An approver: how many requests wait for a decision. */
  waiting: number;
  canManage: boolean;
  onPress: () => void;
}

/** The door to the Overtime sheet, under the clock card: for an approver it says how many requests are waiting. */
export function OvertimeRow({ waiting, canManage, onPress }: OvertimeRowProps) {
  const theme = useTheme();
  const line = canManage
    ? waiting > 0
      ? `${waiting} ${waiting === 1 ? 'request is' : 'requests are'} waiting for your decision`
      : 'Approve it before the person clocks in'
    : 'Ask before you clock in. It counts once it is approved';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Overtime. ${line}`}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? theme.draftWash : theme.surface, borderColor: theme.border, boxShadow: theme.shadows.card }]}
    >
      <View style={[styles.icon, { backgroundColor: theme.accentWash }]}>
        <Icon name="clock" size={18} color={theme.accentWashText} />
      </View>
      <View style={styles.text}>
        <Text style={[styles.title, { color: theme.textPrimary }]}>Overtime</Text>
        <Text style={[styles.line, { color: theme.textSecondary }]} numberOfLines={2}>
          {line}
        </Text>
      </View>
      {canManage && waiting > 0 ? (
        <View style={[styles.badge, { backgroundColor: theme.warningWash }]}>
          <Text style={[styles.badgeText, tabularNums, { color: theme.warningWashText }]}>{waiting}</Text>
        </View>
      ) : null}
      <Icon name="chevron-right" size={18} color={theme.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 12 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  title: { fontFamily: fontFamily.semibold, fontSize: 14.5 },
  line: { fontFamily: fontFamily.medium, fontSize: 12, lineHeight: 16 },
  badge: { minWidth: 24, height: 24, paddingHorizontal: 7, borderRadius: 99, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: fontFamily.semibold, fontSize: 12.5 },
});
