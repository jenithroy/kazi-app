// The Letters screen's view of the "Research and write" run. The run itself lives in runStore.js, outside React, so leaving the page does not
// end it and coming back finds it where it was.
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { runStore } from "./runStore";

/**
 * `onLetter(letter)` gets each row the Worker sends back, so the screen shows it at once. `onFailed(id)` is told when a call threw, so the
 * screen can read that letter again (the Worker may have marked it failed). `onFinished()` runs after the last letter, however it ended.
 * They are only called while the screen is open; what happened while it was closed is in `runPatches()`.
 *
 * `start(queue)` takes [{ id, status, company }] and returns when the run is over. `progress` is null when nothing is running.
 */
export default function useLetterRun({ onLetter, onFailed, onFinished }) {
  const { progress, summary } = useSyncExternalStore(runStore.subscribe, runStore.getSnapshot);
  const callbacks = useRef({ onLetter, onFailed, onFinished });
  callbacks.current = { onLetter, onFailed, onFinished };

  useEffect(
    () =>
      runStore.listen((event) => {
        if (event.type === "letter") callbacks.current.onLetter?.(event.letter);
        else if (event.type === "failed") callbacks.current.onFailed?.(event.id);
        else if (event.type === "finished") callbacks.current.onFinished?.(event.result);
      }),
    [],
  );

  const start = useCallback((queue) => runStore.start(queue), []);
  return { progress, summary, start, stop: runStore.stop, dismiss: runStore.dismiss };
}
