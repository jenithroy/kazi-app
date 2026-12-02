import { useCallback, useEffect, useRef } from 'react';
import type { FlatList, ScrollView } from 'react-native';

/** Anything with a vertical offset we can reset — a ScrollView or a list. */
type Scrollable = ScrollView | FlatList<unknown>;

/**
 * Puts a screen's main scroll view back at the top when the screen swaps to a different view of its own: an in-screen
 * tab, another record, another drill-down. Pass that view as `resetKey`.
 *
 * Nothing else resets it. Leaving a screen and coming back keeps the offset you left, whether you went to a page opened
 * from a card or link, or to another tab from the bottom bar. Tab scenes stay mounted (`detachInactiveScreens` is off in
 * `(tabs)/_layout.tsx`), so the navigator itself keeps their offset.
 *
 * `animated: false` throughout — this is not a "back to top" button, it is the screen's starting state, and it should
 * never be seen travelling there.
 *
 * ```tsx
 * const scrollRef = useScrollTop(view); // resets when `view` changes
 * <ScrollView ref={scrollRef}>…</ScrollView>
 * ```
 */
export function useScrollTop<T extends Scrollable = ScrollView>(resetKey?: string | number | null) {
  const ref = useRef<T | null>(null);

  const toTop = useCallback(() => {
    // Structural check rather than a type test: FlatList/FlashList expose
    // `scrollToOffset`, ScrollView `scrollTo`, and a screen can hold either.
    const node = ref.current as unknown as {
      scrollToOffset?: (o: { offset: number; animated?: boolean }) => void;
      scrollTo?: (o: { y: number; animated?: boolean }) => void;
    } | null;
    if (!node) return;
    if (typeof node.scrollToOffset === 'function') node.scrollToOffset({ offset: 0, animated: false });
    else node.scrollTo?.({ y: 0, animated: false });
  }, []);

  // Also runs on mount, where it is a no-op on a fresh scroll view.
  useEffect(() => {
    toTop();
  }, [resetKey, toTop]);

  return ref;
}
