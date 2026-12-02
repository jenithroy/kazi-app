import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import type { SectionId } from '@/auth/permissions';
import { tabLayoutFor } from '@/auth/tab-layout';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { prefetchRoute } from '@/data/prefetch';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

/**
 * One row that opens `/jump-to`, the screen that lists every page the person
 * can open. It is the safety net for the trimmed bottom bar: nothing can become
 * unreachable by editing a layout, because the jump screen is built from the
 * same module list as More.
 *
 * The row only appears when there is at least one page to jump to that is not
 * already a bottom-bar button. `sections` is how each dashboard says which
 * pages it would otherwise have offered; the jump screen itself shows all of
 * them.
 */

export interface QuickLinksProps {
  /** Sections this dashboard would offer. Anything already in the bottom bar is dropped. */
  sections: SectionId[];
}

export function QuickLinks({ sections }: QuickLinksProps) {
  const theme = useTheme();
  const { canView, profile, role } = useAuth();

  const inBar = new Set(tabLayoutFor(profile?.positionId, role).map((s) => s.section));
  const hasAny = sections.some((id) => !inBar.has(id) && canView(id));
  if (!hasAny) return null;

  return (
    <Pressable
      onPress={() => router.push('/jump-to' as never)}
      onPressIn={() => prefetchRoute('/jump-to')}
      accessibilityRole="button"
      style={({ pressed }) => (pressed ? styles.pressed : null)}
    >
      <Card elevation="raised" style={styles.row}>
        <View style={[styles.iconWrap, { backgroundColor: theme.accentWash }]}>
          <Icon name="grid" size={16} color={theme.accentWashText} />
        </View>
        <View style={styles.textWrap}>
          <Text style={[styles.label, { color: theme.textPrimary }]}>Jump to</Text>
          <Text style={[styles.sub, { color: theme.textSecondary }]}>Any page you can open</Text>
        </View>
        <View style={styles.chevron}>
          <Icon name="chevron-right" size={16} color={theme.textSecondary} />
        </View>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.92,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 12,
  },
  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontFamily: fontFamily.semibold,
    fontSize: 14,
    lineHeight: 18,
  },
  sub: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  chevron: {
    height: 20,
    justifyContent: 'center',
  },
});
