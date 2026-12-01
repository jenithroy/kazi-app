import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { useToast } from '@/components/toast/toast-provider';
import { Button } from '@/components/ui/button';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { SearchField } from '@/components/ui/search-field';
import { StatGrid, StatTile } from '@/components/ui/stat-grid';
import { Switch } from '@/components/ui/switch';
import * as api from '@/data/reddit-leads/api';
import { useRedditCache } from '@/data/reddit-leads/hooks';
import { emailStats, emailsCsv, kathmanduDay, kindOf, num, plural, searchEmails } from '@/data/reddit-leads/rules';
import { shareCsv } from '@/data/reddit-leads/share-csv';
import type { EmailDraft, LeadEmail } from '@/data/reddit-leads/types';
import { fontFamily } from '@/theme';
import { useScrollTop } from '@/lib/use-scroll-top';
import { useTheme } from '@/theme/theme-provider';

import { Hint } from './common';
import { EmailRow } from './email-row';
import { EmailSheet } from './email-sheet';
import { FinderSheet } from './finder-sheet';
import type { TabProps } from './posts-tab';

type KindFilter = 'any' | 'role' | 'named' | 'free' | 'no';

/** How long one sheet is given to slide away before the next is shown over the same spot (a modal shown while another is still leaving can be dropped). */
const MODAL_GAP_MS = 260;

const CHIPS: { id: KindFilter; label: string }[] = [
  { id: 'any', label: 'All' },
  { id: 'role', label: 'Company address' },
  { id: 'named', label: 'Named' },
  { id: 'free', label: 'Gmail-type' },
  { id: 'no', label: 'Do not email' },
];

/**
 * Email list: the team's addresses, for email marketing. Four short tiles count it (addresses, on the brand's own domain, marked
 * do-not-email, added this week); under them a search and a type filter, then the addresses, whose rows open that address's sheet.
 * "Find from a website" reads a brand's public contact pages for more; "Share CSV" hands the list to an email tool.
 *
 * What the file leaves out, said every time it is made: an address marked do-not-email (always), and a Gmail-type address unless the switch
 * includes them (such an address is often a person, not a company). Each row of the file says where the address was found and when.
 * Nobody is emailed from here.
 */
export function EmailsTab({ banners, leads, emails, canEdit, now, notify }: TabProps) {
  const theme = useTheme();
  const toast = useToast();
  const cache = useRedditCache();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<KindFilter>('any');
  const [includeFree, setIncludeFree] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheetKey, setSheetKey] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [finderOpen, setFinderOpen] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null); // the address being asked about removing
  const [removing, setRemoving] = useState(false);
  const sharing = useRef(false); // a second press in the same instant must not start a second read
  // `any` lets this list's row type through `useScrollTop`, which takes any list
  const listRef = useScrollTop<FlatList<any>>(filter);

  const stats = useMemo(() => emailStats(emails, now), [emails, now]);
  const known = useMemo(() => new Map(emails.map((e) => [e.email, e])), [emails]);
  const leadById = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const searched = useMemo(() => searchEmails(emails, query), [emails, query]);
  const list = useMemo(
    () =>
      searched.filter((e) => {
        if (filter === 'any') return true;
        if (filter === 'no') return e.doNotEmail;
        return kindOf(e) === filter;
      }),
    [searched, filter],
  );
  const chips = useMemo(
    () =>
      CHIPS.map((c) => ({
        ...c,
        count: c.id === 'any' ? emails.length : c.id === 'no' ? stats.flagged : emails.filter((e) => kindOf(e) === c.id).length,
      })),
    [emails, stats.flagged],
  );
  const open = openId ? (emails.find((e) => e.id === openId) ?? null) : null;
  const pending = pendingId ? (emails.find((e) => e.id === pendingId) ?? null) : null;
  const narrowed = Boolean(query.trim()) || filter !== 'any';

  const openEmail = useCallback((email: LeadEmail) => {
    setOpenId(email.id);
    setSheetKey((k) => k + 1);
    setSheetOpen(true);
  }, []);
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  async function saveEmail(email: LeadEmail, draft: EmailDraft, base: EmailDraft) {
    const res = await api.updateEmail(email, draft, base);
    if (res.ok) {
      if (res.row && res.row !== email) cache.patchEmail(res.row);
      cache.refresh();
      toast.show({ message: 'Saved', tone: 'ok' });
    }
    return res;
  }

  // The remove confirmation cannot sit on top of the sheet's own modal, and a second modal shown while the first is still sliding away can
  // be dropped (iOS), so asking closes the sheet and shows the confirmation once it has gone. Cancelling puts the sheet back the same way,
  // exactly as it was (the same key, so anything typed is still there).
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const t = timer;
    return () => {
      if (t.current) clearTimeout(t.current);
    };
  }, []);
  const after = (ms: number, fn: () => void) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };
  const askRemove = () => {
    if (!open) return;
    const id = open.id;
    setSheetOpen(false);
    after(MODAL_GAP_MS, () => setPendingId(id));
  };
  const cancelRemove = () => {
    setPendingId(null);
    after(MODAL_GAP_MS, () => setSheetOpen(true));
  };
  async function confirmRemove() {
    if (!pending || removing) return;
    setRemoving(true);
    const res = await api.removeEmail(pending);
    setRemoving(false);
    setPendingId(null);
    if (res.ok) {
      cache.dropEmail(pending.id);
      cache.refresh();
      toast.show({ message: `${pending.email} removed`, tone: 'ok' });
    } else {
      // Say why where it can be seen (the sheet is closed, so a toast is not behind anything), and look again: the likeliest reason is that a
      // colleague has marked it do-not-email since this list was read, and the list should now show that.
      cache.refresh();
      toast.show({ message: res.message ?? 'Not removed.', tone: 'bad', durationMs: 6000 });
    }
  }

  /**
   * The file is made from a fresh read of the list, not from what the screen loaded minutes ago: an address a colleague marked
   * do-not-email in the meantime must not be in it. It holds the addresses that are on screen now (so a narrowed list is shared narrowed);
   * if the fresh read fails nothing is shared, rather than a file that might be out of date.
   */
  async function share() {
    if (sharing.current) return;
    sharing.current = true;
    try {
      let fresh: LeadEmail[];
      try {
        fresh = await api.fetchEmails();
      } catch {
        notify('bad', "Couldn't read the list just now, so nothing was shared. Try again.");
        return;
      }
      const shown = new Set(list.map((e) => e.id));
      const out = emailsCsv(fresh.filter((e) => shown.has(e.id)), leads, { includeFree });
      if (out.count === 0) {
        notify('warn', 'Nothing to share: every address shown is left out (do-not-email, or Gmail-type with the switch off).');
        return;
      }
      const ok = await shareCsv(out.text, `email_list_${kathmanduDay()}.csv`);
      if (!ok) {
        notify('warn', "Sharing isn't available on this device.");
        return;
      }
      const left = [
        out.skippedFlagged ? `${out.skippedFlagged} marked do-not-email` : '',
        out.skippedFree ? `${out.skippedFree} Gmail-type` : '',
      ].filter(Boolean);
      notify('info', `Shared ${out.count} ${plural(out.count, 'address', 'addresses')}${left.length ? `. Left out: ${left.join(' and ')}.` : '.'}`);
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
        <StatTile label="Addresses">
          <Text style={[styles.value, { color: theme.textPrimary }]}>{num(stats.total)}</Text>
          <Text style={[styles.sub, { color: theme.textSecondary }]}>on the list</Text>
        </StatTile>
        <StatTile label="Own domain">
          <Text style={[styles.value, { color: theme.textPrimary }]}>{num(stats.own)}</Text>
          <Text style={[styles.sub, { color: theme.textSecondary }]}>on the brand&apos;s own site</Text>
        </StatTile>
        <StatTile label="Do not email">
          <Text style={[styles.value, { color: stats.flagged > 0 ? theme.warningWashText : theme.textPrimary }]}>{num(stats.flagged)}</Text>
          <Text style={[styles.sub, { color: theme.textSecondary }]}>never in the file</Text>
        </StatTile>
        <StatTile label="This week">
          <Text style={[styles.value, { color: theme.textPrimary }]}>{num(stats.week)}</Text>
          <Text style={[styles.sub, { color: theme.textSecondary }]}>found in the last 7 days</Text>
        </StatTile>
      </StatGrid>
      <SearchField value={query} onChange={setQuery} placeholder="Search addresses" />
      <FilterChips chips={chips} active={filter} onChange={setFilter} label="Type" />
      <View style={styles.actions}>
        <Button label="Find from a website" variant="secondary" size="small" onPress={() => setFinderOpen(true)} disabled={!canEdit} style={styles.action} />
        <Button label="Share CSV" size="small" onPress={share} disabled={list.length === 0} style={styles.action} />
      </View>
      <View style={styles.switchRow}>
        <View style={styles.switchText}>
          <Text style={[styles.switchLabel, { color: theme.textPrimary }]}>Include Gmail-type addresses in the file</Text>
          <Hint>Often a person, not a company, so they are left out unless this is on.</Hint>
        </View>
        <Switch value={includeFree} onValueChange={() => setIncludeFree((v) => !v)} />
      </View>
      <Text style={[styles.count, { color: theme.textSecondary }]}>
        {narrowed ? `${num(list.length)} of ${num(emails.length)}` : `${num(emails.length)} ${plural(emails.length, 'address', 'addresses')}`}
      </Text>
    </View>
  );

  const empty =
    emails.length === 0 ? (
      <EmptyState icon="mail" title="No address saved yet" message="Open a post and press Find emails, or use Find from a website." />
    ) : (
      <View style={styles.emptyWrap}>
        <EmptyState icon="mail" title="No addresses match" message="Nothing matches that search or filter." />
        <Button
          label="Show them all"
          variant="secondary"
          onPress={() => {
            setQuery('');
            setFilter('any');
          }}
        />
      </View>
    );

  return (
    <>
      <FlatList
        ref={listRef}
        data={list}
        keyExtractor={(e) => e.id}
        renderItem={({ item }) => <EmailRow email={item} now={now} onPress={openEmail} />}
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        windowSize={7}
      />
      {open ? (
        <EmailSheet
          key={sheetKey}
          visible={sheetOpen}
          email={open}
          lead={open.leadId ? (leadById.get(open.leadId) ?? null) : null}
          now={now}
          canEdit={canEdit}
          onSave={(draft, base) => saveEmail(open, draft, base)}
          onRemove={askRemove}
          onClose={closeSheet}
        />
      ) : null}
      <FinderSheet
        visible={finderOpen}
        known={known}
        canEdit={canEdit}
        onSaved={(rows) => {
          cache.addEmails(rows);
          cache.refresh();
        }}
        onClose={() => setFinderOpen(false)}
      />
      <ConfirmSheet
        visible={Boolean(pending)}
        title={`Remove ${pending?.email ?? 'this address'}?`}
        body="It leaves the list. Nothing else is touched."
        confirmLabel="Remove"
        busy={removing}
        onCancel={cancelRemove}
        onConfirm={confirmRemove}
      />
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
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  switchText: { flex: 1, gap: 2 },
  switchLabel: { fontFamily: fontFamily.semibold, fontSize: 13.5 },
  count: { fontFamily: fontFamily.medium, fontSize: 12.5 },
  emptyWrap: { gap: 12 },
});
