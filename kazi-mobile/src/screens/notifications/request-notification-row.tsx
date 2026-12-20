import { Pressable, StyleSheet, Text, View } from 'react-native';

import { RequestBadge, toneColors } from '@/components/requests/request-badge';
import { Icon } from '@/components/ui/icon';
import type { NotificationRecord } from '@/data/notifications/types';
import { companyFromTitle, requestBadge } from '@/data/requests/labels';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';
import { formatRelativeTime } from '@/utils/format-date';

/**
 * A notification about a quote or sample request. It says what it is (a coloured badge), who it is about (the company, in bold),
 * what they said (the summary) and when, and has its own "Open" button; the whole row opens the same request sheet.
 */
export function RequestNotificationRow({ record, onPress }: { record: NotificationRecord; onPress: (r: NotificationRecord) => void }) {
  const theme = useTheme();
  const badge = requestBadge(record.eventType);
  const company = companyFromTitle(record.title) || 'A prospect';
  const { bg, fg } = toneColors(theme, badge.tone);
  const when = formatRelativeTime(new Date(record.createdAtISO));

  return (
    <Pressable
      onPress={() => onPress(record)}
      accessibilityRole="button"
      accessibilityLabel={`${badge.label}. ${company}. ${record.body}. ${when}.${record.read ? '' : ' Unread.'}`}
      accessibilityHint="Opens the request"
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: record.read ? theme.surface : theme.accentWash, borderColor: theme.border, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <View style={[styles.iconWrap, { backgroundColor: bg, borderColor: theme.border }]}>
        <Icon name={badge.icon} size={16} color={fg} />
      </View>
      <View style={styles.body}>
        <View style={styles.badgeLine}>
          <RequestBadge badge={badge} />
          {record.read ? null : <View style={[styles.dot, { backgroundColor: theme.accent }]} />}
        </View>
        <Text style={[styles.company, { color: theme.textPrimary }]} numberOfLines={2}>
          {company}
        </Text>
        {record.body ? (
          <Text style={[styles.text, { color: theme.textSecondary }]} numberOfLines={3}>
            {record.body}
          </Text>
        ) : null}
        <View style={styles.footer}>
          <Text style={[styles.meta, { color: theme.textSecondary }]}>{when}</Text>
          {/* Its own target, but the same as the row: a screen reader reads the row once (the button is hidden from it). */}
          <Pressable
            onPress={() => onPress(record)}
            hitSlop={6}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            style={({ pressed }) => [styles.open, { backgroundColor: theme.accent, opacity: pressed ? 0.8 : 1 }]}
          >
            <Text style={[styles.openLabel, { color: theme.accentText }]}>Open</Text>
            <Icon name="chevron-right" size={14} color={theme.accentText} />
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 12,
    padding: 13,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, gap: 4, minWidth: 0 },
  badgeLine: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  dot: { width: 7, height: 7, borderRadius: 999 },
  company: { fontFamily: fontFamily.bold, fontSize: 15, lineHeight: 15 * 1.25 },
  text: { fontSize: 12.5, lineHeight: 12.5 * 1.4 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 4 },
  meta: { flexShrink: 1, fontFamily: fontFamily.medium, fontSize: 11.5 },
  open: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 34,
    paddingLeft: 14,
    paddingRight: 10,
    borderRadius: 11,
  },
  openLabel: { fontFamily: fontFamily.semibold, fontSize: 13 },
});
