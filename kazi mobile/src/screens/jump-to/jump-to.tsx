import { router } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import { ScreenHeader } from '@/components/ui/screen-header';
import { useDockInset } from '@/components/tab-bar/tab-bar-visibility';
import { canAccess, MORE_GROUPS, MORE_MODULES } from '@/constants';
import { prefetchRoute } from '@/data/prefetch';
import { useScrollTop } from '@/lib/use-scroll-top';
import { MoreGroup, MoreRow } from '@/screens/more/more-group';

/**
 * Every page the person can open, grouped the same way as More. It is what the
 * dashboard's "Jump to" row pushes: a plain list to choose from, not a grid of
 * icons. It is pushed, so the back chevron returns to the dashboard.
 */
export function JumpTo() {
  const scrollRef = useScrollTop();
  const { canView, messengerTab } = useAuth();
  const dock = useDockInset();

  const groups = useMemo(
    () =>
      MORE_GROUPS.map((group) => ({
        ...group,
        modules: MORE_MODULES.filter((m) => m.group === group.id && canAccess(m, canView, () => messengerTab('leads'))),
      })).filter((group) => group.modules.length > 0),
    [canView, messengerTab],
  );

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Jump to" subtitle="Any page you can open" />
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.content, { paddingBottom: 16 + dock }]}>
        {groups.map((group) => (
          <MoreGroup key={group.id} label={group.label}>
            {group.modules.map((m, i) => (
              <MoreRow
                key={m.id}
                divided={i > 0}
                icon={m.icon}
                title={m.label}
                subtitle={m.blurb}
                onPressIn={() => prefetchRoute(m.route)}
                onPress={() => router.push(m.route as never)}
              />
            ))}
          </MoreGroup>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    paddingHorizontal: 20,
    paddingTop: 4,
    gap: 18,
  },
});
