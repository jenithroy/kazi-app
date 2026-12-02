import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { leadStatus, matchTier, plural, statusMeta, timeAgo } from '@/data/reddit-leads/rules';
import type { RedditLead } from '@/data/reddit-leads/types';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

import { Tag } from './common';

export interface PostRowProps {
  lead: RedditLead;
  /** How many addresses are saved against this post. */
  emailCount: number;
  now: number;
  onPress: (lead: RedditLead) => void;
}

/** One Reddit post in the list: its title, where and when, what they wrote, and three short labels (match, status, addresses saved). */
export const PostRow = memo(function PostRow({ lead, emailCount, now, onPress }: PostRowProps) {
  const theme = useTheme();
  const tier = matchTier(lead.score);
  const st = statusMeta(leadStatus(lead));
  const where = [`r/${lead.subreddit}`, timeAgo(lead.postedAt, now), lead.brand].filter(Boolean).join(' · ');

  return (
    <Pressable
      onPress={() => onPress(lead)}
      accessibilityRole="button"
      accessibilityLabel={`Open ${lead.title}, ${st.label}`}
      style={({ pressed }) => [styles.card, { backgroundColor: theme.surface, boxShadow: theme.shadows.card, opacity: pressed ? 0.85 : 1 }]}
    >
      <Text style={[styles.title, { color: theme.textPrimary }]} numberOfLines={2}>
        {lead.title}
      </Text>
      <Text style={[styles.where, { color: theme.textSecondary }]} numberOfLines={1}>
        {where}
      </Text>
      {lead.excerpt ? (
        <Text style={[styles.excerpt, { color: theme.textSecondary }]} numberOfLines={2}>
          {lead.excerpt}
        </Text>
      ) : null}
      <View style={styles.tags}>
        <Tag label={`${tier.label} match`} tone={tier.tone} />
        <Tag label={st.label} tone={st.tone} />
        {emailCount > 0 ? <Tag label={`${emailCount} ${plural(emailCount, 'email')}`} /> : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: { borderRadius: 20, padding: 14, gap: 6 },
  title: { fontFamily: fontFamily.semibold, fontSize: 15.5, lineHeight: 15.5 * 1.3, letterSpacing: -0.01 * 15.5 },
  where: { fontFamily: fontFamily.medium, fontSize: 12 },
  excerpt: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 13 * 1.45 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 2 },
});
