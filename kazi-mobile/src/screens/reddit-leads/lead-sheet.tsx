import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { ChoiceChips, EditorSection, EditorSheet, Field } from '@/components/ui/editor-kit';
import { kindLabel, kindOf, leadStatus, matchTier, normalizeWebsite, STATUSES, statusMeta, timeAgo } from '@/data/reddit-leads/rules';
import type { CustomerResult, LeadDraft, LeadEmail, LeadStatus, RedditLead, WriteResult } from '@/data/reddit-leads/types';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

import { Hint, Notice, openLink, Tag, useTell } from './common';
import { EmailFinder } from './email-finder';

export interface LeadSheetProps {
  visible: boolean;
  lead: RedditLead;
  /** The addresses already saved against this post. */
  saved: LeadEmail[];
  /** Every address on the list, by address (the finder shows the ones it already has). */
  known: Map<string, LeadEmail>;
  now: number;
  canEdit: boolean;
  /** Making a customer needs the Customers section as well as Marketing. */
  canAddCustomer: boolean;
  /** A customer was already created from this post whose link to it could not be saved: the button then only retries the link. */
  customerMade: boolean;
  onSave: (draft: LeadDraft, base: LeadDraft) => Promise<WriteResult<RedditLead>>;
  onAddCustomer: () => Promise<CustomerResult>;
  onSavedEmails: (rows: LeadEmail[]) => void;
  onClose: () => void;
}

const LABELS = STATUSES.map((s) => s.label);

/**
 * One Reddit post, opened from the list: what was posted, a link to read it all on Reddit, its status, who the brand is and where its
 * website is, the team's notes, "Add as customer", and the email finder for that brand's website with the addresses already saved.
 *
 * Save writes the status, brand, website and notes, read back. Finding and saving addresses is its own button in the finder and does not
 * wait for Save. A change is a difference from what the sheet showed WHEN IT WAS OPENED, not from the latest row: the list looks again
 * every few minutes, and a colleague's change that arrives under an open sheet must not be written back over as if it were this person's.
 * "Add as customer" needs the Customers section and a brand name, and cannot be pressed twice into two customers.
 *
 * A failure is told where it was caused: a refused save just above the Save bar (the sheet is a long scroll and Save is at its foot), a
 * refused customer under the Add button, and as a toast if the sheet was swiped away meanwhile.
 */
export function LeadSheet({
  visible, lead, saved, known, now, canEdit, canAddCustomer, customerMade, onSave, onAddCustomer, onSavedEmails, onClose,
}: LeadSheetProps) {
  const theme = useTheme();
  const tell = useTell(visible);
  const startStatus = leadStatus(lead);
  // What the sheet showed when it was opened: set once, never updated (a state, not a ref, so drawing never reads a ref).
  const [base] = useState<LeadDraft>(() => ({ status: startStatus, brand: lead.brand, website: lead.website, notes: lead.notes }));
  const [status, setStatus] = useState<LeadStatus>(startStatus);
  const [brand, setBrand] = useState(lead.brand);
  const [website, setWebsite] = useState(lead.website);
  const [notes, setNotes] = useState(lead.notes);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState(''); // a refused save
  const [customerMsg, setCustomerMsg] = useState(''); // a refused customer
  const once = useRef(false); // a second press in the same instant must not get past the first (state would not have changed yet)

  const isCustomer = Boolean(lead.customerId) || startStatus === 'customer';
  const dirty = status !== base.status || brand !== base.brand || website !== base.website || notes !== base.notes;
  const tier = matchTier(lead.score);

  async function save() {
    if (saving) return;
    setSaving(true);
    setMsg('');
    // only a website that was changed has to be a good address: one that came from the post and was never touched is saved as it is
    const changed = website !== base.website;
    const site = changed ? normalizeWebsite(website) : website;
    if (site === null) {
      setMsg("That doesn't look like a website address. Use something like brand.com.");
      setSaving(false);
      return;
    }
    const res = await onSave({ status, brand, website: site, notes }, base);
    setSaving(false);
    if (res.ok) onClose();
    else tell(setMsg, res.message ?? 'Not saved.');
  }

  async function add() {
    if (once.current) return;
    once.current = true;
    setAdding(true);
    setCustomerMsg('');
    try {
      if (dirty) {
        setCustomerMsg('Save your changes first, then add the customer.');
        return;
      }
      const res = await onAddCustomer();
      if (res.ok) onClose();
      else tell(setCustomerMsg, res.message ?? 'The customer was not added.');
    } finally {
      once.current = false;
      setAdding(false);
    }
  }

  const customerHint = isCustomer
    ? undefined
    : customerMade
      ? 'A customer was already created from this post. This only links the post to them; it makes no new customer.'
      : canAddCustomer
        ? 'Creates a customer from the brand name and the best address saved here, and marks this post as a customer.'
        : 'Adding a customer needs the Customers section. Ask someone who has it.';

  return (
    <EditorSheet
      visible={visible}
      title="Reddit post"
      dirty={dirty}
      saving={saving}
      readOnly={!canEdit}
      readOnlyNote="You can read Reddit leads but not change them. Ask an admin for Edit on Reddit Leads."
      saveLabel="Save changes"
      onClose={onClose}
      onDiscard={onClose}
      onSave={save}
    >
      <EditorSection label="What they posted">
        <Text style={[styles.title, { color: theme.textPrimary }]}>{lead.title}</Text>
        <Text style={[styles.meta, { color: theme.textSecondary }]}>{`r/${lead.subreddit} · ${timeAgo(lead.postedAt, now)} · ${statusMeta(startStatus).label}`}</Text>
        <Text style={[styles.body, { color: theme.textPrimary }]}>{lead.excerpt || 'Only a title: no text.'}</Text>
        <View style={styles.tags}>
          <Tag label={`${tier.label} match`} tone={tier.tone} />
          {lead.hits.slice(0, 4).map((h) => (
            <Tag key={h} label={h} />
          ))}
        </View>
        <Button label="Read it on Reddit" variant="secondary" size="small" onPress={() => openLink(lead.url)} />
      </EditorSection>

      <EditorSection label="Status">
        <ChoiceChips
          options={LABELS}
          value={statusMeta(status).label}
          onChange={(label) => {
            const next = STATUSES.find((s) => s.label === label);
            if (next) setStatus(next.id); // a second tap on the chosen one would clear it: a post always has a status
          }}
          editable={canEdit}
        />
      </EditorSection>

      <EditorSection label="The brand">
        <Field label="Brand name" value={brand} onChange={setBrand} placeholder="Who are they?" editable={canEdit} autoCapitalize="words" maxLength={120} />
        <Field label="Website" value={website} onChange={setWebsite} placeholder="brand.com" editable={canEdit} keyboardType="url" autoCapitalize="none" maxLength={300} />
        <Field
          label="Notes"
          value={notes}
          onChange={setNotes}
          placeholder="Who spoke to them, what was said, what comes next"
          editable={canEdit}
          multiline
          lines={3}
          maxLength={2000}
        />
      </EditorSection>

      <EditorSection label="Customer">
        {isCustomer ? (
          <Tag tone="good" label="Customer ✓" />
        ) : canAddCustomer && canEdit ? (
          <>
            <Button
              label={customerMade ? 'Link to the customer made' : 'Add as customer'}
              variant="secondary"
              size="small"
              onPress={add}
              loading={adding}
              disabled={!customerMade && !brand.trim()}
            />
            {!customerMade && !brand.trim() ? <Hint>Type a brand name first.</Hint> : null}
          </>
        ) : (
          <Text style={[styles.dim, { color: theme.textSecondary }]}>Not a customer yet</Text>
        )}
        {customerMsg ? <Notice tone="bad">{customerMsg}</Notice> : null}
        {customerHint ? <Hint>{customerHint}</Hint> : null}
      </EditorSection>

      <EditorSection label="Find their email">
        <EmailFinder initialUrl={normalizeWebsite(website) || ''} brand={brand} leadId={lead.id} known={known} canEdit={canEdit} onSaved={onSavedEmails} />
      </EditorSection>

      <EditorSection label="Saved for this post">
        {saved.length === 0 ? (
          <Text style={[styles.dim, { color: theme.textSecondary }]}>No address saved yet.</Text>
        ) : (
          saved.map((e) => (
            <View key={e.id} style={styles.savedRow}>
              <View style={styles.savedBody}>
                <Text style={[styles.savedAddress, { color: theme.textPrimary }]} numberOfLines={1}>
                  {e.email}
                </Text>
                <Text style={[styles.dim, { color: theme.textSecondary }]}>{kindLabel(kindOf(e))}</Text>
              </View>
              {e.doNotEmail ? <Tag tone="bad" label="Do not email" /> : null}
            </View>
          ))
        )}
      </EditorSection>

      {/* last, so it sits right above the Save bar: that is where the person is looking after pressing Save */}
      {msg ? <Notice tone="bad">{msg}</Notice> : null}
    </EditorSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: fontFamily.semibold, fontSize: 16, lineHeight: 16 * 1.3 },
  meta: { fontFamily: fontFamily.medium, fontSize: 12 },
  body: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 14 * 1.5 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  dim: { fontFamily: fontFamily.regular, fontSize: 12.5 },
  savedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  savedBody: { flex: 1, minWidth: 0, gap: 1 },
  savedAddress: { fontFamily: fontFamily.semibold, fontSize: 14 },
});
