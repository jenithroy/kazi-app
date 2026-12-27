// Writes new brands' drafts while Outreach is open on the computer that runs the AI (lib/outreach/localWriter.js). One tab does it at a
// time: a second one waits for the lock and takes over when the first is closed.
import { useEffect, useRef, useState } from "react";
import { LOCAL_AI_PROBLEMS, checkLocalAi } from "../../lib/outreach/localAi";
import { addLetters, askThisComputer, localNext, localSave } from "../../lib/outreach/lettersApi";
import { runLocalWriter } from "../../lib/outreach/localWriter";
import { useLocalAi } from "./localAiStore";

const LOCK = "kazi-outreach-writer";

/** A wait that ends early when the writer is stopped. */
function pause(ms, signal) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

/**
 * Runs while `active` and this computer's switch is on. `onDrafted` is called after each brand. Returns { on, state }: the switch, and
 * { writing: company }, { done: company }, { idle: true }, { problem: sentence } or null.
 */
export default function useLocalWriter(active, onDrafted) {
  const { on, url } = useLocalAi();
  const [state, setState] = useState(null);
  const drafted = useRef(onDrafted);
  useEffect(() => {
    drafted.current = onDrafted;
  });
  const run = active && on;

  useEffect(() => {
    if (!run) return undefined;
    const stop = new AbortController();
    const { signal } = stop;
    const work = () =>
      runLocalWriter({
        signal,
        ready: async () => {
          const found = await checkLocalAi({ url });
          return found.ok ? null : LOCAL_AI_PROBLEMS[found.reason];
        },
        next: () => localNext({}),
        start: () => addLetters(null),
        save: localSave,
        ask: askThisComputer,
        sleep: (ms) => pause(ms, signal),
        onState: (next) => {
          if (signal.aborted) return;
          if (next.done) drafted.current();
          setState(next);
        },
      });
    const locks = navigator.locks;
    (locks ? locks.request(LOCK, { signal }, work) : work()).catch(() => {});
    return () => {
      stop.abort();
      setState(null);
    };
  }, [run, url]);

  return { on, state: run ? state : null };
}
