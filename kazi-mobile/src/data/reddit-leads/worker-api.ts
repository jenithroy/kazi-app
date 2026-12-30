/**
 * The website's own server routes behind Reddit Leads (`worker/lib/redditLeads.js` in the web repo):
 *
 *   POST /api/reddit-leads/sync        "Check now": the same check the server runs every 30 minutes
 *   POST /api/reddit-leads/find-email  read ONE business's public contact pages and say which addresses they show
 *
 * Called with the same session token every query carries; the server checks it against the caller's permissions itself, so a phone
 * cannot do anything the website would refuse. `EXPO_PUBLIC_API_URL` overrides the address (a staging copy); it is the website's own.
 */

import { getSupabaseAccessToken } from '@/lib/supabase';

import type { CheckResult, FinderResult } from './types';

const BASE = (process.env.EXPO_PUBLIC_API_URL ?? 'https://kazimfg.com.np').trim().replace(/\/+$/, '');

async function call<T>(path: string, body?: unknown): Promise<T> {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error('Sign in to use Reddit leads.');

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }

  let json: { error?: unknown } | null = null;
  try {
    json = (await res.json()) as { error?: unknown } | null;
  } catch {
    /* not JSON: said below */
  }
  if (!res.ok) throw new Error(typeof json?.error === 'string' ? json.error : `That didn't work (${res.status}).`);
  if (!json) throw new Error("The server's answer could not be read. Has the website been updated with Reddit Leads?");
  return json as T;
}

/** Run a check now. */
export const runRedditCheck = (): Promise<CheckResult> => call<CheckResult>('/api/reddit-leads/sync');

/** Read a business's public contact pages. */
export async function runEmailFinder(url: string): Promise<FinderResult> {
  const json = await call<{ result?: FinderResult }>('/api/reddit-leads/find-email', { url });
  if (!json.result) throw new Error("The server's answer could not be read.");
  return json.result;
}
