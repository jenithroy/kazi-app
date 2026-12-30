import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import { EmptyState } from '@/components/ui/empty-state';
import { Avatar, tintFromSeed } from '@/components/ui/avatar';
import { ErrorState } from '@/components/ui/error-state';
import { GlassPane } from '@/components/ui/glass-pane';
import { Icon } from '@/components/ui/icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { monthLabelOf, nepalToday, shiftMonth } from '@/data/attendance/live-shared';
import { useWorkHours } from '@/data/leaderboard/hooks';
import { boardNotSetUp, hoursLabel, type BoardRow } from '@/data/leaderboard/work-hours';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useScrollTop } from '@/lib/use-scroll-top';
import { fontFamily, tabularNums } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

/**
 * Leaderboard: who has put in the most hours this month — the website's page (`Leaderboard.jsx`), on a phone.
 *
 * It ranks everyone still Active by the hours counted (`data/leaderboard/work-hours.ts`): the time between clocking in and out that falls
 * inside each person's OWN hours that day, plus overtime approved before they clocked in. Time beyond their hours, or beyond an approval,
 * counts for nothing, so the board cannot be climbed by staying late unasked. Points are still on hold (a task's priority is not its
 * value, and tasks were too easy to add and tick off), and this board does not use them: it is hours, which the clock-in records.
 *
 *   The team   the top three on a podium and the rest under it, best first, with a month to look at (this one, or an earlier one)
 *   Your place where you stand: your hours, your overtime and the days you were counted
 *
 * Has its own permission (migration 0095); the ranking is done by the database, which returns only what the board shows. A database that does not have
 * it yet says so instead of showing an empty board.
 */

/** Second, first and third, left to right: the winner is in the middle and stands tallest. */
const PODIUM = [
  { place: 2, height: 78 },
  { place: 1, height: 104 },
  { place: 3, height: 62 },
];

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '—';
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

function Head({ title, note, icon }: { title: string; note: string; icon: 'award' | 'star' }) {
  const theme = useTheme();
  return (
    <View style={styles.boardHead}>
      <View style={[styles.chip, { backgroundColor: theme.accentWash }]}>
        <Icon name={icon} size={14} color={theme.accentWashText} />
      </View>
      <Text style={[styles.boardTitle, { color: theme.textPrimary }]}>{title}</Text>
      <Text style={[styles.boardNote, { color: theme.textSecondary }]}>{note}</Text>
    </View>
  );
}

function Podium({ rows, meId }: { rows: BoardRow[]; meId: string }) {
  const theme = useTheme();
  return (
    <View style={styles.podium}>
      {PODIUM.map(({ place, height }) => {
        const r = rows[place - 1];
        return (
          <View key={place} style={styles.step}>
            {r ? (
              <>
                {place === 1 ? <Icon name="star" size={18} color={theme.warning} /> : <View style={styles.crownGap} />}
                <Avatar
                  initials={initialsOf(r.name)}
                  size={place === 1 ? 'lg' : 'md'}
                  tint={tintFromSeed(r.name)}
                  shape="circle"
                  borderColor={r.personId === meId ? theme.accent : undefined}
                />
                <Text style={[styles.podiumName, { color: theme.textPrimary }]} numberOfLines={1}>
                  {r.name}
                </Text>
                <Text style={[styles.hours, tabularNums, { color: theme.textPrimary }]}>{hoursLabel(r.minutes)}</Text>
                {r.overtime > 0 ? <Text style={[styles.ot, { color: theme.textSecondary }]}>incl. {hoursLabel(r.overtime)} overtime</Text> : <View style={styles.otGap} />}
                <View style={[styles.block, { height, backgroundColor: r.personId === meId ? theme.accentWash : theme.draftWash }]}>
                  <Text style={[styles.place, { color: r.personId === meId ? theme.accentWashText : theme.textSecondary }]}>{r.rank}</Text>
                </View>
              </>
            ) : (
              <View style={{ height: height + 90 }} />
            )}
          </View>
        );
      })}
    </View>
  );
}

function Rest({ rows, meId }: { rows: BoardRow[]; meId: string }) {
  const theme = useTheme();
  return (
    <View style={styles.rows} accessibilityLabel="The rest of the team">
      {rows.map((r) => {
        const me = r.personId === meId;
        return (
          <View key={r.personId} style={[styles.row, me && { backgroundColor: theme.accentWash }]}>
            <Text style={[styles.rank, tabularNums, { color: me ? theme.accentWashText : theme.textSecondary }]}>{r.rank}</Text>
            <Avatar initials={initialsOf(r.name)} size="sm" tint={tintFromSeed(r.name)} shape="circle" />
            <View style={styles.rowWho}>
              <Text style={[styles.rowName, { color: theme.textPrimary }]} numberOfLines={1}>
                {r.name}
              </Text>
              {r.overtime > 0 ? <Text style={[styles.ot, styles.otRow, { color: theme.textSecondary }]}>incl. {hoursLabel(r.overtime)} overtime</Text> : null}
            </View>
            <Text style={[styles.hours, tabularNums, { color: theme.textPrimary }]}>{hoursLabel(r.minutes)}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function Leaderboard() {
  const theme = useTheme();
  const scrollRef = useScrollTop();
  const { profile, canView } = useAuth();
  // The mock build has no `people` row to find, so it highlights one of its made-up people.
  const me = profile?.personId ?? (isSupabaseConfigured ? '' : 'mock-3');

  const current = nepalToday().slice(0, 7);
  const [monthISO, setMonthISO] = useState(current);
  const board = useWorkHours(monthISO);
  const rows = board.data ?? [];
  const mine = rows.find((r) => r.personId === me) ?? null;
  const monthName = monthLabelOf(monthISO);

  let stage;
  if (board.isPending) {
    stage = (
      <View style={styles.pending}>
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  } else if (board.isError && boardNotSetUp(board.error)) {
    stage = <Text style={[styles.empty, { color: theme.textSecondary }]}>The leaderboard is not switched on in the database yet (it needs migration 0064).</Text>;
  } else if (board.isError) {
    stage = <ErrorState error={board.error} onRetry={board.refetch} retrying={board.isFetching} />;
  } else if (rows.length === 0) {
    stage = <Text style={[styles.empty, { color: theme.textSecondary }]}>{`Nobody has clocked in during ${monthName} yet.`}</Text>;
  } else {
    stage = (
      <>
        <Podium rows={rows} meId={me} />
        {rows.length > 3 ? <Rest rows={rows.slice(3)} meId={me} /> : null}
      </>
    );
  }

  if (!canView('leaderboard')) {
    return (
      <View style={styles.flex}>
        <ScreenHeader title="Leaderboard" />
        <View style={styles.content}>
          <EmptyState icon="lock" title="No access" message="Ask an admin for access to the Leaderboard." />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Leaderboard" />
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content}>
        <View style={[styles.stepper, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Pressable onPress={() => setMonthISO((m) => shiftMonth(m, -1))} hitSlop={8} accessibilityRole="button" accessibilityLabel="Earlier month" style={styles.stepperButton}>
            <Icon name="chevron-left" size={18} color={theme.textPrimary} />
          </Pressable>
          <Text style={[styles.stepperLabel, { color: theme.textPrimary }]} accessibilityLiveRegion="polite">
            {monthName}
          </Text>
          <Pressable
            onPress={() => setMonthISO((m) => shiftMonth(m, 1))}
            disabled={monthISO >= current}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Later month"
            style={[styles.stepperButton, monthISO >= current && styles.off]}
          >
            <Icon name="chevron-right" size={18} color={theme.textPrimary} />
          </Pressable>
        </View>

        <GlassPane shadow="card" radius={22} style={styles.board}>
          <Head title="The team" note={monthName} icon="award" />
          {stage}
        </GlassPane>

        <GlassPane shadow="card" radius={22} style={styles.you}>
          <Head title="Your place" note={monthName} icon="star" />
          {mine ? (
            <>
              <View style={styles.meRank}>
                <Text style={[styles.meN, tabularNums, { color: theme.textPrimary }]}>{mine.rank}</Text>
                <Text style={[styles.meOf, { color: theme.textSecondary }]}>of {rows.length}</Text>
              </View>
              <Text style={[styles.cap, { color: theme.textSecondary }]}>
                <Text style={[styles.capStrong, { color: theme.textPrimary }]}>{hoursLabel(mine.minutes)}</Text> counted
                {mine.overtime > 0 ? `, ${hoursLabel(mine.overtime)} of it overtime` : ''}
              </Text>
              <Text style={[styles.cap, { color: theme.textSecondary }]}>
                {mine.days} {mine.days === 1 ? 'day' : 'days'} counted
              </Text>
            </>
          ) : (
            <Text style={[styles.cap, { color: theme.textSecondary }]}>
              {board.isSuccess ? `None of your hours are counted in ${monthName} yet.` : '—'}
            </Text>
          )}
        </GlassPane>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 32, gap: 14 },
  off: { opacity: 0.4 },
  stepper: { flexDirection: 'row', alignItems: 'center', height: 42, borderRadius: 13, borderWidth: 1, paddingHorizontal: 6 },
  stepperButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  stepperLabel: { flex: 1, textAlign: 'center', fontFamily: fontFamily.semibold, fontSize: 14 },
  board: { padding: 16, gap: 14 },
  boardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: { width: 24, height: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  boardTitle: { flex: 1, fontFamily: fontFamily.semibold, fontSize: 14 },
  boardNote: { fontFamily: fontFamily.medium, fontSize: 12 },
  pending: { paddingVertical: 40, alignItems: 'center' },
  empty: { fontFamily: fontFamily.regular, fontSize: 13.5, lineHeight: 19, textAlign: 'center', paddingVertical: 24 },

  podium: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  step: { flex: 1, alignItems: 'center', gap: 5 },
  crownGap: { height: 18 },
  podiumName: { fontFamily: fontFamily.semibold, fontSize: 12.5, maxWidth: '100%', textAlign: 'center' },
  hours: { fontFamily: fontFamily.semibold, fontSize: 13 },
  ot: { fontFamily: fontFamily.medium, fontSize: 11, textAlign: 'center' },
  otRow: { textAlign: 'left' },
  otGap: { height: 14 },
  block: { alignSelf: 'stretch', borderTopLeftRadius: 12, borderTopRightRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  place: { fontFamily: fontFamily.semibold, fontSize: 20 },

  rows: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, paddingHorizontal: 8, paddingVertical: 7 },
  rank: { width: 20, fontFamily: fontFamily.semibold, fontSize: 13, textAlign: 'center' },
  rowWho: { flex: 1, gap: 1 },
  rowName: { fontFamily: fontFamily.semibold, fontSize: 13.5 },

  you: { padding: 16, gap: 12, alignItems: 'stretch' },
  meRank: { flexDirection: 'row', alignItems: 'baseline', gap: 8, justifyContent: 'center', paddingVertical: 4 },
  meN: { fontFamily: fontFamily.semibold, fontSize: 44, lineHeight: 48 },
  meOf: { fontFamily: fontFamily.medium, fontSize: 14 },
  cap: { fontFamily: fontFamily.regular, fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  capStrong: { fontFamily: fontFamily.semibold },
});
