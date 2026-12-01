import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { useToast } from '@/components/toast/toast-provider';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { SearchField } from '@/components/ui/search-field';
import { StatGrid, StatTile } from '@/components/ui/stat-grid';
import * as api from '@/data/reddit-leads/api';
import { useRedditCache } from '@/data/reddit-leads/hooks';
import {
  emailsByLead, kathmanduDay, leadStats, leadStatus, leadsCsv, num, plural, searchLeads, STATUSES, statusCounts,
} from '@/data/reddit-leads/rules';
import { shareCsv } from '@/data/reddit-leads/share-csv';
import type { CustomerResult, LeadDraft, LeadEmail, LeadStatus, RedditLead, RedditSettings } from '@/data/reddit-leads/types';
import { fontFamily } from '@/theme';
import { useScrollTop } from '@/lib/use-scroll-top';
import { useTheme } from '@/theme/theme-provider';

import type { NoticeTone } from './common';
import { LeadSheet } from './lead-sheet';
import { PostRow } from './post-row';

export interface TabProps {
  /** The notices (a failed check, a result), drawn at the head of the list so they scroll away with it. */
  banners: ReactNode;
  leads: RedditLead[];
  emails: LeadEmail[];
  settings: RedditSettings | null;
  canEdit: boolean;
  canAddCustomer: boolean;
  now: number;
  checking: boolean;
  onCheck: () => void;
  notify: (tone: NoticeTone, text: string) => void;
}

type StatusFilter = 'all' | LeadStatus;

/**
 * Posts: the Reddit posts that look like somebody needing a manufacturer. Four short tiles count them (new, the last day's, being followed
 * up, customers); under them a search and a status filter, then the posts, whose rows open that post's sheet (what they wrote, a link to
 * read it on Reddit, its status, the brand and website, notes, the email finder, and "Add as customer").
 *
 * A post is read-only apart from what the team writes on it (the database lets nothing else change), and is never deleted: "Not a fit"
 * puts one away. The spreadsheet is what the list shows.
 */
export function PostsTab({ banners, leads, emails, settings, canEdit, canAddCustomer, now, checking, onCheck, notify }: TabProps) {
  const theme = useTheme();
  const toast = useToast();
  const cache = useRedditCache();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [openId, setOpenId] = useState<string | null>(null); // the open post
  const [sheetKey, setSheetKey] = useState(0); // a new key per opening: the sheet starts from the post as it is NOW
  const [sheetOpen, setSheetOpen] = useState(false);
  const [made, setMade] = useState<Record<string, string>>({}); // post id -> the customer made from it whose link to the post could not be saved
  const adding = useRef(new Set<string>()); // the posts a customer is being made for right now
  const sharing = useRef(false); // a second press in the same instant must not start a second read
  // `any` lets this list's row type through `useScrollTop`, which takes any list
  const listRef = useScrollTop<FlatList<any>>(filter);

  const byLead = useMemo(() => emailsByLead(emails), [emails]);
  const known = useMemo(() => new Map(emails.map((e) => [e.email, e])), [emails]);
  const stats = useMemo(() => leadStats(leads, now), [leads, now]);
  const counts = useMemo(() => statusCounts(leads), [leads]);
  const searched = useMemo(() => searchLeads(leads, query), [leads, query]);
  const list = useMemo(() => (filter === 'all' ? searched : searched.filter((l) => leadStatus(l) === filter)), [searched, filter]);
  const open = openId ? (leads.find((l) => l.id === openId) ?? null) : null;
  const narrowed = Boolean(query.trim()) || filter !== 'all';
  const neverChecked = !settings?.lastCheckedAt;

  const chips = useMemo(
    () => [{ id: 'all' as StatusFilter, label: 'All', count: counts.all }, ...STATUSES.map((s) => ({ id: s.id as StatusFilter, label: s.label, count: counts[s.id] }))],
    [counts],
  );

  const openPost = useCallback((lead: RedditLead) => {
    setOpenId(lead.id);
    setSheetKey((k) => k + 1);
    setSheetOpen(true);
  }, []);
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  async function saveLead(lead: RedditLead, draft: LeadDraft, base: LeadDraft) {
    const res = await api.saveLead(lead, draft, base);
    if (res.ok) {
      if (res.row && res.row !== lead) cache.patchLead(res.row);
      cache.refresh();
      toast.show({ message: 'Saved', tone: 'ok' });
    }
    return res;
  }

  async function addCustomer(lead: RedditLead): Promise<CustomerResult> {
    // Each sheet guards against a second press, but a sheet swiped away while this was on its way and opened again is a new sheet with a
    // new guard: the second press would find no customer yet and make another. One at a time per post, whichever sheet asks.
    if (adding.current.has(lead.id)) return { ok: false, message: 'Still adding this customer. Give it a moment.' };
    adding.current.add(lead.id);
    try {
      return await makeCustomer(lead);
    } finally {
      adding.current.delete(lead.id);
    }
  }

  async function makeCustomer(lead: RedditLead): Promise<CustomerResult> {
    const earlier = made[lead.id]; // a customer was already made for this post: only the link is left to do
    const res = earlier ? await api.linkCustomer(lead, earlier) : await api.addAsCustomer(lead, byLead.get(lead.id) ?? []);
    if (res.ok) {
      setMade((m) => Object.fromEntries(Object.entries(m).filter(([id]) => id !== lead.id)));
      if (res.row) cache.patchLead(res.row);
      notify(
        'info',
        earlier || res.reused ? `Linked “${lead.brand || 'the post'}” to the customer already made from it.` : `Created customer “${lead.brand}” in Kazi ERP.`,
      );
      cache.refresh();
    } else if (res.partial) {
      if (res.customerId) setMade((m) => ({ ...m, [lead.id]: res.customerId as string }));
      cache.refresh();
    }
    return res;
  }

  /**
   * The file is made from a fresh read of the email list, not from what the screen loaded minutes ago: its "Best email" column must not
   * offer an address a colleague has marked do-not-email since. If the fresh read fails nothing is shared.
   */
  async function share() {
    if (list.length === 0 || sharing.current) return;
    sharing.current = true;
    try {
      let fresh: LeadEmail[];
      try {
        fresh = await api.fetchEmails();
      } catch {
        notify('bad', "Couldn't read the email list just now, so nothing was shared. Try again.");
        return;
      }
      const { text } = leadsCsv(list, fresh);
      const ok = await shareCsv(text, `reddit_posts_${kathmanduDay()}.csv`);
      if (!ok) notify('warn', "Sharing isn't available on this device.");
    } catch {
      notify('bad', "The file couldn't be shared. Try again.");
    } finally {
      sharing.current = false;
    }
  }

  const header = (
    <View style={styles.header}>
      {banners}
      <StatGrid inset={false}>
        <StatTile label="New">
          <Text style={[styles.value, { color: stats.fresh > 0 ? theme.warningWashText : theme.textPrimary }]}>{num(stats.fresh)}</Text>
          <Text style={[styles.sub, { color: theme.textSecondary }]}>{stats.fresh > 0 ? 'not contacted yet' : 'everyone looked at'}</Text>
        </StatTile>
        <StatTile label="Last 24 hours">
          <Text style={[styles.value, { color: theme.textPrimary }]}>{num(stats.lastDay)}</Text>
          <Text style={[styles.sub, { color: theme.textSecondary }]}>{`${plural(stats.lastDay, 'post')} that look like leads`}</Text>
        </StatTile>
        <StatTile label="Following up">
          <Text style={[styles.value, { color: theme.textPrimary }]}>{num(stats.following)}</Text>
          <Text style={[styles.sub, { color: theme.textSecondary }]}>contacted or replied</Text>
        </StatTile>
        <StatTile label="Customers">
          <Text style={[styles.value, { color: theme.textPrimary }]}>{num(stats.customers)}</Text>
          <Text style={[styles.sub, { color: theme.textSecondary }]}>came from Reddit</Text>
        </StatTile>
      </StatGrid>
      <SearchField value={query} onChange={setQuery} placeholder="Search posts" />
      <FilterChips chips={chips} active={filter} onChange={setFilter} label="Status" />
      <View style={styles.listHead}>
        <Text style={[styles.count, { color: theme.textSecondary }]}>
          {narrowed ? `${num(list.length)} of ${num(counts.all)}` : `${num(counts.all)} ${plural(counts.all, 'post')}`}
        </Text>
        <Button label="Share CSV" variant="secondary" size="small" onPress={share} disabled={list.length === 0} />
      </View>
    </View>
  );

  const empty =
    leads.length === 0 ? (
      <View style={styles.empty}>
        <EmptyState
          icon="search"
          title="No posts yet"
          message={
            neverChecked
              ? 'The first check has not run yet. Press Check now to read the subreddits.'
              : 'No post has matched yet. Posts appear here as soon as one looks like somebody needing a manufacturer.'
          }
        />
        {canEdit ? <Button label="Check now" onPress={onCheck} loading={checking} /> : null}
      </View>
    ) : (
      <View style={styles.empty}>
        <EmptyState icon="search" title="No posts match" message="Nothing matches that search or filter." />
        <Button
          label="Show them all"
          variant="secondary"
          onPress={() => {
            setQuery('');
            setFilter('all');
          }}
        />
      </View>
    );

  return (
    <>
      <FlatList
        ref={listRef}
        data={list}
        keyExtractor={(l) => l.id}
        renderItem={({ item }) => <PostRow lead={item} emailCount={byLead.get(item.id)?.length ?? 0} now={now} onPress={openPost} />}
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={10}
        windowSize={7}
      />
      {open ? (
        <LeadSheet
          key={sheetKey}
          visible={sheetOpen}
          lead={open}
          saved={byLead.get(open.id) ?? []}
          known={known}
          now={now}
          canEdit={canEdit}
          canAddCustomer={canAddCustomer}
          customerMade={Boolean(made[open.id])}
          onSave={(draft, base) => saveLead(open, draft, base)}
          onAddCustomer={() => addCustomer(open)}
          onSavedEmails={(rows) => {
            cache.addEmails(rows);
            cache.refresh();
          }}
          onClose={closeSheet}
        />
      ) : null}
    </>
  );
}

function Gap() {
  return <View style={styles.gap} />;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 2, paddingBottom: 32 },
  header: { gap: 12, paddingBottom: 12 },
  gap: { height: 10 },
  value: { fontFamily: fontFamily.semibold, fontSize: 24, letterSpacing: -0.02 * 24 },
  sub: { fontFamily: fontFamily.regular, fontSize: 11.5 },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  count: { fontFamily: fontFamily.medium, fontSize: 12.5 },
  empty: { gap: 12 },
});
