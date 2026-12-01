/**
 * In-memory stand-ins for every Reddit Leads call, used only when Supabase isn't configured (local development, the browser harness).
 * They keep the same rules as the live writers: only what changed is saved, an address already on the list is never overwritten, an
 * address marked do-not-email cannot be removed.
 */

import { simulateLatency } from '../mock/delay';

import { domainOf, leadStatus, normalizeWebsite, settingsPayload } from './rules';
import { seedEmails, seedLeads, seedSettings } from './mock';
import type {
  CheckResult,
  CustomerResult,
  EmailDraft,
  FinderResult,
  FoundEmail,
  LeadDraft,
  LeadEmail,
  RedditLead,
  RedditSettings,
  SaveEmailsReport,
  SaveEmailsSite,
  SettingsDraft,
  WriteResult,
} from './types';

let leads: RedditLead[] = seedLeads();
let emails: LeadEmail[] = seedEmails();
let settings: RedditSettings = seedSettings();
let serial = 100;

const text = (v: unknown): string => String(v ?? '').trim();

// So the failure messages can be seen without a database: a note with #refuse in it is refused, as the database would refuse a person without permission.
const REFUSE = /#refuse/i;
const REFUSED_SAVE = 'Not saved. You may not have permission to change this.';

export async function fetchLeads(): Promise<RedditLead[]> {
  await simulateLatency();
  return [...leads];
}

export async function fetchEmails(): Promise<LeadEmail[]> {
  await simulateLatency(300);
  return [...emails];
}

export async function fetchSettings(): Promise<RedditSettings | null> {
  await simulateLatency(200);
  return { ...settings };
}

export async function saveLead(lead: RedditLead, draft: LeadDraft, base?: LeadDraft | null): Promise<WriteResult<RedditLead>> {
  await simulateLatency(300);
  const was: LeadDraft = base ?? { status: leadStatus(lead), brand: lead.brand, website: lead.website, notes: lead.notes };
  const patch: Partial<RedditLead> = {};
  if (draft.status !== was.status) patch.status = draft.status;
  if (text(draft.brand) !== text(was.brand)) patch.brand = text(draft.brand);
  if (draft.website !== was.website) patch.website = draft.website;
  if (text(draft.notes) !== text(was.notes)) patch.notes = text(draft.notes);
  const current = leads.find((l) => l.id === lead.id);
  if (!current) return { ok: false, gone: true, message: 'That post is no longer on the list.' };
  if (Object.keys(patch).length === 0) return { ok: true, row: current };
  if (REFUSE.test(draft.notes)) return { ok: false, message: REFUSED_SAVE };
  const row = { ...current, ...patch };
  leads = leads.map((l) => (l.id === lead.id ? row : l));
  return { ok: true, row };
}

export async function linkCustomer(lead: RedditLead, customerId: string): Promise<CustomerResult> {
  await simulateLatency(200);
  const row = { ...(leads.find((l) => l.id === lead.id) ?? lead), customerId, status: 'customer' as const };
  leads = leads.map((l) => (l.id === lead.id ? row : l));
  return { ok: true, customerId, row };
}

export async function addAsCustomer(lead: RedditLead, _emails?: LeadEmail[]): Promise<CustomerResult> {
  await simulateLatency(400);
  const name = text(lead.brand);
  if (!name) return { ok: false, message: 'Give the brand a name first, then save, then add it as a customer.' };
  if (lead.customerId || leadStatus(lead) === 'customer') return { ok: false, message: `${name} is already a customer.` };
  if (REFUSE.test(lead.notes) || REFUSE.test(lead.brand)) return { ok: false, message: 'The customer was not created. You may not have permission to add customers.' };
  return linkCustomer(lead, `mock-customer-${(serial += 1)}`);
}

export async function saveEmails(found: FoundEmail[], site: SaveEmailsSite): Promise<SaveEmailsReport> {
  await simulateLatency(400);
  const saved: LeadEmail[] = [];
  const duplicates: string[] = [];
  const website = normalizeWebsite(site.website) || '';
  for (const f of found) {
    const email = text(f.email).toLowerCase();
    if (emails.some((e) => e.email === email)) {
      duplicates.push(email);
      continue;
    }
    const row: LeadEmail = {
      id: `le${(serial += 1)}`, email, brand: text(site.brand), website, sourceUrl: text(f.source), kind: f.kind, sameDomain: Boolean(f.ownDomain),
      socials: site.socials ?? {}, leadId: site.leadId ?? null, doNotEmail: false, note: text(site.note), foundAt: new Date().toISOString(),
    };
    emails = [row, ...emails];
    saved.push(row);
  }
  return { ok: true, saved, duplicates, failed: [] };
}

export async function updateEmail(email: LeadEmail, patch: EmailDraft, base?: EmailDraft | null): Promise<WriteResult<LeadEmail>> {
  await simulateLatency(300);
  const was: EmailDraft = base ?? { brand: email.brand, website: email.website, note: email.note, doNotEmail: email.doNotEmail };
  const current = emails.find((e) => e.id === email.id);
  if (!current) return { ok: false, gone: true, message: 'That address is no longer on the list.' };
  if (REFUSE.test(patch.note)) return { ok: false, message: REFUSED_SAVE };
  const change: Partial<LeadEmail> = {};
  if (text(patch.brand) !== text(was.brand)) change.brand = text(patch.brand);
  if (patch.website !== was.website) change.website = patch.website;
  if (text(patch.note) !== text(was.note)) change.note = text(patch.note);
  if (Boolean(patch.doNotEmail) !== Boolean(was.doNotEmail)) change.doNotEmail = Boolean(patch.doNotEmail);
  const row = { ...current, ...change };
  emails = emails.map((e) => (e.id === email.id ? row : e));
  return { ok: true, row };
}

export async function removeEmail(email: LeadEmail): Promise<WriteResult> {
  await simulateLatency(250);
  const current = emails.find((e) => e.id === email.id);
  if (current?.doNotEmail || REFUSE.test(current?.note ?? '') || /refuse/i.test(current?.email ?? '')) return { ok: false, message: 'Not removed. You may not have permission to remove this.' };
  emails = emails.filter((e) => e.id !== email.id);
  return { ok: true };
}

export async function saveSettings(draft: SettingsDraft, _base?: SettingsDraft | null): Promise<WriteResult<RedditSettings>> {
  await simulateLatency(300);
  const p = settingsPayload(draft);
  settings = { ...settings, subreddits: p.subreddits, strong: p.strong, weak: p.weak, block: p.block, minScore: p.minScore };
  return { ok: true, row: { ...settings } };
}

/** "Check now": pretends two new posts turned up. */
export async function checkNow(): Promise<{ ok: boolean; res?: CheckResult; message?: string }> {
  await simulateLatency(900);
  const at = new Date().toISOString();
  const row: RedditLead = {
    id: `rl${(serial += 1)}`, redditId: `zz${serial}`, subreddit: 'ClothingStartups', url: `https://www.reddit.com/r/ClothingStartups/comments/zz${serial}/`,
    title: 'Looking for a manufacturer for a capsule knitwear range',
    excerpt: 'Six styles, 150 pieces each. Merino blend, embroidered logo on the chest. Open to UK, EU or Asia.',
    postedAt: at, score: 75, hits: ['looking for a * manufacturer'], status: 'new', brand: '', website: '', notes: '', customerId: null, foundAt: at,
  };
  leads = [row, ...leads];
  settings = { ...settings, lastCheckedAt: at, lastOkAt: at, lastStatus: 'ok', lastError: '' };
  return { ok: true, res: { ok: true, subreddits: settings.subreddits.length, fetched: 214, matched: 3, saved: 1, errors: [], notes: [] } };
}

/** "Find emails": answers as the server would for a small shop. */
export async function findEmails(url: string): Promise<{ ok: boolean; res?: FinderResult; message?: string }> {
  await simulateLatency(1100);
  const site = normalizeWebsite(url);
  if (!site) return { ok: false, message: "That doesn't look like a website address." };
  const domain = domainOf(site);
  return {
    ok: true,
    res: {
      ok: true, site, host: domain, pages: [{}, {}, {}],
      emails: [
        { email: `hello@${domain}`, kind: 'role', ownDomain: true, source: `${site}pages/contact` },
        { email: `orders@${domain}`, kind: 'role', ownDomain: true, source: `${site}policies/refund-policy` },
        { email: 'studio.hello@mailbox.example', kind: 'free', ownDomain: false, source: `${site}pages/about` },
        { email: 'agency@siteby.example', kind: 'named', ownDomain: false, source: `${site}` },
      ],
      socials: { instagram: `https://www.instagram.com/${domain}`, tiktok: `https://www.tiktok.com/@${domain}` },
      robotsBlocked: false,
    },
  };
}
