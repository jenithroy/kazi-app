import { useEffect, useRef } from 'react';

import type { EngineSurfaceProps } from './engine-surface';

/**
 * Where the engine runs on the web build of the app (used for looking at the app in a desktop browser, and for testing): the
 * same page in an iframe, spoken to with `postMessage` instead of a WebView's bridge. The page does not know the difference.
 */
export function EngineSurface({ html, onText, sendRef }: EngineSurfaceProps) {
  const frame = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    sendRef.current = (text) => frame.current?.contentWindow?.postMessage({ kazi: text }, '*');
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as { kazi?: unknown } | null;
      if (data && typeof data.kazi === 'string') onText(data.kazi);
    };
    window.addEventListener('message', listen);
    return () => {
      window.removeEventListener('message', listen);
      sendRef.current = null;
    };
  }, [onText, sendRef]);

  return (
    <iframe
      ref={frame}
      srcDoc={html}
      // Scripts only: the page needs nothing else, and without allow-same-origin it cannot reach the app's storage.
      sandbox="allow-scripts"
      aria-hidden
      tabIndex={-1}
      style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, border: 0, opacity: 0.01, pointerEvents: 'none' }}
    />
  );
}
