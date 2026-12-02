import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as api from './api';

export const profileKeys = {
  names: () => ['people', 'names'] as const,
  avatars: () => ['people', 'avatars'] as const,
  person: (id: string) => ['people', 'profile', id] as const,
  events: (id: string) => ['people', 'events', id] as const,
};

export function usePeopleNames() {
  return useQuery({ queryKey: profileKeys.names(), queryFn: api.fetchPeopleNames, staleTime: 5 * 60_000 });
}

export function useAvatarUrls() {
  return useQuery({ queryKey: profileKeys.avatars(), queryFn: api.fetchAvatarUrls, staleTime: 60_000 });
}

export function usePersonProfile(personId: string | null) {
  return useQuery({
    queryKey: profileKeys.person(personId ?? ''),
    queryFn: () => api.fetchPersonProfile(personId ?? ''),
    enabled: !!personId,
  });
}

export function usePersonEvents(personId: string | null) {
  return useQuery({
    queryKey: profileKeys.events(personId ?? ''),
    queryFn: () => api.fetchPersonEvents(personId ?? ''),
    enabled: !!personId,
  });
}

/** Every change to a profile refreshes that profile, its activity, and the picture index the rest of the app reads. */
function useRefreshProfile(personId: string | null) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: profileKeys.person(personId ?? '') }),
      queryClient.invalidateQueries({ queryKey: profileKeys.events(personId ?? '') }),
      queryClient.invalidateQueries({ queryKey: profileKeys.avatars() }),
    ]);
}

export function useUpdateContact(personId: string | null) {
  const refresh = useRefreshProfile(personId);
  return useMutation({
    mutationFn: (input: { phone: string; address: string; changed: string[] }) =>
      api.updateContact(personId ?? '', { phone: input.phone, address: input.address }, input.changed),
    onSuccess: refresh,
  });
}

export function useSetAvatar(personId: string | null) {
  const refresh = useRefreshProfile(personId);
  return useMutation({
    mutationFn: (localUri: string) => api.setAvatar(personId ?? '', localUri),
    onSuccess: refresh,
  });
}

export function useClearAvatar(personId: string | null) {
  const refresh = useRefreshProfile(personId);
  return useMutation({
    mutationFn: () => api.clearAvatar(personId ?? ''),
    onSuccess: refresh,
  });
}
