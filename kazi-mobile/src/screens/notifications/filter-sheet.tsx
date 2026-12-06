import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Icon } from '@/components/ui/icon';
import type { NotificationRecord } from '@/data/notifications/types';
import { fontFamily, tabularNums } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

import {
  activeFilterCount,
  categoryLabel,
  NO_FILTERS,
  STATUS_OPTIONS,
  TYPE_OPTIONS,
  WHEN_OPTIONS,
  type NotifFilters,
} from './filter-model';

interface Choice {
  id: string;
  label: string;
  count?: number;
}

function Group({ title, choices, active, onPick }: { title: string; choices: Choice[]; active: string; onPick: (id: string) => void }) {
  const theme = useTheme();
  return (
    <View style={styles.group}>
      <Text style={[styles.heading, { color: theme.textSecondary }]}>{title}</Text>
      <View style={styles.chips}>
        {choices.map((c) => {
          const on = c.id === active;
          return (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => onPick(c.id)}
              style={[
                styles.chip,
                { backgroundColor: on ? theme.accentWash : theme.surface, borderColor: on ? theme.accent : theme.border },
              ]}
            >
              <Text style={[styles.chipText, { color: on ? theme.accentWashText : theme.textPrimary, fontFamily: on ? fontFamily.semibold : fontFamily.medium }]}>
                {c.label}
              </Text>
              {typeof c.count === 'number' ? (
                <Text style={[styles.chipCount, tabularNums, { color: on ? theme.accentWashText : theme.textSecondary }]}>{c.count}</Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * The filter button in the header and the sheet it opens. The sheet holds every way to narrow the list (status, type,
 * category, date, who sent it); they combine. Category and sender choices are the ones that exist in the user's own
 * notifications, each with its count, so there is never a choice that shows nothing.
 */
export function NotificationFilter({
  filters,
  onChange,
  records,
}: {
  filters: NotifFilters;
  onChange: (f: NotifFilters) => void;
  records: NotificationRecord[];
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const count = activeFilterCount(filters);

  const categories = useMemo<Choice[]>(() => {
    const m = new Map<string, number>();
    for (const r of records) m.set(r.section, (m.get(r.section) ?? 0) + 1);
    const list = [...m.entries()].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id, label: categoryLabel(id), count: n }));
    return [{ id: 'all', label: 'All', count: records.length }, ...list];
  }, [records]);

  const senders = useMemo<Choice[]>(() => {
    const m = new Map<string, number>();
    for (const r of records) if (r.actorName) m.set(r.actorName, (m.get(r.actorName) ?? 0) + 1);
    const list = [...m.entries()].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id, label: id, count: n }));
    return [{ id: 'all', label: 'Anyone' }, ...list];
  }, [records]);

  const unread = useMemo(() => records.filter((r) => !r.read).length, [records]);
  const status = STATUS_OPTIONS.map((o) => ({ ...o, count: o.id === 'unread' ? unread : o.id === 'read' ? records.length - unread : undefined }));
  const set = (patch: Partial<NotifFilters>) => onChange({ ...filters, ...patch });

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={count > 0 ? `Filter, ${count} on` : 'Filter'}
        onPress={() => setOpen(true)}
        hitSlop={8}
        style={({ pressed }) => [styles.button, { backgroundColor: theme.surface, boxShadow: theme.shadows.card, opacity: pressed ? 0.7 : 1 }]}
      >
        <Icon name="filter" size={17} color={count > 0 ? theme.accentWashText : theme.textSecondary} />
        {count > 0 ? (
          <View style={[styles.badge, { backgroundColor: theme.accent }]}>
            <Text style={[styles.badgeText, tabularNums, { color: theme.screen }]}>{count}</Text>
          </View>
        ) : null}
      </Pressable>

      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Filter notifications" maxHeight={720}>
        <View style={styles.body}>
          <Group title="Status" choices={status} active={filters.status} onPick={(id) => set({ status: id as NotifFilters['status'] })} />
          <Group title="Type" choices={TYPE_OPTIONS} active={filters.type} onPick={(id) => set({ type: id as NotifFilters['type'] })} />
          <Group title="Category" choices={categories} active={filters.category} onPick={(id) => set({ category: id })} />
          <Group title="Date" choices={WHEN_OPTIONS} active={filters.when} onPick={(id) => set({ when: id as NotifFilters['when'] })} />
          {senders.length > 2 ? <Group title="From" choices={senders} active={filters.from} onPick={(id) => set({ from: id })} /> : null}

          <View style={styles.footer}>
            <Pressable
              onPress={() => onChange({ ...NO_FILTERS })}
              disabled={count === 0}
              hitSlop={8}
              style={[styles.reset, { opacity: count === 0 ? 0.4 : 1 }]}
            >
              <Text style={[styles.resetText, { color: theme.accentDeep }]}>Reset all</Text>
            </Pressable>
          </View>
        </View>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  button: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: fontFamily.semibold, fontSize: 10 },
  body: { gap: 18, paddingHorizontal: 4, paddingTop: 4 },
  group: { gap: 8 },
  heading: {
    fontFamily: fontFamily.semibold,
    fontSize: 11.5,
    letterSpacing: 0.05 * 11.5,
    textTransform: 'uppercase',
    paddingHorizontal: 4,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: 12,
    borderWidth: 1,
  },
  chipText: { fontSize: 13.5 },
  chipCount: { fontFamily: fontFamily.medium, fontSize: 12 },
  footer: { flexDirection: 'row', justifyContent: 'center', paddingTop: 4 },
  reset: { paddingHorizontal: 8, paddingVertical: 10 },
  resetText: { fontFamily: fontFamily.semibold, fontSize: 14 },
});
