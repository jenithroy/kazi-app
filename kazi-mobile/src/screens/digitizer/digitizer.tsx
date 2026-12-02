import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useAuth } from '@/auth/auth-context';
import { EmptyState } from '@/components/ui/empty-state';
import { OptionSheet } from '@/components/ui/option-sheet';
import { ScreenHeader } from '@/components/ui/screen-header';
import { DIGITIZER_ACCESS } from '@/constants';
import { EmbroideryEngineProvider } from '@/lib/embroidery/engine-context';
import type { TextSettings } from '@/lib/embroidery/types';
import { useTheme } from '@/theme/theme-provider';

import { PreviewStage } from './preview-stage';
import { ColoursSheet, DesignSheet, SaveSheet } from './sheets-output';
import { HoopSheet, PictureSheet, TextSheet } from './sheets-make';
import { ToolDock, type SheetName } from './tool-dock';
import { useDigitizer } from './use-digitizer';

/** Until the engine says what the website's defaults are (a moment after the screen opens). */
const FALLBACK_TEXT: TextSettings = { value: 'Text', font: 'sans', size: 12, bold: true, italic: false, spacing: 0, lineHeight: 1.15, align: 'center' };

export function Digitizer() {
  const theme = useTheme();
  const { canView } = useAuth();

  if (!DIGITIZER_ACCESS.some((section) => canView(section))) {
    return (
      <View style={[styles.flex, { backgroundColor: theme.screen }]}>
        <ScreenHeader title="Embroidery" />
        <View style={styles.body}>
          <EmptyState icon="lock" title="Not part of your position" message="The embroidery digitizer is for people who work in Production or Inventory." />
        </View>
      </View>
    );
  }

  // The engine page lives and dies with this screen: it is a browser, and it holds the picture while it is open.
  return (
    <EmbroideryEngineProvider>
      <DigitizerScreen />
    </EmbroideryEngineProvider>
  );
}

function DigitizerScreen() {
  const theme = useTheme();
  const d = useDigitizer();
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const close = useCallback(() => setSheet(null), []);

  const idle = d.engineReady && !d.busy;
  const { makeText, textDraft, textColor } = d;
  const make = useCallback(() => {
    if (textDraft) void makeText(textDraft, textColor);
  }, [makeText, textDraft, textColor]);

  return (
    <View style={[styles.flex, { backgroundColor: theme.screen }]}>
      <ScreenHeader title="Embroidery" subtitle={d.view ? d.view.name : 'A picture or text, made into a machine file'} />

      <View style={styles.stage}>
        <PreviewStage
          view={d.view}
          stage={d.stage}
          error={d.error}
          onDismissError={d.dismissError}
          ready={d.engineReady}
          failed={d.engineFailed}
          onAddPicture={() => setSheet('picture')}
          onAddText={() => setSheet('text')}
          onOpenColours={() => setSheet('colours')}
        />
      </View>

      <ToolDock view={d.view} meta={d.meta} formatId={d.formatId} idle={idle} onOpen={setSheet} />

      <PictureSheet
        visible={sheet === 'picture'}
        onClose={close}
        view={d.view}
        busy={d.busy}
        onChoose={d.choosePicture}
        onConvert={d.convert}
        onResize={d.resize}
      />
      <TextSheet
        visible={sheet === 'text'}
        onClose={close}
        meta={d.meta}
        view={d.view}
        draft={d.textDraft ?? FALLBACK_TEXT}
        color={d.textColor ?? '#1d3b8a'}
        busy={d.busy}
        onChange={(patch) => d.setTextDraft((current) => ({ ...(current ?? FALLBACK_TEXT), ...patch }))}
        onColor={d.setTextColor}
        onMake={make}
      />
      <HoopSheet
        visible={sheet === 'hoop'}
        onClose={close}
        meta={d.meta}
        view={d.view}
        hoop={d.view?.hoop ?? d.choices.hoop}
        fabric={d.view?.fabric ?? d.choices.fabric}
        busy={d.busy}
        onHoop={d.setHoop}
        onFabric={d.setFabric}
        onCloth={d.setCloth}
      />
      <ColoursSheet visible={sheet === 'colours'} onClose={close} view={d.view} busy={d.busy} onToggle={d.toggleColor} />
      <DesignSheet visible={sheet === 'design'} onClose={close} view={d.view} hoops={d.meta?.hoops ?? []} busy={d.busy} onHoop={d.setHoop} />
      <SaveSheet
        visible={sheet === 'save'}
        onClose={close}
        view={d.view}
        meta={d.meta}
        formatId={d.formatId}
        busy={d.busy}
        onSave={d.save}
        onMachine={d.setMachine}
      />
      <OptionSheet
        visible={sheet === 'format'}
        onClose={close}
        title="File type"
        options={(d.meta?.formats ?? []).map((f) => ({ id: f.id, label: f.label, hint: f.who }))}
        active={d.formatId}
        onSelect={d.setFormatId}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { flex: 1, padding: 20, justifyContent: 'center' },
  stage: { flex: 1, paddingHorizontal: 20, paddingBottom: 12 },
});
