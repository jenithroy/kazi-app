/**
 * Long work in steps, so that it can say how far it is, let something more urgent go first, or be given up half way.
 *
 * Work in steps is a generator: each `yield` is how far it is (0 to 1) and its return value is the answer. Whoever runs it decides what to do between two
 * steps (the Digitizer's worker looks for messages there); run to its end in one go it is an ordinary function.
 */

/** Do work in steps in one go, and give its answer. */
export function toEnd(steps) {
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/** Work in steps that is a part of bigger work: what it says of itself (0 to 1) becomes `from` to `to` of the whole. */
export function* within(from, to, steps) {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    yield from + (to - from) * r.value;
  }
}
