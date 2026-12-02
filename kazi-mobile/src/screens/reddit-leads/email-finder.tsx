import { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/editor-kit';
import { Icon } from '@/components/ui/icon';
import * as api from '@/data/reddit-leads/api';
import { brandFromSite, domainOf, kindLabel, normalizeWebsite, plural } from '@/data/reddit-leads/rules';
import type { FinderResult, LeadEmail, SaveEmailsReport } from '@/data/reddit-leads/types';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

import { Hint, LinkText, Notice, Tag } from './common';

const SOCIAL: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', pinterest: 'Pinterest', linkedin: 'LinkedIn' };
const NO_KNOWN = new Map<string, LeadEmail>();

export interface EmailFinderProps {
  initialUrl?: string;
  brand?: string;
  leadId?: string | null;
  /** The addresses already on the list, by address: they are shown as such and never saved again. */
  known?: Map<string, LeadEmail>;
  canEdit: boolean;
  /** Called with the rows a save just added, so the list can show them at once. */
  onSaved?: (rows: LeadEmail[]) => void;
}

/**
 * The email finder: type a brand's website, read its public contact pages, and save the addresses worth keeping to the team's list.
 *
 * It asks the website's server, which reads at most the home page and two contact or about pages of that one site, obeys its robots.txt,
 * and answers with the addresses the site shows, what kind each is, and its social links. Nothing is searched on Google, Facebook or
 * Instagram. Nothing is saved until "Save", and an address already on the list is shown as such and never overwritten (it may be marked
 * do-not-email). Only addresses on the brand's own domain start ticked: a Gmail-type address is often a person, and needs more care.
 */
export function EmailFinder({ initialUrl = '', brand = '', leadId = null, known = NO_KNOWN, canEdit, onSaved }: EmailFinderProps) {
  const theme = useTheme();
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState<FinderResult | null>(null);
  const [pick, setPick] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [report, setReport] = useState<SaveEmailsReport | null>(null);
  const running = useRef(false); // a second press in the same instant must not start a second read

  const fresh = useMemo(() => (found?.emails ?? []).filter((e) => !known.has(e.email)), [found, known]);
  const chosen = fresh.filter((e) => pick.has(e.email));

  async function find() {
    if (running.current) return;
    const site = normalizeWebsite(url);
    if (!site) {
      setError(site === '' ? "Type the website's address first." : "That doesn't look like a website address.");
      return;
    }
    running.current = true;
    setBusy(true);
    setError('');
    setReport(null);
    setFound(null);
    const res = await api.findEmails(site);
    running.current = false;
    setBusy(false);
    if (!res.ok || !res.res) {
      setError(res.message ?? "That didn't work. Try again.");
      return;
    }
    setUrl(site);
    setFound(res.res);
    // only an address on the brand's own domain starts ticked: one from another domain on its page ("site by a studio", a cookie
    // vendor) or a free mailbox is for a person to decide on
    setPick(new Set(res.res.emails.filter((e) => e.ownDomain && e.kind !== 'free' && !known.has(e.email)).map((e) => e.email)));
  }

  const toggle = (email: string) =>
    setPick((p) => {
      const n = new Set(p);
      if (n.has(email)) n.delete(email);
      else n.add(email);
      return n;
    });

  async function save() {
    if (saving || chosen.length === 0 || !found) return;
    setSaving(true);
    const out = await api.saveEmails(chosen, { brand: brand || brandFromSite(found.site), website: found.site, leadId, socials: found.socials ?? {} });
    setSaving(false);
    setReport(out);
    if (out.saved.length) {
      onSaved?.(out.saved);
      setPick((p) => {
        const n = new Set(p);
        out.saved.forEach((r) => n.delete(r.email));
        return n;
      });
    }
  }

  const socials = Object.entries(found?.socials ?? {});

  return (
    <View style={styles.wrap}>
      <Field
        label="Brand's website"
        value={url}
        onChange={(v) => {
          setUrl(v);
          setError('');
        }}
        placeholder="brand.com"
        keyboardType="url"
        autoCapitalize="none"
        editable={canEdit}
      />
      <Button label="Find emails" variant="secondary" size="small" onPress={find} loading={busy} disabled={!canEdit} />
      <Hint>Reads the home page and up to two contact pages of this one site. Nothing is searched on Google or social networks.</Hint>

      {error ? <Notice tone="bad">{error}</Notice> : null}
      {busy ? <Hint>{`Reading ${domainOf(normalizeWebsite(url) || url) || 'the site'}…`}</Hint> : null}

      {found && !busy ? (
        <View style={styles.out}>
          <View style={styles.head}>
            <Text style={[styles.headSite, { color: theme.textPrimary }]} numberOfLines={1}>
              {domainOf(found.site) || found.host}
            </Text>
            <Text style={[styles.headNote, { color: theme.textSecondary }]}>
              {found.ok ? `${found.pages.length} ${plural(found.pages.length, 'page')} read` : 'not read'}
            </Text>
          </View>
          {!found.ok ? <Notice tone="bad">{found.message ?? 'That site could not be read.'}</Notice> : null}
          {found.ok && found.emails.length === 0 ? <Hint>{found.message || 'No public email address found.'}</Hint> : null}
          {found.robotsBlocked && found.ok ? <Hint>Some pages were skipped because the site asks robots not to read them.</Hint> : null}

          {found.emails.map((e) => {
            const on = known.has(e.email);
            const flagged = on && known.get(e.email)?.doNotEmail;
            const checked = !on && pick.has(e.email);
            const blocked = on || !canEdit;
            return (
              <Pressable
                key={e.email}
                disabled={blocked}
                onPress={() => toggle(e.email)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked, disabled: blocked }}
                accessibilityLabel={e.email}
                style={[styles.mail, { backgroundColor: theme.surface, borderColor: checked ? theme.selectedBorder : theme.border, opacity: on ? 0.7 : 1 }]}
              >
                <Icon name={checked ? 'check-square' : 'square'} size={20} color={checked ? theme.accent : theme.textSecondary} />
                <View style={styles.mailBody}>
                  <Text style={[styles.mailAddress, { color: theme.textPrimary }]} numberOfLines={1}>
                    {e.email}
                  </Text>
                  <Text style={[styles.mailKind, { color: theme.textSecondary }]}>
                    {kindLabel(e.kind)}
                    {e.ownDomain ? " · on the brand's own domain" : ''}
                  </Text>
                  <View style={styles.mailTags}>
                    {on ? <Tag tone={flagged ? 'bad' : 'good'} label={flagged ? 'Do not email' : 'On the list'} /> : null}
                    {!on && e.kind === 'free' ? <Tag label="Gmail-type" /> : null}
                    {!on && e.kind !== 'free' && !e.ownDomain ? <Tag tone="warn" label="Other domain" /> : null}
                    {e.source ? <LinkText url={e.source} label="where found" /> : null}
                  </View>
                </View>
              </Pressable>
            );
          })}

          {socials.length > 0 ? (
            <View style={styles.socials}>
              <Text style={[styles.socialsLabel, { color: theme.textSecondary }]}>Also on</Text>
              {socials.map(([net, link]) => (
                <LinkText key={net} url={link} label={SOCIAL[net] ?? net} />
              ))}
            </View>
          ) : null}

          {fresh.length > 0 ? (
            <Button
              label={saving ? 'Saving…' : chosen.length === 0 ? 'Tick an address to save' : `Save ${chosen.length} to the email list`}
              onPress={save}
              loading={saving}
              disabled={chosen.length === 0 || !canEdit}
            />
          ) : null}
        </View>
      ) : null}

      {report ? (
        <Notice tone={report.failed.length ? 'bad' : 'info'}>
          {report.saved.length > 0 ? `Saved ${report.saved.length} ${plural(report.saved.length, 'address', 'addresses')} to the email list. ` : ''}
          {report.duplicates.length > 0 ? `${report.duplicates.length} ${plural(report.duplicates.length, 'was', 'were')} already on it. ` : ''}
          {report.failed.length > 0 ? `${report.failed.length} could not be saved: ${report.failed[0].message}` : ''}
        </Notice>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  out: { gap: 9 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  headSite: { flex: 1, fontFamily: fontFamily.semibold, fontSize: 14 },
  headNote: { fontFamily: fontFamily.medium, fontSize: 12 },
  mail: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, borderRadius: 14, borderWidth: 1, padding: 12 },
  mailBody: { flex: 1, gap: 3, minWidth: 0 },
  mailAddress: { fontFamily: fontFamily.semibold, fontSize: 14 },
  mailKind: { fontFamily: fontFamily.regular, fontSize: 12 },
  mailTags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 2 },
  socials: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  socialsLabel: { fontFamily: fontFamily.medium, fontSize: 12 },
});
