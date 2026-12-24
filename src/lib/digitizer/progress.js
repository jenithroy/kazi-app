/**
 * What the Digitizer is busy with and how far it is, for the signs on the page. A small store outside React: a step of progress draws the sign again, not the whole page.
 */

/** @param {() => number} [clock] milliseconds */
export function createProgress(clock = () => performance.now()) {
  let list = []; // { id, what, at: 0 to 1, or null when it cannot be told, since }
  const told = new Set();
  const change = (next) => { list = next; for (const fn of told) fn(); };
  return {
    /** Something has begun, or is this far. */
    set(id, what, at = null) {
      const old = list.find((j) => j.id === id);
      if (old && old.at === at) return;
      const job = { id, what, at, since: old ? old.since : clock() };
      change(old ? list.map((j) => (j === old ? job : j)) : [...list, job]);
    },
    end(id) { if (list.some((j) => j.id === id)) change(list.filter((j) => j.id !== id)); },
    /** What is going on now, the oldest first (the same array until something changes). */
    get: () => list,
    subscribe(fn) { told.add(fn); return () => told.delete(fn); },
  };
}
