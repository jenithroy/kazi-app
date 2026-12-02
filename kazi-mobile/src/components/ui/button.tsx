import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { fontFamily, radii } from '@/theme';

import { Spinner } from './spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerOutline' | 'invertedSheet';
export type ButtonSize = 'default' | 'small';

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** 46px min height ("gloved thumbs, dusty screens"); loading swaps the label for a spinner in place, without resizing. */
export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'default',
  disabled = false,
  loading = false,
  fullWidth = false,
  style,
}: ButtonProps) {
  const theme = useTheme();
  const isDisabled = disabled || loading;
  const height = size === 'default' ? 46 : 36;
  const borderRadius = size === 'default' ? radii.md : radii.sm;
  const fontSize = size === 'default' ? 15 : 13;

  // A filled button is solid; everything else is a pane of glass, so the
  // secondary and outline kinds take the same edge-and-drop recipe as a card
  // instead of a border of their own.
  const palette = {
    primary: {
      background: theme.accent,
      text: theme.accentText,
      border: undefined as string | undefined,
      boxShadow: theme.scheme === 'light' ? '0 8px 18px -10px rgba(31,110,76,0.85)' : undefined,
    },
    secondary: {
      background: theme.surface,
      text: theme.textPrimary,
      border: undefined,
      boxShadow: theme.shadows.card,
    },
    ghost: {
      background: 'transparent',
      text: theme.accentDeep,
      border: undefined,
    },
    danger: {
      background: theme.danger,
      text: theme.dangerText,
      border: undefined,
      boxShadow: theme.scheme === 'light' ? '0 8px 18px -10px rgba(196,101,74,0.85)' : undefined,
    },
    // Reject/void-style actions use this, never filled `danger` — the style
    // guide is explicit that destructive intent should never be the loudest
    // thing on screen.
    dangerOutline: {
      background: theme.surface,
      text: theme.dangerWashText,
      border: undefined,
      boxShadow: theme.shadows.card,
    },
    invertedSheet: {
      background: theme.surfaceInverted,
      text: theme.onDark.text,
      border: undefined,
    },
  }[variant];

  // A disabled FILLED button used to be the same fill at 50% opacity: on a light surface a mint button with a pale label came
  // out at 1.5:1 ("Save DST file" before there is a design). It takes a flat neutral fill and a secondary-ink label instead.
  const filled = variant === 'primary' || variant === 'danger';
  const flatDisabled = disabled && filled;
  const background = flatDisabled ? theme.draftWash : palette.background;
  const textColor = flatDisabled ? theme.textSecondary : palette.text;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled }}
      onPress={isDisabled ? undefined : onPress}
      style={({ pressed }) => [
        styles.base,
        {
          height,
          borderRadius,
          backgroundColor: background,
          borderWidth: palette.border ? 1 : 0,
          borderColor: palette.border,
          boxShadow: !isDisabled ? (palette as { boxShadow?: string }).boxShadow : undefined,
          opacity: disabled && !flatDisabled ? 0.5 : pressed ? 0.85 : 1,
          width: fullWidth ? '100%' : undefined,
        },
        style,
      ]}
    >
      {loading ? (
        <Spinner size={size === 'default' ? 17 : 14} color={palette.text} trackColor="rgba(255,255,255,0.3)" />
      ) : (
        <View style={styles.content}>
          <Text style={[styles.label, { color: textColor, fontSize }]} numberOfLines={1}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    flexDirection: 'row',
    gap: 10,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  // Android pads a text line for the font's ascent and descent, which sits the label low in its button. Dropping that
  // padding and centring the line in both directions puts the label in the middle of the button.
  label: {
    fontFamily: fontFamily.semibold,
    includeFontPadding: false,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
});
