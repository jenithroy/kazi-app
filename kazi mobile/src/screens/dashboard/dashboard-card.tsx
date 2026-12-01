import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Card } from '@/components/ui/card';
import { useScrollTop } from '@/lib/use-scroll-top';
import { Icon } from '@/components/ui/icon';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';
import { useDockInset } from '@/components/tab-bar/tab-bar-visibility';

export interface DashboardCardProps {
  title: string;
  /** Mono end-of-header figure, e.g. "12 total". */
  meta?: string;
  /** When set, the whole card is a button and a chevron is shown. */
  onPress?: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Shared shell for every dashboard card: header row + tap-through affordance. */
export function DashboardCard({ title, meta, onPress, children, style }: DashboardCardProps) {
  const theme = useTheme();

  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}>
      {({ pressed }) => (
        <Card elevation="raised" style={[styles.card, pressed && onPress ? styles.pressed : null, style]}>
          <View style={styles.headerRow}>
            <Text style={[styles.title, { color: theme.textPrimary }]}>{title}</Text>
            <View style={styles.headerEnd}>
              {meta ? (
                <Text style={[styles.meta, tabularNums, { color: theme.textSecondary }]}>{meta}</Text>
              ) : null}
              {onPress ? (
                <View style={styles.chevron}>
                  <Icon name="chevron-right" size={16} color={theme.textSecondary} />
                </View>
              ) : null}
            </View>
          </View>
          {children}
        </Card>
      )}
    </Pressable>
  );
}

export interface DashboardScrollProps {
  isRefetching: boolean;
  onRefresh: () => void;
  /** Show a centered spinner instead of the content (first load, nothing cached yet). */
  loading?: boolean;
  children: ReactNode;
}

/** Shared scroll container + pull-to-refresh + first-load spinner for every variant. */
export function DashboardScroll({ isRefetching, onRefresh, loading, children }: DashboardScrollProps) {
  const theme = useTheme();
  const scrollRef = useScrollTop();
  const dock = useDockInset();

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  }

  return (
    <ScrollView
      ref={scrollRef}
      contentContainerStyle={[styles.content, { paddingBottom: 16 + dock }]}
      refreshControl={
        <RefreshControl refreshing={isRefetching} onRefresh={onRefresh} tintColor={theme.accent} />
      }
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 12,
  },
  card: {
    padding: 18,
    gap: 14,
  },
  pressed: {
    opacity: 0.92,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    flex: 1,
    fontFamily: fontFamily.semibold,
    fontSize: 15,
    lineHeight: 20,
  },
  headerEnd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  meta: {
    fontFamily: fontFamily.medium,
    fontSize: 11.5,
    lineHeight: 20,
  },
  // Same 20px line box as the title, so the arrow is centred on the text rather than on the glyph box.
  chevron: {
    height: 20,
    justifyContent: 'center',
  },
});
