import type { ViewStyle } from 'react-native';

// RN's New-Architecture `boxShadow` (CSS box-shadow syntax, RN 0.76+) lets the
// glass recipe from the web ERP be written literally: an inset top highlight,
// a 1px ring, then a long soft drop. That is the whole "edge" of a pane — the
// web paints the same three layers with a mask and a pseudo-element.
//
// Depth here is glass over light, not shadow: the drop is faint and the ring
// and highlight do the work, which is also why a tinted fill never needs a
// border.

export type ShadowScale = Record<'none' | 'card' | 'raised' | 'sheet' | 'floating', ViewStyle['boxShadow']>;

export const lightShadows: ShadowScale = {
  none: undefined,
  card: 'inset 0 1px 0 rgba(255,255,255,0.9), 0 0 0 1px rgba(15,46,34,0.045), 0 12px 30px -16px rgba(15,46,34,0.24)',
  raised: 'inset 0 1px 0 rgba(255,255,255,0.9), 0 0 0 1px rgba(15,46,34,0.05), 0 16px 34px -16px rgba(15,46,34,0.3)',
  sheet: 'inset 0 1px 0 rgba(255,255,255,0.9), 0 0 0 1px rgba(15,46,34,0.06), 0 24px 56px -20px rgba(15,46,34,0.38)',
  floating: '0 18px 34px -20px rgba(10,28,20,0.55)', // toasts, popovers over content
};

export const darkShadows: ShadowScale = {
  none: undefined,
  card: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 0 0 1px rgba(255,255,255,0.05), 0 14px 30px -16px rgba(0,0,0,0.65)',
  raised: 'inset 0 1px 0 rgba(255,255,255,0.1), 0 0 0 1px rgba(255,255,255,0.06), 0 18px 34px -16px rgba(0,0,0,0.7)',
  sheet: 'inset 0 1px 0 rgba(255,255,255,0.1), 0 0 0 1px rgba(255,255,255,0.07), 0 24px 56px -20px rgba(0,0,0,0.75)',
  floating: '0 18px 34px -20px rgba(0,0,0,0.75)',
};

export type ShadowKey = keyof ShadowScale;
