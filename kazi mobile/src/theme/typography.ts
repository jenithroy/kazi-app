import type { TextStyle } from 'react-native';

// Family names match the export keys from @expo-google-fonts/schibsted-grotesk
// and @expo-google-fonts/ibm-plex-mono, loaded via useFonts in the root layout.
export const fontFamily = {
  regular: 'SchibstedGrotesk_400Regular',
  medium: 'SchibstedGrotesk_500Medium',
  semibold: 'SchibstedGrotesk_600SemiBold',
  bold: 'SchibstedGrotesk_700Bold',
  mono: 'IBMPlexMono_400Regular',
  monoMedium: 'IBMPlexMono_500Medium',
} as const;

type TextRole = Pick<
  TextStyle,
  'fontFamily' | 'fontSize' | 'lineHeight' | 'letterSpacing'
>;

// Direct port of the style guide's type scale (section 02 — Typography).
export const textStyles = {
  display: {
    fontFamily: fontFamily.semibold,
    fontSize: 32,
    lineHeight: 32 * 1.1,
    letterSpacing: -0.025 * 32,
  },
  screenTitle: {
    // The 40px title used at the top of each design screen (Sign in, Dashboard, ...)
    fontFamily: fontFamily.semibold,
    fontSize: 40,
    lineHeight: 40 * 1.02,
    letterSpacing: -0.03 * 40,
  },
  heading: {
    fontFamily: fontFamily.semibold,
    fontSize: 22,
    lineHeight: 22 * 1.2,
    letterSpacing: -0.015 * 22,
  },
  body: {
    fontFamily: fontFamily.medium,
    fontSize: 17,
    lineHeight: 17 * 1.35,
    letterSpacing: 0,
  },
  secondary: {
    fontFamily: fontFamily.regular,
    fontSize: 14,
    lineHeight: 14 * 1.45,
    letterSpacing: 0,
  },
  // A plain sentence in the secondary ink, per the web's sentence-case rule.
  // Uppercase is kept only for tiny group headings (see `MoreGroup`).
  label: {
    fontFamily: fontFamily.medium,
    fontSize: 12.5,
    lineHeight: 12.5 * 1.3,
    letterSpacing: 0,
  },
} satisfies Record<string, TextRole>;

// Applied to any numeric value (currency, quantities, dates). It used to switch on the font's tabular figures
// (`fontVariant: ['tabular-nums']`) so columns align, but in Schibsted Grotesk that feature also makes the comma, full
// stop and colon as wide as a digit (measured with the app's own font file: 11 px becomes 25 px at 40 px type), so every
// amount read "8 , 615", "3 . 0 mm", "10 : 30" and was a third wider. Proportional figures with a right edge that lines up
// look right everywhere; the name stays so the 260-odd call sites do not change. Do not put 'tabular-nums' back without
// checking a number with a comma in it on a phone.
export const tabularNums: TextStyle = {};

export type TextStyleKey = keyof typeof textStyles;
