import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import { useToast } from '@/components/toast/toast-provider';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon, type IconName } from '@/components/ui/icon';
import { isBlocked, ScreenGate } from '@/components/ui/screen-gate';
import { ScreenHeader } from '@/components/ui/screen-header';
import { Spinner } from '@/components/ui/spinner';
import { TabStrip } from '@/components/ui/tab-strip';
import * as api from '@/data/reddit-leads/api';
import { useLeadEmails, useRedditCache, useRedditLeads, useRedditSettings } from '@/data/reddit-leads/hooks';
import { checkLine, NOT_SET_UP, plural, tableMissing, timeAgo } from '@/data/reddit-leads/rules';
import type { SettingsDraft } from '@/data/reddit-leads/types';
import { useTheme } from '@/theme/theme-provider';

import { Notice, useNow, type NoticeTone } from './common';
import { EmailsTab } from './emails-tab';
import { PostsTab } from './posts-tab';
import { SettingsSheet } from './settings-sheet';

type TabId = 'posts' | 'emails';

/** A failed read keeps its first cause in `cause`; the message on top is the one fit for a person. */
const missingTable = (error: unknown): boolean => tableMissing(error) || tableMissing((error as { cause?: unknown } | null)?.cause);

function HeaderButton({ icon, label, onPress, disabled, busy, accent }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; busy?: boolean; accent?: boolean }) {
  const theme = useTheme();
  const bg = accent ? theme.accent : theme.surface;
  const fg = accent ? theme.accentText : theme.textPrimary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled), busy: Boolean(busy) }}
      style={[styles.headButton, { backgroundColor: bg, boxShadow: theme.shadows.card, opacity: disabled && !busy ? 0.5 : 1 }]}
    >
      {busy ? <Spinner size={16} color={fg} /> : <Icon name={icon} size={17} color={fg} />}
    </Pressable>
  );
}

/**
 * Reddit Leads, on the phone: the same page as the website's Marketing > Reddit Leads. People on Reddit who say they are looking for a
 * clothing manufacturer (or private label, or a first production run) are leads. A check reads the subreddits on the team's list (every
 * 30 minutes on the server, or "Check now"), keeps the posts that score as somebody needing a maker, and adds them here. The team replies
 * to them on Reddit and, for the email marketing, finds each brand's public contact address on its own website (the email finder) and
 * keeps it on the list. Nobody is emailed from here: the list is shared as a spreadsheet for the email tool.
 *
 * No permission of its own: whoever has the Marketing section sees it, and edits it with Edit on Marketing. The rules are in
 * `data/reddit-leads/rules.ts`, every write in `supabase-write.ts`, the server calls in `worker-api.ts`.
 */
export function RedditLeadsScreen() {
  const theme = useTheme();
  const toast = useToast();
  const { can, canView } = useAuth();
  const cache = useRedditCache();
  const canEdit = can('marketing');
  const canAddCustomer = can('customers');

  const leadsQuery = useRedditLeads();
  const emailsQuery = useLeadEmails();
  const settingsQuery = useRedditSettings();
  const now = useNow();

  const [tab, setTab] = useState<TabId>('posts');
  const [notice, setNotice] = useState<{ tone: NoticeTone; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const checkOnce = useRef(false); // a second press in the same instant must not start a second check
  const [settingsKey, setSettingsKey] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Look again when the app comes back to the front, so a check that ran on the server shows without a reload.
  const lastLook = useRef(0);
  useEffect(() => {
    if (leadsQuery.dataUpdatedAt) lastLook.current = leadsQuery.dataUpdatedAt;
  }, [leadsQuery.dataUpdatedAt]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - lastLook.current > 60_000) {
        lastLook.current = Date.now();
        cache.refresh();
      }
    });
    return () => sub.remove();
  }, [cache]);

  const header = <ScreenHeader title="Reddit leads" />;

  if (!canView('marketing')) {
    return (
      <View style={styles.flex}>
        {header}
        <View style={styles.body}>
          <EmptyState icon="lock" title="No access" message="Reddit leads is part of Marketing. Ask an admin for access to the Marketing section." />
        </View>
      </View>
    );
  }
  if (leadsQuery.isError && leadsQuery.data === undefined && missingTable(leadsQuery.error)) {
    return (
      <View style={styles.flex}>
        {header}
        <View style={styles.body}>
          <EmptyState icon="database" title="Not set up yet" message={NOT_SET_UP} />
        </View>
      </View>
    );
  }
  if (isBlocked(leadsQuery) || !leadsQuery.data) return <ScreenGate queries={[leadsQuery]} header={header} />;

  const leads = leadsQuery.data;
  const emails = emailsQuery.data ?? [];
  const settings = settingsQuery.data ?? null;
  const emailsLost = emailsQuery.isError && emailsQuery.data === undefined;
  const settingsLost = settingsQuery.isError && settingsQuery.data === undefined;
  const subs = settings?.subreddits.length ?? 0;
  const subtitle = [
    settingsLost ? "Couldn't read the settings" : subs ? `${subs} ${plural(subs, 'subreddit')}` : 'No subreddits set',
    settingsLost ? '' : checking ? 'Checking…' : checkLine(settings, now),
  ]
    .filter(Boolean)
    .join(' · ');

  const notify = (tone: NoticeTone, text: string) => setNotice(text ? { tone, text } : null);

  async function check() {
    if (checkOnce.current) return;
    checkOnce.current = true;
    setChecking(true);
    setNotice(null);
    const res = await api.checkNow();
    checkOnce.current = false;
    setChecking(false);
    if (!res.ok || !res.res) {
      setNotice({ tone: 'bad', text: res.message ?? 'The check failed.' });
      return;
    }
    const r = res.res;
    if (r.throttled) {
      setNotice({ tone: 'info', text: 'It was checked a moment ago. Give it a minute before checking again.' });
      return;
    }
    const said =
      r.subreddits === 0
        ? 'There are no subreddits on the list to read.'
        : `Read ${r.subreddits} ${plural(r.subreddits, 'subreddit')}: ${r.fetched} ${plural(r.fetched, 'post')} looked at, ${r.saved} new ${plural(r.saved, 'lead')} added.`;
    const lost = r.errors?.length ? ` Could not finish: ${r.errors.join('; ')}.` : '';
    const more = r.notes?.length ? ` ${r.notes.join('; ')}.` : '';
    setNotice({ tone: !r.ok ? 'bad' : r.errors?.length || r.notes?.length ? 'warn' : 'info', text: said + lost + more });
    cache.refresh();
  }

  async function saveWhatToLookFor(draft: SettingsDraft, base: SettingsDraft) {
    const res = await api.saveSettings(draft, base);
    if (res.ok) {
      setNotice({ tone: 'info', text: 'Saved. It applies from the next check.' });
      cache.refresh();
      toast.show({ message: 'Saved', tone: 'ok' });
    }
    return res;
  }

  const lastChecked = settings?.lastCheckedAt ? Date.parse(settings.lastCheckedAt) : NaN;
  const staleCheck = Number.isFinite(lastChecked) && settings?.lastStatus !== 'failed' && now - lastChecked > 3 * 3600 * 1000;

  const banners = (
    <>
      {!canEdit ? <Notice>You can see Reddit leads but not change them. Ask an admin for Edit on Marketing.</Notice> : null}
      {settings?.lastStatus === 'failed' ? (
        <Notice tone="bad">{`The last check could not read Reddit${settings.lastError ? ` (${settings.lastError})` : ''}. It tries again every 30 minutes. The posts below are from earlier checks.`}</Notice>
      ) : null}
      {settings?.lastStatus === 'partial' && settings.lastError ? <Notice tone="warn">{`The last check could not read everything: ${settings.lastError}`}</Notice> : null}
      {staleCheck && settings?.lastCheckedAt ? (
        <Notice tone="warn">{`The last check was ${timeAgo(settings.lastCheckedAt, now)}. It should run every 30 minutes, so the server's schedule may not be running. Ask whoever looks after the website, or press Check now.`}</Notice>
      ) : null}
      {emailsLost ? (
        <Notice tone="warn" action={{ label: 'Try again', onPress: () => void emailsQuery.refetch() }}>
          The email list could not be read just now.
        </Notice>
      ) : null}
      {leadsQuery.isError ? (
        <Notice tone="warn" action={{ label: leadsQuery.isFetching ? 'Trying…' : 'Try again', onPress: () => void leadsQuery.refetch(), disabled: leadsQuery.isFetching }}>
          Could not refresh just now. This is what was loaded last.
        </Notice>
      ) : null}
      {notice ? (
        <Notice tone={notice.tone} action={{ label: 'Dismiss', onPress: () => setNotice(null) }}>
          {notice.text}
        </Notice>
      ) : null}
    </>
  );

  const tabProps = { banners, leads, emails, settings, canEdit, canAddCustomer, now, checking, onCheck: check, notify };

  return (
    <View style={[styles.flex, { backgroundColor: theme.screen }]}>
      <ScreenHeader
        title="Reddit leads"
        subtitle={subtitle}
        rightSlot={
          <View style={styles.headActions}>
            <HeaderButton
              icon="sliders"
              label="What to look for"
              disabled={!settings}
              onPress={() => {
                setSettingsKey((k) => k + 1);
                setSettingsOpen(true);
              }}
            />
            <HeaderButton icon="refresh-cw" label={checking ? 'Checking' : 'Check now'} accent busy={checking} disabled={checking || !canEdit} onPress={check} />
          </View>
        }
      />
      <TabStrip
        tabs={[
          { id: 'posts', label: 'Posts', count: leads.length },
          { id: 'emails', label: 'Email list', count: emails.length },
        ]}
        active={tab}
        onChange={setTab}
        title="Reddit leads"
      />
      {tab === 'posts' ? <PostsTab {...tabProps} /> : <EmailsTab {...tabProps} />}

      {settings && settingsKey > 0 ? (
        <SettingsSheet key={settingsKey} visible={settingsOpen} settings={settings} canEdit={canEdit} onSave={saveWhatToLookFor} onClose={() => setSettingsOpen(false)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: 20 },
  headActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headButton: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
