/**
 * Live Reddit Leads writers. Each resolves to `{ ok, message?, row? }` and never throws, and EACH IS READ BACK: row-level security drops
 * a refused update without an error, so a write that is not checked looks like success (the same rule as the website's
 * `src/lib/redditWrites.js`, which this follows).
 *
 *   a post         its status, brand, website and notes (and the customer made from it): the only columns the database lets a person change
 *   the email list added from the finder, flagged do-not-email, annotated, removed
 *   the settings   what to look for (never how the last check went: only the website's server writes that)
 */

import { getSupabase } from '@/lib/supabase';
import { createDocument } from '@/lib/supabase/write';

import { bestEmail, kathmanduDay, leadStatus, normalizeWebsite, settingsPayload } from './rules';
import { fetchSettings, readEmail, readLead } from './supabase';
import type {
  CustomerResult,
  EmailDraft,
  FoundEmail,
  LeadDraft,
  LeadEmail,
  RedditLead,
  SaveEmailsReport,
  SaveEmailsSite,
  SettingsDraft,
  RedditSettings,
  WriteResult,
} from './types';

const NO_PERMISSION = 'Not saved. You may not have permission to change this.';
const NO_CONNECTION = 'Not saved. Check your connection and try again.';
const INVALID = 'Not saved. Something in it is not allowed (a website must start with http:// or https://, and some fields have a length limit).';

type Failure = { code?: string; message?: string } | null | undefined;
const denied = (err: Failure): boolean => err?.code === '42501' || /row-level security|permission denied/i.test(String(err?.message ?? ''));
const invalid = (err: Failure): boolean => err?.code === '23514' || err?.code === '22001' || /violates check constraint|value too long/i.test(String(err?.message ?? ''));
const duplicate = (err: Failure): boolean => err?.code === '23505' || /duplicate key|unique constraint/i.test(String(err?.message ?? ''));
const failure = (err: Failure): { ok: false; message: string } => ({
  ok: false,
  message: denied(err) ? NO_PERMISSION : invalid(err) ? INVALID : NO_CONNECTION,
});

const text = (v: unknown): string => String(v ?? '').trim();
const same = (a: unknown, b: unknown): boolean => (a ?? null) === (b ?? null);

/* ── A post ───────────────────────────────────────────────────── */

/** A column's value as the mapped row shows it: "" is the database's null. */
function shown(row: RedditLead | LeadEmail, column: string): unknown {
  const key = column === 'customer_id' ? 'customerId' : column === 'do_not_email' ? 'doNotEmail' : column;
  const v = (row as unknown as Record<string, unknown>)[key];
  return v === '' ? null : (v ?? null);
}

async function updatePost(id: string, patch: Record<string, unknown>): Promise<WriteResult<RedditLead>> {
  try {
    const { data, error } = await getSupabase().from('reddit_leads').update(patch).eq('id', id).select('id');
    if (error) return failure(error);
    const saved = await readLead(id);
    if (!saved) return { ok: false, gone: true, message: 'That post is no longer on the list.' };
    // counts only if the row now says what was asked (a refused update changes nothing and says nothing)
    if (!data?.length || Object.entries(patch).some(([k, v]) => !same(shown(saved, k), v))) return { ok: false, message: NO_PERMISSION };
    return { ok: true, row: saved };
  } catch (err) {
    console.error('Failed to save a lead:', err);
    return failure(err as Failure);
  }
}

/**
 * Save what the team wrote on a post. `draft` is { status, brand, website, notes } as typed (a website that was changed has been through
 * `normalizeWebsite`, so "" or a good address). Only what the PERSON changed is sent: `base` is what the sheet showed when it was opened,
 * and a field is compared with that, not with the latest row. Comparing with the latest row would write back, as if it were a change of
 * theirs, whatever a colleague saved while the sheet was open.
 */
export async function saveLead(lead: RedditLead, draft: LeadDraft, base?: LeadDraft | null): Promise<WriteResult<RedditLead>> {
  const was: LeadDraft = base ?? { status: leadStatus(lead), brand: lead.brand, website: lead.website, notes: lead.notes };
  const patch: Record<string, unknown> = {};
  if (draft.status !== was.status) patch.status = draft.status;
  if (!same(text(draft.brand) || null, text(was.brand) || null)) patch.brand = text(draft.brand) || null;
  if (!same(draft.website || null, was.website || null)) patch.website = draft.website || null;
  if (!same(text(draft.notes) || null, text(was.notes) || null)) patch.notes = text(draft.notes) || null;
  if (Object.keys(patch).length === 0) return { ok: true, row: lead };
  return updatePost(lead.id, patch);
}

const partial = (customerId: string | null, why: string): CustomerResult => ({
  ok: false,
  partial: true,
  customerId,
  message: `The customer was created, but ${why}. Do not add them again: find them in Customers.`,
});

/** The customer already made from this post (its source note holds the post's address), or null (also when customers cannot be read). */
async function customerMadeFrom(lead: RedditLead): Promise<string | null> {
  try {
    const { data, error } = await getSupabase().from('fs_customers').select('id').ilike('sourceNote', `%${lead.url}%`).limit(1);
    if (error) return null;
    const id = (data as { id?: unknown }[] | null)?.[0]?.id;
    return id ? String(id) : null;
  } catch {
    return null;
  }
}

/** Link a post to a customer that already exists (the second half of `addAsCustomer`, which a sheet can run again on its own). */
export async function linkCustomer(lead: RedditLead, customerId: string): Promise<CustomerResult> {
  const res = await updatePost(lead.id, { customer_id: customerId, status: 'customer' });
  if (!res.ok || res.row?.customerId !== customerId) return partial(customerId, 'the post could not be marked as a customer');
  return { ok: true, customerId, row: res.row };
}

/**
 * Make a customer from a post and link them. The customer needs a name (the brand); the best saved email goes in, and the source note says
 * where they came from. If the customer is made but the post cannot be linked to them, `partial` is true and `customerId` says who, so the
 * caller never makes a second one.
 */
export async function addAsCustomer(lead: RedditLead, leadEmails: LeadEmail[]): Promise<CustomerResult> {
  const name = text(lead.brand);
  if (!name) return { ok: false, message: 'Give the brand a name first, then save, then add it as a customer.' };
  if (lead.customerId || leadStatus(lead) === 'customer') return { ok: false, message: `${name} is already a customer.` };
  // The customer's source note carries this post's address, so it says whether a customer was already made from this post: by a press that
  // got an error after the customer was in, from the website, or before the list was reloaded. Never make a second one.
  const already = await customerMadeFrom(lead);
  if (already) return { ...(await linkCustomer(lead, already)), reused: true };

  const email = bestEmail(leadEmails)?.email ?? '';
  let customerId: string | null = null;
  try {
    customerId = await createDocument('customers', {
      name,
      email,
      phone: '',
      city: '',
      sourceNote: `Reddit: r/${lead.subreddit} · ${kathmanduDay()} · ${lead.url}`,
      notes: text(lead.notes),
    });
  } catch (err) {
    console.error('Failed to create a customer from a lead:', err);
    // The insert may have gone in and only what came after it failed: look before saying the customer was not made.
    const made = denied(err as Failure) ? null : await customerMadeFrom(lead);
    if (!made) {
      return {
        ok: false,
        message: denied(err as Failure)
          ? 'The customer was not created. You may not have permission to add customers.'
          : 'The customer was not created. Check your connection and try again.',
      };
    }
    customerId = made;
  }
  if (!customerId) return partial(null, 'could not be read back to link the post');
  return linkCustomer(lead, customerId);
}

/* ── The email list ───────────────────────────────────────────── */

/**
 * Save addresses the finder found. `found` is a list of { email, kind, ownDomain, source }; `site` goes on every row. An address already
 * on the list is skipped (the list has one row per address) and named, never overwritten: it may be flagged do-not-email.
 */
export async function saveEmails(found: FoundEmail[], site: SaveEmailsSite): Promise<SaveEmailsReport> {
  const saved: LeadEmail[] = [];
  const duplicates: string[] = [];
  const failed: { email: string; message: string }[] = [];
  const website = normalizeWebsite(site.website);
  for (const f of found) {
    const email = text(f.email).toLowerCase();
    try {
      const { data, error } = await getSupabase()
        .from('lead_emails')
        .insert({
          email,
          kind: f.kind,
          same_domain: Boolean(f.ownDomain),
          source_url: text(f.source) || null,
          brand: text(site.brand) || null,
          website: website || null,
          lead_id: site.leadId || null,
          socials: site.socials ?? {},
          note: text(site.note) || null,
        })
        .select('id')
        .single();
      if (error) {
        if (duplicate(error)) duplicates.push(email);
        else {
          console.error('Failed to save an email:', error);
          failed.push({ email, message: failure(error).message });
        }
        continue;
      }
      const row = await readEmail(String((data as { id: unknown }).id));
      if (!row) {
        failed.push({ email, message: NO_CONNECTION });
        continue;
      }
      saved.push(row);
    } catch (err) {
      console.error('Failed to save an email:', err);
      failed.push({ email, message: failure(err as Failure).message });
    }
  }
  return { ok: saved.length > 0 || failed.length === 0, saved, duplicates, failed };
}

/**
 * Change an address's brand, website, note or do-not-email flag (never the address itself). `patch` is what the sheet now shows; `base`
 * is what it showed when it was opened, and only what differs from THAT is sent (so a flag a colleague set while the sheet was open is
 * not quietly switched off by someone who only changed the note).
 */
export async function updateEmail(email: LeadEmail, patch: EmailDraft, base?: EmailDraft | null): Promise<WriteResult<LeadEmail>> {
  const was: EmailDraft = base ?? { brand: email.brand, website: email.website, note: email.note, doNotEmail: email.doNotEmail };
  const body: Record<string, unknown> = {};
  if (!same(text(patch.brand) || null, text(was.brand) || null)) body.brand = text(patch.brand) || null;
  if (!same(patch.website || null, was.website || null)) body.website = patch.website || null;
  if (!same(text(patch.note) || null, text(was.note) || null)) body.note = text(patch.note) || null;
  if (Boolean(patch.doNotEmail) !== Boolean(was.doNotEmail)) body.do_not_email = Boolean(patch.doNotEmail);
  if (Object.keys(body).length === 0) return { ok: true, row: email };
  try {
    const { data, error } = await getSupabase().from('lead_emails').update(body).eq('id', email.id).select('id');
    if (error) return failure(error);
    const saved = await readEmail(email.id);
    if (!saved) return { ok: false, gone: true, message: 'That address is no longer on the list.' };
    if (!data?.length || Object.entries(body).some(([k, v]) => !same(shown(saved, k), v))) return { ok: false, message: NO_PERMISSION };
    return { ok: true, row: saved };
  } catch (err) {
    console.error('Failed to change an email:', err);
    return failure(err as Failure);
  }
}

/** Take an address off the list. Read back: a refused delete (row-level security) removes nothing and says nothing. */
export async function removeEmail(email: LeadEmail): Promise<WriteResult> {
  const notRemoved = 'Not removed. You may not have permission to remove this.';
  try {
    const { error } = await getSupabase().from('lead_emails').delete().eq('id', email.id).select('id');
    if (error) return { ok: false, message: denied(error) ? notRemoved : 'Not removed. Check your connection and try again.' };
    if (await readEmail(email.id)) return { ok: false, message: notRemoved };
    return { ok: true };
  } catch (err) {
    console.error('Failed to remove an email:', err);
    return { ok: false, message: denied(err as Failure) ? notRemoved : 'Not removed. Check your connection and try again.' };
  }
}

/* ── Settings ─────────────────────────────────────────────────── */

/**
 * Save what the check looks for. `draft` has been through `settingsProblem`; `base` is what the sheet showed when it was opened, and only
 * the lists (and the number) that differ from THAT are written. Writing all five would put back, as if it were this person's change,
 * whatever a colleague saved to another list while the sheet was open.
 */
export async function saveSettings(draft: SettingsDraft, base?: SettingsDraft | null): Promise<WriteResult<RedditSettings>> {
  const next = settingsPayload(draft);
  const was = base ? settingsPayload(base) : null;
  const joined = (a: string[] | undefined) => JSON.stringify(a ?? []);
  const patch: Record<string, unknown> = {};
  if (!was || joined(next.subreddits) !== joined(was.subreddits)) patch.subreddits = next.subreddits;
  if (!was || joined(next.strong) !== joined(was.strong)) patch.strong = next.strong;
  if (!was || joined(next.weak) !== joined(was.weak)) patch.weak = next.weak;
  if (!was || joined(next.block) !== joined(was.block)) patch.block = next.block;
  if (!was || next.minScore !== was.minScore) patch.min_score = next.minScore;
  if (Object.keys(patch).length === 0) return { ok: true };
  try {
    const { data, error } = await getSupabase().from('reddit_lead_settings').update(patch).eq('id', 'main').select('id');
    if (error) return failure(error);
    if (!data?.length) return { ok: false, message: 'Not saved. The settings row is missing, or you may not have permission to change it.' };
    const saved = await fetchSettings();
    const ok =
      saved &&
      (!('subreddits' in patch) || joined(saved.subreddits) === joined(next.subreddits)) &&
      (!('strong' in patch) || joined(saved.strong) === joined(next.strong)) &&
      (!('weak' in patch) || joined(saved.weak) === joined(next.weak)) &&
      (!('block' in patch) || joined(saved.block) === joined(next.block)) &&
      (!('min_score' in patch) || saved.minScore === next.minScore);
    if (!ok) return { ok: false, message: NO_PERMISSION };
    return { ok: true, row: saved };
  } catch (err) {
    console.error('Failed to save the Reddit settings:', err);
    return failure(err as Failure);
  }
}
