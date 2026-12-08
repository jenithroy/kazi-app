import AsyncStorage from '@react-native-async-storage/async-storage';

import { parseCommit, type RawCommit } from './parse';
import type { Commit, CommitFeed } from './types';

/**
 * The public kazi-app repo. The Changelog shows every commit; a commit is "mobile" when it touches the
 * mobile app's folder, and "website" otherwise. The GitHub list filtered by that folder gives the mobile set.
 */
const REPO = 'jenithroy/kazi-app';
const MOBILE_PATH = 'kazi-mobile';
const CACHE_KEY = 'changelog:commits:v3';
const PER_PAGE = 100;
const MAX_PAGES = 3;

interface CachePayload {
  commits: Commit[];
  fetchedAt: string;
}

async function readCache(): Promise<CachePayload | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as CachePayload) : null;
  } catch {
    return null;
  }
}

/**
 * Fetches up to `MAX_PAGES × PER_PAGE` commits from the GitHub REST API,
 * newest first, caching the result. On any network / API failure it falls
 * back to the last cached feed (flagged `stale`); with no cache it rethrows.
 */
async function fetchPages(pathFilter: string | null): Promise<RawCommit[]> {
  const all: RawCommit[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const query = `${pathFilter ? `path=${pathFilter}&` : ''}per_page=${PER_PAGE}&page=${page}`;
    const res = await fetch(`https://api.github.com/repos/${REPO}/commits?${query}`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    // 404 means the repository is not reachable without a login (this call is unauthenticated,
    // and a token can't ship in the bundle). Retrying will never succeed.
    if (res.status === 404) throw new Error('PRIVATE_REPO');
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const batch = (await res.json()) as RawCommit[];
    all.push(...batch);
    if (batch.length < PER_PAGE) break;
  }
  return all;
}

export async function fetchCommitFeed(): Promise<CommitFeed> {
  try {
    const [all, mobile] = await Promise.all([fetchPages(null), fetchPages(MOBILE_PATH)]);
    const mobileShas = new Set(mobile.map((c) => c.sha));
    const commits = all.map((raw) => ({
      ...parseCommit(raw),
      app: mobileShas.has(raw.sha) ? ('mobile' as const) : ('website' as const),
    }));
    const fetchedAt = new Date().toISOString();
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ commits, fetchedAt } satisfies CachePayload));
    return { commits, fetchedAt, stale: false };
  } catch (err) {
    const cached = await readCache();
    if (cached) return { commits: cached.commits, fetchedAt: cached.fetchedAt, stale: true };
    throw err;
  }
}
