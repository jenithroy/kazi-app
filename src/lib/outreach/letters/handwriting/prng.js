// Seeded randomness for the handwriting renderer. Nothing in this folder calls Math.random: the same
// letter (same text, same seed, same options) must draw the same pixels every time, and a different
// seed must draw a visibly different hand.
//
// Values are looked up by key (rnd(base, a, b)) instead of being drawn from one running stream, so the
// jitter on a given character does not depend on how the text happened to wrap or on how many trial
// layouts ran before it.

/** 32-bit FNV-1a hash of a string. */
export function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Murmur3 finaliser: scrambles all 32 bits of its input. */
export function mix32(value) {
  let h = value >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Base value for one letter. Depends on the seed AND the text, so one seed on a different letter still differs. */
export function letterSeed(seed, body) {
  const n = Number(seed);
  const whole = Number.isFinite(n) ? Math.trunc(n) : 0;
  const lo = whole >>> 0;
  const hi = Math.floor(whole / 4294967296) >>> 0;
  return mix32(hashString(String(body ?? "")) ^ mix32(lo ^ 0x9e3779b9) ^ mix32(hi + 0x7f4a7c15));
}

/** Float in [0, 1) for the key (base, a, b). Same key, same value, whatever the call order. */
export function rnd(base, a, b = 0) {
  let h = mix32((base ^ Math.imul(a | 0, 0x9e3779b1)) >>> 0);
  h = mix32((h ^ Math.imul((b | 0) + 0x632be5ab, 0x85ebca77)) >>> 0);
  return h / 4294967296;
}

/** Float in [-1, 1) for the key (base, a, b). */
export function srnd(base, a, b = 0) {
  return rnd(base, a, b) * 2 - 1;
}

/** Smooth 1-D noise in [-1, 1]. t is in lattice units: every whole number is an independent random value. */
export function noise1(base, channel, t) {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  const a = srnd(base, channel, i);
  const b = srnd(base, channel, i + 1);
  return a + (b - a) * u;
}
