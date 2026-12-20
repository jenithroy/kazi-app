import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { usePieceLog, usePieceWork } from '@/data/piece-work/hooks';
import { isPieceStage, logLine, nprText, payOf, stepShort, stepSummary, stepWord, totalPay, whenText } from '@/data/piece-work/rules';
import { PIECE_STAGE_IDS, type PieceStageId, type PieceWork } from '@/data/piece-work/types';
import type { Order } from '@/data/sales/types';
import { fontFamily, tabularNums } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

export interface PieceWorkCardProps {
  order: Order;
  canEdit: boolean;
  onHandOver: (stage: PieceStageId) => void;
  onEdit: (work: PieceWork) => void;
}

/**
 * Cutting, Stitching and Finishing & Pressing are paid by the piece. For one order this shows who has each of those steps, what a piece
 * pays, how many pieces are done out of the order's quantity, what that has cost so far, and "who changed what": the database's own
 * log (`order_piece_log`), the way the stage timeline above it shows who moved the order.
 *
 * It follows the step the order is at (or the last one that has work); the three chips switch between them. An order that is not at a
 * piece step and never had any work shows nothing at all. It only draws and asks: "Hand over" and "Update" go back to the screen, which
 * opens the sheet for them and does every write.
 */
export function PieceWorkCard({ order, canEdit, onHandOver, onEdit }: PieceWorkCardProps) {
  const theme = useTheme();
  const workQuery = usePieceWork(order.id);
  const logQuery = usePieceLog(order.id);
  const rows = workQuery.data ?? [];
  const log = logQuery.data ?? [];

  const current = isPieceStage(order.stage) ? order.stage : null;
  const lastWithWork = [...PIECE_STAGE_IDS].reverse().find((s) => rows.some((w) => w.stage === s)) ?? null;
  const [picked, setPicked] = useState<PieceStageId | null>(null);
  const [allLog, setAllLog] = useState(false);
  const stage: PieceStageId = picked ?? current ?? lastWithWork ?? 'cutting';

  if (workQuery.isLoading) {
    return (
      <Card elevation="raised" style={styles.section}>
        <Text style={[styles.title, { color: theme.textPrimary }]}>Piece work</Text>
        <Text style={[styles.muted, { color: theme.textSecondary }]}>Loading…</Text>
      </Card>
    );
  }
  if (workQuery.isError) {
    return (
      <Card elevation="raised" style={styles.section}>
        <Text style={[styles.title, { color: theme.textPrimary }]}>Piece work</Text>
        <Text style={[styles.muted, { color: theme.dangerWashText }]}>Could not load the piece work.</Text>
        <Button label="Try again" variant="secondary" size="small" onPress={() => workQuery.refetch()} />
      </Card>
    );
  }
  // Nothing to say about an order that is not at a piece step and never had any work.
  if (rows.length === 0 && !current) return null;

  const s = stepSummary(rows, stage, order.qty);
  const nobody = s.list.length === 0;
  const atStage = current === stage && (order.status === 'active' || order.status === 'on-hold');
  const events = log.filter((e) => e.stage === stage);
  const shown = allLog ? events : events.slice(0, 4);
  const toneColor = { good: theme.accentWashText, warn: theme.warningWashText, bad: theme.dangerWashText, '': theme.border } as const;

  return (
    <Card elevation="raised" style={styles.section}>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: theme.textPrimary }]}>Piece work</Text>
        {rows.length > 0 ? <Text style={[styles.total, tabularNums, { color: theme.textSecondary }]}>{nprText(totalPay(rows))} in all</Text> : null}
      </View>

      <View style={styles.chips}>
        {PIECE_STAGE_IDS.map((id) => {
          const on = id === stage;
          const has = rows.some((w) => w.stage === id);
          return (
            <Pressable
              key={id}
              onPress={() => setPicked(id)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[styles.chip, { backgroundColor: on ? theme.accentWash : theme.surface, borderColor: on ? theme.accentWashText : theme.border }]}
            >
              <Text style={[styles.chipText, { color: on ? theme.accentWashText : theme.textSecondary }]}>{stepShort(id)}</Text>
              {has ? <View style={[styles.dot, { backgroundColor: on ? theme.accentWashText : theme.textSecondary }]} /> : null}
            </Pressable>
          );
        })}
      </View>

      {!nobody ? (
        <View style={styles.gap6}>
          <View style={styles.summaryRow}>
            <Text style={[styles.summary, tabularNums, { color: theme.textPrimary }]}>
              {s.total > 0
                ? s.complete
                  ? `All ${s.total.toLocaleString('en-US')} done`
                  : `${s.done.toLocaleString('en-US')} of ${s.total.toLocaleString('en-US')} pieces`
                : `${s.done.toLocaleString('en-US')} pieces`}
            </Text>
            <Text style={[styles.summaryPay, tabularNums, { color: theme.textSecondary }]}>{nprText(s.pay)} so far</Text>
          </View>
          {s.total > 0 ? (
            <View style={[styles.track, { backgroundColor: theme.draftWash }]}>
              <View style={[styles.fill, { width: `${s.pct}%`, backgroundColor: theme.accent }]} />
            </View>
          ) : null}
        </View>
      ) : null}

      {nobody ? (
        <View style={[styles.empty, { backgroundColor: atStage ? theme.warningWash : theme.draftWash }]}>
          <Text style={[styles.emptyText, { color: atStage ? theme.warningWashText : theme.textSecondary }]}>
            {atStage
              ? `Nobody has the ${stepWord(stage)} yet. Hand it to a worker so the pieces can be counted and paid.`
              : `Nobody was given the ${stepWord(stage)} on this order.`}
          </Text>
        </View>
      ) : (
        <View style={styles.workers}>
          {s.list.map((w, i) => (
            <View key={w.id} style={[styles.worker, i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <View style={styles.workerTop}>
                <View style={styles.flex1}>
                  <Text style={[styles.workerName, { color: theme.textPrimary }]} numberOfLines={1}>{w.workerName}</Text>
                  <Text style={[styles.workerMeta, tabularNums, { color: theme.textSecondary }]}>{nprText(w.rate)} a piece</Text>
                </View>
                <View style={styles.alignEnd}>
                  <Text style={[styles.workerPieces, tabularNums, { color: theme.textPrimary }]}>
                    {w.done.toLocaleString('en-US')} {w.done === 1 ? 'piece' : 'pieces'}
                  </Text>
                  <Text style={[styles.workerMeta, tabularNums, { color: theme.textSecondary }]}>{nprText(payOf(w))}</Text>
                </View>
                {canEdit ? <Button label="Update" variant="secondary" size="small" onPress={() => onEdit(w)} /> : null}
              </View>
              {w.updatedBy ? (
                <Text style={[styles.workerBy, { color: theme.textSecondary }]}>
                  Last changed by {w.updatedBy}
                  {w.updatedAt ? ` · ${whenText(w.updatedAt)}` : ''}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      )}

      {canEdit ? (
        <Button
          label={nobody ? `Hand over ${stepWord(stage)}` : 'Another worker'}
          variant={nobody ? 'primary' : 'secondary'}
          size="small"
          onPress={() => onHandOver(stage)}
        />
      ) : null}

      {events.length > 0 ? (
        <View style={[styles.log, { borderTopColor: theme.border }]}>
          <View style={styles.logHead}>
            <Text style={[styles.logTitle, { color: theme.textSecondary }]}>WHO CHANGED WHAT</Text>
            {events.length > 4 ? (
              <Pressable onPress={() => setAllLog((v) => !v)} hitSlop={8}>
                <Text style={[styles.logMore, { color: theme.accentWashText }]}>{allLog ? 'Show fewer' : `All ${events.length}`}</Text>
              </Pressable>
            ) : null}
          </View>
          {shown.map((e) => {
            const line = logLine(e);
            return (
              <View key={e.id} style={[styles.logRow, { borderLeftColor: toneColor[line.tone] }]}>
                <Text style={[styles.logText, { color: theme.textPrimary }]}>{line.text}</Text>
                <Text style={[styles.logBy, { color: theme.textSecondary }]}>
                  {e.personName ?? (e.via === 'server' ? 'the system' : 'the database')}
                  {e.at ? ` · ${whenText(e.at)}` : ''}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { padding: 16, gap: 12 },
  flex1: { flex: 1, minWidth: 0 },
  gap6: { gap: 6 },
  alignEnd: { alignItems: 'flex-end' },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  title: { fontFamily: fontFamily.semibold, fontSize: 15, letterSpacing: -0.01 * 15 },
  total: { fontFamily: fontFamily.medium, fontSize: 12 },
  muted: { fontSize: 12.5, lineHeight: 18 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1.5 },
  chipText: { fontFamily: fontFamily.semibold, fontSize: 13 },
  dot: { width: 5, height: 5, borderRadius: 99 },
  summaryRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  summary: { fontFamily: fontFamily.semibold, fontSize: 14 },
  summaryPay: { fontFamily: fontFamily.medium, fontSize: 12 },
  track: { height: 6, borderRadius: 99, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 99 },
  empty: { borderRadius: 12, padding: 12 },
  emptyText: { fontSize: 12.5, lineHeight: 18 },
  workers: { gap: 0 },
  worker: { paddingVertical: 10, gap: 6 },
  workerTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  workerName: { fontFamily: fontFamily.semibold, fontSize: 14 },
  workerMeta: { fontFamily: fontFamily.medium, fontSize: 11.5, marginTop: 2 },
  workerPieces: { fontFamily: fontFamily.semibold, fontSize: 14 },
  workerBy: { fontSize: 11.5 },
  log: { gap: 8, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  logHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  logTitle: { fontFamily: fontFamily.semibold, fontSize: 11, letterSpacing: 0.05 * 11 },
  logMore: { fontFamily: fontFamily.semibold, fontSize: 12 },
  logRow: { borderLeftWidth: 2, paddingLeft: 10, gap: 2 },
  logText: { fontSize: 12.5, lineHeight: 18 },
  logBy: { fontSize: 11.5 },
});
