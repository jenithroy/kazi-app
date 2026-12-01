import { useEffect, useRef } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Spinner } from '@/components/ui/spinner';
import type { PictureSource } from '@/lib/embroidery/pick-picture';
import type { ConvertSettings, DesignView, EngineMeta, PictureKind, TextSettings } from '@/lib/embroidery/types';
import { fontFamily } from '@/theme';
import { useTheme } from '@/theme/theme-provider';

import { ActionRow, ChipGrid, RadioRow, Section, SourceTiles, Stepper, SwatchRow, SwitchRow } from './controls';

/**
 * The sheets that decide what is made: the picture and how it is read, the words, the hoop and the cloth. Everything here
 * changes the design, so every change is a job for the engine and the controls wait while it runs (`busy`).
 */

const COLOUR_CHOICES: { value: 'auto' | number; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  ...[2, 3, 4, 5, 6, 8, 10, 12].map((n) => ({ value: n, label: String(n) })),
];

const KIND_CHOICES: { value: PictureKind; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'logo', label: 'Logo' },
  { value: 'art', label: 'Artwork' },
  { value: 'photo', label: 'Photo' },
];
const KIND_NAME = { logo: 'a logo (flat colours)', art: 'artwork (soft shading)', photo: 'a photo (gradients)' } as const;

/** Detail is a slider on the website (0 simple to 1 detailed); on a phone it is three steps. */
const DETAIL_STEPS = [
  { value: 0.2, label: 'Simple' },
  { value: 0.5, label: 'Balanced' },
  { value: 0.8, label: 'Detailed' },
];
const nearestDetail = (d: number) => DETAIL_STEPS.reduce((best, s) => (Math.abs(s.value - d) < Math.abs(best.value - d) ? s : best)).value;
const detailKey = (v: number) => String(v);

/** Lettering shorter than this (mm) cannot be sewn so that it reads: a satin letter needs a stroke of about a millimetre. */
const SMALL_LETTER_MM = 4;

/** What the cloth might be: the colour of the garment decides which colours of a picture are stitched. */
export const CLOTH_SWATCHES = [
  { hex: '#f4f1ea', label: 'Cream' },
  { hex: '#ffffff', label: 'White' },
  { hex: '#c9ccd1', label: 'Light grey' },
  { hex: '#7b828c', label: 'Grey' },
  { hex: '#111111', label: 'Black' },
  { hex: '#1d3b8a', label: 'Navy' },
  { hex: '#2d6a4f', label: 'Green' },
  { hex: '#c1121f', label: 'Red' },
  { hex: '#f4a261', label: 'Orange' },
];

/** Thread colours to pick for lettering. */
const TEXT_SWATCHES = [
  { hex: '#1d3b8a', label: 'Navy' },
  { hex: '#111111', label: 'Black' },
  { hex: '#ffffff', label: 'White' },
  { hex: '#c1121f', label: 'Red' },
  { hex: '#2d6a4f', label: 'Green' },
  { hex: '#ffd60a', label: 'Yellow' },
  { hex: '#f4a261', label: 'Orange' },
  { hex: '#7b828c', label: 'Grey' },
];

function Busy({ on }: { on: boolean }) {
  const theme = useTheme();
  return on ? <Spinner size={16} color={theme.accent} trackColor={theme.border} /> : null;
}

/* ── picture ──────────────────────────────────────────────────────────── */

export interface PictureSheetProps {
  visible: boolean;
  onClose: () => void;
  view: DesignView | null;
  busy: boolean;
  onChoose: (source: PictureSource) => void;
  onConvert: (patch: Partial<ConvertSettings>) => void;
  onResize: (widthMm: number) => void;
}

export function PictureSheet({ visible, onClose, view, busy, onChoose, onConvert, onResize }: PictureSheetProps) {
  const theme = useTheme();
  const picture = view?.mode === 'picture' ? view : null;
  const info = picture?.traceInfo ?? null;
  const widthMm = picture?.pictureWidthMm ?? 0;

  // How tall the smallest lettering is NOW: it was measured when the picture was converted, and grows with the picture.
  const smallLetterMm =
    info && info.kind !== 'photo' && info.letters >= 4 && info.letterMm > 0 && info.widthMm > 0 && widthMm > 0 ? info.letterMm * (widthMm / info.widthMm) : 0;

  const choose = (source: PictureSource) => {
    onClose();
    // The picker cannot open over a sheet that is still on its way out.
    setTimeout(() => onChoose(source), 350);
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title={picture ? 'Picture' : 'Add a picture'} headerAccessory={<Busy on={busy} />} maxHeight={720}>
      {picture ? (
        // Already have one: three small tiles, so the settings below start near the top instead of under 270dp of buttons.
        <Section title="Change the picture">
          <SourceTiles
            disabled={busy}
            items={[
              { icon: 'image', label: 'Library', onPress: () => choose('library') },
              { icon: 'camera', label: 'Camera', onPress: () => choose('camera') },
              { icon: 'folder', label: 'File', onPress: () => choose('file') },
            ]}
          />
        </Section>
      ) : (
        <Section hint="A clear logo on a plain background works best. PNG, JPG and SVG are fine.">
          <ActionRow icon="image" title="Photo library" hint="A picture you already have" onPress={() => choose('library')} disabled={busy} />
          <ActionRow icon="camera" title="Take a photo" hint="A logo on paper, a drawing" onPress={() => choose('camera')} disabled={busy} />
          <ActionRow icon="folder" title="Choose a file" hint="PNG, JPG or SVG from Files or Drive" onPress={() => choose('file')} disabled={busy} />
        </Section>
      )}

      {picture ? (
        <>
          <Section
            title="Picture type"
            hint={
              picture.settings.kind === 'auto' && info
                ? `Looks like ${KIND_NAME[info.kind] ?? 'a logo'}: the colours and detail are chosen for that.`
                : 'A photo is smoothed into patches of colour; a logo keeps its flat colours exactly.'
            }
          >
            <Segmented fill value={picture.settings.kind} onChange={(kind) => onConvert({ kind })} options={KIND_CHOICES.map((k) => ({ value: k.value, label: k.label }))} />
          </Section>

          <Section title="Colours" hint="Up to 12 is what a machine head can hold. Auto uses only as many as the picture needs.">
            <ChipGrid
              options={COLOUR_CHOICES}
              value={picture.settings.colors}
              disabled={busy}
              onChange={(colors) => onConvert(colors === 'auto' ? { colors: 'auto', maxColors: 12 } : { colors })}
            />
          </Section>

          <Section title="Detail" hint="Simple leaves out small specks and fine detail. Detailed keeps more, but fine details may not sew well.">
            <Segmented
              fill
              value={detailKey(nearestDetail(picture.settings.detail))}
              onChange={(v) => onConvert({ detail: Number(v) })}
              options={DETAIL_STEPS.map((s) => ({ value: detailKey(s.value), label: s.label }))}
            />
          </Section>

          <Section title="Size" hint={`${widthMm.toFixed(1)} mm wide. The shapes made from the picture change size with it.`}>
            <Stepper label="Picture width" value={widthMm} min={10} max={400} step={5} digits={0} unit="mm" disabled={busy} onChange={onResize} />
          </Section>

          <Section>
            <SwitchRow
              label="Leave out the background"
              value={picture.settings.background === 'auto'}
              disabled={busy}
              onChange={(on) => onConvert({ background: on ? 'auto' : 'none' })}
            />
            <SwitchRow
              label="Use the nearest thread colours"
              hint="Matches each colour to a thread from a plain chart."
              value={picture.settings.snap}
              disabled={busy}
              onChange={(snap) => onConvert({ snap })}
            />
          </Section>

          {info && info.widenedMm2 >= 1 ? (
            <Text style={[styles.note, { color: theme.textSecondary }]}>
              Thin lines and lettering were made about a millimetre wide, the thinnest a needle can follow. If letters run together, make the picture bigger.
            </Text>
          ) : null}
          {smallLetterMm > 0 && smallLetterMm < SMALL_LETTER_MM ? (
            <Text style={[styles.note, { color: theme.warningWashText }]}>
              The smallest lettering is only about {smallLetterMm.toFixed(1)} mm tall. Letters under {SMALL_LETTER_MM} mm do not sew clearly: make the whole design about{' '}
              {(SMALL_LETTER_MM / smallLetterMm).toFixed(1)} times bigger (it needs a bigger hoop), or leave the lettering out.
            </Text>
          ) : null}
          {picture.dropped >= 4 ? (
            <Text style={[styles.note, { color: theme.textSecondary }]}>
              About {Math.round(picture.dropped)} mm² of the picture was too fine to sew (small text, thin lines) and was left out. A bigger picture keeps more of it; Detailed keeps the most.
            </Text>
          ) : null}
          {picture.shapes > 500 ? (
            <Text style={[styles.note, { color: theme.warningWashText }]}>
              This picture has a lot of small shapes. Fewer colours, or Simple detail, gives a cleaner design that sews faster.
            </Text>
          ) : null}
        </>
      ) : null}
    </BottomSheet>
  );
}

/* ── text ─────────────────────────────────────────────────────────────── */

export interface TextSheetProps {
  visible: boolean;
  onClose: () => void;
  meta: EngineMeta | null;
  view: DesignView | null;
  draft: TextSettings;
  color: string;
  busy: boolean;
  onChange: (patch: Partial<TextSettings>) => void;
  onColor: (hex: string) => void;
  onMake: () => void;
}

export function TextSheet({ visible, onClose, meta, view, draft, color, busy, onChange, onColor, onMake }: TextSheetProps) {
  const theme = useTheme();
  const made = useRef<string | null>(null);
  const key = JSON.stringify([draft, color]);
  const hasText = draft.value.trim().length > 0;

  // Once there are letters, a change to the words, the font, the size or the colour makes them again a moment after it stops.
  useEffect(() => {
    if (!visible || view?.mode !== 'text' || !hasText || busy || made.current === key) return undefined;
    const timer = setTimeout(() => {
      made.current = key;
      onMake();
    }, 700);
    return () => clearTimeout(timer);
  }, [visible, view?.mode, hasText, busy, key, onMake]);

  const make = () => {
    made.current = key;
    onMake();
  };

  // "Geist" is the website's own font; a phone does not have it, so it would only be a stand-in for something else.
  const fonts = (meta?.fonts ?? []).filter((f) => f.id !== 'geist');

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Text" headerAccessory={<Busy on={busy} />} maxHeight={720}>
      <Section title="The words" hint="Each line of text is a line of lettering.">
        <TextInput
          value={draft.value}
          onChangeText={(value) => onChange({ value })}
          multiline
          placeholder="Type the words to stitch"
          placeholderTextColor={theme.textSecondary}
          autoCorrect={false}
          style={[styles.input, { backgroundColor: theme.surface, color: theme.textPrimary, borderColor: theme.borderStrong }]}
        />
      </Section>

      {view?.mode === 'text' ? null : <Button label="Make the stitches" onPress={make} disabled={!hasText || busy} fullWidth />}

      <Section title="Font" hint="The letters are drawn with fonts the phone has, so they may look a little different from the website.">
        <ChipGrid options={fonts.map((f) => ({ value: f.id, label: f.label }))} value={draft.font} onChange={(font) => onChange({ font })} />
      </Section>

      <Section title="Size and style">
        <Stepper label="Letter height" value={draft.size} min={3} max={60} step={1} digits={0} unit="mm" onChange={(size) => onChange({ size })} />
        <SwitchRow label="Bold" value={draft.bold} onChange={(bold) => onChange({ bold })} />
        <SwitchRow label="Italic" value={draft.italic} onChange={(italic) => onChange({ italic })} />
      </Section>

      <Section title="Thread colour">
        <SwatchRow swatches={TEXT_SWATCHES} value={color} onChange={(hex) => hex && onColor(hex)} />
      </Section>

      {hasText && draft.size < SMALL_LETTER_MM ? (
        <Text style={[styles.note, { color: theme.warningWashText }]}>Letters under {SMALL_LETTER_MM} mm tall do not sew clearly.</Text>
      ) : null}
    </BottomSheet>
  );
}

/* ── hoop, fabric and cloth ───────────────────────────────────────────── */

export interface HoopSheetProps {
  visible: boolean;
  onClose: () => void;
  meta: EngineMeta | null;
  view: DesignView | null;
  hoop: { w: number; h: number };
  fabric: string | undefined;
  busy: boolean;
  onHoop: (hoop: { w: number; h: number }) => void;
  onFabric: (fabric: string) => void;
  onCloth: (color: string | null) => void;
}

export function HoopSheet({ visible, onClose, meta, view, hoop, fabric, busy, onHoop, onFabric, onCloth }: HoopSheetProps) {
  const theme = useTheme();
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Hoop and cloth" headerAccessory={<Busy on={busy} />} maxHeight={740}>
      <Section title="Hoop" hint={view?.mode === 'picture' ? 'A picture is made to fill the hoop you choose.' : undefined}>
        <View style={styles.list}>
          {(meta?.hoops ?? []).map((h) => (
            <RadioRow key={h.id} label={h.label} selected={h.w === hoop.w && h.h === hoop.h} disabled={busy} onPress={() => onHoop({ w: h.w, h: h.h })} />
          ))}
        </View>
      </Section>

      <Section title="Fabric" hint="Sets how much underlay, how dense and how much pull to allow for.">
        <View style={styles.list}>
          {(meta?.fabrics ?? []).map((f) => (
            <RadioRow key={f.id} label={f.label} selected={f.id === fabric} disabled={busy} onPress={() => onFabric(f.id)} />
          ))}
        </View>
      </Section>

      {view ? (
        <Section title="Cloth colour" hint="What colour is the garment? Colours in the picture that match it are not stitched: the cloth shows through.">
          <SwatchRow
            autoLabel="Choose for me"
            swatches={CLOTH_SWATCHES}
            value={view.fabricAuto ? null : view.fabricColor}
            disabled={busy}
            onChange={onCloth}
          />
          <Text style={[styles.note, { color: theme.textSecondary }]}>
            {view.fabricAuto ? 'Chosen from the picture: a dark background means a dark garment.' : 'Set by you.'}
          </Text>
        </Section>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  note: { fontFamily: fontFamily.regular, fontSize: 12.5, lineHeight: 12.5 * 1.45 },
  input: { minHeight: 92, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, fontSize: 16, fontFamily: fontFamily.regular, textAlignVertical: 'top' },
  list: { gap: 2 },
});
