import { useState } from 'react';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import { useToast } from '@/components/toast/toast-provider';
import { ScreenHeader } from '@/components/ui/screen-header';
import { ViewSwap } from '@/components/ui/view-swap';
import { useTheme } from '@/theme/theme-provider';
import {
  useLeads,
  useLeadMessages,
  useReplyToLead,
  useSendLeadAttachment,
  useSetLeadTakeover,
} from '@/data/leads/hooks';
import type { LeadConvoId } from '@/data/leads/types';

import { LeadThreadView } from './leads/lead-thread-view';
import { LeadsListView, type LeadSort } from './leads/leads-list-view';

/** Outermost first — `ViewSwap` reads the direction of travel from this. */
const VIEW_ORDER: readonly string[] = ['list', 'thread'];

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err ?? 'Something went wrong'));

/**
 * Leads: the customer conversations that come in from Instagram and Reddit, with
 * the auto replies and any takeover by staff. It used to be the second tab of
 * Chat, next to the team's threads; the team threads are gone, and this is the
 * page More opens.
 */
export function LeadsChat() {
  const theme = useTheme();
  const toast = useToast();
  const { messengerTab, messengerTabEdit } = useAuth();
  const canViewLeads = messengerTab('leads');
  const canEditLeads = messengerTabEdit('leads');

  const leadsQuery = useLeads(canViewLeads);
  const leads = leadsQuery.data ?? [];
  const [activeConvo, setActiveConvo] = useState<LeadConvoId | null>(null);
  const [leadsRefreshing, setLeadsRefreshing] = useState(false);
  // Held here rather than in `LeadsListView`, which unmounts while a lead's
  // conversation is open — a state local to it would reset on every back nav.
  const [leadSort, setLeadSort] = useState<LeadSort>('value');

  const activeLead = activeConvo ? (leads.find((l) => l.convo === activeConvo) ?? null) : null;
  const leadMessagesQuery = useLeadMessages(canViewLeads ? activeConvo : null);
  const replyToLead = useReplyToLead();
  const sendLeadAttachment = useSendLeadAttachment();
  const setLeadTakeover = useSetLeadTakeover();

  async function handleLeadsRefresh() {
    setLeadsRefreshing(true);
    await leadsQuery.refetch();
    setLeadsRefreshing(false);
  }

  const leaveLeads = () => router.back();

  if (!canViewLeads) {
    return (
      <View style={[styles.flex, { backgroundColor: theme.screen }]}>
        <ScreenHeader title="Leads" onBack={leaveLeads} />
        <Text style={[styles.locked, { color: theme.textSecondary }]}>
          Leads are not switched on for your account. Ask an admin to turn them on for you.
        </Text>
      </View>
    );
  }

  if (activeLead) {
    return (
      <ViewSwap viewKey="thread" order={VIEW_ORDER} style={[styles.flex, { backgroundColor: theme.screen }]}>
        <LeadThreadView
          // Keyed by conversation so the draft and recording reset moving between leads.
          key={activeLead.convo}
          lead={activeLead}
          messages={leadMessagesQuery.data ?? []}
          loading={leadMessagesQuery.isLoading}
          sending={replyToLead.isPending || sendLeadAttachment.isPending}
          canPost={canEditLeads}
          takeoverBusy={setLeadTakeover.isPending}
          onBack={() => setActiveConvo(null)}
          onSendText={(text) => replyToLead.mutateAsync({ convo: activeLead.convo, text })}
          onSendAttachment={(file) => sendLeadAttachment.mutateAsync({ convo: activeLead.convo, file })}
          onTakeover={(muted) =>
            setLeadTakeover.mutate(
              { convo: activeLead.convo, muted },
              { onError: (err) => toast.show({ message: messageOf(err), tone: 'bad' }) },
            )
          }
        />
      </ViewSwap>
    );
  }

  return (
    <ViewSwap viewKey="list" order={VIEW_ORDER} style={[styles.flex, { backgroundColor: theme.screen }]}>
      <LeadsListView
        leads={leads}
        loading={leadsQuery.isLoading}
        activeConvo={activeConvo}
        refreshing={leadsRefreshing}
        onRefresh={handleLeadsRefresh}
        onOpen={setActiveConvo}
        sort={leadSort}
        onChangeSort={setLeadSort}
        onBack={leaveLeads}
      />
    </ViewSwap>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  locked: {
    paddingHorizontal: 28,
    paddingTop: 24,
    fontSize: 14,
    lineHeight: 20,
  },
});
