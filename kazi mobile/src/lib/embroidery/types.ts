/**
 * What the embroidery engine says and takes. The engine is the website's own code running in a hidden WebView (see
 * `scripts/embroidery/entry.js`); these are the shapes of its answers, so the screens never touch its internals.
 */

export interface Hoop {
  id: string;
  label: string;
  w: number;
  h: number;
}

export interface FormatChoice {
  id: string;
  label: string;
  /** Which machines read it, in the website's words. */
  who: string;
  /** The one nearly every industrial machine reads. */
  main?: boolean;
}

export type PictureKind = 'auto' | 'logo' | 'art' | 'photo';

/** How a picture is turned into shapes (the website's `CONVERT_DEFAULTS`). */
export interface ConvertSettings {
  colors: 'auto' | number;
  maxColors: number;
  detail: number;
  background: 'auto' | 'none';
  snap: boolean;
  kind: PictureKind;
}

export interface TextSettings {
  value: string;
  font: string;
  /** Height of a capital letter, in millimetres. */
  size: number;
  bold: boolean;
  italic: boolean;
  spacing: number;
  lineHeight: number;
  align: 'left' | 'center' | 'right';
}

export interface EngineMeta {
  hoops: Hoop[];
  fabrics: { id: string; label: string }[];
  fonts: { id: string; label: string }[];
  formats: FormatChoice[];
  defaults: { convert: ConvertSettings; text: TextSettings; cloth: string; fabric: string; fill: string };
}

export interface PaletteEntry {
  index: number;
  hex: string;
  name: string;
  /** Share of the picture, 0 to 1. */
  fraction: number;
  background: boolean;
  /** The page colour that sits inside the design (white letters in a navy disc). */
  enclosed: boolean;
  skipped: boolean;
  /** Looks like the cloth, so it starts off: the cloth shows through. */
  sameAsCloth: boolean;
}

export interface ThreadInfo {
  hex: string;
  name: string;
  stitches: number;
}

export interface DesignSummary {
  stitches: number;
  trims: number;
  colorChanges: number;
  widthMm: number;
  heightMm: number;
  minutes: number;
  threadMetres: number;
  threads: ThreadInfo[];
  tooBig: boolean;
}

export interface PreviewImage {
  /** A JPEG data URL of the stitched design on its cloth. */
  url: string;
  width: number;
  height: number;
  pxPerMm: number;
}

export interface TraceInfo {
  kind: 'logo' | 'art' | 'photo';
  widenedMm2: number;
  letters: number;
  letterMm: number;
  widthMm: number;
}

/** What the screen draws from after every change to the design. */
export interface DesignView {
  mode: 'none' | 'picture' | 'text';
  name: string;
  hoop: { w: number; h: number };
  fabric: string;
  fabricColor: string;
  fabricAuto: boolean;
  settings: ConvertSettings;
  machine: { trimOver: number; lock: boolean; centre: boolean };
  palette: PaletteEntry[];
  traceInfo: TraceInfo | null;
  /** Square millimetres of the picture that were too fine to sew. */
  dropped: number;
  pictureWidthMm: number | null;
  shapes: number;
  summary: DesignSummary | null;
  warnings: string[];
  preview: PreviewImage | null;
}

export interface StitchFile {
  filename: string;
  bytes: number;
  base64: string;
}
