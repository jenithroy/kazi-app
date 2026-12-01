import { useEffect, useRef, type MutableRefObject } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

export interface EngineSurfaceProps {
  /** The engine page (see `engine-bundle.ts`). */
  html: string;
  /** Every piece of text the page posts. */
  onText: (text: string) => void;
  /** Filled in with a function that hands a piece of text to the page. */
  sendRef: MutableRefObject<((text: string) => void) | null>;
  /** The page's process died (the phone ran out of memory, or it crashed). */
  onCrash: () => void;
}

// The line and paragraph separators are valid inside a string now, but an old WebView refuses them. Built by code so the
// characters themselves are not in this file.
const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

/**
 * Where the engine runs on a phone: a WebView nobody sees. A WebView is a real browser, so the website's engine runs in it
 * unchanged. It is one pixel big and see-through but still on screen, because a page that is not drawn can be paused.
 */
export function EngineSurface({ html, onText, sendRef, onCrash }: EngineSurfaceProps) {
  const ref = useRef<WebView>(null);

  useEffect(() => {
    sendRef.current = (text) => {
      // A string literal for the page to read.
      const literal = JSON.stringify(text).split(LINE_SEPARATOR).join('\\u2028').split(PARAGRAPH_SEPARATOR).join('\\u2029');
      ref.current?.injectJavaScript(`window.__kazi && window.__kazi.recv(${literal}); true;`);
    };
    return () => {
      sendRef.current = null;
    };
  }, [sendRef]);

  return (
    <WebView
      ref={ref}
      source={{ html }}
      originWhitelist={['*']}
      javaScriptEnabled
      cacheEnabled={false}
      onMessage={(event) => onText(event.nativeEvent.data)}
      onRenderProcessGone={onCrash}
      onContentProcessDidTerminate={onCrash}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      containerStyle={styles.box}
      style={styles.hidden}
    />
  );
}

const styles = StyleSheet.create({
  // A WebView wraps its page in a box of its own, and that box is `flex: 1` unless told otherwise: left alone it shared the
  // screen with the Digitizer, half each, and the whole tool was squeezed into the top half. `style` only reaches the page inside.
  box: { position: 'absolute', left: 0, top: 0, width: 1, height: 1 },
  hidden: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0.01 },
});
