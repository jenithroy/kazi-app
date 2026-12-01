import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

import { GlassPane } from './glass-pane';

/**
 * A handful of headline numbers laid out two to a row, all on screen at once.
 *
 * These used to be a strip of cards that scrolled sideways, so the fourth
 * figure (the one most people open Finance for, net profit) sat off the right
 * edge. Two across is the most a phone holds at a readable size, and four
 * figures in two short rows cost no more height than one row of oversize cards.
 */
export function StatGrid({ children, inset = true }: { children: ReactNode; inset?: boolean }) {
  return <View style={[styles.grid, inset && styles.inset]}>{children}</View>;
}

export interface StatTileProps {
  label: string;
  /** Marks the tile as a link (shows an arrow beside the label). */
  onPress?: () => void;
  children: ReactNode;
}

export function StatTile({ label, onPress, children }: StatTileProps) {
  const theme = useTheme();

  const body = (
    <GlassPane style={styles.tile}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: theme.textSecondary }]} numberOfLines={1}>
          {label}
        </Text>
        {onPress ? <Text style={[styles.arrow, { color: theme.textSecondary }]}>↗</Text> : null}
      </View>
      {children}
    </GlassPane>
  );

  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.cell, pressed && styles.pressed]}>
      {body}
    </Pressable>
  ) : (
    <View style={styles.cell}>{body}</View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  inset: { paddingHorizontal: 20 },
  cell: { flexBasis: '47%', flexGrow: 1 },
  pressed: { opacity: 0.8 },
  // flexGrow: the cell is stretched to the tallest tile of its row; the tile has to fill it or two neighbours end at different heights.
  tile: { padding: 13, gap: 6, flexGrow: 1 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  label: { fontFamily: fontFamily.medium, fontSize: 12.5, flexShrink: 1 },
  arrow: { fontFamily: fontFamily.medium, fontSize: 12 },
});
