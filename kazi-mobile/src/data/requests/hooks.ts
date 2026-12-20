import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useNotifications } from '@/data/notifications/context';
import { fetchPeopleNames } from '@/data/profile/api';
import { profileKeys } from '@/data/profile/hooks';
import { isSupabaseConfigured } from '@/lib/supabase';

import * as api from './api';
import { requestKeys } from './keys';
import { mockPersonName } from './mock';
import { isUuid } from './normalise';
import type { OutreachRequest, RequestActionCall } from './types';

/** How often an open sheet looks again, so a change a colleague makes shows without closing it. */
const LOOK_AGAIN_MS = 20_000;

/**
 * One request by id: the row, `null` when there is no such request or this person may not see it, or an error. `enabled` is false for
 * no id (the sheet is closed) and for something that is not an id.
 */
export function useRequest(id: string | null) {
  const valid = !!id && isUuid(id);
  return useQuery({
    queryKey: requestKeys.one(id ?? ''),
    queryFn: () => api.fetchRequest(id ?? ''),
    enabled: valid,
    // It was just opened from a notification: show what is cached at once, but always look again.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: isSupabaseConfigured && valid ? LOOK_AGAIN_MS : false,
    retry: 1,
  });
}

/**
 * Does one thing to a request (take it, accept it, ...). On success the sheet's own copy is replaced with the row the database
 * answered with, and the notification list looks again so its badge agrees.
 *
 * It has its own `onError` on purpose: the sheet shows the database's sentence itself, and without one the app's catch-all would
 * put a second "Not saved" toast on top.
 */
export function useRequestAction() {
  const queryClient = useQueryClient();
  const { refresh } = useNotifications();
  return useMutation<OutreachRequest, Error, RequestActionCall>({
    mutationFn: (call) => api.performAction(call),
    onSuccess: (row) => {
      queryClient.setQueryData<OutreachRequest | null>(requestKeys.one(row.id), row);
      refresh();
    },
    onError: () => {},
  });
}

/**
 * `people.id` to a name: the existing people list (the same read, and the same cache, as `usePeopleNames`), and in the mock the made-up
 * teammates. Null when nobody is known by that id. `enabled` is false while the sheet is closed, so the list is only fetched for a person
 * who opens a request.
 */
export function useRequestPersonName(enabled: boolean): (id: string) => string | null {
  const people = useQuery({ queryKey: profileKeys.names(), queryFn: fetchPeopleNames, staleTime: 5 * 60_000, enabled });
  const list = people.data;
  return useCallback(
    (id: string) => list?.find((person) => person.id === id)?.name ?? (isSupabaseConfigured ? null : mockPersonName(id)),
    [list],
  );
}
