/**
 * Reddit Leads on the phone: the same three tables as the website's Marketing > Reddit Leads page
 * (`reddit_leads`, `lead_emails`, `reddit_lead_settings`, read through their `fs_*` views).
 *
 * Words: a LEAD is a Reddit post that scored as someone looking for a manufacturer (the website's server adds them);
 * an EMAIL is one address on the team's list, found on a brand's own website and saved from the app.
 */

export type LeadStatus = 'new' | 'contacted' | 'replied' | 'not_fit' | 'customer';
export type EmailKind = 'role' | 'named' | 'free';
export type LastStatus = 'ok' | 'partial' | 'failed';

export interface RedditLead {
  id: string;
  redditId: string;
  subreddit: string;
  title: string;
  excerpt: string;
  url: string;
  postedAt: string;
  score: number;
  hits: string[];
  status: LeadStatus;
  brand: string;
  website: string;
  notes: string;
  customerId: string | null;
  foundAt: string;
}

export interface LeadEmail {
  id: string;
  email: string;
  brand: string;
  website: string;
  sourceUrl: string;
  kind: EmailKind;
  sameDomain: boolean;
  socials: Record<string, string>;
  leadId: string | null;
  doNotEmail: boolean;
  note: string;
  foundAt: string;
}

/** What the check looks for, and how the last check went. */
export interface RedditSettings {
  subreddits: string[];
  strong: string[];
  weak: string[];
  block: string[];
  minScore: number;
  lastCheckedAt: string | null;
  lastOkAt: string | null;
  lastStatus: LastStatus | null;
  lastError: string;
}

/** The settings as typed: one phrase per line. */
export interface SettingsDraft {
  subs: string;
  strong: string;
  weak: string;
  block: string;
  minScore: string;
}

/** What the "What to look for" card saves. */
export interface SettingsPayload {
  subreddits: string[];
  strong: string[];
  weak: string[];
  block: string[];
  minScore: number;
}

/** The editable half of a post, as the sheet holds it. */
export interface LeadDraft {
  status: LeadStatus;
  brand: string;
  website: string;
  notes: string;
}

/** The editable half of an address, as the sheet holds it. */
export interface EmailDraft {
  brand: string;
  website: string;
  note: string;
  doNotEmail: boolean;
}

/** The result of every write: it never throws, it says what happened. */
export interface WriteResult<Row = unknown> {
  ok: boolean;
  message?: string;
  row?: Row;
  /** The row is no longer there (a colleague removed it). */
  gone?: boolean;
}

export interface CustomerResult extends WriteResult<RedditLead> {
  /** The customer was made but the post could not be linked to them: the caller must never make a second one. */
  partial?: boolean;
  customerId?: string | null;
  /** A customer already made from this post was linked instead of making another. */
  reused?: boolean;
}

// ─── The website server's two routes (worker/lib/redditLeads.js) ─────────────────────────────────

export interface CheckResult {
  ok: boolean;
  throttled?: boolean;
  subreddits: number;
  fetched: number;
  matched: number;
  saved: number;
  errors?: string[];
  notes?: string[];
}

export interface FoundEmail {
  email: string;
  kind: EmailKind;
  ownDomain: boolean;
  source?: string;
}

export interface FinderResult {
  ok: boolean;
  site: string;
  host?: string;
  pages: unknown[];
  emails: FoundEmail[];
  socials: Record<string, string>;
  robotsBlocked?: boolean;
  message?: string;
}

export interface SaveEmailsSite {
  brand: string;
  website: string;
  leadId: string | null;
  socials: Record<string, string>;
  note?: string;
}

export interface SaveEmailsReport {
  ok: boolean;
  saved: LeadEmail[];
  duplicates: string[];
  failed: { email: string; message: string }[];
}
