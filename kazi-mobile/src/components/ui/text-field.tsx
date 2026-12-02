import { useState, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { fontFamily, radii } from '@/theme';

export interface TextFieldProps {
  label?: string;
  /** Rendered at the end of the label row, e.g. Login's "Forgot password?" link. */
  labelRight?: React.ReactNode;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  rightAccessory?: React.ReactNode;
  /** 46px / mono font, for secondary fields like a reference code — matches the design's smaller reference input. */
  compact?: boolean;
  /** Hands the underlying input back, so a caller can focus it — e.g. a blocked submit sending you to the field it is waiting on. */
  inputRef?: RefObject<TextInput | null>;
}

/** 52px height / 16px value size (so iOS never zooms on focus), focus ring = accent at ~22% opacity. */
export function TextField({
  label,
  labelRight,
  value,
  onChangeText,
  placeholder,
  secureTextEntry = false,
  keyboardType = 'default',
  autoCapitalize = 'none',
  rightAccessory,
  compact = false,
  inputRef,
}: TextFieldProps) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const [reveal, setReveal] = useState(false);

  const showToggle = secureTextEntry;

  return (
    <View style={styles.group}>
      {label ? (
        labelRight ? (
          <View style={styles.labelRow}>
            <Text style={[styles.label, { color: theme.textSecondary }]}>{label}</Text>
            {labelRight}
          </View>
        ) : (
          <Text style={[styles.label, { color: theme.textSecondary }]}>{label}</Text>
        )
      ) : null}
      <View style={styles.inputWrap}>
        {/* The frame (border, fill, focus ring) and the left inset live on this View, not on the TextInput. On Android the
            TextInput lost its left padding when its own border and background changed on focus, and the placeholder slid to
            the edge. The text input below only carries the text. */}
        <View
          style={[
            styles.field,
            compact && styles.fieldCompact,
            {
              backgroundColor: theme.surface,
              borderColor: focused ? theme.accent : theme.borderStrong,
              boxShadow: focused ? `0 0 0 3px ${theme.scheme === 'light' ? 'rgba(31,110,76,0.18)' : 'rgba(125,211,168,0.2)'}` : undefined,
            },
          ]}
        >
          <TextInput
            ref={inputRef}
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={theme.textSecondary}
            secureTextEntry={secureTextEntry && !reveal}
            keyboardType={keyboardType}
            autoCapitalize={autoCapitalize}
            autoCorrect={false}
            textAlignVertical="center"
            underlineColorAndroid="transparent"
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={[
              styles.input,
              compact && styles.inputCompact,
              {
                color: compact ? theme.textSecondary : theme.textPrimary,
                fontFamily: compact ? fontFamily.mono : fontFamily.regular,
                paddingRight: showToggle ? 56 : 16,
              },
            ]}
          />
          {showToggle ? (
            <Pressable onPress={() => setReveal((r) => !r)} style={styles.toggle} hitSlop={8}>
              <Text style={[styles.toggleLabel, { color: theme.textSecondary }]}>{reveal ? 'HIDE' : 'SHOW'}</Text>
            </Pressable>
          ) : (
            rightAccessory
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: 7,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  // The web's field label: 12.5px semibold in the secondary ink, a sentence.
  label: {
    fontFamily: fontFamily.semibold,
    fontSize: 12.5,
  },
  inputWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  // 50px frame with a 1px border; the input fills the 48px inside it.
  field: {
    height: 50,
    paddingLeft: 16,
    borderRadius: radii.md,
    borderWidth: 1,
    justifyContent: 'center',
  },
  fieldCompact: {
    height: 46,
  },
  input: {
    height: 48,
    paddingLeft: 0,
    fontSize: 16,
    fontFamily: fontFamily.regular,
  },
  inputCompact: {
    height: 44,
    fontSize: 14,
  },
  toggle: {
    position: 'absolute',
    right: 6,
    height: 40,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleLabel: {
    fontFamily: fontFamily.medium,
    fontSize: 11.5,
    letterSpacing: 0.08 * 10,
  },
});
