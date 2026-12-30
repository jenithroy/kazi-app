import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ChoiceChips, EditorSection, EditorSheet, Field, GhostAction } from '@/components/ui/editor-kit';
import { isWebLink, kindLabel, kindOf, normalizeWebsite, timeAgo } from '@/data/reddit-leads/rules';
import type { EmailDraft, LeadEmail, RedditLead, WriteResult } from '@/data/reddit-leads/types';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

import { Fact, Hint, LinkText, Notice, useTell } from './common';

const SOCIAL: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', pinterest: 'Pinterest', linkedin: 'LinkedIn' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const YES = 'Yes';
const NO = 'Do not email';

const dayText = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

export interface EmailSheetProps {
  visible: boolean;
  email: LeadEmail;
  /** The Reddit post this address was found for, if it is still on the list. */
  lead: RedditLead | null;
  now: number;
  canEdit: boolean;
  onSave: (draft: EmailDraft, base: EmailDraft) => Promise<WriteResult<LeadEmail>>;
  /** Asks the screen to confirm and remove; the screen closes this sheet first. */
  onRemove: () => void;
  onClose: () => void;
}

/**
 * One address on the email list: its brand, website and note, and whether the team may email it. "Do not email" is how somebody who asked
 * to be left alone is remembered: such an address is never in the spreadsheet. The address itself cannot be edited (a typo is a new
 * address: remove this one and find it again). As on a post, a change is a difference from what the sheet showed when it was opened, and
 * a refused save is told just above the Save bar (or as a toast if the sheet was swiped away meanwhile).
 */
export function EmailSheet({ visible, email, lead, now, canEdit, onSave, onRemove, onClose }: EmailSheetProps) {
  const theme = useTheme();
  const tell = useTell(visible);
  // What the sheet showed when it was opened: set once, never updated (a state, not a ref, so drawing never reads a ref).
  const [base] = useState<EmailDraft>(() => ({ brand: email.brand, website: email.website, note: email.note, doNotEmail: email.doNotEmail }));
  const [brand, setBrand] = useState(email.brand);
  const [website, setWebsite] = useState(email.website);
  const [note, setNote] = useState(email.note);
  const [mayEmail, setMayEmail] = useState(email.doNotEmail ? NO : YES);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const dirty = brand !== base.brand || website !== base.website || note !== base.note || (mayEmail === NO) !== base.doNotEmail;
  const socials = Object.entries(email.socials ?? {}).filter(([, v]) => isWebLink(v));

  async function save() {
    if (saving) return;
    setSaving(true);
    setMsg('');
    const changed = website !== base.website;
    const site = changed ? normalizeWebsite(website) : website;
    if (site === null) {
      setMsg("That doesn't look like a website address. Use something like brand.com.");
      setSaving(false);
      return;
    }
    const res = await onSave({ brand, website: site, note, doNotEmail: mayEmail === NO }, base);
    setSaving(false);
    if (res.ok) onClose();
    else tell(setMsg, res.message ?? 'Not saved.');
  }

  return (
    <EditorSheet
      visible={visible}
      title={email.email}
      dirty={dirty}
      saving={saving}
      readOnly={!canEdit}
      readOnlyNote="You can read the email list but not change it. Ask an admin for Edit on Reddit Leads."
      saveLabel="Save changes"
      onClose={onClose}
      onDiscard={onClose}
      onSave={save}
    >
      <EditorSection label="Can we email this address?">
        <ChoiceChips
          options={[YES, NO]}
          value={mayEmail}
          onChange={(v) => {
            if (v) setMayEmail(v); // a second tap on the chosen one would clear it
          }}
          editable={canEdit}
          hint={mayEmail === NO ? 'Left out of every download. Use this for anyone who asked to be left alone.' : undefined}
        />
      </EditorSection>

      <EditorSection label="The brand">
        <Field label="Brand name" value={brand} onChange={setBrand} placeholder="Who are they?" editable={canEdit} autoCapitalize="words" maxLength={120} />
        <Field label="Website" value={website} onChange={setWebsite} placeholder="brand.com" editable={canEdit} keyboardType="url" autoCapitalize="none" maxLength={300} />
        <Field label="Note" value={note} onChange={setNote} placeholder="Anything worth remembering about this address" editable={canEdit} multiline lines={3} maxLength={1000} />
      </EditorSection>

      <EditorSection label="Where it came from">
        <Fact label="Type">{kindLabel(kindOf(email))}</Fact>
        <Fact label="On the brand's own domain">{email.sameDomain ? 'Yes' : 'No'}</Fact>
        <Fact label="Found">{`${dayText(email.foundAt)} · ${timeAgo(email.foundAt, now)}`}</Fact>
        <Fact label="Where">{email.sourceUrl ? <LinkText url={email.sourceUrl} label="The page it was on" /> : 'Added by hand'}</Fact>
        <Fact label="From the Reddit post">{lead ? <LinkText url={lead.url} label={`r/${lead.subreddit}`} /> : '—'}</Fact>
        {email.doNotEmail ? (
          <Hint>It stays on the list on purpose, so nobody offers it again. To remove it, first change it to “Yes” and save.</Hint>
        ) : null}
        {socials.length > 0 ? (
          <View style={styles.socials}>
            <Text style={[styles.socialsLabel, { color: theme.textSecondary }]}>Also on</Text>
            {socials.map(([net, link]) => (
              <LinkText key={net} url={link} label={SOCIAL[net] ?? net} />
            ))}
          </View>
        ) : null}
      </EditorSection>

      {canEdit && !email.doNotEmail ? <GhostAction label="Remove from the list" icon="trash-2" tone="danger" onPress={onRemove} /> : null}

      {/* last, so it sits right above the Save bar: that is where the person is looking after pressing Save */}
      {msg ? <Notice tone="bad">{msg}</Notice> : null}
    </EditorSheet>
  );
}

const styles = StyleSheet.create({
  socials: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 2 },
  socialsLabel: { fontFamily: fontFamily.medium, fontSize: 12 },
});
