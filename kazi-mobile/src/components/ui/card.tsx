import type { StyleProp, ViewStyle } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { radii } from '@/theme';

import { GlassPane } from './glass-pane';

export type CardElevation = 'flat' | 'raised' | 'sheet' | 'hero';

export interface CardProps {
  elevation?: CardElevation;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * "Cards over lists": group related numbers into a pane of glass with internal
 * dividers. A `hero` is the screen's one highlight (a breath of mint glass);
 * `flat` sits inside another pane and so draws a hairline, not a drop.
 */
export function Card({ elevation = 'raised', children, style }: CardProps) {
  const theme = useTheme();

  const radius = elevation === 'flat' ? radii.md : elevation === 'sheet' ? radii.xl : radii.lg;

  return (
    <GlassPane
      tone={elevation === 'hero' ? 'wash' : elevation === 'sheet' ? 'strong' : 'default'}
      shadow={elevation === 'flat' ? 'none' : elevation === 'sheet' ? 'sheet' : elevation === 'hero' ? 'raised' : 'card'}
      radius={radius}
      style={[elevation === 'flat' && { borderWidth: 1, borderColor: theme.border }, style]}
    >
      {children}
    </GlassPane>
  );
}
