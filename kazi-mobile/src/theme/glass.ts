/**
 * The light behind the page.
 *
 * Glass has to have something to be glass *of*. The web paints five soft
 * radial pools over the page colour (green top-left, amber top-right, blue
 * bottom-right, coral bottom-left, sky in the middle) and every pane lies over
 * them; without them a translucent pane is just a grey one. `PageLight` draws
 * these once behind each navigator card.
 *
 * Positions are fractions of the screen and the radii are fractions of its
 * width/height, so the pools stretch with the phone instead of needing a
 * layout per size. The alphas are the web's (.24–.4 in light, .2–.36 in dark).
 */
export interface PagePool {
  /** Centre, as a fraction of the screen. */
  cx: number;
  cy: number;
  /** Radius, as a fraction of the screen's width and height. */
  rx: number;
  ry: number;
  color: string;
  alpha: number;
}

export const lightPools: PagePool[] = [
  { cx: 0.02, cy: 0.0, rx: 0.95, ry: 0.42, color: '#58C492', alpha: 0.36 },
  { cx: 1.0, cy: 0.1, rx: 0.8, ry: 0.34, color: '#F0C070', alpha: 0.3 },
  { cx: 1.0, cy: 0.98, rx: 0.95, ry: 0.4, color: '#70A6D6', alpha: 0.3 },
  { cx: 0.0, cy: 0.9, rx: 0.8, ry: 0.34, color: '#E89276', alpha: 0.24 },
  { cx: 0.5, cy: 0.5, rx: 0.7, ry: 0.28, color: '#80B0E4', alpha: 0.2 },
];

export const darkPools: PagePool[] = [
  { cx: 0.02, cy: 0.0, rx: 0.95, ry: 0.42, color: '#3EA078', alpha: 0.3 },
  { cx: 1.0, cy: 0.1, rx: 0.8, ry: 0.34, color: '#C49246', alpha: 0.22 },
  { cx: 1.0, cy: 0.98, rx: 0.95, ry: 0.4, color: '#4C7CB0', alpha: 0.28 },
  { cx: 0.0, cy: 0.9, rx: 0.8, ry: 0.34, color: '#BE6854', alpha: 0.2 },
  { cx: 0.5, cy: 0.5, rx: 0.7, ry: 0.28, color: '#548CBE', alpha: 0.16 },
];
