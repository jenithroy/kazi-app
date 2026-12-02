import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { OptionSheet } from '@/components/ui/option-sheet';
import { useTheme } from '@/theme/theme-provider';

export type NotifFilter = 'all' | 'unread' | 'for-you' | 'mentions';

const OPTIONS: { id: NotifFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'for-you', label: 'For you' },
  { id: 'mentions', label: 'Mentions' },
];

/** The filter button in the header, the same size as the back button; it opens the options sheet. */
export function FilterChips({
  active,
  onPick,
  unreadCount,
}: {
  active: NotifFilter;
  onPick: (f: NotifFilter) => void;
  unreadCount: number;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const options = OPTIONS.map((o) => ({ ...o, count: o.id === 'unread' && unreadCount > 0 ? unreadCount : undefined }));
  const current = options.find((o) => o.id === active) ?? options[0];
  // A filter other than "All" is on: the button says so with a dot.
  const lit = current.id !== options[0].id;

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Filter: ${current.label}`}
        onPress={() => setOpen(true)}
        hitSlop={8}
        style={({ pressed }) => [styles.button, { backgroundColor: theme.surface, boxShadow: theme.shadows.card, opacity: pressed ? 0.7 : 1 }]}
      >
        <Icon name="filter" size={17} color={lit ? theme.accentWashText : theme.textSecondary} />
        {lit ? <View style={[styles.dot, { backgroundColor: theme.accent }]} /> : null}
      </Pressable>
      <OptionSheet visible={open} onClose={() => setOpen(false)} title="Show notifications" options={options} active={active} onSelect={onPick} />
    </>
  );
}

const styles = StyleSheet.create({
  button: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 8, right: 8, width: 7, height: 7, borderRadius: 4 },
});
