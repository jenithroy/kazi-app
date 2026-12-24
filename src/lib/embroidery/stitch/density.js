/**
 * How close stitches lie.
 *
 * A density is given as the trade counts it (see presets.js): the distance between two stitches that go the same way. From one stitch to the very next it is half of that, and that half,
 * the `step`, is what everything that lays stitches works with.
 */

/** The step (mm) for a density, with `percent` % of the usual number of stitches. */
export const stepOf = (spacing, percent = 100) => Math.max(0.08, (spacing * 50) / percent);

/** [length of the stitch in mm, what the step is multiplied with] */
const BY_LENGTH = [[0.8, 1.1], [1.8, 1], [3.2, 0.95], [4.4, 0.83], [6, 0.8]];

/**
 * A long satin stitch lies looser than a short one and its neighbours part, so the longer the stitches, the closer they are sewn. In a narrow column the needle holes are what limits it:
 * too close, and they cut the cloth. With the usual step of 0.2 mm this gives what production files have: 0.20 at 2 mm wide, 0.19 at 3, 0.16 from 5 on.
 */
export function closer(mm) {
  const t = BY_LENGTH;
  if (!(mm > t[0][0])) return t[0][1];
  for (let i = 1; i < t.length; i++) if (mm <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (mm - t[i - 1][0])) / (t[i][0] - t[i - 1][0]);
  return t[t.length - 1][1];
}
