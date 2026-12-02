import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { EngineClient, isLost, type CallOptions } from './engine-client';
import { engineHtml } from './engine-bundle';
import { EngineSurface } from './engine-surface';

export interface EngineApi {
  /** Run a job in the engine. Rejects with a plain-language message. */
  call: <T>(op: string, payload?: object, options?: CallOptions) => Promise<T>;
  /** False while the engine page is loading, or if it could not be loaded. */
  ready: boolean;
  /** Set when the engine page could not be read off the device. */
  failed: string | null;
}

const EngineContext = createContext<EngineApi | null>(null);

/**
 * Puts the embroidery engine behind its children: the hidden page is mounted with the provider and goes away with it, so the
 * memory it takes (a few tens of megabytes while a picture is open) is only held while the Digitizer is on screen.
 *
 * If a job runs out of time, or the page's process dies, the page is replaced by a new one: the work in the old one may be
 * stuck for good, and a WebView cannot be told to stop thinking.
 */
export function EmbroideryEngineProvider({ children }: { children: ReactNode }) {
  const [html, setHtml] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [ready, setReady] = useState(false);
  const sendRef = useRef<((text: string) => void) | null>(null);
  const restartRef = useRef<(reason: string) => void>(() => {});

  const [client] = useState(() => new EngineClient({ send: sendRef, stuck: restartRef }));

  const restart = useCallback(
    (reason: string) => {
      client.reset(reason === 'boot' ? 'The stitch engine did not start.' : 'The stitch engine was restarted.');
      setReady(false);
      setEpoch((n) => n + 1);
    },
    [client],
  );
  useEffect(() => {
    restartRef.current = restart;
  }, [restart]);

  useEffect(() => {
    let alive = true;
    engineHtml().then(
      (page) => {
        if (alive) setHtml(page);
      },
      (error: unknown) => {
        if (alive) setFailed(error instanceof Error ? error.message : 'The stitch engine could not be loaded.');
      },
    );
    return () => {
      alive = false;
      client.reset('closed');
    };
  }, [client]);

  // `ready` follows the page: it becomes true when the page says so, and false again whenever the page is replaced.
  useEffect(() => {
    if (!html) return undefined;
    let alive = true;
    client.whenReady().then(
      () => {
        if (!alive) return;
        setReady(true);
        setFailed(null);
      },
      // A page that is replaced rejects its waiters too ("lost"); only a page that never started is worth saying.
      (error: unknown) => {
        if (alive && !isLost(error)) setFailed(error instanceof Error ? error.message : 'The stitch engine did not start.');
      },
    );
    return () => {
      alive = false;
    };
  }, [client, html, epoch]);

  const call = useCallback(<T,>(op: string, payload?: object, options?: CallOptions) => client.call<T>(op, payload, options), [client]);
  const api = useMemo<EngineApi>(() => ({ call, ready, failed }), [call, ready, failed]);

  return (
    <EngineContext.Provider value={api}>
      {children}
      {html ? (
        <EngineSurface
          key={epoch}
          html={html}
          onText={client.receive}
          sendRef={sendRef}
          onCrash={() => restartRef.current('crash')}
        />
      ) : null}
    </EngineContext.Provider>
  );
}

export function useEmbroideryEngine(): EngineApi {
  const api = useContext(EngineContext);
  if (!api) throw new Error('useEmbroideryEngine must be used within an EmbroideryEngineProvider');
  return api;
}
