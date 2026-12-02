/**
 * Data-source selector for Reddit Leads.
 *   reads  → Supabase when configured (a failed read throws; no mock fallback)
 *   writes → Supabase when configured; every writer resolves to `{ ok, message? }` and says what happened, so a sheet can show it
 *   the two server calls ("Check now", "Find emails") → the website's own server routes (`worker-api.ts`)
 * Unconfigured (local development), all of it is the in-memory mock.
 */

import { isSupabaseConfigured } from '@/lib/supabase';
import { liveRead } from '@/lib/supabase/read';

import * as live from './supabase';
import * as writeLive from './supabase-write';
import * as mock from './mock-api';
import { runEmailFinder, runRedditCheck } from './worker-api';
import type { CheckResult, FinderResult } from './types';

export const fetchLeads = isSupabaseConfigured ? liveRead('reddit_leads', live.fetchLeads) : mock.fetchLeads;
export const fetchEmails = isSupabaseConfigured ? liveRead('lead_emails', live.fetchEmails) : mock.fetchEmails;
export const fetchSettings = isSupabaseConfigured ? liveRead('reddit_lead_settings', live.fetchSettings) : mock.fetchSettings;

export const saveLead = isSupabaseConfigured ? writeLive.saveLead : mock.saveLead;
export const addAsCustomer = isSupabaseConfigured ? writeLive.addAsCustomer : mock.addAsCustomer;
export const linkCustomer = isSupabaseConfigured ? writeLive.linkCustomer : mock.linkCustomer;
export const saveEmails = isSupabaseConfigured ? writeLive.saveEmails : mock.saveEmails;
export const updateEmail = isSupabaseConfigured ? writeLive.updateEmail : mock.updateEmail;
export const removeEmail = isSupabaseConfigured ? writeLive.removeEmail : mock.removeEmail;
export const saveSettings = isSupabaseConfigured ? writeLive.saveSettings : mock.saveSettings;

async function liveCheckNow(): Promise<{ ok: boolean; res?: CheckResult; message?: string }> {
  try {
    return { ok: true, res: await runRedditCheck() };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'The check failed.' };
  }
}

async function liveFindEmails(url: string): Promise<{ ok: boolean; res?: FinderResult; message?: string }> {
  try {
    return { ok: true, res: await runEmailFinder(url) };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "That didn't work. Try again." };
  }
}

/** Pull new posts now. `ok` only says the server could be asked; `res` is its answer. */
export const checkNow = isSupabaseConfigured ? liveCheckNow : mock.checkNow;

/** Read a website's public contact pages. `res` is the finder's answer; `ok` only says the server could be asked. */
export const findEmails = isSupabaseConfigured ? liveFindEmails : mock.findEmails;
