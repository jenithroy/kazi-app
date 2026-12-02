import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GlassPane } from '@/components/ui/glass-pane';
import { Icon, type IconName } from '@/components/ui/icon';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

/**
 * One area of More: a small heading over a single pane of glass that holds the
 * area's rows, separated by hairlines. Replaces the flat grid of identical
 * cards — fourteen tiles with nothing to say which belonged together.
 */
export function MoreGroup({ label, children }: { label?: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.group}>
      {label ? <Text style={[styles.heading, { color: theme.textSecondary }]}>{label}</Text> : null}
      <GlassPane shadow="card" style={styles.pane}>
        {children}
      </GlassPane>
    </View>
  );
}

export interface MoreRowProps {
  /** A feather icon in an accent chip. Ignored when `leading` is given. */
  icon?: IconName;
  /** Replaces the icon chip — the account row puts the avatar here. */
  leading?: ReactNode;
  title: string;
  subtitle?: string;
  /** An unread-style count shown in place of the chevron. */
  badge?: number;
  onPress: () => void;
  onPressIn?: () => void;
  /** Draws the hairline above it; the first row in a group has none. */
  divided?: boolean;
}

export function MoreRow({ icon, leading, title, subtitle, badge, onPress, onPressIn, divided = false }: MoreRowProps) {
  const theme = useTheme();

  return (
    <Pressable
      onPress={onPress}
      onPressIn={onPressIn}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, divided && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }, pressed && { backgroundColor: theme.draftWash }]}
    >
      {leading ?? (
        <View style={[styles.chip, { backgroundColor: theme.accentWash }]}>
          {icon ? <Icon name={icon} size={18} color={theme.accentWashText} /> : null}
        </View>
      )}
      <View style={styles.text}>
        <Text style={[styles.title, { color: theme.textPrimary }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: theme.textSecondary }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {badge ? (
        <View style={[styles.badge, { backgroundColor: theme.danger }]}>
          <Text style={[styles.badgeText, { color: theme.dangerText }]}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : (
        <Icon name="chevron-right" size={17} color={theme.textSecondary} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  // The web's group label: tiny, uppercase, tracked — the one place caps belong.
  heading: {
    fontFamily: fontFamily.semibold,
    fontSize: 11.5,
    letterSpacing: 0.05 * 11.5,
    textTransform: 'uppercase',
    paddingHorizontal: 6,
  },
  // Clips the pressed-row wash to the pane's rounded corners.
  pane: { overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 14 },
  chip: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2, minWidth: 0 },
  title: { fontFamily: fontFamily.semibold, fontSize: 15 },
  subtitle: { fontFamily: fontFamily.regular, fontSize: 12.5 },
  badge: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: fontFamily.semibold, fontSize: 11 },
});
