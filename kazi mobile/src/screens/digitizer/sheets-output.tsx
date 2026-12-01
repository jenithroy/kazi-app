import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import type { DesignView, EngineMeta, Hoop } from '@/lib/embroidery/types';
import { fontFamily, tabularNums } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

import { Dot, Section, Stepper, SwitchRow } from './controls';

/**
 * The sheets about what came out: the colours of the picture (turn one off to leave it out), the numbers and threads of the
 * stitched design, and saving the file. Same facts, in the same words, as the website's Stitches panel.
 */

const count = (n: number) => n.toLocaleString('en-GB');

function minutesText(minutes: number): string {
  if (!minutes) return '–';
  if (minutes < 1) return 'under a minute';
  const h = Math.floor(minutes / 60);
  const r = Math.round(minutes % 60);
  return h ? `${h} h ${r} min` : `${Math.round(minutes)} min`;
}

function Busy({ on }: { on: boolean }) {
  const theme = useTheme();
  return on ? <Spinner size={16} color={theme.accent} trackColor={theme.border} /> : null;
}

/* ── the picture's colours ────────────────────────────────────────────── */

export interface ColoursSheetProps {
  visible: boolean;
  onClose: () => void;
  view: DesignView | null;
  busy: boolean;
  onToggle: (index: number) => void;
}

export function ColoursSheet({ visible, onClose, view, busy, onToggle }: ColoursSheetProps) {
  const theme = useTheme();
  const palette = view?.palette ?? [];
  const likeCloth = palette.filter((p) => p.sameAsCloth && p.skipped);

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Colours found" headerAccessory={<Busy on={busy} />} maxHeight={700}>
      <View style={styles.list}>
        {palette.map((p) => (
          <View key={p.index} style={[styles.paletteRow, p.background && styles.dim]}>
            <Dot hex={p.hex} size={28} />
            <View style={styles.grow}>
              <Text style={[styles.rowTitle, { color: theme.textPrimary }]} numberOfLines={1}>
                {p.name}
              </Text>
              <Text style={[styles.rowSub, { color: theme.textSecondary }]} numberOfLines={1}>
                {Math.round(p.fraction * 100)}%
                {p.background ? ' · background' : p.enclosed ? ' · inside the design' : ''}
                {p.sameAsCloth ? ' · like the cloth' : ''}
              </Text>
            </View>
            <Switch value={!p.skipped} onValueChange={() => !p.background && !busy && onToggle(p.index)} />
          </View>
        ))}
      </View>
      {likeCloth.length > 0 ? (
        <Text style={[styles.note, { color: theme.textSecondary }]}>
          {likeCloth.map((p) => p.name).join(', ')} looks like the cloth, so it is not stitched. Switch it on to stitch it, or change the cloth colour in Hoop to the real garment colour.
        </Text>
      ) : null}
      <Text style={[styles.note, { color: theme.textSecondary }]}>Switch a colour off to leave it out; switch one on to stitch it. A colour like the cloth starts off.</Text>
    </BottomSheet>
  );
}

/* ── about the design ─────────────────────────────────────────────────── */

export interface DesignSheetProps {
  visible: boolean;
  onClose: () => void;
  view: DesignView | null;
  hoops: Hoop[];
  busy: boolean;
  onHoop: (hoop: { w: number; h: number }) => void;
}

export function DesignSheet({ visible, onClose, view, hoops, busy, onHoop }: DesignSheetProps) {
  const theme = useTheme();
  const s = view?.summary ?? null;
  if (!view || !s) return <BottomSheet visible={visible} onClose={onClose} title="This design">{null}</BottomSheet>;

  const facts: [string, string][] = [
    ['Stitches', count(s.stitches)],
    ['Colours', String(s.threads.length)],
    ['Size', `${s.widthMm.toFixed(1)} × ${s.heightMm.toFixed(1)} mm`],
    ['Time', minutesText(s.minutes)],
    ['Trims', String(s.trims)],
    ['Thread', `~${s.threadMetres.toFixed(1)} m`],
  ];
  // The smallest hoop the design fits in, with a little room round it (the website's rule).
  const fits = hoops.filter((h) => h.w >= s.widthMm + 4 && h.h >= s.heightMm + 4).sort((a, b) => a.w * a.h - b.w * b.h)[0];

  return (
    <BottomSheet visible={visible} onClose={onClose} title="This design" headerAccessory={<Busy on={busy} />} maxHeight={740}>
      <View style={styles.facts}>
        {facts.map(([label, value]) => (
          <View key={label} style={[styles.fact, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}>
            <Text style={[styles.rowSub, { color: theme.textSecondary }]}>{label}</Text>
            <Text style={[styles.factValue, tabularNums, { color: theme.textPrimary }]}>{value}</Text>
          </View>
        ))}
      </View>

      {s.tooBig ? (
        <Section>
          <Text style={[styles.note, { color: theme.dangerWashText }]}>
            The design is bigger than the {view.hoop.w} × {view.hoop.h} mm hoop. Make it smaller, or use a bigger hoop.
          </Text>
          <Button
            label="Use the smallest hoop that fits"
            variant="secondary"
            size="small"
            disabled={busy}
            onPress={() => onHoop(fits ? { w: fits.w, h: fits.h } : { w: Math.ceil(s.widthMm + 6), h: Math.ceil(s.heightMm + 6) })}
          />
        </Section>
      ) : null}

      {view.warnings.length > 0 ? (
        <Section title="To know before sewing">
          {view.warnings.map((w, i) => (
            <Text key={i} style={[styles.note, { color: theme.warningWashText }]}>
              {w}
            </Text>
          ))}
        </Section>
      ) : null}

      <Section title="Threads, in the order they are loaded" hint="Time is a guess for one machine head at 700 stitches a minute.">
        <View style={styles.list}>
          {s.threads.map((t, i) => (
            <View key={i} style={styles.paletteRow}>
              <Text style={[styles.step, tabularNums, { color: theme.textSecondary }]}>{i + 1}</Text>
              <Dot hex={t.hex} size={26} />
              <View style={styles.grow}>
                <Text style={[styles.rowTitle, { color: theme.textPrimary }]} numberOfLines={1}>
                  {t.name}
                </Text>
                <Text style={[styles.rowSub, { color: theme.textSecondary }]}>{t.hex}</Text>
              </View>
              <Text style={[styles.rowSub, tabularNums, { color: theme.textSecondary }]}>{count(t.stitches)}</Text>
            </View>
          ))}
        </View>
      </Section>
    </BottomSheet>
  );
}

/* ── saving ───────────────────────────────────────────────────────────── */

export interface SaveSheetProps {
  visible: boolean;
  onClose: () => void;
  view: DesignView | null;
  meta: EngineMeta | null;
  formatId: string;
  busy: boolean;
  onSave: (how: 'share' | 'folder') => Promise<boolean>;
  onMachine: (patch: Partial<DesignView['machine']>) => void;
}

export function SaveSheet({ visible, onClose, view, meta, formatId, busy, onSave, onMachine }: SaveSheetProps) {
  const theme = useTheme();
  const format = meta?.formats.find((f) => f.id === formatId);
  const machine = view?.machine ?? { trimOver: 3, lock: true, centre: true };
  const filename = view && format ? `${view.name}.${format.id}` : '';

  const save = async (how: 'share' | 'folder') => {
    if (await onSave(how)) onClose();
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title={`Save ${format?.label ?? ''} file`} headerAccessory={<Busy on={busy} />} maxHeight={700}>
      <Section hint={format ? `${format.label}: ${format.who}.` : undefined}>
        <View style={[styles.file, { backgroundColor: theme.surface, boxShadow: theme.shadows.card }]}>
          <Text style={[styles.rowTitle, { color: theme.textPrimary }]} numberOfLines={1}>
            {filename}
          </Text>
          <Text style={[styles.rowSub, { color: theme.textSecondary }]}>
            {view?.summary ? `${count(view.summary.stitches)} stitches · ${view.summary.threads.length} colours` : ''}
          </Text>
        </View>
        <Button label="Share the file" onPress={() => void save('share')} disabled={busy} fullWidth />
        <Button label="Save to a folder" variant="secondary" onPress={() => void save('folder')} disabled={busy} fullWidth />
      </Section>

      <Section title="File settings" hint={machine.centre ? 'The file has the design centred on the middle of the hoop.' : 'The file keeps the design where it was placed in the hoop.'}>
        <Stepper
          label="Cut thread on jumps over"
          value={machine.trimOver}
          min={0.5}
          max={30}
          step={0.5}
          digits={1}
          unit="mm"
          disabled={busy}
          onChange={(trimOver) => onMachine({ trimOver })}
        />
        <SwitchRow label="Tie stitches at every start and cut" value={machine.lock} disabled={busy} onChange={(lock) => onMachine({ lock })} />
        <SwitchRow label="Centre the design in the hoop" value={machine.centre} disabled={busy} onChange={(centre) => onMachine({ centre })} />
      </Section>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  paletteRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dim: { opacity: 0.55 },
  rowTitle: { fontFamily: fontFamily.semibold, fontSize: 15 },
  rowSub: { fontFamily: fontFamily.regular, fontSize: 12.5 },
  note: { fontFamily: fontFamily.regular, fontSize: 12.5, lineHeight: 12.5 * 1.45 },
  step: { width: 16, fontFamily: fontFamily.semibold, fontSize: 13, textAlign: 'center' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  fact: { flexBasis: '47%', flexGrow: 1, borderRadius: 16, padding: 13, gap: 3 },
  factValue: { fontFamily: fontFamily.semibold, fontSize: 17 },
  file: { borderRadius: 16, padding: 14, gap: 3 },
});
