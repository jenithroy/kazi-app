import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { askConfirm } from '@/components/ui/ask-confirm';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { useWorkerWork } from '@/data/piece-work/hooks';
import { nprText, payOf, stepShort, totalPay } from '@/data/piece-work/rules';
import { PIECE_STAGE_IDS, type PieceStageId, type Worker, type WorkerDraft } from '@/data/piece-work/types';
import { fontFamily, tabularNums } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

/** What the sheet is open for. `key` changes every time it opens, so the form starts afresh. */
export interface WorkerSheetState {
  key: number;
  draft: WorkerDraft;
  /** The worker as they are saved, for a person already on the list (their record, and the work handed to them). */
  worker: Worker | null;
}

export interface WorkerSheetProps {
  state: WorkerSheetState | null;
  canEdit: boolean;
  /** Whether the viewer may read piece work at all (Production or Orders): without it the sheet does not ask for it. */
  canSeeWork: boolean;
  /** Resolve to null once done, or to the words to show when it was refused. */
  onSave: (draft: WorkerDraft) => Promise<string | null>;
  onDelete: (worker: Worker) => Promise<string | null>;
  onClose: () => void;
}

/**
 * One worker, in a sheet: who they are, which steps they usually do, and (for a person already on the list) what they have been handed.
 * Workers are paid per piece and do not sign in, so there is nothing here about pay rates or logins: the price of a piece is set per
 * order, when the work is handed over in Production. A worker who has been handed work cannot be deleted (the database refuses, and
 * the sheet says why): make them Inactive, which keeps their record.
 */
export function WorkerSheet({ state, canEdit, canSeeWork, onSave, onDelete, onClose }: WorkerSheetProps) {
  // Closing clears `state` at once; the last one stays on screen while the sheet slides away.
  const [kept, setKept] = useState(state);
  if (state && state !== kept) setKept(state);
  const s = state ?? kept;

  return (
    <BottomSheet visible={state !== null} onClose={onClose} title="Worker" maxHeight={780}>
      {s ? <WorkerForm key={s.key} s={s} canEdit={canEdit} canSeeWork={canSeeWork} onSave={onSave} onDelete={onDelete} onClose={onClose} /> : null}
    </BottomSheet>
  );
}

function WorkOnRecord({ workerId }: { workerId: string }) {
  const theme = useTheme();
  const query = useWorkerWork(workerId);
  const rows = query.data ?? [];

  if (query.isLoading) return <Text style={[styles.muted, { color: theme.textSecondary }]}>Loading their work…</Text>;
  if (query.isError) return <Text style={[styles.muted, { color: theme.dangerWashText }]}>Could not load their work.</Text>;
  if (rows.length === 0) {
    return <Text style={[styles.muted, { color: theme.textSecondary }]}>No work has been handed to them yet. It is handed over from an order in Production.</Text>;
  }
  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: theme.textSecondary }]}>{`WORK ON RECORD · ${rows.length}`}</Text>
      {rows.map((w) => (
        <View key={w.id} style={[styles.workRow, { backgroundColor: theme.draftWash, borderColor: theme.border }]}>
          <Text style={[styles.workOrder, { color: theme.textPrimary }]} numberOfLines={1}>
            {w.orderRef || 'Order'}{w.customer ? ` · ${w.customer}` : ''}
          </Text>
          <Text style={[styles.workMeta, tabularNums, { color: theme.textSecondary }]}>
            {stepShort(w.stage)}: {w.done.toLocaleString('en-US')} × {nprText(w.rate)} = {nprText(payOf(w))}
          </Text>
        </View>
      ))}
      <Text style={[styles.muted, tabularNums, { color: theme.textSecondary }]}>
        In all, at the prices set on each order: {nprText(totalPay(rows))}
      </Text>
    </View>
  );
}

function WorkerForm({ s, canEdit, canSeeWork, onSave, onDelete, onClose }: { s: WorkerSheetState } & Omit<WorkerSheetProps, 'state'>) {
  const theme = useTheme();
  const creating = s.draft.id === null;
  const [draft, setDraft] = useState<WorkerDraft>(s.draft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const patch = (p: Partial<WorkerDraft>) => { setDraft((d) => ({ ...d, ...p })); setError(''); };
  const toggle = (id: PieceStageId) => patch({ stages: draft.stages.includes(id) ? draft.stages.filter((x) => x !== id) : [...draft.stages, id] });
  const ro = !canEdit;

  const save = async () => {
    if (saving || ro) return;
    setSaving(true);
    const refused = await onSave(draft);
    if (refused === null) { onClose(); return; }
    setSaving(false);
    setError(refused);
  };

  const remove = () => {
    const w = s.worker;
    if (!w || saving || ro) return;
    askConfirm(
      { title: `Delete ${w.name}?`, body: 'A worker who has been handed work cannot be deleted: make them Inactive instead, which keeps their record.' },
      async () => {
        setSaving(true);
        const refused = await onDelete(w);
        if (refused === null) { onClose(); return; }
        setSaving(false);
        setError(refused);
      },
    );
  };

  return (
    <View style={styles.form}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: theme.textPrimary }]}>{creating ? 'New worker' : s.worker?.name ?? draft.name}</Text>
        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>Paid per piece, not a salary. Workers do not sign in.</Text>
      </View>

      <TextField label="Full name" value={draft.name} onChangeText={(v) => patch({ name: v })} placeholder="Worker's full name" autoCapitalize="words" />
      <TextField label="Phone" value={draft.phone} onChangeText={(v) => patch({ phone: v })} placeholder="98…" keyboardType="phone-pad" />

      <View style={styles.group}>
        <Text style={[styles.label, { color: theme.textSecondary }]}>Usually works at</Text>
        <View style={styles.chipWrap}>
          {PIECE_STAGE_IDS.map((id) => {
            const on = draft.stages.includes(id);
            return (
              <Pressable
                key={id}
                onPress={() => !ro && toggle(id)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[styles.chip, { backgroundColor: on ? theme.accentWash : theme.surface, borderColor: on ? theme.accentWashText : theme.border, opacity: ro ? 0.7 : 1 }]}
              >
                <Text style={[styles.chipText, { color: on ? theme.accentWashText : theme.textSecondary }]}>{stepShort(id)}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[styles.muted, { color: theme.textSecondary }]}>
          {draft.stages.length ? 'They are offered first when that step is handed over.' : 'None chosen: they are offered for every step.'}
        </Text>
      </View>

      <View style={styles.group}>
        <Text style={[styles.label, { color: theme.textSecondary }]}>Status</Text>
        <View style={styles.chipWrap}>
          {(['active', 'inactive'] as const).map((st) => {
            const on = draft.status === st;
            return (
              <Pressable
                key={st}
                onPress={() => !ro && patch({ status: st })}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[styles.chip, { backgroundColor: on ? theme.selectedSurface : theme.surface, borderColor: on ? theme.selectedBorder : theme.border, opacity: ro ? 0.7 : 1 }]}
              >
                <Text style={[styles.chipText, { color: on ? theme.selectedText : theme.textPrimary }]}>{st === 'active' ? 'Active' : 'Inactive'}</Text>
              </Pressable>
            );
          })}
        </View>
        {draft.status === 'inactive' ? (
          <Text style={[styles.muted, { color: theme.textSecondary }]}>They are not offered when work is handed over. Their record stays.</Text>
        ) : null}
      </View>

      <TextField label="Notes" value={draft.notes} onChangeText={(v) => patch({ notes: v })} placeholder="Skills, machine, how they are paid…" autoCapitalize="sentences" />

      {!creating && s.worker ? (
        <Text style={[styles.muted, { color: theme.textSecondary }]}>
          Added by {s.worker.createdBy || 'someone'}{s.worker.updatedBy && s.worker.updatedBy !== s.worker.createdBy ? ` · last changed by ${s.worker.updatedBy}` : ''}
        </Text>
      ) : null}

      {!creating && canSeeWork && s.worker ? <WorkOnRecord workerId={s.worker.id} /> : null}

      {error ? <Text style={[styles.error, { color: theme.dangerWashText }]} accessibilityRole="alert">{error}</Text> : null}

      {canEdit ? (
        <View style={styles.footer}>
          <Button label={creating ? 'Add worker' : 'Save changes'} onPress={save} loading={saving} fullWidth style={styles.save} />
          {!creating ? <Button label="Delete" variant="dangerOutline" onPress={remove} disabled={saving} fullWidth /> : null}
        </View>
      ) : (
        <Text style={[styles.muted, { color: theme.textSecondary }]}>View only. Changing workers needs edit rights on Employees or Production.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  head: { gap: 2 },
  title: { fontFamily: fontFamily.semibold, fontSize: 18 },
  subtitle: { fontSize: 12.5 },
  group: { gap: 8 },
  label: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontFamily: fontFamily.semibold, fontSize: 13 },
  muted: { fontSize: 12.5, lineHeight: 18 },
  workRow: { borderRadius: 12, borderWidth: 1, padding: 11, gap: 4 },
  workOrder: { fontFamily: fontFamily.semibold, fontSize: 13.5 },
  workMeta: { fontFamily: fontFamily.medium, fontSize: 12 },
  error: { fontSize: 12.5, lineHeight: 18 },
  footer: { gap: 10, paddingTop: 2 },
  save: { height: 54 },
});
