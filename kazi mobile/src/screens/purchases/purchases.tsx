import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/auth-context';
import { HeaderAccount } from '@/components/ui/header-account';
import { Icon } from '@/components/ui/icon';
import { PermissionNotice } from '@/components/ui/permission-notice';
import { isBlocked, ScreenGate } from '@/components/ui/screen-gate';
import { ScreenHeader } from '@/components/ui/screen-header';
import { useScrollTop } from '@/lib/use-scroll-top';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';
import { useEntries } from '@/data/purchases/hooks';

import { PurchasesPane } from './purchases-pane';

export function Purchases() {
  const theme = useTheme();
  const scrollRef = useScrollTop();
  const entriesQuery = useEntries();
  const { data: entries } = entriesQuery;
  const { can } = useAuth();
  const insets = useSafeAreaInsets();
  // The "Add purchase" button floats over the screen, outside the scrolling list, and asks the pane to open its sheet by
  // bumping this (the way Finance's header "+" does). Inside the pane it scrolled with the list: out of sight until the very
  // bottom, and then on top of the last card.
  const [addNonce, setAddNonce] = useState(0);

  if (isBlocked(entriesQuery) || !entries) return <ScreenGate queries={[entriesQuery]} header={<ScreenHeader title="Purchases" rightSlot={<HeaderAccount />} />} />;

  return (
    <View style={[styles.flex, { backgroundColor: theme.screen }]}>
      <ScreenHeader
        title="Purchases"
        subtitle={`${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`}
        rightSlot={<HeaderAccount />}
      />
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content}>
        <View style={styles.notice}>
          <PermissionNotice section="purchases" />
        </View>
        <PurchasesPane showFab={false} addNonce={addNonce} />
      </ScrollView>
      {can('purchases') ? (
        <Pressable
          onPress={() => setAddNonce((n) => n + 1)}
          accessibilityRole="button"
          accessibilityLabel="Add purchase"
          style={[
            styles.fab,
            { backgroundColor: theme.accent, bottom: 24 + insets.bottom, boxShadow: theme.scheme === 'light' ? '0 12px 26px -12px rgba(20,122,87,0.95)' : undefined },
          ]}
        >
          <Icon name="plus" size={18} color={theme.accentText} />
          <Text style={[styles.fabLabel, { color: theme.accentText }]}>Add purchase</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingTop: 4, paddingBottom: 120 },
  notice: { paddingHorizontal: 20 },
  fab: {
    position: 'absolute',
    right: 20,
    height: 52,
    paddingLeft: 17,
    paddingRight: 20,
    borderRadius: 17,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  fabLabel: { fontFamily: fontFamily.semibold, fontSize: 14.5 },
});
