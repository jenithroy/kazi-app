import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import * as api from './api';
import { redditKeys } from './keys';
import type { LeadEmail, RedditLead } from './types';

/** The website looks again every few minutes while the page is open; so does this. */
const LOOK_AGAIN_MS = 5 * 60 * 1000;

/** The posts are the screen: without them it is an error. */
export function useRedditLeads() {
  return useQuery({ queryKey: redditKeys.leads(), queryFn: api.fetchLeads, refetchInterval: LOOK_AGAIN_MS });
}

/** The email list may fail without taking the screen down; the screen says when it could not be read. */
export function useLeadEmails() {
  return useQuery({ queryKey: redditKeys.emails(), queryFn: api.fetchEmails, refetchInterval: LOOK_AGAIN_MS });
}

export function useRedditSettings() {
  return useQuery({ queryKey: redditKeys.settings(), queryFn: api.fetchSettings, refetchInterval: LOOK_AGAIN_MS });
}

/**
 * What a save just changed, put into the lists at once so the screen does not wait for the next read. The read that follows
 * (`refresh`) replaces all of it.
 */
export function useRedditCache() {
  const qc = useQueryClient();
  return useMemo(
    () => ({
      patchLead: (row: RedditLead) =>
        qc.setQueryData<RedditLead[]>(redditKeys.leads(), (old) => old?.map((l) => (l.id === row.id ? row : l))),
      patchEmail: (row: LeadEmail) =>
        qc.setQueryData<LeadEmail[]>(redditKeys.emails(), (old) => old?.map((e) => (e.id === row.id ? row : e))),
      dropEmail: (id: string) => qc.setQueryData<LeadEmail[]>(redditKeys.emails(), (old) => old?.filter((e) => e.id !== id)),
      // a list that never loaded is left alone (returning undefined changes nothing): putting just these rows in would pass for the whole list
      addEmails: (rows: LeadEmail[]) =>
        qc.setQueryData<LeadEmail[]>(redditKeys.emails(), (old) => {
          if (!old) return undefined;
          const have = new Set(old.map((e) => e.id));
          return [...rows.filter((r) => !have.has(r.id)), ...old];
        }),
      refresh: () => qc.invalidateQueries({ queryKey: redditKeys.all }),
    }),
    [qc],
  );
}
