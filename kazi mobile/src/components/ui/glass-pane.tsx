import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { radii, type ShadowKey } from '@/theme';

/**
 * Which glass: the default pane, the stronger one that has to stay readable
 * over moving content, the mint "nothing wrong" wash for a screen's one
 * highlight, and the terracotta / amber tones a pane takes only when it is
 * asking for attention (the web's tone-on-demand rule).
 */
export type GlassTone = 'default' | 'strong' | 'wash' | 'terra' | 'amber';

export interface GlassPaneProps {
  tone?: GlassTone;
  /** Which of the theme's edge-and-drop recipes to draw; `none` for a pane that sits flat inside another. */
  shadow?: ShadowKey;
  radius?: number;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * One pane of frosted glass: a translucent tint, a 1px ring, a top highlight
 * and a long soft drop. Everything glass in the app is this recipe — `Card`,
 * the tab bar, sheets — so the look is changed in the theme, not per screen.
 *
 * No blur is drawn here on purpose. On a phone the web drops its backdrop blur
 * as well ("tint only"), and a blur per list row is exactly the cost a
 * mid-range Android feels; the page light behind is smooth enough that a blur
 * would change nothing. Where content really does scroll *under* a pane (the
 * tab bar), a blur can be added to that one pane.
 */
export function GlassPane({ tone = 'default', shadow = 'card', radius = radii.lg, children, style }: GlassPaneProps) {
  const theme = useTheme();

  const backgroundColor = {
    default: theme.surface,
    strong: theme.surfaceRaised,
    wash: theme.surfaceHero,
    terra: theme.surfaceTerra,
    amber: theme.surfaceAmber,
  }[tone];

  return (
    <View style={[{ borderRadius: radius, backgroundColor, boxShadow: theme.shadows[shadow] }, style]}>{children}</View>
  );
}
