import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { useToast } from '@/components/toast/toast-provider';
import { Icon, type IconName } from '@/components/ui/icon';
import { isWebLink, type Tone } from '@/data/reddit-leads/rules';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

/** The clock, moving on without a reload (the "5m ago" of a post is re-worked every minute). */
export function useNow(everyMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

/**
 * Where a failure is told. A sheet's notice sits among its fields, so it is only seen if the person is looking at that spot: it goes next
 * to what they pressed (`set` is that spot's message). And if they have swiped the sheet away while the save was still on its way, there
 * is no sheet to say it, so it is a toast instead: a save that failed must never fail silently.
 */
export function useTell(visible: boolean): (set: (message: string) => void, message: string) => void {
  const toast = useToast();
  const shown = useRef(visible);
  useEffect(() => {
    shown.current = visible;
  }, [visible]);
  return useCallback(
    (set, message) => {
      if (shown.current) set(message);
      else toast.show({ message, tone: 'bad', durationMs: 6000 });
    },
    [toast],
  );
}

/** Open a web address in the phone's browser. Only http and https: an address from the internet is never trusted to be anything else. */
export function openLink(url: unknown): void {
  if (isWebLink(url)) Linking.openURL(url).catch(() => undefined);
}

export type NoticeTone = 'info' | 'warn' | 'bad';

/** A sentence above the list: how a check went, why something is missing, what a press just did. */
export function Notice({
  tone = 'info',
  children,
  action,
}: {
  tone?: NoticeTone;
  children: ReactNode;
  action?: { label: string; onPress: () => void; disabled?: boolean };
}) {
  const theme = useTheme();
  const look = {
    info: { bg: theme.infoWash, fg: theme.infoWashText, icon: 'info' as IconName },
    warn: { bg: theme.warningWash, fg: theme.warningWashText, icon: 'alert-triangle' as IconName },
    bad: { bg: theme.dangerWash, fg: theme.dangerWashText, icon: 'alert-circle' as IconName },
  }[tone];

  return (
    <View accessibilityRole={tone === 'info' ? undefined : 'alert'} style={[styles.notice, { backgroundColor: look.bg }]}>
      <Icon name={look.icon} size={15} color={look.fg} />
      <Text style={[styles.noticeText, { color: look.fg }]}>{children}</Text>
      {action ? (
        <Pressable onPress={action.onPress} disabled={action.disabled} hitSlop={8} accessibilityRole="button" style={action.disabled ? styles.dim : undefined}>
          <Text style={[styles.noticeAction, { color: look.fg }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A short coloured label: "Strong match", "Contacted", "Do not email". Always a word, never colour alone. */
export function Tag({ label, tone = '' }: { label: string; tone?: Tone }) {
  const theme = useTheme();
  const look = {
    good: { bg: theme.accentWash, fg: theme.accentWashText },
    info: { bg: theme.infoWash, fg: theme.infoWashText },
    warn: { bg: theme.warningWash, fg: theme.warningWashText },
    bad: { bg: theme.dangerWash, fg: theme.dangerWashText },
    '': { bg: theme.draftWash, fg: theme.draftWashText },
  }[tone];
  return (
    <View style={[styles.tag, { backgroundColor: look.bg }]}>
      <Text style={[styles.tagText, { color: look.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** A tappable address that opens in the browser: "Read it on Reddit", "where found". */
export function LinkText({ url, label, icon = 'external-link' }: { url: string; label: string; icon?: IconName }) {
  const theme = useTheme();
  if (!isWebLink(url)) return <Text style={[styles.linkText, { color: theme.textSecondary }]}>{label}</Text>;
  return (
    <Pressable onPress={() => openLink(url)} hitSlop={8} accessibilityRole="link" accessibilityLabel={label} style={styles.linkRow}>
      <Icon name={icon} size={13} color={theme.link} />
      <Text style={[styles.linkText, { color: theme.link }]}>{label}</Text>
    </Pressable>
  );
}

/** A label and its value on one line, for the facts about an address. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.fact}>
      <Text style={[styles.factLabel, { color: theme.textSecondary }]}>{label}</Text>
      <View style={styles.factValue}>{typeof children === 'string' ? <Text style={[styles.factText, { color: theme.textPrimary }]}>{children}</Text> : children}</View>
    </View>
  );
}

/** A plain paragraph in the secondary ink. */
export function Hint({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <Text style={[styles.hint, { color: theme.textSecondary }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { flex: 1, fontFamily: fontFamily.medium, fontSize: 12.5, lineHeight: 12.5 * 1.4 },
  noticeAction: { fontFamily: fontFamily.semibold, fontSize: 12.5, textDecorationLine: 'underline' },
  dim: { opacity: 0.5 },
  tag: { height: 22, paddingHorizontal: 9, borderRadius: 999, justifyContent: 'center', alignSelf: 'flex-start' },
  tagText: { fontFamily: fontFamily.semibold, fontSize: 11.5 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  linkText: { fontFamily: fontFamily.semibold, fontSize: 13 },
  fact: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 14, paddingVertical: 3 },
  factLabel: { fontFamily: fontFamily.medium, fontSize: 12.5, flexShrink: 0, maxWidth: '45%' },
  factValue: { flex: 1, alignItems: 'flex-end' },
  factText: { fontFamily: fontFamily.medium, fontSize: 13, textAlign: 'right' },
  hint: { fontFamily: fontFamily.regular, fontSize: 12, lineHeight: 12 * 1.45 },
});
