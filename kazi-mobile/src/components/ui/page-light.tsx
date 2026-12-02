import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme/theme-provider';

// Percentages, not bare fractions: that is what react-native-svg resolves the same way on
// iOS, Android and the web build, where a bare 0.5 has been read as user units on native.
const pct = (n: number) => `${n * 100}%`;

/**
 * The soft coloured light behind a screen — what the glass panes are glass *of*.
 *
 * Five radial pools (see `theme/glass.ts`) drawn once, statically, so there is
 * nothing to animate and nothing to re-render while a list scrolls over it.
 * `pointerEvents="none"` and drawn first, so it is only ever a background.
 *
 * The gradient ids carry the scheme: on the web build several of these are in
 * the document at once (one per navigator card) and an `url(#id)` resolves to
 * the first element with that id, so two schemes must not share one.
 */
export function PageLight() {
  const theme = useTheme();
  const scheme = theme.scheme;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          {theme.pools.map((p, i) => (
            <RadialGradient key={i} id={`kazi-pool-${scheme}-${i}`} cx={pct(p.cx)} cy={pct(p.cy)} fx={pct(p.cx)} fy={pct(p.cy)} rx={pct(p.rx)} ry={pct(p.ry)}>
              <Stop offset="0" stopColor={p.color} stopOpacity={p.alpha} />
              <Stop offset="1" stopColor={p.color} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {theme.pools.map((_, i) => (
          <Rect key={i} x="0" y="0" width="100%" height="100%" fill={`url(#kazi-pool-${scheme}-${i})`} />
        ))}
      </Svg>
    </View>
  );
}

/**
 * The page colour with the page light on it, and the screen on top.
 *
 * Wrapped around every navigator card (`screenLayout` in the layouts) rather
 * than painted by each screen, so a screen's root can be transparent and a
 * push never shows the screen underneath through the one sliding over it: the
 * card itself stays opaque, and the light is inside it.
 */
export function PageBackdrop({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <PageLight />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
