import type { ColorSchemeName } from 'react-native';

import { darkColors, lightColors } from './colors';
import { darkPools, lightPools, type PagePool } from './glass';
import { darkShadows, lightShadows, type ShadowScale } from './shadows';
import { radii } from './radii';
import { spacing } from './spacing';
import { fontFamily, tabularNums, textStyles } from './typography';

export { fontFamily, radii, spacing, tabularNums, textStyles };
export type { PagePool } from './glass';
export type { ShadowKey } from './shadows';
export type { TextStyleKey } from './typography';

/**
 * Foreground palette for content sitting on a dark surface: the full dark
 * theme (everywhere), and light theme's inverted chips (the toast pill, the
 * "shipped" status pill). Kept as its own object because the design reuses the
 * same on-dark foreground colors in both contexts — only `textMuted` differs.
 */
export interface OnDarkPalette {
  text: string;
  textMuted: string;
  accent: string;
  accentWash: string;
  accentWashText: string;
  dangerWash: string;
  dangerWashText: string;
  warningWash: string;
  warningWashText: string;
  avatarBg: string;
  avatarText: string;
}

/**
 * Foreground palette for the one "highlight" (hero) pane per screen —
 * `surfaceHero`. A breath of mint glass in both schemes (the web's `wash`
 * tone: "nothing wrong"), so its foregrounds are the ordinary ink, not the
 * on-dark set. Anything that stays genuinely dark in both schemes (the toast
 * pill, a primary button) keeps `onDark`.
 */
export interface HeroPalette {
  text: string;
  textMuted: string;
  accent: string;
  warning: string;
  danger: string;
  /** Filled control sitting on the hero pane. */
  solid: string;
  solidText: string;
  accentWash: string;
  accentWashText: string;
  dangerWash: string;
  dangerWashText: string;
  warningWash: string;
  warningWashText: string;
  avatarBg: string;
  avatarText: string;
  /** Hairline rule, and the border of an outline button, drawn on the hero pane. */
  divider: string;
  /** Unfilled remainder of a progress/threshold bar on the hero pane. */
  track: string;
  /** A chart column that is *not* the highlighted one. */
  mutedBar: string;
}

export interface Theme {
  scheme: 'light' | 'dark';

  /**
   * The page colour: opaque, the base under the page light. Use it where
   * something must NOT show what is behind it (a pressed row, a ring that
   * blends into the page). A screen's own root does not use this — see `screen`.
   */
  background: string;
  /**
   * What a screen's root paints: nothing. The navigator's card draws the page
   * colour and the page light (`PageBackdrop`), and every screen lets it
   * through; an opaque root would hide the very light the glass is made of.
   */
  screen: string;
  /** An ordinary glass pane: cards, fields, secondary buttons. Translucent. */
  surface: string;
  /** A pane that has to stay readable over moving content: sheets, menus, the tab bar. */
  surfaceRaised: string;
  /** A surface that is dark in *both* schemes: the toast pill, a primary button, a selected picker cell. */
  surfaceInverted: string;
  /** The one "highlight" pane per screen: a breath of mint glass. Pair with `onHero`. */
  surfaceHero: string;
  surfaceHeroBorder: string;
  /** A pane that is asking for attention: terracotta / amber glass (the web's tone-on-demand). */
  surfaceTerra: string;
  surfaceAmber: string;
  border: string;
  /** A stronger hairline: field outlines, the edge of an outline button. */
  borderStrong: string;

  /**
   * The selected state of a chip, segment, tab or picker cell: an accent wash
   * behind a solid accent outline, in both schemes.
   */
  selectedSurface: string;
  selectedBorder: string;
  selectedText: string;
  selectedTextMuted: string;
  /** A count badge riding *on* a selected surface — it cannot reuse the accent wash, which is the selection's own fill. */
  selectedBadge: string;
  selectedBadgeText: string;

  /**
   * The raised pill of a segmented control sitting on a `draftWash` track —
   * a different language from `selected*`, which tints. It lifts a white pane
   * (light) or an accent wash behind a hairline (dark), per the web.
   */
  segmentSurface: string;
  segmentBorder: string;
  segmentText: string;

  textPrimary: string;
  textSecondary: string;
  link: string;

  accent: string;
  accentHover: string;
  accentText: string;
  /** Ghost-button / link-style text in the accent color. */
  accentDeep: string;
  /** A step darker than `accent` in both modes: the camera badge on the profile picture. */
  accentShade: string;
  accentWash: string;
  accentWashText: string;

  danger: string;
  dangerHover: string;
  dangerText: string;
  dangerWash: string;
  dangerWashText: string;

  warning: string;
  /**
   * Foreground for text sitting ON a filled `warning` surface — a badge, a pill.
   * `warning` is amber in both schemes, so this is dark ink, not `onDark.text`.
   * On a plain surface it is `warningWashText` that belongs, not this.
   */
  warningText: string;
  warningWash: string;
  warningWashText: string;

  info: string;
  infoWash: string;
  infoWashText: string;

  draftWash: string;
  draftWashText: string;
  draftDot: string;

  onDark: OnDarkPalette;
  onHero: HeroPalette;
  shadows: ShadowScale;
  /** The soft coloured light drawn behind every screen (see `glass.ts`). */
  pools: PagePool[];
}

export const lightTheme: Theme = {
  scheme: 'light',

  background: lightColors.page,
  screen: 'transparent',
  surface: lightColors.glass,
  surfaceRaised: lightColors.glassStrong,
  surfaceInverted: lightColors.ink,
  surfaceHero: lightColors.glassWash,
  surfaceHeroBorder: lightColors.line,
  surfaceTerra: lightColors.glassTerra,
  surfaceAmber: lightColors.glassAmber,
  border: lightColors.line,
  borderStrong: lightColors.lineStrong,

  selectedSurface: lightColors.mintWash,
  selectedBorder: lightColors.mintDeep,
  selectedText: lightColors.mintInk,
  selectedTextMuted: '#4E8A6E',
  selectedBadge: lightColors.mintDeep,
  selectedBadgeText: lightColors.white,

  segmentSurface: 'rgba(255,255,255,0.96)',
  segmentBorder: 'transparent',
  segmentText: lightColors.ink,

  textPrimary: lightColors.ink,
  textSecondary: lightColors.ink3,
  link: lightColors.mintDeep,

  accent: lightColors.mintDeep,
  accentHover: lightColors.mintDeepHover,
  accentText: lightColors.white,
  accentDeep: lightColors.mintDeep,
  accentShade: lightColors.mintDeepHover,
  accentWash: lightColors.mintWash,
  accentWashText: lightColors.mintInk,

  danger: lightColors.terra,
  dangerHover: lightColors.terraHover,
  dangerText: '#FFF6F1',
  dangerWash: lightColors.terraWash,
  dangerWashText: lightColors.terraInk,

  warning: lightColors.amber,
  warningText: lightColors.ink,
  warningWash: lightColors.amberWash,
  warningWashText: lightColors.amberInk,

  info: lightColors.blue,
  infoWash: lightColors.blueWash,
  infoWashText: lightColors.blueInk,

  draftWash: lightColors.well,
  draftWashText: lightColors.neutralInk,
  draftDot: lightColors.neutralDot,

  onDark: {
    text: darkColors.text,
    textMuted: lightColors.onInvertedMutedText,
    accent: darkColors.mint,
    accentWash: darkColors.mintWashRgba,
    accentWashText: darkColors.mintWashTextOnDark,
    dangerWash: darkColors.clayWashRgba,
    dangerWashText: darkColors.clayWashTextOnDark,
    warningWash: darkColors.amberWashRgba,
    warningWashText: darkColors.amberWashTextOnDark,
    // An opaque dark chip: this palette is for content on a dark surface that
    // sits *inside a light screen*, so the translucent white the dark theme
    // uses would vanish here.
    avatarBg: '#16201B',
    avatarText: lightColors.onInvertedAvatarText,
  },
  onHero: {
    text: lightColors.ink,
    textMuted: lightColors.ink3,
    accent: lightColors.mintDeep,
    warning: lightColors.amberInk,
    danger: lightColors.terraInk,
    solid: lightColors.mintDeep,
    solidText: lightColors.white,
    accentWash: lightColors.mintWash,
    accentWashText: lightColors.mintInk,
    dangerWash: lightColors.terraWash,
    dangerWashText: lightColors.terraInk,
    warningWash: lightColors.amberWash,
    warningWashText: lightColors.amberInk,
    avatarBg: lightColors.mintWash,
    avatarText: lightColors.mintInk,
    divider: lightColors.line,
    track: lightColors.well,
    mutedBar: lightColors.heroMutedBar,
  },
  shadows: lightShadows,
  pools: lightPools,
};

export const darkTheme: Theme = {
  scheme: 'dark',

  background: darkColors.page,
  screen: 'transparent',
  surface: darkColors.glass,
  surfaceRaised: darkColors.glassStrong,
  surfaceInverted: darkColors.glassStrong,
  surfaceHero: darkColors.glassWash,
  surfaceHeroBorder: darkColors.line,
  surfaceTerra: darkColors.glassTerra,
  surfaceAmber: darkColors.glassAmber,
  border: darkColors.line,
  borderStrong: darkColors.lineStrong,

  selectedSurface: darkColors.mintSelectedWash,
  selectedBorder: darkColors.mint,
  selectedText: darkColors.mintSelectedText,
  selectedTextMuted: darkColors.mintSelectedTextMuted,
  selectedBadge: darkColors.mint,
  selectedBadgeText: darkColors.mintText,

  segmentSurface: darkColors.mintSelectedWash,
  segmentBorder: darkColors.mint,
  segmentText: darkColors.mintSelectedText,

  textPrimary: darkColors.text,
  textSecondary: darkColors.textMuted,
  link: darkColors.mint,

  accent: darkColors.mint,
  accentHover: darkColors.mint,
  accentText: darkColors.mintText,
  accentDeep: darkColors.mint,
  accentShade: darkColors.mintShade,
  accentWash: darkColors.mintWashRgba,
  accentWashText: darkColors.mintWashTextOnDark,

  danger: darkColors.clay,
  dangerHover: darkColors.clay,
  dangerText: darkColors.clayText,
  dangerWash: darkColors.clayWashRgba,
  dangerWashText: darkColors.clayWashTextOnDark,

  warning: darkColors.amberWashTextOnDark,
  warningText: darkColors.mintText,
  warningWash: darkColors.amberWashRgba,
  warningWashText: darkColors.amberWashTextOnDark,

  info: darkColors.blueWashTextOnDark,
  infoWash: darkColors.blueWashRgba,
  infoWashText: darkColors.blueWashTextOnDark,

  draftWash: darkColors.well,
  draftWashText: darkColors.textMuted,
  draftDot: darkColors.textFaint,

  onDark: {
    text: darkColors.text,
    textMuted: darkColors.textMuted,
    accent: darkColors.mint,
    accentWash: darkColors.mintWashRgba,
    accentWashText: darkColors.mintWashTextOnDark,
    dangerWash: darkColors.clayWashRgba,
    dangerWashText: darkColors.clayWashTextOnDark,
    warningWash: darkColors.amberWashRgba,
    warningWashText: darkColors.amberWashTextOnDark,
    avatarBg: 'rgba(255,255,255,0.1)',
    avatarText: darkColors.mint,
  },
  onHero: {
    text: darkColors.text,
    textMuted: darkColors.textMuted,
    accent: darkColors.mint,
    warning: darkColors.heroWarning,
    danger: darkColors.heroDanger,
    solid: darkColors.mint,
    solidText: darkColors.mintText,
    accentWash: darkColors.mintWashRgba,
    accentWashText: darkColors.mintWashTextOnDark,
    dangerWash: darkColors.clayWashRgba,
    dangerWashText: darkColors.clayWashTextOnDark,
    warningWash: darkColors.amberWashRgba,
    warningWashText: darkColors.amberWashTextOnDark,
    avatarBg: 'rgba(255,255,255,0.1)',
    avatarText: darkColors.mint,
    divider: darkColors.heroDivider,
    track: darkColors.heroTrack,
    mutedBar: darkColors.heroMutedBar,
  },
  shadows: darkShadows,
  pools: darkPools,
};

export function themeFor(scheme: ColorSchemeName): Theme {
  return scheme === 'dark' ? darkTheme : lightTheme;
}
