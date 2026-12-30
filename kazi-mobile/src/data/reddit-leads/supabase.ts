/**
 * Live Reddit Leads readers: the three `fs_*` views of the website's migration 0064 (`security_invoker`, so row-level security
 * applies: whoever has Marketing and Reddit Leads (0095) reads them, everyone else gets nothing).
 *
 * A table can be longer than the server's limit of 1,000 rows a request (and stops there without an error), so a list goes on from the
 * oldest time it has got until a request comes back short; a row that shares that time is not counted twice.
 */

import { arr, bool, num, str } from '@/lib/data/normalise';
import { getSupabase } from '@/lib/supabase';
import type { DocData } from '@/lib/supabase/read';

import { leadStatus } from './rules';
import type { EmailKind, LastStatus, LeadEmail, RedditLead, RedditSettings } from './types';

const PAGE = 1000;
const MAX_PAGES = 50;

/** A timestamp the phone's date parser is sure to read: the database writes microseconds ("…:23.456789+00:00"), a date wants at most milliseconds. */
const when = (v: unknown): string => str(v).replace(/(\.\d{3})\d+/, '$1');

function failed(where: string, error: { message: string; code?: string }): Error {
  return new Error(`${where}: ${error.message}${error.code ? ` [${error.code}]` : ''}`);
}

async function everyRow(view: string, field: string): Promise<DocData[]> {
  const rows: DocData[] = [];
  const seen = new Set<string>();
  let before: string | null = null;
  for (let i = 0; i < MAX_PAGES; i += 1) {
    let q = getSupabase().from(view).select('*').order(field, { ascending: false }).limit(PAGE);
    if (before) q = q.lte(field, before);
    const { data, error } = await q;
    if (error) throw failed(view, error);
    const page = (data ?? []) as DocData[];
    const fresh = page.filter((r) => !seen.has(str(r.id)));
    for (const r of fresh) {
      seen.add(str(r.id));
      rows.push(r);
    }
    before = page.length ? str(page[page.length - 1][field]) || null : null;
    if (page.length < PAGE || fresh.length === 0 || !before) break;
  }
  return rows;
}

export function mapLead(d: DocData): RedditLead | null {
  const id = str(d.id);
  if (!id) return null;
  return {
    id,
    redditId: str(d.redditId),
    subreddit: str(d.subreddit),
    title: str(d.title),
    excerpt: str(d.excerpt),
    url: str(d.url),
    postedAt: when(d.postedAt),
    score: num(d.score),
    hits: arr<unknown>(d.hits).map(String),
    status: leadStatus({ status: d.status }),
    brand: str(d.brand),
    website: str(d.website),
    notes: str(d.notes),
    customerId: d.customerId ? str(d.customerId) : null,
    foundAt: when(d.foundAt),
  };
}

function socialsOf(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, link]) => typeof link === 'string')) as Record<string, string>;
}

export function mapEmail(d: DocData): LeadEmail | null {
  const id = str(d.id);
  if (!id) return null;
  const kind = str(d.kind);
  return {
    id,
    email: str(d.email),
    brand: str(d.brand),
    website: str(d.website),
    sourceUrl: str(d.sourceUrl),
    kind: (kind === 'role' || kind === 'free' ? kind : 'named') as EmailKind,
    sameDomain: bool(d.sameDomain),
    socials: socialsOf(d.socials),
    leadId: d.leadId ? str(d.leadId) : null,
    doNotEmail: bool(d.doNotEmail),
    note: str(d.note),
    foundAt: when(d.foundAt),
  };
}

export function mapSettings(d: DocData): RedditSettings {
  const status = str(d.lastStatus);
  return {
    subreddits: arr<unknown>(d.subreddits).map(String),
    strong: arr<unknown>(d.strong).map(String),
    weak: arr<unknown>(d.weak).map(String),
    block: arr<unknown>(d.block).map(String),
    minScore: num(d.minScore, 30),
    lastCheckedAt: d.lastCheckedAt ? when(d.lastCheckedAt) : null,
    lastOkAt: d.lastOkAt ? when(d.lastOkAt) : null,
    lastStatus: (status === 'ok' || status === 'partial' || status === 'failed' ? status : null) as LastStatus | null,
    lastError: str(d.lastError),
  };
}

/** Every post that scored as a lead, newest first. */
export async function fetchLeads(): Promise<RedditLead[]> {
  return (await everyRow('fs_reddit_leads', 'postedAt')).map(mapLead).filter((l): l is RedditLead => l !== null);
}

/** Every address on the email list, newest first. */
export async function fetchEmails(): Promise<LeadEmail[]> {
  return (await everyRow('fs_lead_emails', 'foundAt')).map(mapEmail).filter((e): e is LeadEmail => e !== null);
}

/** The settings row (what to look for, how the last check went), or null when it is not there. */
export async function fetchSettings(): Promise<RedditSettings | null> {
  const { data, error } = await getSupabase().from('fs_reddit_lead_settings').select('*').limit(1);
  if (error) throw failed('fs_reddit_lead_settings', error);
  const row = ((data ?? []) as DocData[])[0];
  return row ? mapSettings(row) : null;
}

/** One post, read fresh (a write is read back through this). */
export async function readLead(id: string): Promise<RedditLead | null> {
  const { data, error } = await getSupabase().from('fs_reddit_leads').select('*').eq('id', id).maybeSingle();
  if (error) throw failed(`fs_reddit_leads/${id}`, error);
  return data ? mapLead(data as DocData) : null;
}

/** One address, read fresh. */
export async function readEmail(id: string): Promise<LeadEmail | null> {
  const { data, error } = await getSupabase().from('fs_lead_emails').select('*').eq('id', id).maybeSingle();
  if (error) throw failed(`fs_lead_emails/${id}`, error);
  return data ? mapEmail(data as DocData) : null;
}
