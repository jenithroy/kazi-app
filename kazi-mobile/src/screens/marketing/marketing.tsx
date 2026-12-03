import { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import { askConfirm } from '@/components/ui/ask-confirm';
import { useToast } from '@/components/toast/toast-provider';
import { HeaderAccount } from '@/components/ui/header-account';
import { Icon } from '@/components/ui/icon';
import { PermissionNotice } from '@/components/ui/permission-notice';
import { RiseIn } from '@/components/ui/rise-in';
import { Segmented } from '@/components/ui/segmented';
import { isBlocked, ScreenGate } from '@/components/ui/screen-gate';
import { useModulePresentation } from '@/components/tab-bar/use-own-tab';
import { useBackHandler } from '@/lib/use-back-handler';
import { useScrollTop } from '@/lib/use-scroll-top';
import { ScreenHeader } from '@/components/ui/screen-header';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';
import { useAddEntry, useEntries, useRemoveEntry, useRestoreEntry, useUpdateEntry } from '@/data/marketing/hooks';
import { TODAY } from '@/data/marketing/mock';
import type { CalendarEntry, KindFilter, MarketingView, MonthCursor, SelectedDay } from '@/data/marketing/types';

import { DayPanel } from './day-panel';
import { EntrySheet } from './entry-sheet';
import { ListView } from './list-view';
import { MonthGrid } from './month-grid';

export function Marketing() {
  const theme = useTheme();
  const toast = useToast();
  const { can, messengerTab } = useAuth();
  const canEdit = can('marketing');
  // The leads inbox moved here from More; it needs the same Leads grant as before.
  const canLeads = messengerTab('leads');
  // A tab for this position means this screen is a root destination, so the
  // header's back chevron would have nothing to go back to.
  const { showBack, bottomInset } = useModulePresentation('marketing');

  const entriesQuery = useEntries();
  const { data: entries } = entriesQuery;
  const addEntry = useAddEntry();
  const updateEntry = useUpdateEntry();
  const removeEntry = useRemoveEntry();
  const restoreEntry = useRestoreEntry();

  const [view, setView] = useState<MarketingView>('calendar');
  const scrollRef = useScrollTop(view);
  const [cursor, setCursor] = useState<MonthCursor>({ y: TODAY.y, m: TODAY.m });
  const [selected, setSelected] = useState<SelectedDay>({ y: TODAY.y, m: TODAY.m, d: TODAY.d });
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [sheetMode, setSheetMode] = useState<'new' | 'edit' | null>(null);
  const [draft, setDraft] = useState<CalendarEntry | null>(null);

  // The List view is a second view of the same month, not a filter — back
  // returns to the calendar it was opened from before leaving the module.
  useBackHandler(() => {
    if (view !== 'calendar') {
      setView('calendar');
      return true;
    }
    return false;
  });

  if (isBlocked(entriesQuery) || !entries) return (
      <ScreenGate
        queries={[entriesQuery]}
        header={<ScreenHeader title="Marketing" showBack={showBack} rightSlot={<HeaderAccount size="md" />} />}
      />
    );

  const dayEntries = entries.filter((e) => e.y === selected.y && e.m === selected.m && e.d === selected.d);

  const shiftMonth = (n: number) => {
    setCursor((c) => {
      const t = c.m + n;
      return { y: c.y + Math.floor(t / 12), m: ((t % 12) + 12) % 12 };
    });
  };

  const openEntry = (e: CalendarEntry) => {
    if (!canEdit) return;
    setSheetMode('edit');
    setDraft({ ...e });
  };

  const newEntry = () => {
    if (!canEdit) return;
    setSheetMode('new');
    setDraft({ id: `e${Date.now()}`, y: selected.y, m: selected.m, d: selected.d, kind: 'post', title: '', notes: '', person: 'pt' });
  };

  const closeSheet = () => {
    setSheetMode(null);
    setDraft(null);
  };

  const patchDraft = (patch: Partial<CalendarEntry>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const handleSave = () => {
    if (!draft) return;
    const next: CalendarEntry = { ...draft, title: draft.title.trim() || 'Untitled entry', notes: draft.notes.trim() };
    const exists = entries.some((e) => e.id === next.id);
    if (exists) updateEntry.mutate({ id: next.id, updates: next });
    else addEntry.mutate(next);
    setSelected({ y: next.y, m: next.m, d: next.d });
    setCursor({ y: next.y, m: next.m });
    closeSheet();
  };

  const handleDelete = () => askConfirm({ title: 'Delete this entry?', body: 'It is removed from the web app too.' }, () => handleDeleteNow());
  const handleDeleteNow = () => {
    if (!draft) return;
    const removed = draft;
    removeEntry.mutate(removed.id);
    closeSheet();
    toast.show({ message: 'Entry deleted', tone: 'ok', action: { label: 'Undo', onPress: () => restoreEntry.mutate(removed) } });
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.screen }]}>
      <ScreenHeader
        title="Marketing"
        showBack={showBack}
        rightSlot={<HeaderAccount size="md" />}
      />

      <ScrollView ref={scrollRef} contentContainerStyle={[styles.content, { paddingBottom: 100 + bottomInset }]}>
        <PermissionNotice section="marketing" />
        {canLeads ? (
          <Pressable
            onPress={() => router.push('/leads-chat')}
            accessibilityRole="button"
            accessibilityLabel="Open the leads chat"
            style={[styles.leadsCard, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}
          >
            <View style={[styles.leadsIcon, { backgroundColor: theme.accentWash }]}>
              <Icon name="message-circle" size={18} color={theme.accent} />
            </View>
            <View style={styles.leadsText}>
              <Text style={[styles.leadsTitle, { color: theme.textPrimary }]}>Leads chat</Text>
              <Text style={[styles.leadsNote, { color: theme.textSecondary }]}>Enquiries and auto replies</Text>
            </View>
            <Icon name="chevron-right" size={17} color={theme.textSecondary} />
          </Pressable>
        ) : null}
        {/* Month | List used to sit in the header beside the bell and avatar and
            squeezed the title down to "Market…"; it is a view switch for the
            page, so it lives at the top of the page. */}
        <Segmented
          fill
          value={view}
          onChange={setView}
          options={[
            { value: 'calendar', label: 'Month' },
            { value: 'list', label: 'List' },
          ]}
        />
        {/* Month and List are alternatives in the same frame, so they rise in
            place rather than travelling — the same treatment the attendance
            tabs get. */}
        <RiseIn viewKey={view}>
          {view === 'calendar' ? (
            <View style={styles.viewBody}>
              <MonthGrid
                entries={entries}
                cursor={cursor}
                selected={selected}
                onPrevMonth={() => shiftMonth(-1)}
                onNextMonth={() => shiftMonth(1)}
                onSelectDay={(day) => setSelected({ y: cursor.y, m: cursor.m, d: day })}
              />
              <DayPanel selected={selected} entries={dayEntries} onOpen={openEntry} onNewEntry={newEntry} />
            </View>
          ) : (
            <ListView entries={entries} cursor={cursor} kindFilter={kindFilter} onFilterChange={setKindFilter} onOpen={openEntry} />
          )}
        </RiseIn>
      </ScrollView>

      {canEdit ? (
        <Pressable
          onPress={newEntry}
          style={[
            styles.fab,
            {
              bottom: 24 + bottomInset,
              backgroundColor: theme.accent,
              boxShadow: theme.scheme === 'light' ? '0 12px 26px -12px rgba(20,122,87,0.95)' : undefined,
            },
          ]}
        >
          <Icon name="plus" size={24} color={theme.accentText} />
        </Pressable>
      ) : null}

      <EntrySheet visible={!!sheetMode} mode={sheetMode} draft={draft} onClose={closeSheet} onChange={patchDraft} onSave={handleSave} onDelete={handleDelete} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  leadsCard: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 18, padding: 14 },
  leadsIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  leadsText: { flex: 1, gap: 2 },
  leadsTitle: { fontFamily: fontFamily.semibold, fontSize: 15 },
  leadsNote: { fontFamily: fontFamily.regular, fontSize: 12.5 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, paddingBottom: 100, gap: 16 },
  // The calendar's two blocks used to be a fragment, so `content`'s gap sat
  // between them; wrapped for the transition, they need it here instead.
  viewBody: { gap: 16 },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    width: 56,
    height: 56,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
