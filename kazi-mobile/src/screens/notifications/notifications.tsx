import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useToast } from '@/components/toast/toast-provider';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon } from '@/components/ui/icon';
import { SearchField } from '@/components/ui/search-field';
import { ScreenHeader } from '@/components/ui/screen-header';
import { useNotifications } from '@/data/notifications/context';
import { openNotificationLink } from '@/data/notifications/open-notification';
import type { NotificationRecord } from '@/data/notifications/types';
import { isRequestEvent } from '@/data/requests/labels';
import { parseRequestLink } from '@/data/requests/link';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';
import { useCalendarPreference } from '@/lib/calendar-preference';
import { dateText, isoDay } from '@/lib/date-display';
import { useScrollTop } from '@/lib/use-scroll-top';

import { applyFilters, NO_FILTERS, activeFilterCount, type NotifFilters } from './filter-model';
import { NotificationFilter } from './filter-sheet';
import { NotificationRow } from './notification-row';
import { RequestNotificationRow } from './request-notification-row';
import { UpdateNotice } from './update-notice';

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(d, today)) return 'Today';
  if (sameDay(d, yest)) return 'Yesterday';
  return dateText(isoDay(iso));
}

export function Notifications() {
  const theme = useTheme();
  // `dayLabel` reads the calendar preference, so subscribe to it.
  useCalendarPreference();
  const { records, loading, error, unreadCount, markAllRead, markReadById } = useNotifications();
  const toast = useToast();
  const [filters, setFilters] = useState<NotifFilters>(NO_FILTERS);
  const scrollRef = useScrollTop();
  const [refreshing, setRefreshing] = useState(false);

  const visible = useMemo(() => applyFilters(records, filters), [records, filters]);
  const filtering = activeFilterCount(filters) > 0;

  const groups = useMemo(() => {
    const map = new Map<string, NotificationRecord[]>();
    for (const r of visible) {
      const key = dayLabel(r.createdAtISO);
      const bucket = map.get(key);
      if (bucket) bucket.push(r);
      else map.set(key, [r]);
    }
    return [...map.entries()];
  }, [visible]);

  const onPressRow = (r: NotificationRecord) => {
    if (!r.read) markReadById(r.id);
    // A request notification with no usable request id (an old or damaged row) says so rather than doing nothing.
    if (isRequestEvent(r.eventType) && !parseRequestLink(r.deepLink)) {
      toast.show({ message: "This request can't be opened. It may have been removed.", tone: 'warn' });
      return;
    }
    openNotificationLink(r.deepLink, { onNotificationsScreen: true });
  };

  const onRefresh = () => {
    // The snapshot listener keeps the list live; this is just the pull affordance.
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 500);
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.screen }]}>
      <ScreenHeader
        title="Notifications"
        rightSlot={
          <View style={styles.headerActions}>
            {unreadCount > 0 ? (
              <Pressable onPress={markAllRead} hitSlop={8}>
                <Text style={[styles.markAll, { color: theme.accentDeep }]}>Mark all read</Text>
              </Pressable>
            ) : null}
            <NotificationFilter filters={filters} onChange={setFilters} records={records} />
          </View>
        }
      />

      <UpdateNotice />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.accent} />
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
        >
          {records.length > 0 ? (
            <SearchField value={filters.query} onChange={(query) => setFilters((f) => ({ ...f, query }))} placeholder="Search notifications" />
          ) : null}

          {!isSupabaseConfigured ? (
            <View style={[styles.banner, { backgroundColor: theme.warningWash, borderColor: theme.border }]}>
              <Icon name="wifi-off" size={14} color={theme.warningWashText} />
              <Text style={[styles.bannerText, { color: theme.warningWashText }]}>
                {records.length > 0
                  ? 'Sample data: this build has no live backend, so these requests are examples.'
                  : 'Notifications need the live backend — nothing to show yet.'}
              </Text>
            </View>
          ) : error ? (
            <View style={[styles.banner, { backgroundColor: theme.warningWash, borderColor: theme.border }]}>
              <Icon name="wifi-off" size={14} color={theme.warningWashText} />
              <Text style={[styles.bannerText, { color: theme.warningWashText }]}>
                Couldn’t reach notifications. Showing what’s cached.
              </Text>
            </View>
          ) : null}

          {groups.length === 0 ? (
            <EmptyState
              icon="bell"
              title="Nothing here"
              message={
                filtering
                  ? 'No notifications match these filters.'
                  : 'You’ll be notified when something relevant to your work changes.'
              }
            />
          ) : (
            groups.map(([label, items]) => (
              <View key={label} style={styles.group}>
                <Text style={[styles.groupLabel, { color: theme.textSecondary }]}>{label}</Text>
                {items.map((r) =>
                  isRequestEvent(r.eventType) ? (
                    <RequestNotificationRow key={r.id} record={r} onPress={onPressRow} />
                  ) : (
                    <NotificationRow key={r.id} record={r} onPress={onPressRow} />
                  ),
                )}
              </View>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // 20 at the sides, like the header above it (it was 16, so the list stood wider than everything else).
  content: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 40, gap: 18 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  markAll: { fontFamily: fontFamily.semibold, fontSize: 12.5 },
  group: { gap: 8 },
  groupLabel: {
    fontFamily: fontFamily.medium,
    fontSize: 11.5,
    paddingHorizontal: 4
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  bannerText: { flex: 1, fontFamily: fontFamily.medium, fontSize: 12, lineHeight: 12 * 1.4 },
});
