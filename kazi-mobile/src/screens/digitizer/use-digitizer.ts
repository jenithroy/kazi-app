import { useCallback, useEffect, useRef, useState } from 'react';

import { useToast } from '@/components/toast/toast-provider';
import { isLost } from '@/lib/embroidery/engine-client';
import { useEmbroideryEngine } from '@/lib/embroidery/engine-context';
import { pickPicture, type PictureSource } from '@/lib/embroidery/pick-picture';
import { saveStitchFileToFolder, shareStitchFile } from '@/lib/embroidery/save-file';
import type { ConvertSettings, DesignView, EngineMeta, StitchFile, TextSettings } from '@/lib/embroidery/types';

const messageOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'Something went wrong. Try again.');

/** The hoop and fabric the next design is made for; they are kept between designs, like the page keeps them. */
interface Choices {
  hoop: { w: number; h: number };
  fabric: string | undefined;
}

/**
 * Everything the Digitizer screen does: it asks the engine for each change and keeps the engine's last answer to draw from. The
 * engine holds the design (the picture, its colours, the stitches); the screen only ever sees a `DesignView` of it.
 *
 * One job runs at a time. The controls are switched off while it does, so there is never a second change racing the first.
 */
export function useDigitizer() {
  const engine = useEmbroideryEngine();
  const toast = useToast();

  const [meta, setMeta] = useState<EngineMeta | null>(null);
  const [view, setView] = useState<DesignView | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formatId, setFormatId] = useState('dst');
  const [choices, setChoices] = useState<Choices>({ hoop: { w: 100, h: 100 }, fabric: undefined });
  const [textDraft, setTextDraft] = useState<TextSettings | null>(null);
  const [textColor, setTextColor] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    if (!engine.ready) return;
    let alive = true;
    engine.call<EngineMeta>('init').then(
      (m) => {
        if (!alive) return;
        setMeta(m);
        setTextDraft((d) => d ?? m.defaults.text);
        setTextColor((c) => c ?? m.defaults.fill);
        setChoices((c) => ({ ...c, fabric: c.fabric ?? m.defaults.fabric }));
      },
      (e: unknown) => alive && setError(messageOf(e)),
    );
    return () => {
      alive = false;
    };
  }, [engine, engine.ready]);

  /** One change to the design. Resolves with the new view, or null if it failed or the engine was busy. */
  const run = useCallback(
    async (op: string, payload: object = {}): Promise<DesignView | null> => {
      if (busy.current) return null;
      busy.current = true;
      setStage('Working…');
      setError(null);
      try {
        const next = await engine.call<DesignView>(op, payload, { onProgress: setStage });
        setView(next);
        return next;
      } catch (e) {
        setError(messageOf(e));
        // The engine page was replaced, so the design that was in it is gone: start over rather than draw a ghost.
        if (isLost(e)) setView(null);
        return null;
      } finally {
        busy.current = false;
        setStage(null);
      }
    },
    [engine],
  );

  const choosePicture = useCallback(
    async (source: PictureSource) => {
      setError(null);
      try {
        const picture = await pickPicture(source);
        if (!picture) return;
        await run('loadPicture', { dataUrl: picture.dataUrl, name: picture.name, hoop: choices.hoop, fabric: choices.fabric });
      } catch (e) {
        setError(messageOf(e));
      }
    },
    [run, choices],
  );

  const makeText = useCallback(
    (text: TextSettings, color: string | null) => run('makeText', { text, color: color ?? undefined, hoop: choices.hoop, fabric: choices.fabric }),
    [run, choices],
  );

  const setHoop = useCallback(
    (hoop: { w: number; h: number }) => {
      setChoices((c) => ({ ...c, hoop }));
      if (view) void run('setHoop', hoop);
    },
    [run, view],
  );

  const setFabric = useCallback(
    (fabric: string) => {
      setChoices((c) => ({ ...c, fabric }));
      if (view) void run('setFabric', { fabric });
    },
    [run, view],
  );

  const setCloth = useCallback((color: string | null) => run('setCloth', { color }), [run]);
  const toggleColor = useCallback((index: number) => run('toggleColor', { index }), [run]);
  const convert = useCallback((settings: Partial<ConvertSettings>) => run('convert', { settings }), [run]);
  const resize = useCallback((widthMm: number) => run('resize', { widthMm }), [run]);
  const setMachine = useCallback((patch: Partial<DesignView['machine']>) => run('setMachine', patch), [run]);

  /** Make the file and hand it out: to the share sheet, or into a folder the person picks. */
  const save = useCallback(
    async (how: 'share' | 'folder') => {
      if (busy.current) return false;
      busy.current = true;
      setStage('Writing the file');
      try {
        const file = await engine.call<StitchFile>('exportFile', { format: formatId }, { onProgress: setStage });
        if (how === 'share') {
          if (!(await shareStitchFile(file))) toast.show({ message: 'Sharing is not available on this device', tone: 'bad' });
        } else {
          const folder = await saveStitchFileToFolder(file);
          if (folder) toast.show({ message: `${file.filename} saved to ${folder}`, tone: 'ok' });
        }
        return true;
      } catch (e) {
        toast.show({ message: `Could not save the file: ${messageOf(e)}`, tone: 'bad' });
        return false;
      } finally {
        busy.current = false;
        setStage(null);
      }
    },
    [engine, formatId, toast],
  );

  return {
    engineReady: engine.ready && !!meta,
    engineFailed: engine.failed,
    meta,
    view,
    stage,
    busy: stage !== null,
    error,
    dismissError: () => setError(null),
    choices,
    formatId,
    setFormatId,
    textDraft,
    setTextDraft,
    textColor,
    setTextColor,
    choosePicture,
    makeText,
    setHoop,
    setFabric,
    setCloth,
    toggleColor,
    convert,
    resize,
    setMachine,
    save,
  };
}

export type Digitizer = ReturnType<typeof useDigitizer>;
