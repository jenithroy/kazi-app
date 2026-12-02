import { StyleSheet, View } from 'react-native';

import { FilterChips as Filter } from '@/components/ui/filter-chips';

export type NotifFilter = 'all' | 'unread' | 'for-you' | 'mentions';

const OPTIONS: { id: NotifFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'for-you', label: 'For you' },
  { id: 'mentions', label: 'Mentions' },
];

/** Four short filters, so they share one row (see the shared `FilterChips`). */
export function FilterChips({
  active,
  onPick,
  unreadCount,
}: {
  active: NotifFilter;
  onPick: (f: NotifFilter) => void;
  unreadCount: number;
}) {
  return (
    <View style={styles.bar}>
      <Filter
        title="Show notifications"
        chips={OPTIONS.map((o) => ({ ...o, count: o.id === 'unread' && unreadCount > 0 ? unreadCount : undefined }))}
        active={active}
        onChange={onPick}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: 20, paddingVertical: 10 },
});
