import { themeFor } from './index';

/**
 * Billing, Production, Finance, Purchases, Budget requests and others colour their status pills, stage chips and category tiles
 * from tables of LIGHT colours: a pastel background with a dark text, taken from the website. On the dark theme those chips were
 * the brightest things on the screen and did not match any other pill, which uses the theme's own dark washes.
 *
 * `themedMap` / `themedList` wrap such a table. While the app paints dark, a pastel background reads as the theme's wash of the
 * same family (mint, amber, clay, blue, neutral) and the dark text that sat on it as that family's light text; a mark that was
 * dark (a dot, a bar) is lifted so it still shows. In light mode every value is returned unchanged, and a value that is not a
 * `#rrggbb` colour is never touched.
 *
 * The scheme comes from `ThemeProvider`, which calls `setPastelScheme` each time it renders; the wrapped values are read when a
 * component renders, and every component that draws one also reads the theme, so a change of scheme repaints them.
 */

let dark = false;

/** Called by `ThemeProvider` with the scheme it is painting. */
export function setPastelScheme(scheme: 'light' | 'dark'): void {
  dark = scheme === 'dark';
}

type Rgb = [number, number, number];
type Family = 'accent' | 'warning' | 'danger' | 'info' | 'neutral';

/** A background key and the text key of the same record that says which family it is. */
const BACKGROUNDS: Record<string, string> = { bg: 'fg', chipBg: 'chipFg', cellBg: 'cellFg', badgeBg: 'badgeFg' };
const TEXTS = new Set(['fg', 'chipFg', 'cellFg', 'badgeFg']);
const MARKS = new Set(['dot', 'mark', 'bar', 'color', 'accent']);
const isColourKey = (key: string) => key in BACKGROUNDS || TEXTS.has(key) || MARKS.has(key) || key === 'border';

function parse(value: string): Rgb | null {
  const m = /^#([0-9a-f]{6})$/i.exec(value);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (rgb: Rgb) => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const luminance = ([r, g, b]: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const towardWhite = (rgb: Rgb, k: number): Rgb => [rgb[0] + (255 - rgb[0]) * k, rgb[1] + (255 - rgb[1]) * k, rgb[2] + (255 - rgb[2]) * k];

/** Which of the theme's washes a colour belongs with, by its hue. Greys and near-greys are neutral. */
function familyOf(rgb: Rgb): Family {
  const [r, g, b] = rgb.map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.2) return 'neutral';
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 25 || h >= 340) return 'danger';
  if (h < 70) return 'warning';
  if (h < 185) return 'accent';
  return 'info';
}

function darkValue(key: string, value: string, record: Record<string, unknown>): string {
  const rgb = parse(value);
  if (!rgb) return value;
  const t = themeFor('dark');
  if (key in BACKGROUNDS) {
    const text = record[BACKGROUNDS[key]];
    const base = (typeof text === 'string' ? parse(text) : null) ?? rgb;
    const wash: Record<Family, string> = { accent: t.accentWash, warning: t.warningWash, danger: t.dangerWash, info: t.infoWash, neutral: t.draftWash };
    return wash[familyOf(base)];
  }
  if (TEXTS.has(key)) {
    const ink: Record<Family, string> = { accent: t.accentWashText, warning: t.warningWashText, danger: t.dangerWashText, info: t.infoWashText, neutral: t.draftWashText };
    return ink[familyOf(rgb)];
  }
  if (key === 'border') return t.border;
  // A mark (dot, bar, stripe): fine on dark unless it was a very dark one, which would vanish.
  return luminance(rgb) < 0.32 ? toHex(towardWhite(rgb, 0.55)) : value;
}

// `object`, not `Record<string, unknown>`: the tables are typed with interfaces, which have no index signature.
function themedRecord<T extends object>(record: T): T {
  const fields = record as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(fields)) {
    const raw = fields[key];
    if (typeof raw === 'string' && isColourKey(key) && parse(raw)) {
      Object.defineProperty(out, key, { enumerable: true, get: () => (dark ? darkValue(key, raw, fields) : raw) });
    } else {
      Object.defineProperty(out, key, { enumerable: true, value: raw });
    }
  }
  return out as T;
}

/** A table of records keyed by id (`{ paid: { bg, fg, dot }, ... }`). */
export function themedMap<T extends Record<string, object>>(table: T): T {
  const out: Record<string, object> = {};
  for (const id of Object.keys(table)) out[id] = themedRecord(table[id]);
  return out as T;
}

/** A list of records (`[{ id, bg, fg }, ...]`). */
export function themedList<T extends object>(list: readonly T[]): T[] {
  return list.map((record) => themedRecord(record));
}
