/**
 * State for the Leads tab.
 *
 * The bot's data lives behind its own API, not Supabase realtime, so this
 * polls instead of subscribing — a conversation-list refresh every few
 * seconds and a faster one for whichever thread is open. Mirrors the web
 * app's `useLeadsChat` (`src/hooks/useLeadsChat.js`) poll intervals exactly.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAuth } from '@/auth/auth-context';
import { getSupabase } from '@/lib/supabase';

import * as api from './api';
import { leadsKeys } from './keys';
import type { LeadUploadFile } from './api';
import type { LeadConvoId } from './types';

export { isLeadsBotConfigured } from './api';

const LIST_POLL_MS = 8000;
const THREAD_POLL_MS = 4000;

export function useLeads(enabled: boolean) {
  return useQuery({
    queryKey: leadsKeys.list(),
    queryFn: api.fetchLeads,
    enabled,
    // Without the bot's address there is nothing to retry: it used to sit on "Loading…" for several seconds first.
    retry: api.isLeadsBotConfigured ? 2 : false,
    refetchInterval: enabled ? LIST_POLL_MS : false,
  });
}

export function useLeadMessages(convo: LeadConvoId | null) {
  return useQuery({
    queryKey: leadsKeys.messages(convo ?? ''),
    queryFn: () => api.fetchLeadMessages(convo as LeadConvoId),
    enabled: !!convo,
    refetchInterval: convo ? THREAD_POLL_MS : false,
  });
}

export function useReplyToLead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ convo, text }: { convo: LeadConvoId; text: string }) => api.sendLeadReply(convo, text),
    onSuccess: (_data, { convo }) => {
      queryClient.invalidateQueries({ queryKey: leadsKeys.messages(convo) });
      queryClient.invalidateQueries({ queryKey: leadsKeys.list() });
    },
  });
}

export function useSendLeadAttachment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ convo, file }: { convo: LeadConvoId; file: LeadUploadFile }) => api.sendLeadAttachment(convo, file),
    onSuccess: (_data, { convo }) => {
      queryClient.invalidateQueries({ queryKey: leadsKeys.messages(convo) });
      queryClient.invalidateQueries({ queryKey: leadsKeys.list() });
    },
  });
}

export function useSetLeadTakeover() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ convo, muted }: { convo: LeadConvoId; muted: boolean }) => api.setLeadTakeover(convo, muted),
    onSuccess: (_data, { convo }) => {
      queryClient.invalidateQueries({ queryKey: leadsKeys.messages(convo) });
      queryClient.invalidateQueries({ queryKey: leadsKeys.list() });
    },
  });
}

/**
 * Whether *I* want notifications for this one lead — separate from
 * `Lead.isMuted`/`useSetLeadTakeover`, which decide whether the bot or a
 * human answers, not whether staff get pinged. Own row per person per lead.
 */
export function useLeadMute(convo: LeadConvoId | null) {
  const personId = useAuth().profile?.personId;
  const queryClient = useQueryClient();
  const key = leadsKeys.mute(convo ?? '');

  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from('lead_notification_mutes')
        .select('muted')
        .eq('lead_convo', convo)
        .eq('person_id', personId)
        .maybeSingle();
      if (error) throw error;
      return data?.muted === true;
    },
    enabled: !!convo && !!personId,
  });

  const toggle = useMutation({
    mutationFn: async (muted: boolean) => {
      const { error } = await getSupabase()
        .from('lead_notification_mutes')
        .upsert({ lead_convo: convo, person_id: personId, muted }, { onConflict: 'lead_convo,person_id' });
      if (error) throw error;
      return muted;
    },
    onSuccess: (muted) => queryClient.setQueryData(key, muted),
  });

  return { muted: query.data ?? false, setMuted: (muted: boolean) => toggle.mutate(muted) };
}
