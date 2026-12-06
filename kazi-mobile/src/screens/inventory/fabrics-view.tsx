import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import { EmptyState } from '@/components/ui/empty-state';
import { Icon } from '@/components/ui/icon';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily } from '@/theme';
import type { Fabric } from '@/data/inventory/types';

export interface FabricsViewProps {
  fabrics: Fabric[];
  query: string;
  onOpen: (fabric: Fabric) => void;
  /** What the list holds, for the empty message. Default 'fabric'. */
  noun?: 'fabric' | 'material';
}

/** Status → the wash palette it reads as. Anything unrecognised stays neutral. */
export function fabricStatusTone(status: string): 'ok' | 'low' | 'out' | 'none' {
  const s = status.toLowerCase();
  if (s.includes('out')) return 'out';
  if (s.includes('low')) return 'low';
  if (s.includes('in stock')) return 'ok';
  return 'none';
}

/**
 * A two-column card grid. Fabric is the one thing on this page you recognise by
 * eye before you read it, so the swatch photo leads and the text supports it —
 * and 40% of the live rows have no photo, so the fallback tile has to look
 * deliberate rather than broken.
 */
export function FabricsView({ fabrics, query, onOpen, noun = 'fabric' }: FabricsViewProps) {
  if (fabrics.length === 0) {
    return (
      <EmptyState
        icon="search"
        title={query ? 'Nothing matches' : `No ${noun}s yet`}
        message={query ? 'Try a shorter search.' : `Add the first ${noun} with the button below.`}
      />
    );
  }

  // Rows of two, each cell an equal share of the row. (A wrapping row of `48%` cells left the grid a few pixels short of the
  // right margin, and let two neighbours end at different heights.) A lone last card keeps its half of the row.
  const rows: Fabric[][] = [];
  for (let i = 0; i < fabrics.length; i += 2) rows.push(fabrics.slice(i, i + 2));

  return (
    <View style={styles.grid}>
      {rows.map((pair, r) => (
        <View key={pair[0].id} style={styles.row}>
          {pair.map((f, i) => (
            <FabricCard key={f.id} fabric={f} index={r * 2 + i} onPress={() => onOpen(f)} />
          ))}
          {pair.length === 1 ? <View style={styles.cell} /> : null}
        </View>
      ))}
    </View>
  );
}

function FabricCard({ fabric, index, onPress }: { fabric: Fabric; index: number; onPress: () => void }) {
  const theme = useTheme();
  const tone = fabricStatusTone(fabric.status);
  const toneWash =
    tone === 'out' ? theme.dangerWash : tone === 'low' ? theme.warningWash : tone === 'ok' ? theme.accentWash : theme.draftWash;
  const toneText =
    tone === 'out'
      ? theme.dangerWashText
      : tone === 'low'
        ? theme.warningWashText
        : tone === 'ok'
          ? theme.accentWashText
          : theme.draftWashText;

  const meta = [fabric.gsm ? `${fabric.gsm} GSM` : '', fabric.composition].filter(Boolean).join(' · ');

  return (
    <Animated.View entering={FadeInUp.delay(Math.min(index, 10) * 22).duration(200)} style={styles.cell}>
      <Pressable
        onPress={onPress}
        style={[styles.card, { backgroundColor: theme.surface, boxShadow: theme.shadows.card, borderColor: theme.border }]}
      >
        {fabric.swatchUrl ? (
          <Image source={{ uri: fabric.swatchUrl }} style={styles.swatch} resizeMode="cover" resizeMethod="resize" />
        ) : (
          <View style={[styles.swatch, styles.swatchEmpty, { backgroundColor: theme.draftWash }]}>
            <Icon name="image" size={19} color={theme.textSecondary} />
          </View>
        )}

        <View style={styles.text}>
          <Text style={[styles.name, { color: theme.textPrimary }]} numberOfLines={2}>
            {fabric.name}
          </Text>
          {meta ? (
            <Text style={[styles.meta, { color: theme.textSecondary }]} numberOfLines={2}>
              {meta}
            </Text>
          ) : null}
          <View style={styles.chips}>
            {fabric.status ? (
              <View style={[styles.chip, { backgroundColor: toneWash }]}>
                <Text style={[styles.chipText, { color: toneText }]}>{fabric.status}</Text>
              </View>
            ) : null}
            {fabric.type ? (
              <View style={[styles.chip, { backgroundColor: theme.draftWash }]}>
                <Text style={[styles.chipText, { color: theme.draftWashText }]}>{fabric.type}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  // Two per row, an equal share each; the row stretches both to the taller one and the card fills its cell.
  cell: { flex: 1 },
  card: { flex: 1, borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  swatch: { width: '100%', aspectRatio: 1.25 },
  swatchEmpty: { alignItems: 'center', justifyContent: 'center' },
  text: { padding: 11, gap: 5 },
  name: { fontFamily: fontFamily.semibold, fontSize: 13.5, letterSpacing: -0.01 * 13.5 },
  meta: { fontSize: 11.5, lineHeight: 11.5 * 1.35 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 1 },
  chip: { height: 21, paddingHorizontal: 8, borderRadius: 999, justifyContent: 'center' },
  chipText: { fontSize: 10.5, fontWeight: '600' },
});
