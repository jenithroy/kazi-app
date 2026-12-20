import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import { useAuth } from '@/auth/auth-context';
import { useToast } from '@/components/toast/toast-provider';
import { Avatar, tintFromSeed } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { Icon } from '@/components/ui/icon';
import { isBlocked, ScreenGate } from '@/components/ui/screen-gate';
import { StatusPill } from '@/components/ui/status-pill';
import { useDeleteWorker, useSaveWorker, useWorkers } from '@/data/piece-work/hooks';
import { draftOfWorker, emptyWorkerDraft, isActiveWorker, nameTaken, usualWork, workerProblem, writeProblem } from '@/data/piece-work/rules';
import type { Worker, WorkerDraft } from '@/data/piece-work/types';
import { fontFamily, tabularNums } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

import { WorkerSheet, type WorkerSheetState } from './worker-sheet';

const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

type WorkerFilter = 'active' | 'inactive' | 'all';

/**
 * The people paid per piece, as a tab of the Employees screen: a search and filter, a list that opens each worker in a sheet, and "Add
 * worker". They are not employees: they do not sign in and have no position, pay or hours here; the price of a piece is set per order
 * when work is handed over in Production (the website's Workers pane, migration 0085).
 *
 * Everyone who can edit Employees, Production or Orders can add and change workers (the database says so too: `canEdit` is only the
 * screen's courtesy). Owns its own reads and writes, so the directory and payroll tabs beside it know nothing about it.
 */
export function WorkersTab({ canEdit, bottomInset = 0 }: { canEdit: boolean; bottomInset?: number }) {
  const theme = useTheme();
  const toast = useToast();
  const { canView } = useAuth();
  const canSeeWork = canView('order-management');

  const query = useWorkers();
  const { data } = query;
  const saveWorker = useSaveWorker();
  const deleteWorker = useDeleteWorker();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<WorkerFilter>('active');
  const [sheet, setSheet] = useState<WorkerSheetState | null>(null);
  const sheetKey = useRef(0);

  if (isBlocked(query) || !data) return <ScreenGate queries={[query]} />;

  const open = (worker: Worker | null) => {
    sheetKey.current += 1;
    setSheet({ key: sheetKey.current, draft: worker ? draftOfWorker(worker) : emptyWorkerDraft(), worker });
  };

  const active = data.filter(isActiveWorker).length;
  const q = search.trim().toLowerCase();
  const matches = (w: Worker) => !q || `${w.name} ${w.phone} ${w.notes} ${usualWork(w)}`.toLowerCase().includes(q);
  const inFilter = (w: Worker, f: WorkerFilter) => f === 'all' || (f === 'active' ? isActiveWorker(w) : !isActiveWorker(w));
  const list = data
    .filter((w) => matches(w) && inFilter(w, filter))
    .sort((a, b) => Number(isActiveWorker(b)) - Number(isActiveWorker(a)) || a.name.localeCompare(b.name));
  const chips = (['active', 'inactive', 'all'] as const).map((f) => ({
    id: f,
    label: f === 'active' ? 'Active' : f === 'inactive' ? 'Inactive' : 'All',
    count: data.filter((w) => matches(w) && inFilter(w, f)).length,
  }));

  const onSave = async (draft: WorkerDraft): Promise<string | null> => {
    const problem = workerProblem(draft);
    if (problem) return problem;
    if (nameTaken(data, draft.name, draft.id ?? '')) {
      return `There is already a worker called ${draft.name.trim()}. If this is a different person, add something to tell them apart, like “Ram (cutter)”.`;
    }
    try {
      await saveWorker.mutateAsync(draft);
      toast.show({ message: draft.id ? `${draft.name.trim()} saved` : `${draft.name.trim()} added. Hand them work from an order in Production.`, tone: 'ok' });
      if (!draft.id) { setFilter(draft.status === 'inactive' ? 'inactive' : 'active'); setSearch(''); }
      return null;
    } catch (err) {
      return writeProblem(err);
    }
  };

  const onDelete = async (worker: Worker): Promise<string | null> => {
    try {
      await deleteWorker.mutateAsync(worker.id);
      toast.show({ message: `${worker.name} deleted`, tone: 'ok' });
      return null;
    } catch (err) {
      return writeProblem(err);
    }
  };

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 110 + bottomInset }]}>
        <Card elevation="hero" style={styles.summary}>
          <View style={styles.summaryTop}>
            <View style={styles.gap6}>
              <Text style={[styles.eyebrow, { color: theme.onHero.textMuted }]}>Active workers</Text>
              <Text style={[styles.big, tabularNums, { color: theme.onHero.text }]}>{active}</Text>
            </View>
            <View style={[styles.gap6, styles.alignEnd]}>
              <Text style={[styles.eyebrow, { color: theme.onHero.textMuted }]}>Inactive</Text>
              <Text style={[styles.mid, tabularNums, { color: theme.onHero.text }]}>{data.length - active}</Text>
            </View>
          </View>
          <Text style={[styles.note, { color: theme.onHero.textMuted }]}>
            Paid per piece, not a salary. They do not sign in: they are handed Cutting, Stitching or Finishing from an order in Production, at the price set for that order.
          </Text>
        </Card>

        <FilterChips
          title="Show workers"
          chips={chips}
          active={filter}
          onChange={setFilter}
          query={search}
          onQueryChange={setSearch}
          searchPlaceholder="Search name, phone or step"
        />

        <View style={styles.list}>
          {list.map((w, i) => (
            <Animated.View key={w.id} entering={FadeInUp.delay(Math.min(i, 6) * 30).duration(220)}>
              <Pressable onPress={() => open(w)} style={[styles.row, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}>
                <View style={isActiveWorker(w) ? undefined : styles.dimmed}>
                  <Avatar initials={initialsOf(w.name)} tint={tintFromSeed(initialsOf(w.name))} size="lg" />
                </View>
                <View style={styles.rowText}>
                  <Text style={[styles.name, { color: theme.textPrimary }]} numberOfLines={1}>{w.name}</Text>
                  <View style={styles.subRow}>
                    <Text style={[styles.sub, { color: theme.textSecondary }]} numberOfLines={1}>{usualWork(w)}</Text>
                    {w.phone ? <Text style={[styles.phone, { color: theme.textSecondary }]}>{w.phone}</Text> : null}
                  </View>
                </View>
                <StatusPill status={isActiveWorker(w) ? 'on-track' : 'draft'} label={isActiveWorker(w) ? 'Active' : 'Inactive'} />
              </Pressable>
            </Animated.View>
          ))}
        </View>

        {list.length === 0 ? (
          <EmptyState
            icon="users"
            title={data.length === 0 ? 'No workers yet' : 'No one matches that'}
            message={data.length === 0 ? 'Add the people who are paid per piece: cutters, stitchers and finishers.' : 'Try another filter, or add the person as a new worker.'}
          />
        ) : null}
      </ScrollView>

      {canEdit ? (
        <Pressable
          onPress={() => open(null)}
          style={[styles.fab, { bottom: 24 + bottomInset, backgroundColor: theme.accent, boxShadow: theme.scheme === 'light' ? '0 12px 26px -12px rgba(20,122,87,0.95)' : undefined }]}
        >
          <Icon name="plus" size={18} color={theme.accentText} />
          <Text style={[styles.fabLabel, { color: theme.accentText }]}>Add worker</Text>
        </Pressable>
      ) : null}

      <WorkerSheet state={sheet} canEdit={canEdit} canSeeWork={canSeeWork} onSave={onSave} onDelete={onDelete} onClose={() => setSheet(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 20, paddingTop: 4, gap: 16 },
  summary: { padding: 17, gap: 13 },
  summaryTop: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 14 },
  gap6: { gap: 6 },
  alignEnd: { alignItems: 'flex-end' },
  eyebrow: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  big: { fontSize: 30, fontWeight: '600', letterSpacing: -0.03 * 30, lineHeight: 30 },
  mid: { fontSize: 19, fontWeight: '600', letterSpacing: -0.02 * 19, lineHeight: 19 },
  note: { fontFamily: fontFamily.medium, fontSize: 11.5, lineHeight: 11.5 * 1.4 },
  list: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, padding: 14 },
  dimmed: { opacity: 0.55 },
  rowText: { flex: 1, gap: 4, minWidth: 0 },
  name: { fontFamily: fontFamily.semibold, fontSize: 15 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 7, minWidth: 0 },
  sub: { fontSize: 12.5, flexShrink: 1 },
  phone: { fontFamily: fontFamily.mono, fontSize: 11, flexShrink: 0, opacity: 0.75 },
  fab: { position: 'absolute', right: 20, height: 52, paddingLeft: 17, paddingRight: 20, borderRadius: 17, flexDirection: 'row', alignItems: 'center', gap: 9 },
  fabLabel: { fontFamily: fontFamily.semibold, fontSize: 14.5 },
});
