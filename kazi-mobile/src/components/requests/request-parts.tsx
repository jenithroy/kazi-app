import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/icon';
import { Switch } from '@/components/ui/switch';
import { fontFamily, radii } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

/** A message at the top of the sheet: what the last action did, or why it did not work. */
export interface Notice {
  tone: 'ok' | 'bad';
  text: string;
}

export function NoticeBanner({ notice }: { notice: Notice }) {
  const theme = useTheme();
  const ok = notice.tone === 'ok';
  const bg = ok ? theme.accentWash : theme.dangerWash;
  const fg = ok ? theme.accentWashText : theme.dangerWashText;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.banner, { backgroundColor: bg }]}>
      <Icon name={ok ? 'check-circle' : 'alert-circle'} size={16} color={fg} />
      <Text selectable style={[styles.bannerText, { color: fg }]}>
        {notice.text}
      </Text>
    </View>
  );
}

/** A quiet line with an icon: where the request stands, or why the buttons are missing. */
export function InfoNote({ icon = 'info', children }: { icon?: IconName; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.note, { backgroundColor: theme.draftWash }]}>
      <Icon name={icon} size={14} color={theme.draftWashText} />
      <Text style={[styles.noteText, { color: theme.draftWashText }]}>{children}</Text>
    </View>
  );
}

export function SectionLabel({ children }: { children: string }) {
  const theme = useTheme();
  return (
    <Text accessibilityRole="header" style={[styles.sectionLabel, { color: theme.textSecondary }]}>
      {children}
    </Text>
  );
}

/** The sheet's close button: a small cross. (The sheet also closes on its backdrop, by dragging it down, and on the Android back button.) */
export function CloseButton({ onPress }: { onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Close"
      hitSlop={10}
      style={({ pressed }) => [styles.close, { backgroundColor: theme.surface, borderColor: theme.border, opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon name="x" size={16} color={theme.textPrimary} />
    </Pressable>
  );
}

/** The way back from a form to the request, with the close button at the other end. */
export function BackRow({ label, onPress, onClose }: { label: string; onPress: () => void; onClose: () => void }) {
  const theme = useTheme();
  return (
    <View style={styles.backBar}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Back to ${label}`} hitSlop={8} style={styles.backRow}>
        <Icon name="chevron-left" size={18} color={theme.textPrimary} />
        <Text style={[styles.backLabel, { color: theme.textPrimary }]}>{label}</Text>
      </Pressable>
      <CloseButton onPress={onClose} />
    </View>
  );
}

/** A switch with its words: the whole row is the control, and a screen reader reads it once. */
export function SwitchRow({
  label,
  hint,
  value,
  onToggle,
  disabled = false,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onToggle}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={[styles.switchRow, { backgroundColor: theme.surface, borderColor: theme.border, opacity: disabled ? 0.6 : 1 }]}
    >
      <View style={styles.switchText}>
        <Text style={[styles.switchLabel, { color: theme.textPrimary }]}>{label}</Text>
        {hint ? <Text style={[styles.switchHint, { color: theme.textSecondary }]}>{hint}</Text> : null}
      </View>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch value={value} onValueChange={onToggle} />
      </View>
    </Pressable>
  );
}

/** One line of contact details: an icon and the value, which opens something when it is a real link. */
export function ContactRow({
  icon,
  label,
  value,
  onPress,
}: {
  icon: IconName;
  /** What it is, for a screen reader: "Email". */
  label: string;
  value: string;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const body = (
    <>
      <View style={[styles.contactIcon, { backgroundColor: theme.draftWash }]}>
        <Icon name={icon} size={14} color={onPress ? theme.accentDeep : theme.textSecondary} />
      </View>
      <Text selectable={!onPress} style={[styles.contactValue, { color: onPress ? theme.accentDeep : theme.textPrimary }]}>
        {value}
      </Text>
    </>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.contactRow}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={`${label}: ${value}`}
      style={({ pressed }) => [styles.contactRow, { opacity: pressed ? 0.6 : 1 }]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, borderRadius: radii.md, paddingHorizontal: 13, paddingVertical: 11 },
  bannerText: { flex: 1, fontFamily: fontFamily.medium, fontSize: 13, lineHeight: 13 * 1.4 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, borderRadius: radii.md, paddingHorizontal: 13, paddingVertical: 11 },
  noteText: { flex: 1, fontFamily: fontFamily.regular, fontSize: 12.5, lineHeight: 12.5 * 1.45 },
  sectionLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  backBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  close: { width: 32, height: 32, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  backLabel: { fontFamily: fontFamily.semibold, fontSize: 14 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  switchText: { flex: 1, minWidth: 0, gap: 2 },
  switchLabel: { fontFamily: fontFamily.semibold, fontSize: 14 },
  switchHint: { fontFamily: fontFamily.regular, fontSize: 12, lineHeight: 12 * 1.4 },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  contactIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  contactValue: { flex: 1, minWidth: 0, fontFamily: fontFamily.medium, fontSize: 14, lineHeight: 14 * 1.35 },
});
