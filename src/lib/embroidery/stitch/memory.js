/**
 * What the engine remembers between one stitching of a design and the next, so that changing one shape does not sew all the others again.
 *
 * Every answer is kept under a name made of everything it depends on: the shape's outline and settings, the engine's settings, and where the needle came from. The
 * same name can only mean the same answer, so a design comes out stitch for stitch the same with a memory as without one. Anything not used for a few rounds is
 * let go, and so is the oldest when it grows too big.
 */

const F = new Float64Array(1), U = new Uint32Array(F.buffer);

/** A 64-bit fingerprint of a list of outlines and a text, as a short string. */
export function fingerprint(rings, text) {
  let a = 0x2f0b4c47, b = 0x51ed270b;
  const add = (v) => {
    a = Math.imul(a ^ v, 0x85ebca6b); a ^= a >>> 13;
    b = (Math.imul(b ^ v, 0xc2b2ae35) + 0x27d4eb2f) | 0; b ^= b >>> 16;
  };
  for (const ring of rings) {
    add(ring.length);
    for (const p of ring) { F[0] = p[0]; add(U[0]); add(U[1]); F[0] = p[1]; add(U[0]); add(U[1]); }
  }
  for (let i = 0; i < text.length; i++) add(text.charCodeAt(i));
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}.${text.length.toString(36)}`;
}

/** The two names of an object: `shape` (its outline, where it stands and what kind of thing it is) and `all` (that and its colours and stitches). Null for an object that is not whole. */
export function objectNames(obj) {
  if (!Array.isArray(obj.rings) || !obj.rings.every((r) => Array.isArray(r) && r.every(Array.isArray))) return null;
  const { rings, transform, kind, letters, open, clip: _window, ...rest } = obj; // (a part of a shape is cut from the stitches of the whole: window.js)
  const shape = fingerprint(rings, JSON.stringify([transform, kind, letters, open]));
  return { shape, all: `${shape}/${fingerprint([], JSON.stringify(rest))}` };
}

/**
 * @param {{ rounds?: number, points?: number }} [limits] how many stitchings an unused answer is kept for, and how many points in all
 */
export function createMemory({ rounds = 8, points = 1.5e6 } = {}) {
  const kept = new Map(); // name -> { value, size, round }, the one used last at the end
  let round = 0, total = 0, found = 0, made = 0;
  return {
    begin() { round++; found = 0; made = 0; },
    /** What is kept under a name, or undefined. */
    get(name) {
      const e = kept.get(name);
      if (!e) { made++; return undefined; }
      kept.delete(name);
      kept.set(name, e);
      e.round = round;
      found++;
      return e.value;
    },
    put(name, value, size = 1) {
      kept.set(name, { value, size, round });
      total += size;
      return value;
    },
    end() {
      for (const [name, e] of kept) {
        if (e.round > round - rounds && total <= points) break; // (the list is in the order of last use)
        if (e.round === round) break; // never what this very stitching used
        kept.delete(name);
        total -= e.size;
      }
    },
    /** For the tests: how many answers were found and how many were not in the last stitching, and how many are kept. */
    get counts() { return { found, made, kept: kept.size, points: total }; },
  };
}
