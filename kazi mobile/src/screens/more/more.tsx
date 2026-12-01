import { router } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import { ROLE_LABEL } from '@/auth/roles';
import { openPerson } from '@/components/person/person-sheet-store';
import { Avatar } from '@/components/ui/avatar';
import { ScreenHeader } from '@/components/ui/screen-header';
import { canAccess, MORE_GROUPS, MORE_MODULES } from '@/constants';
import { prefetchRoute } from '@/data/prefetch';
import { useUnreadCount } from '@/data/notifications/context';
import { useCalendarPreference } from '@/lib/calendar-preference';
import { useCurrency } from '@/lib/currency-context';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useScrollTop } from '@/lib/use-scroll-top';
import { useThemeMode } from '@/theme/theme-provider';

import { MoreGroup, MoreRow } from './more-group';
import { RoleSwitcher } from './role-switcher';
import { useDockInset } from '@/components/tab-bar/tab-bar-visibility';

const MODE_LABEL = { system: 'System theme', light: 'Light', dark: 'Dark' } as const;

/**
 * Everything that is not in the bottom bar, sorted into the same six areas as
 * the web ERP's menu. It used to be fourteen identical tiles in one grid under
 * three full-width cards, so finding Attendance meant reading all of them; now
 * each area is one pane with a heading, and the person's own account,
 * notifications and settings sit together at the top.
 */
export function More() {
  const scrollRef = useScrollTop();
  const { canView, profile, messengerTab } = useAuth();
  const { mode } = useThemeMode();
  const { primary } = useCurrency();
  const calendar = useCalendarPreference();
  const unread = useUnreadCount();
  const dock = useDockInset();

  const groups = useMemo(
    () =>
      MORE_GROUPS.map((group) => ({
        ...group,
        modules: MORE_MODULES.filter((m) => m.group === group.id && canAccess(m, canView, () => messengerTab('leads'))),
      })).filter((group) => group.modules.length > 0),
    [canView, messengerTab],
  );
  const pageCount = groups.reduce((n, g) => n + g.modules.length, 0);

  return (
    <View style={styles.flex}>
      {/* No bell and avatar in this header: the account and notifications rows
          below are the same two doors, one tap further down. */}
      <ScreenHeader title="More" subtitle={`${pageCount} pages, by area`} showBack={false} rightSlot={<View />} />
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.content, { paddingBottom: 32 + dock }]}>
        <MoreGroup>
          {profile ? (
            <MoreRow
              leading={<Avatar initials={profile.initials} tint="dark" size="md" />}
              title={profile.name}
              subtitle={`${profile.jobRole?.trim() || ROLE_LABEL[profile.role]} · Account`}
              onPress={() => openPerson({ id: profile.personId ?? null, name: profile.name })}
            />
          ) : null}
          <MoreRow
            divided
            icon="bell"
            title="Notifications"
            subtitle={unread > 0 ? `${unread} unread` : 'All caught up'}
            badge={unread}
            onPress={() => router.push('/notifications')}
          />
          <MoreRow
            divided
            icon="sliders"
            title="Settings"
            subtitle={`${MODE_LABEL[mode]} · ${primary} · ${calendar === 'bs' ? 'B.S. dates' : 'A.D. dates'}`}
            onPress={() => router.push('/settings')}
          />
        </MoreGroup>

        {isSupabaseConfigured ? null : <RoleSwitcher />}

        {groups.map((group) => (
          <MoreGroup key={group.id} label={group.label}>
            {group.modules.map((m, i) => (
              <MoreRow
                key={m.id}
                divided={i > 0}
                icon={m.icon}
                title={m.label}
                subtitle={m.blurb}
                // The module's first read starts here rather than on mount, so it
                // runs underneath the push instead of after it.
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
    paddingBottom: 32,
    gap: 18,
  },
});
