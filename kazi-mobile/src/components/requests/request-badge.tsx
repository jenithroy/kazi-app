import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import type { Badge, Tone } from '@/data/requests/labels';
import { fontFamily, type Theme } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

/** A tone, as the theme's colours: a wash to sit on and the ink to write in. */
export function toneColors(theme: Theme, tone: Tone): { bg: string; fg: string } {
  switch (tone) {
    case 'info':
      return { bg: theme.infoWash, fg: theme.infoWashText };
    case 'ok':
      return { bg: theme.accentWash, fg: theme.accentWashText };
    case 'warn':
      return { bg: theme.warningWash, fg: theme.warningWashText };
    case 'bad':
      return { bg: theme.dangerWash, fg: theme.dangerWashText };
    default:
      return { bg: theme.draftWash, fg: theme.draftWashText };
  }
}

/**
 * What kind of request this is, as a small coloured pill: "Quote request", "Sample request", "Address received", "Needs a look".
 * It wraps instead of cutting off when the text is made large.
 */
export function RequestBadge({ badge }: { badge: Badge }) {
  const theme = useTheme();
  const { bg, fg } = toneColors(theme, badge.tone);
  return (
    <View style={[styles.pill, { backgroundColor: bg, borderColor: theme.borderStrong }]}>
      <Icon name={badge.icon} size={12} color={fg} />
      <Text style={[styles.label, { color: fg }]}>{badge.label}</Text>
    </View>
  );
}

/** Where the request stands: a dot and a word, never colour alone. */
export function StatusChip({ label, tone }: { label: string; tone: Tone }) {
  const theme = useTheme();
  const { bg, fg } = toneColors(theme, tone);
  return (
    <View style={[styles.pill, { backgroundColor: bg, borderColor: theme.borderStrong }]} accessibilityLabel={`Status: ${label}`}>
      <View style={[styles.dot, { backgroundColor: fg }]} />
      <Text style={[styles.label, { color: fg }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexShrink: 1,
    gap: 6,
    minHeight: 24,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dot: { width: 6, height: 6, borderRadius: 999 },
  label: { flexShrink: 1, fontFamily: fontFamily.semibold, fontSize: 11.5 },
});
