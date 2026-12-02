// Stage bar color ramp — a one-off light-mint → deep-green progression used only by
// the dashboard's "orders by stage" bar, so it isn't promoted into the shared
// theme (same reasoning as Production's own stage ramp).
//
// One step per stage (there are ten). It was six hand-picked colours reused with `i % 6`, so QC looked like Received and
// Packing like Sourcing; in light mode its first steps were 1.2:1 against the card, and its last was near-black, which
// read as a glitch in an otherwise green bar. The ends are now both visible on their surface and the steps in between are
// interpolated.

type Rgb = [number, number, number];

function parse(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function ramp(from: string, to: string, steps: number): string[] {
  const a = parse(from);
  const b = parse(to);
  return Array.from({ length: steps }, (_, i) => {
    const t = steps === 1 ? 0 : i / (steps - 1);
    const mix = a.map((v, k) => Math.round(v + (b[k] - v) * t));
    return `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  });
}

export const stageRampLight = ramp('#A5DEC3', '#0E5E43', 10);
export const stageRampDark = ramp('#25453A', '#7BE3B0', 10);
