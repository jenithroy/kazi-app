import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { GlassPane } from '@/components/ui/glass-pane';
import { Icon, type IconName } from '@/components/ui/icon';
import type { DesignView, EngineMeta } from '@/lib/embroidery/types';
import { fontFamily, tabularNums } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

export type SheetName = 'picture' | 'text' | 'hoop' | 'colours' | 'design' | 'save' | 'format';

export interface ToolDockProps {
  view: DesignView | null;
  meta: EngineMeta | null;
  formatId: string;
  /** The engine is loaded and no job is running. */
  idle: boolean;
  onOpen: (sheet: SheetName) => void;
}

/** The website's wording for how long a design takes on one machine head. */
function minutesText(minutes: number): string {
  if (!minutes) return '–';
  if (minutes < 1) return 'under a minute';
  const h = Math.floor(minutes / 60);
  const r = Math.round(minutes % 60);
  return h ? `${h} h ${r} min` : `${Math.round(minutes)} min`;
}

const count = (n: number) => n.toLocaleString('en-GB');

function ToolButton({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled: boolean }) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} style={[styles.tool, disabled && styles.off]}>
      {({ pressed }) => (
        <>
          <View style={[styles.toolIcon, { backgroundColor: pressed ? theme.accentWash : theme.draftWash }]}>
            <Icon name={icon} size={20} color={disabled ? theme.textSecondary : theme.textPrimary} />
          </View>
          <Text style={[styles.toolLabel, { color: theme.textPrimary }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

/**
 * Every tool of the Digitizer, in one place at the bottom of the screen where a thumb reaches it: what the design comes to,
 * the four things you change (picture, text, hoop, colours), and the file type with the Save button. Each tool opens a sheet that
 * rises from here; nothing is up in the corners.
 */
export function ToolDock({ view, meta, formatId, idle, onOpen }: ToolDockProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const summary = view?.summary ?? null;
  const format = meta?.formats.find((f) => f.id === formatId);
  const canSave = idle && !!summary && summary.stitches > 0;
  const notes = view?.warnings.length ?? 0;

  return (
    <GlassPane
      tone="strong"
      shadow="sheet"
      radius={26}
      style={[styles.dock, { paddingBottom: Math.max(insets.bottom, 12) + 4, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }]}
    >
      <Pressable
        onPress={() => onOpen('design')}
        disabled={!summary}
        accessibilityRole="button"
        accessibilityLabel="About this design"
        style={styles.summary}
      >
        {summary ? (
          <>
            <View style={styles.summaryText}>
              <Text style={[styles.summaryMain, tabularNums, { color: theme.textPrimary }]} numberOfLines={1}>
                {count(summary.stitches)} stitches · {summary.threads.length} {summary.threads.length === 1 ? 'colour' : 'colours'}
              </Text>
              <Text style={[styles.summarySub, tabularNums, { color: summary.tooBig ? theme.dangerWashText : theme.textSecondary }]} numberOfLines={1}>
                {summary.widthMm.toFixed(1)} × {summary.heightMm.toFixed(1)} mm
                {summary.tooBig ? ' · bigger than the hoop' : ` · about ${minutesText(summary.minutes)}`}
              </Text>
            </View>
            {notes > 0 ? (
              <View style={[styles.notes, { backgroundColor: theme.warningWash }]}>
                <Text style={[styles.notesText, { color: theme.warningWashText }]}>
                  {notes} {notes === 1 ? 'note' : 'notes'}
                </Text>
              </View>
            ) : null}
            <Icon name="chevron-up" size={18} color={theme.textSecondary} />
          </>
        ) : (
          <Text style={[styles.summarySub, { color: theme.textSecondary }]}>
            {view ? 'Nothing is left to stitch. Turn a colour back on.' : 'Start with a picture or some words.'}
          </Text>
        )}
      </Pressable>

      <View style={styles.tools}>
        <ToolButton icon="image" label="Picture" onPress={() => onOpen('picture')} disabled={!idle} />
        <ToolButton icon="type" label="Text" onPress={() => onOpen('text')} disabled={!idle} />
        <ToolButton icon="circle" label="Hoop" onPress={() => onOpen('hoop')} disabled={!idle} />
        <ToolButton icon="droplet" label="Colours" onPress={() => onOpen('colours')} disabled={!idle || view?.mode !== 'picture'} />
      </View>

      <View style={styles.actions}>
        <Pressable
          onPress={() => onOpen('format')}
          disabled={!meta}
          accessibilityRole="button"
          accessibilityLabel={`File type ${format?.label ?? ''}`}
          style={({ pressed }) => [styles.format, { backgroundColor: pressed ? theme.draftWash : theme.surface, boxShadow: theme.shadows.card }]}
        >
          <Text style={[styles.formatText, { color: theme.textPrimary }]}>{format?.label ?? 'DST'}</Text>
          <Icon name="chevron-down" size={16} color={theme.textSecondary} />
        </Pressable>
        <View style={styles.save}>
          <Button label={`Save ${format?.label ?? 'DST'} file`} onPress={() => onOpen('save')} disabled={!canSave} fullWidth />
        </View>
      </View>
    </GlassPane>
  );
}

const styles = StyleSheet.create({
  dock: { paddingTop: 12, paddingHorizontal: 18, gap: 12 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  summaryText: { flex: 1, gap: 2, minWidth: 0 },
  summaryMain: { fontFamily: fontFamily.semibold, fontSize: 15 },
  summarySub: { fontFamily: fontFamily.regular, fontSize: 12.5 },
  notes: { paddingHorizontal: 9, height: 22, borderRadius: 999, justifyContent: 'center' },
  notesText: { fontFamily: fontFamily.semibold, fontSize: 11.5 },
  tools: { flexDirection: 'row', justifyContent: 'space-between' },
  tool: { flex: 1, alignItems: 'center', gap: 5 },
  toolIcon: { width: 50, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  toolLabel: { fontFamily: fontFamily.medium, fontSize: 12 },
  off: { opacity: 0.4 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  format: { height: 46, minWidth: 92, paddingHorizontal: 14, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  formatText: { fontFamily: fontFamily.semibold, fontSize: 15 },
  save: { flex: 1 },
});
