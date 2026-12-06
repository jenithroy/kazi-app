import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';

export interface SettingRowProps {
  label: string;
  /** An optional line under the label. Settings leaves it out; the card says what it is by its label alone. */
  meta?: string;
  /**
   * Put the control beside the text instead of under it. Only worth it for a
   * single compact control — a switch — where a full row of its own reads as a
   * stray widget parked at the bottom of the card.
   */
  inline?: boolean;
  children: ReactNode;
}

/**
 * The shared card shell for a Settings control. Stacked rather than
 * label-beside-control: the appearance row has three options, which crowds a
 * side-by-side layout on a small phone, and stacking keeps all three rows
 * reading the same way.
 */
export function SettingRow({ label, meta, inline = false, children }: SettingRowProps) {
  const theme = useTheme();

  return (
    <View
      style={[
        styles.card,
        inline && styles.inlineCard,
        { backgroundColor: theme.surface, boxShadow: theme.shadows.card },
      ]}
    >
      <View style={[styles.textWrap, inline && styles.inlineTextWrap]}>
        <Text style={[styles.label, { color: theme.textPrimary }]}>{label}</Text>
        {meta ? <Text style={[styles.meta, { color: theme.textSecondary }]}>{meta}</Text> : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, borderRadius: 18, padding: 15 },
  inlineCard: { flexDirection: 'row', alignItems: 'center' },
  textWrap: { gap: 3 },
  // The text takes whatever the control leaves, so the meta line wraps instead
  // of pushing the control off the end of the card.
  inlineTextWrap: { flex: 1 },
  // The title of the card. It used to be the same 11.5px secondary grey as the line under it, so a card read as two captions.
  label: {
    fontFamily: fontFamily.medium,
    fontSize: 11.5,
  },
  meta: { fontSize: 12, lineHeight: 12 * 1.4 },
});
