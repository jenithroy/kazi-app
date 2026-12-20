import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { askConfirm } from '@/components/ui/ask-confirm';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { OptionSheet } from '@/components/ui/option-sheet';
import { TextField } from '@/components/ui/text-field';
import { checkWork, nameTaken, nprText, parsePieces, parseRate, payOf, roomLeft, stepWord, suggestedRate, workerOptions } from '@/data/piece-work/rules';
import type { PieceStageId, PieceWork, Worker } from '@/data/piece-work/types';
import { PIECE_STAGE_LABEL } from '@/data/piece-work/types';
import type { Order } from '@/data/sales/types';
import { fontFamily, tabularNums } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

/** What the sheet is open for. `key` changes every time it opens, so the form starts afresh. */
export interface Handover {
  key: number;
  order: Order;
  stage: PieceStageId;
  /** "new": hand the step to a worker. "edit": change the pieces and price of work already handed over. */
  mode: 'new' | 'edit';
  work: PieceWork | null;
  /** The stop on the way into Cutting, Stitching or Finishing: the order does not move until this is saved. */
  advancing: boolean;
  /** The work already on the order, as it was when the sheet opened. */
  rows: PieceWork[];
}

export interface PieceWorkValues {
  workerId: string;
  newWorker: { name: string; phone: string } | null;
  rate: number;
  done: number;
}

export interface PieceWorkSheetProps {
  handover: Handover | null;
  workers: Worker[];
  /** Resolves to null once saved, or to the words to show when it was refused. */
  onSubmit: (h: Handover, values: PieceWorkValues) => Promise<string | null>;
  onRemove: (h: Handover, work: PieceWork) => Promise<string | null>;
  onClose: () => void;
}

/**
 * Who gets one step of an order, at what price a piece, and how many pieces are done. One sheet for the three things done with it: hand
 * a step to a worker, the stop on the way into Cutting / Stitching / Finishing (`advancing`), and change the pieces and price of work
 * already handed over (the worker cannot be swapped: take them off and hand over again, so the log says so). The same rules as the
 * website's card (`data/piece-work/rules.ts`); the database has the last word and says so when it refuses.
 */
export function PieceWorkSheet({ handover, workers, onSubmit, onRemove, onClose }: PieceWorkSheetProps) {
  // Closing clears `handover` at once; the last one stays on screen while the sheet slides away.
  const [kept, setKept] = useState(handover);
  if (handover && handover !== kept) setKept(handover);
  const h = handover ?? kept;

  return (
    <BottomSheet visible={handover !== null} onClose={onClose} title="Piece work" maxHeight={760}>
      {h ? <HandoverForm key={h.key} h={h} workers={workers} onSubmit={onSubmit} onRemove={onRemove} onClose={onClose} /> : null}
    </BottomSheet>
  );
}

function HandoverForm({
  h, workers, onSubmit, onRemove, onClose,
}: { h: Handover; workers: Worker[] } & Pick<PieceWorkSheetProps, 'onSubmit' | 'onRemove' | 'onClose'>) {
  const theme = useTheme();
  const editing = h.mode === 'edit' && h.work !== null;
  const work = h.work;
  const quantity = h.order.qty;

  const [workerId, setWorkerId] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [rate, setRate] = useState(() => (editing && work ? String(work.rate) : suggestedRate(h.rows, h.stage)));
  const [pieces, setPieces] = useState(() => (editing && work ? String(work.done) : '0'));
  const [picker, setPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const taken = h.rows.filter((w) => w.stage === h.stage).map((w) => w.workerId);
  const options = workerOptions(workers, h.stage, taken);
  const chosen = workers.find((w) => w.id === workerId);
  const { total, others, room, limited } = roomLeft(h.rows, h.stage, quantity, work?.id ?? '');

  const price = parseRate(rate);
  const done = parsePieces(pieces);
  const earned = price != null && done != null ? payOf({ done, rate: price }) : null;

  const touch = (fn: () => void) => { fn(); setError(''); };

  const title = h.advancing ? `Move to ${PIECE_STAGE_LABEL[h.stage]}` : editing && work ? work.workerName : `Hand over ${stepWord(h.stage)}`;
  const subtitle = editing
    ? `${PIECE_STAGE_LABEL[h.stage]} · ${h.order.ref}`
    : [h.order.ref, h.order.customer, `${quantity.toLocaleString('en-US')} pcs`].filter(Boolean).join(' · ');
  const submitLabel = h.advancing ? 'Hand over and move on' : editing ? 'Save' : 'Hand over';

  const submit = async () => {
    if (saving) return;
    setError('');
    let who = workerId;
    let newWorker: PieceWorkValues['newWorker'] = null;
    if (!editing && adding) {
      const name = newName.trim();
      if (!name) return setError("Enter the new worker's name.");
      if (nameTaken(workers, name)) return setError(`There is already a worker called ${name}. Choose them from the list.`);
      newWorker = { name, phone: newPhone.trim() };
      who = 'new';
    }
    const checked = checkWork({
      workerId: editing && work ? work.workerId : who,
      rate,
      pieces,
      rows: h.rows,
      stage: h.stage,
      quantity,
      exceptId: work?.id ?? '',
      needWorker: !editing,
    });
    if (!checked.ok) return setError(checked.message);

    setSaving(true);
    const refused = await onSubmit(h, {
      workerId: editing && work ? work.workerId : who === 'new' ? '' : who,
      newWorker,
      rate: checked.value.rate,
      done: checked.value.done,
    });
    if (refused === null) { onClose(); return; }
    setSaving(false);
    setError(refused);
  };

  const takeOff = () => {
    if (!work || saving) return;
    askConfirm(
      {
        title: `Take ${work.workerName} off ${stepWord(h.stage)}?`,
        body: `Their ${work.done.toLocaleString('en-US')} pieces stop counting for this order. The record of who did what stays.`,
      },
      async () => {
        setSaving(true);
        const refused = await onRemove(h, work);
        if (refused === null) { onClose(); return; }
        setSaving(false);
        setError(refused);
      },
    );
  };

  return (
    <View style={styles.form}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: theme.textPrimary }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: theme.textSecondary }]} numberOfLines={2}>{subtitle}</Text>
      </View>

      {h.advancing ? (
        <Text style={[styles.intro, { color: theme.textSecondary }]}>
          Before this order moves into {PIECE_STAGE_LABEL[h.stage]}, say who is doing the {stepWord(h.stage)}, what each piece pays and how many are done so far. It does not move until this is saved.
        </Text>
      ) : null}

      {!editing ? (
        adding ? (
          <View style={styles.group}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>New worker</Text>
            <TextField value={newName} onChangeText={(v) => touch(() => setNewName(v))} placeholder="Full name" autoCapitalize="words" />
            <TextField value={newPhone} onChangeText={(v) => touch(() => setNewPhone(v))} placeholder="Phone (optional)" keyboardType="phone-pad" />
            <Pressable onPress={() => touch(() => setAdding(false))} hitSlop={8} style={styles.link}>
              <Text style={[styles.linkText, { color: theme.accentWashText }]}>Choose from the list instead</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.group}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Worker</Text>
            <Pressable
              onPress={() => setPicker(true)}
              accessibilityRole="button"
              style={[styles.select, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <Text style={[styles.selectText, { color: chosen ? theme.textPrimary : theme.textSecondary }]} numberOfLines={1}>
                {chosen ? chosen.name : options.length ? 'Choose a worker' : 'Nobody on the list yet'}
              </Text>
              <Icon name="chevron-down" size={18} color={theme.textSecondary} />
            </Pressable>
            <Pressable onPress={() => touch(() => { setAdding(true); setWorkerId(''); })} hitSlop={8} style={styles.link}>
              <Icon name="plus" size={13} color={theme.accentWashText} />
              <Text style={[styles.linkText, { color: theme.accentWashText }]}>Not on the list? Add a new worker</Text>
            </Pressable>
          </View>
        )
      ) : null}

      <View style={styles.pair}>
        <View style={styles.cell}>
          <TextField label="Price per piece (NPR)" value={rate} onChangeText={(v) => touch(() => setRate(v))} placeholder="8.50" keyboardType="decimal-pad" />
        </View>
        <View style={styles.cell}>
          <TextField label="Pieces done so far" value={pieces} onChangeText={(v) => touch(() => setPieces(v))} placeholder="0" keyboardType="number-pad" />
        </View>
      </View>
      <Text style={[styles.hint, { color: theme.textSecondary }]}>
        {limited
          ? `Out of ${total.toLocaleString('en-US')} on the order${others > 0 ? ` · ${others.toLocaleString('en-US')} counted for the others` : ''} · room for ${room.toLocaleString('en-US')}. The price is set for this order and can differ on the next.`
          : 'This order has no quantity set. The price is set for this order and can differ on the next.'}
      </Text>

      <View style={[styles.earn, { backgroundColor: earned == null ? theme.draftWash : theme.accentWash }]}>
        <Text style={[styles.earnLabel, { color: earned == null ? theme.textSecondary : theme.accentWashText }]}>Earned so far</Text>
        <Text style={[styles.earnValue, tabularNums, { color: earned == null ? theme.textSecondary : theme.accentWashText }]}>
          {earned == null ? '—' : nprText(earned)}
        </Text>
        {earned != null && done != null && price != null ? (
          <Text style={[styles.earnSum, tabularNums, { color: theme.textSecondary }]}>{done.toLocaleString('en-US')} × {nprText(price)}</Text>
        ) : null}
      </View>

      {error ? <Text style={[styles.error, { color: theme.dangerWashText }]} accessibilityRole="alert">{error}</Text> : null}

      <View style={styles.footer}>
        <Button label={submitLabel} onPress={submit} loading={saving} fullWidth style={styles.save} />
        {editing && work ? <Button label="Take off" variant="dangerOutline" onPress={takeOff} disabled={saving} fullWidth /> : null}
      </View>

      <OptionSheet
        visible={picker}
        onClose={() => setPicker(false)}
        title="Choose a worker"
        options={options}
        active={workerId}
        onSelect={(id) => touch(() => setWorkerId(id))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  head: { gap: 2 },
  title: { fontFamily: fontFamily.semibold, fontSize: 18 },
  subtitle: { fontSize: 12.5 },
  intro: { fontSize: 13, lineHeight: 19 },
  group: { gap: 8 },
  label: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  select: { height: 52, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  selectText: { flex: 1, fontSize: 16 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start' },
  linkText: { fontFamily: fontFamily.semibold, fontSize: 12.5 },
  pair: { flexDirection: 'row', gap: 10 },
  cell: { flex: 1 },
  hint: { fontSize: 12, lineHeight: 17, marginTop: -4 },
  earn: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' },
  earnLabel: { fontFamily: fontFamily.semibold, fontSize: 12 },
  earnValue: { fontFamily: fontFamily.semibold, fontSize: 17 },
  earnSum: { fontFamily: fontFamily.medium, fontSize: 12, marginLeft: 'auto' },
  error: { fontSize: 12.5, lineHeight: 18 },
  footer: { gap: 10, paddingTop: 2 },
  save: { height: 54 },
});
