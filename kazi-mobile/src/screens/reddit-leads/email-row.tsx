import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { domainOf, kindLabel, kindOf, timeAgo } from '@/data/reddit-leads/rules';
import type { LeadEmail } from '@/data/reddit-leads/types';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

import { Tag } from './common';

export interface EmailRowProps {
  email: LeadEmail;
  now: number;
  onPress: (email: LeadEmail) => void;
}

/** One address on the list: the address, whose it is and what type, and either "Do not email" or how long ago it was found. */
export const EmailRow = memo(function EmailRow({ email, now, onPress }: EmailRowProps) {
  const theme = useTheme();
  const kind = kindOf(email);
  const sub = [email.brand || domainOf(email.website), kindLabel(kind)].filter(Boolean).join(' · ');

  return (
    <Pressable
      onPress={() => onPress(email)}
      accessibilityRole="button"
      accessibilityLabel={`Open ${email.email}${email.doNotEmail ? ', do not email' : ''}`}
      style={({ pressed }) => [styles.card, { backgroundColor: theme.surface, boxShadow: theme.shadows.card, opacity: pressed ? 0.85 : 1 }]}
    >
      <View style={styles.body}>
        <Text style={[styles.address, { color: theme.textPrimary }]} numberOfLines={1}>
          {email.email}
        </Text>
        <Text style={[styles.sub, { color: theme.textSecondary }]} numberOfLines={1}>
          {sub}
        </Text>
      </View>
      <View style={styles.right}>
        {email.doNotEmail ? <Tag tone="bad" label="Do not email" /> : <Text style={[styles.found, { color: theme.textSecondary }]}>{timeAgo(email.foundAt, now)}</Text>}
        {kind === 'free' && !email.doNotEmail ? <Tag tone="warn" label="Gmail-type" /> : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, padding: 14 },
  body: { flex: 1, gap: 3, minWidth: 0 },
  address: { fontFamily: fontFamily.semibold, fontSize: 15 },
  sub: { fontFamily: fontFamily.medium, fontSize: 12 },
  right: { alignItems: 'flex-end', gap: 6, flexShrink: 0 },
  found: { fontFamily: fontFamily.medium, fontSize: 12 },
});
