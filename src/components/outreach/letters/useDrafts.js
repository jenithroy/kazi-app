// Text a person has typed into a letter or an email draft and not saved yet. It is held by the board, not by the row that shows it, so
// closing the row, moving to another chip or page, or searching does not throw it away, and so the page can warn before the tab is closed.
import { useMemo, useRef, useState } from "react";

/**
 * `get(id, kind)` gives back what was kept ("text": the letter's text as a string; "email": { subject, body }) or undefined.
 * `set(id, kind, value)` keeps it, and a null value forgets it (after a save, a cancel, or when the box is back to what was saved).
 * `dirty` is true while anything at all is kept; `any()` says the same without waiting for a render.
 * `get`, `set` and `any` are the same functions on every render.
 */
export default function useDrafts() {
  const [dirty, setDirty] = useState(false);
  const api = useRef(null);
  if (!api.current) {
    const kept = new Map();
    api.current = {
      get: (id, kind) => kept.get(`${id}:${kind}`),
      set(id, kind, value) {
        if (value === null || value === undefined) kept.delete(`${id}:${kind}`);
        else kept.set(`${id}:${kind}`, value);
        setDirty(kept.size > 0);
      },
      any: () => kept.size > 0,
    };
  }
  return useMemo(() => ({ ...api.current, dirty }), [dirty]);
}
