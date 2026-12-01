/**
 * Reddit Leads, the plain rules: what a status means, how strong a match is, the screen's counts, what the search looks in, how a web
 * address is cleaned, the settings, and the two spreadsheets. Nothing here draws anything or talks to the database.
 *
 * This is a port of the website's `src/lib/redditLeads.js` (and the free-mail list of `worker/lib/freeMail.js`), kept line for line so a
 * rule means the same thing on both. When one changes there, change it here.
 */

import type {
  EmailKind,
  LeadEmail,
  LeadStatus,
  RedditLead,
  RedditSettings,
  SettingsDraft,
  SettingsPayload,
} from './types';

export const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);
export const num = (n: unknown): string => Math.round(Number(n) || 0).toLocaleString();

/* ── Time ─────────────────────────────────────────────────────── */

/** "just now", "5m ago", "3h ago", "2d ago". */
export function timeAgo(date: string | number | null | undefined, now: number = Date.now()): string {
  if (!date) return 'Never';
  const ms = typeof date === 'number' ? date : new Date(date).getTime();
  if (Number.isNaN(ms)) return '—';
  const diff = Math.floor((now - ms) / 1000);
  if (diff < 15) return 'just now';
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

/** The office's calendar day (Kathmandu is UTC+5:45 all year) for a moment, as YYYY-MM-DD. "" when it is not a date. */
export function kathmanduDay(iso: string | number | Date | null | undefined = Date.now()): string {
  const t = iso instanceof Date ? iso.getTime() : typeof iso === 'number' ? iso : Date.parse(String(iso ?? ''));
  if (!Number.isFinite(t)) return '';
  return new Date(t + (5 * 60 + 45) * 60_000).toISOString().slice(0, 10);
}

/* ── Status ───────────────────────────────────────────────────── */

export type Tone = 'good' | 'info' | 'warn' | 'bad' | '';

export const STATUSES: { id: LeadStatus; label: string; tone: Tone }[] = [
  { id: 'new', label: 'New', tone: 'good' },
  { id: 'contacted', label: 'Contacted', tone: 'info' },
  { id: 'replied', label: 'Replied', tone: 'info' },
  { id: 'not_fit', label: 'Not a fit', tone: '' },
  { id: 'customer', label: 'Customer', tone: 'good' },
];

export const leadStatus = (l: { status?: unknown } | null | undefined): LeadStatus =>
  STATUSES.some((s) => s.id === l?.status) ? (l!.status as LeadStatus) : 'new';

export const statusMeta = (status: LeadStatus) => STATUSES.find((s) => s.id === status) ?? STATUSES[0];

/** How strong a match a score is. */
export function matchTier(score: unknown): { id: 'strong' | 'likely' | 'maybe'; label: string; tone: Tone } {
  const n = Number(score) || 0;
  if (n >= 70) return { id: 'strong', label: 'Strong', tone: 'good' };
  if (n >= 40) return { id: 'likely', label: 'Likely', tone: 'info' };
  return { id: 'maybe', label: 'Maybe', tone: '' };
}

/* ── Counts ───────────────────────────────────────────────────── */

const DAY = 24 * 3600 * 1000;

/** The four tiles over the posts: new ones, the last day's, the ones being followed up, the ones that became customers. */
export function leadStats(leads: RedditLead[], now: number = Date.now()) {
  const stats = { total: leads.length, fresh: 0, lastDay: 0, following: 0, customers: 0 };
  for (const l of leads) {
    const s = leadStatus(l);
    if (s === 'new') stats.fresh += 1;
    if (s === 'contacted' || s === 'replied') stats.following += 1;
    if (s === 'customer') stats.customers += 1;
    const at = Date.parse(l.postedAt);
    if (Number.isFinite(at) && now - at <= DAY && now - at >= -3600e3) stats.lastDay += 1;
  }
  return stats;
}

export function statusCounts(leads: RedditLead[]): Record<'all' | LeadStatus, number> {
  const counts = { all: leads.length, new: 0, contacted: 0, replied: 0, not_fit: 0, customer: 0 };
  for (const l of leads) counts[leadStatus(l)] += 1;
  return counts;
}

/** The email list's tiles: how many addresses, how many on the brand's own domain, how many marked do-not-email, how many this week. */
export function emailStats(emails: LeadEmail[], now: number = Date.now()) {
  let own = 0;
  let flagged = 0;
  let week = 0;
  for (const e of emails) {
    if (e.sameDomain) own += 1;
    if (e.doNotEmail) flagged += 1;
    const at = Date.parse(e.foundAt);
    if (Number.isFinite(at) && now - at <= 7 * DAY) week += 1;
  }
  return { total: emails.length, own, flagged, week };
}

/* ── Looking things up ────────────────────────────────────────── */

const lc = (v: unknown): string => String(v ?? '').toLowerCase();

/** The posts a search matches: its title, what the poster wrote, the subreddit, and what the team wrote on it. */
export function searchLeads(leads: RedditLead[], query: string): RedditLead[] {
  const q = lc(query).trim();
  if (!q) return leads;
  return leads.filter((l) => [l.title, l.excerpt, l.subreddit, l.brand, l.website, l.notes].some((f) => lc(f).includes(q)));
}

export function searchEmails(emails: LeadEmail[], query: string): LeadEmail[] {
  const q = lc(query).trim();
  if (!q) return emails;
  return emails.filter((e) => [e.email, e.brand, e.website, e.note, e.sourceUrl].some((f) => lc(f).includes(q)));
}

/** The emails saved against each lead: id -> list. */
export function emailsByLead(emails: LeadEmail[]): Map<string, LeadEmail[]> {
  const by = new Map<string, LeadEmail[]>();
  for (const e of emails) {
    if (!e.leadId) continue;
    const list = by.get(e.leadId);
    if (list) list.push(e);
    else by.set(e.leadId, [e]);
  }
  return by;
}

/* ── Free mail ────────────────────────────────────────────────── */

// A copy of the website's worker/lib/freeMail.js: which mail domains are free public mailboxes (Gmail, Yahoo, an internet provider's
// address). An address there is usually a person, not a company. One list in each place; the two must never disagree.
const FREE_EXACT = new Set([
  'gmail.com', 'googlemail.com', 'ymail.com', 'rocketmail.com', 'icloud.com', 'me.com', 'mac.com', 'proton.me', 'protonmail.com', 'protonmail.ch',
  'pm.me', 'mail.com', 'email.com', 'web.de', 't-online.de', 'freenet.de', 'mail.ru', 'bk.ru', 'inbox.ru', 'list.ru', 'rambler.ru', 'qq.com',
  '163.com', '126.com', 'sina.com', 'naver.com', 'daum.net', 'hanmail.net', 'rediffmail.com', 'zoho.com', 'zohomail.com', 'tutanota.com',
  'tuta.io', 'fastmail.com', 'fastmail.fm', 'hey.com', 'btinternet.com', 'btopenworld.com', 'sky.com', 'virginmedia.com', 'ntlworld.com',
  'talktalk.net', 'blueyonder.co.uk', 'tiscali.co.uk', 'orange.fr', 'wanadoo.fr', 'free.fr', 'laposte.net', 'sfr.fr', 'libero.it',
  'virgilio.it', 'tin.it', 'comcast.net', 'verizon.net', 'att.net', 'sbcglobal.net', 'bellsouth.net', 'cox.net', 'charter.net', 'earthlink.net',
  'optonline.net', 'shaw.ca', 'rogers.com', 'sympatico.ca', 'bigpond.com', 'optusnet.com.au', 'wlink.com.np', 'ntc.net.np', 'mos.com.np',
  'gmx.com', 'gmx.net', 'gmx.de', 'gmx.at', 'gmx.ch',
]);
const FREE_FAMILIES = /^(yahoo|hotmail|outlook|live|msn|aol|gmx|yandex)\.(com|net|org|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

/** Whether a domain ("gmail.com") is a free public mailbox provider. */
export function isFreeMail(domain: unknown): boolean {
  const d = String(domain ?? '').trim().toLowerCase().replace(/\.$/, '');
  return FREE_EXACT.has(d) || FREE_FAMILIES.test(d);
}

type Addressed = { email?: unknown; kind?: unknown };

/** Whether a saved address is a free public mailbox: by the type it was saved with, or by its domain on the list as it is today. */
export const isFreeAddress = (e: Addressed | null | undefined): boolean =>
  e?.kind === 'free' || isFreeMail(String(e?.email ?? '').split('@').pop());

/** What type an address is TODAY: "free" for a free mailbox even if it was saved before the list knew its domain. */
export const kindOf = (e: Addressed | null | undefined): EmailKind | string | undefined =>
  isFreeAddress(e) ? 'free' : (e?.kind as string | undefined);

const KIND: Record<string, string> = { role: 'Company address', named: 'Named address', free: 'Gmail-type address' };
export const kindLabel = (k: unknown): string => KIND[String(k)] ?? String(k ?? '');

/**
 * Of a lead's emails, the one to write to: not flagged, the brand's own domain first, then a company address, then the first found.
 * `allowFree: false` leaves free mail out altogether (what a file for an email tool must do).
 */
export function bestEmail(list: LeadEmail[] | undefined, { allowFree = true }: { allowFree?: boolean } = {}): LeadEmail | null {
  const usable = (list ?? []).filter((e) => !e.doNotEmail && (allowFree || !isFreeAddress(e)));
  const rank = (e: LeadEmail) => (e.sameDomain ? 100 : 0) + (isFreeAddress(e) ? -45 : 25) + (e.kind === 'role' ? -18 : 10);
  return usable.slice().sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

/* ── Web addresses ────────────────────────────────────────────── */

/**
 * What somebody typed as a website, made into an address the database will take ("brand.com" -> "https://brand.com/"), or null when it
 * is not one. An empty box is "" (no website). The server and the database check it again; this is for a message before saving.
 */
export function normalizeWebsite(input: unknown): string | null {
  const raw = String(input ?? '').trim();
  if (!raw) return '';
  if (raw.length > 300 || /\s/.test(raw)) return null;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':') || host.endsWith('.local') || host.endsWith('.internal')) return null;
  u.hash = '';
  const out = u.toString();
  return out.length > 300 ? null : out;
}

/** "brand.com" for "https://www.brand.com/pages/x". */
export function domainOf(url: unknown): string {
  try {
    return new URL(String(url)).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu', 'or', 'ne']);

/** The name a brand goes by when nobody has typed one: the name in its website's address ("shop.madforthren.co.uk" -> "Madforthren"). */
export function brandFromSite(url: unknown): string {
  const labels = domainOf(url).split('.').filter(Boolean);
  if (labels.length === 0) return '';
  const at =
    labels.length >= 3 && labels[labels.length - 1].length === 2 && SECOND_LEVEL.has(labels[labels.length - 2])
      ? labels.length - 3
      : Math.max(0, labels.length - 2);
  const d = labels[at] || labels[0];
  return d.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

/** A link that is safe to hand to the phone's browser: http or https, nothing else. */
export const isWebLink = (v: unknown): v is string => typeof v === 'string' && /^https?:\/\/\S+$/i.test(v);

/** What the database says when Reddit Leads' tables are not there yet (the migration has not been run). */
export const tableMissing = (err: unknown): boolean =>
  /relation .* does not exist|could not find the table|PGRST205|42P01/i.test(String((err as { message?: string })?.message ?? err ?? ''));

export const NOT_SET_UP = "Reddit Leads isn't set up in the database yet (migration 0064). Ask whoever looks after the database to run it.";

/* ── Settings ─────────────────────────────────────────────────── */

const SUB_OK = /^[A-Za-z0-9_]{2,21}$/;

/** A textarea's lines as a list: trimmed, empty lines dropped, repeats dropped (case-blind, the first wins). */
export function linesOf(text: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const t = line.trim().replace(/\s+/g, ' ');
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

/** A subreddit as people write it ("r/Foo", "/r/Foo", "Foo") -> "Foo". */
export const subName = (s: unknown): string => String(s ?? '').trim().replace(/^\/?r\//i, '');

/** The subreddits a textarea names: "r/Foo", "/r/Foo" and "foo" are one, the first spelling kept. */
export function subsOf(text: unknown): string[] {
  const seen = new Set<string>();
  return linesOf(text)
    .map(subName)
    .filter((s) => {
      const k = s.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

/** What is wrong with a settings draft, as one sentence, or "" when it can be saved. */
export function settingsProblem(draft: SettingsDraft): string {
  const subs = subsOf(draft.subs);
  if (subs.length > 30) return 'That is more than 30 subreddits. Keep the ones that matter.';
  const badSub = subs.find((s) => !SUB_OK.test(s));
  if (badSub) return `"${badSub}" is not a subreddit name (letters, numbers and underscores, 2 to 21 long).`;
  for (const [label, text] of [
    ['Strong phrases', draft.strong],
    ['Weak words', draft.weak],
    ['Phrases that rule a post out', draft.block],
  ] as const) {
    const list = linesOf(text);
    if (list.length > 80) return `${label}: more than 80 lines.`;
    if (list.some((p) => p.length > 80)) return `${label}: a line is longer than 80 characters.`;
    if (list.some((p) => p.split(' ').filter((t) => t === '*').length > 3)) return `${label}: a phrase can have at most three * in it.`;
  }
  const min = Number(draft.minScore);
  if (!Number.isInteger(min) || min < 1 || min > 200) return 'The points needed must be a whole number from 1 to 200.';
  return '';
}

export const settingsPayload = (draft: SettingsDraft): SettingsPayload => ({
  subreddits: subsOf(draft.subs),
  strong: linesOf(draft.strong),
  weak: linesOf(draft.weak),
  block: linesOf(draft.block),
  minScore: Number(draft.minScore),
});

export const settingsDraft = (s: RedditSettings | null | undefined): SettingsDraft => ({
  subs: (s?.subreddits ?? []).join('\n'),
  strong: (s?.strong ?? []).join('\n'),
  weak: (s?.weak ?? []).join('\n'),
  block: (s?.block ?? []).join('\n'),
  minScore: String(s?.minScore ?? 30),
});

/** One line for the header: how the last check went. */
export function checkLine(settings: RedditSettings | null | undefined, now: number = Date.now()): string {
  if (!settings || !settings.lastCheckedAt) return 'Not checked yet';
  const ago = timeAgo(settings.lastCheckedAt, now);
  if (settings.lastStatus === 'failed') return `Last check failed ${ago}`;
  if (settings.lastStatus === 'partial') return `Checked ${ago}, some subreddits failed`;
  return `Checked ${ago}`;
}

/* ── Spreadsheets ─────────────────────────────────────────────── */

const PLAIN_NUMBER = /^[+-]?\d+(\.\d+)?$/;

/**
 * One spreadsheet cell, always quoted. A cell a spreadsheet would run as a formula (it starts with = + - @ or a tab) is made safe with a
 * leading apostrophe; an unbroken number is left alone.
 */
export function csvCell(value: unknown): string {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !PLAIN_NUMBER.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

const row = (cells: unknown[]): string => cells.map(csvCell).join(',');
const csv = (head: string[], rows: unknown[][]): string => [row(head), ...rows.map(row)].join('\r\n');

/**
 * The email list as a CSV for an email tool. An address marked do-not-email is NEVER in it. A Gmail-type address is left out unless
 * `includeFree` (it is often a person, not a company). Says what was left out, so the screen can too.
 */
export function emailsCsv(emails: LeadEmail[], leads: RedditLead[], { includeFree = false }: { includeFree?: boolean } = {}) {
  const byId = new Map(leads.map((l) => [l.id, l]));
  let skippedFree = 0;
  let skippedFlagged = 0;
  const kept: LeadEmail[] = [];
  for (const e of emails) {
    if (e.doNotEmail) {
      skippedFlagged += 1;
      continue;
    }
    if (isFreeAddress(e) && !includeFree) {
      skippedFree += 1;
      continue;
    }
    kept.push(e);
  }
  const head = ['Email', 'Type', 'Brand', 'Website', 'Found on', 'Date found', 'Reddit post', 'Reddit link', 'Lead status', 'Instagram', 'Facebook', 'TikTok', 'Note'];
  const rows = kept.map((e) => {
    const l = e.leadId ? byId.get(e.leadId) : undefined;
    const s = e.socials ?? {};
    return [
      e.email, kindLabel(kindOf(e)), e.brand, e.website, e.sourceUrl, kathmanduDay(e.foundAt), l?.title, l?.url,
      l ? statusMeta(leadStatus(l)).label : '', s.instagram, s.facebook, s.tiktok, e.note,
    ];
  });
  return { text: csv(head, rows), count: kept.length, skippedFree, skippedFlagged };
}

/** The posts as a CSV (what the list shows), each with the best address saved for it, if any. */
export function leadsCsv(leads: RedditLead[], emails: LeadEmail[]) {
  const by = emailsByLead(emails);
  const head = ['Posted', 'Subreddit', 'Title', 'Link', 'Match', 'Status', 'Brand', 'Website', 'Best email', 'Notes'];
  const rows = leads.map((l) => {
    const best = bestEmail(by.get(l.id), { allowFree: false });
    return [kathmanduDay(l.postedAt), `r/${l.subreddit}`, l.title, l.url, matchTier(l.score).label, statusMeta(leadStatus(l)).label, l.brand, l.website, best?.email, l.notes];
  });
  return { text: csv(head, rows), count: rows.length };
}
