// Raw palette values ported 1:1 from the web ERP's frosted-glass look
// (`DESIGN.md` in the web repo: Colors, Elevation & Depth). Components should
// never import this directly — consume semantic roles from `theme/index.ts`
// instead.
//
// Why washes and glass fills are `rgba(...)`: a pane sits over the page light
// (see `glass.ts`), so a translucent tint blends with whatever colour is
// behind it, where an opaque hex would sit on it like a sticker. Lines are
// forest ink at low alpha for the same reason — "never grey", per the web.

export const lightColors = {
  page: '#EEF2EC',

  ink: '#0A1C14',
  ink2: '#2B3B33',
  // The lightest text allowed on glass: a touch deeper than the web's page-wide
  // `--ink-3` (#5B6A62) because it sits on a tint.
  ink3: '#526159',
  ink4: '#8A978F',

  white: '#FFFFFF',

  line: 'rgba(15,46,34,0.09)',
  lineStrong: 'rgba(15,46,34,0.16)',
  well: 'rgba(15,46,34,0.06)',

  // Glass panes, back to front: an ordinary pane, a pane that has to stay
  // readable over moving content (sheets, menus, the tab bar), and the three
  // tones a pane takes on demand.
  glass: 'rgba(255,255,255,0.68)',
  glassStrong: 'rgba(255,255,255,0.99)',
  glassWash: 'rgba(232,247,239,0.80)',
  glassTerra: 'rgba(246,212,198,0.80)',
  glassAmber: 'rgba(250,230,186,0.80)',

  mint: '#7DD3A8',
  mintDeep: '#1F6E4C',
  mintDeepHover: '#185A3E',
  mintInk: '#185A3E',
  mintWash: 'rgba(31,110,76,0.11)',

  terra: '#C4654A',
  terraHover: '#A8442C',
  terraInk: '#A8442C',
  terraWash: 'rgba(196,101,74,0.14)',

  amber: '#D4A04A',
  amberInk: '#7D5512',
  amberWash: 'rgba(212,160,74,0.20)',

  blue: '#5688B0',
  blueInk: '#2A4F6F',
  blueWash: 'rgba(86,136,176,0.16)',

  neutralInk: '#4F5E56',
  neutralDot: '#8A978F',

  // Foreground used on an ink surface *within an otherwise light screen* — the
  // toast pill, avatar initials on a dark chip.
  onInvertedMutedText: '#9DB2A7',
  onInvertedAvatarText: '#BFE9D5',

  /** An inactive column in a chart drawn on the hero pane. */
  heroMutedBar: 'rgba(15,46,34,0.16)',
} as const;

export const darkColors = {
  // Near-black with the faintest green; the web decided green surfaces read
  // "all green, odd", so green is only the accent.
  page: '#0B100E',

  text: '#EDF1EF',
  text2: '#C8D0CC',
  textMuted: '#AAB5B0',
  textFaint: '#8A968F',

  line: 'rgba(255,255,255,0.09)',
  lineStrong: 'rgba(255,255,255,0.16)',
  well: 'rgba(255,255,255,0.06)',

  glass: 'rgba(24,33,29,0.62)',
  glassStrong: 'rgba(20,27,24,0.99)',
  glassWash: 'rgba(24,42,34,0.74)',
  glassTerra: 'rgba(66,37,30,0.78)',
  glassAmber: 'rgba(68,53,24,0.78)',

  mint: '#7DD3A8',
  mintText: '#08251A',
  // A step darker than the dark-mode mint: the camera badge on the profile picture.
  mintShade: '#3E9E71',
  mintWashRgba: 'rgba(125,211,168,0.16)',
  mintWashTextOnDark: '#7DD3A8',

  // Selected chip / segment / tab. Dark mode has no ink block to invert to, so
  // a selection reads as an accent-tinted fill behind a solid mint outline.
  mintSelectedWash: 'rgba(125,211,168,0.20)',
  mintSelectedText: '#C6F5DF',
  mintSelectedTextMuted: '#8FC7AF',

  clay: '#E07B5F',
  clayText: '#2B1208',
  clayWashRgba: 'rgba(224,123,95,0.18)',
  clayWashTextOnDark: '#F4AE98',

  amberWashRgba: 'rgba(212,160,74,0.18)',
  amberWashTextOnDark: '#E6BD70',

  blueWashRgba: 'rgba(111,159,196,0.18)',
  blueWashTextOnDark: '#9CC3E1',

  // Hero-pane extras: dark mode's hero is a mint-washed pane.
  heroDivider: 'rgba(237,241,239,0.14)',
  heroTrack: 'rgba(237,241,239,0.16)',
  heroMutedBar: 'rgba(191,233,213,0.36)',
  heroWarning: '#E6BD70',
  heroDanger: '#F4AE98',
} as const;
