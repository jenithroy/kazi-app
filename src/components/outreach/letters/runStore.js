// The "Research and write" run, kept outside React so it carries on when the Letters page is left and is still there (its progress, its
// Stop button, its summary) when the page comes back. There is one run at a time for the whole tab, so coming back and pressing the button
// again can't start a second one that calls the model twice for the same letters.
//
// One letter is two Worker calls in a row (research, then write), each of which calls a model, so the run never goes faster than one letter
// at a time: that keeps it inside the free model's per-minute allowance. A letter that fails is noted and the run carries on with the next;
// only three failures in a row stop it, because by then the cause is usually the same for every letter (no allowance left, no sender set).
import { researchLetter, writeLetter } from "../../../lib/outreach/lettersApi";

const FAILURES_IN_A_ROW = 3;
const NEEDS_RESEARCH = ["new", "failed"];

let state = { progress: null, summary: null };
let running = false;
let stopping = false;
const subscribers = new Set(); // React's useSyncExternalStore
const listeners = new Set(); // the screen, while it is open: { type: "letter" | "failed" | "finished", ... }
// Every row the Worker sent back during the run, merged per letter. The screen is not always there to take them as they come, so it
// reads these when it opens.
const patches = new Map();

function publish(change) {
  state = { ...state, ...change };
  for (const notify of [...subscribers]) notify();
}

function emit(event) {
  for (const listener of [...listeners]) {
    try {
      listener(event);
    } catch (error) {
      console.error(error);
    }
  }
}

function remember(letter) {
  if (!letter?.id) return;
  patches.set(letter.id, { ...patches.get(letter.id), ...letter });
  emit({ type: "letter", letter });
}

// Closing the tab ends the run after the call in flight, so the browser is asked to check first.
function warnBeforeLeaving(event) {
  event.preventDefault();
  event.returnValue = "";
}

async function execute(queue) {
  const result = { total: queue.length, written: 0, needsEdit: 0, stopped: [], failed: [], notStarted: 0, aborted: null };
  let streak = 0;

  for (let index = 0; index < queue.length; index += 1) {
    if (stopping) {
      result.notStarted = queue.length - index;
      break;
    }
    const item = queue[index];
    const show = (step) => publish({ progress: { index, total: queue.length, id: item.id, company: item.company, step, stopping } });
    try {
      let status = item.status;
      if (NEEDS_RESEARCH.includes(status)) {
        show("research");
        const answer = await researchLetter(item.id);
        remember(answer.letter);
        status = answer.letter?.status ?? status;
        if (status !== "researched") {
          // A dead end (nothing checkable, no address, not trading) is an answer, not a failure.
          result.stopped.push({ id: item.id, company: item.company, status, detail: answer.letter?.status_detail ?? "" });
          streak = 0;
          continue;
        }
      }
      show("write");
      const answer = await writeLetter(item.id, "letter");
      remember(answer.letter);
      const written = answer.letter?.status;
      if (written === "needs_edit") {
        result.written += 1;
        result.needsEdit += 1;
      } else if (written === "written") {
        result.written += 1;
      } else {
        result.stopped.push({ id: item.id, company: item.company, status: written ?? status, detail: answer.letter?.status_detail ?? "" });
      }
      streak = 0;
    } catch (error) {
      result.failed.push({ id: item.id, company: item.company, message: error?.message || "That didn't work." });
      emit({ type: "failed", id: item.id });
      streak += 1;
      if (streak >= FAILURES_IN_A_ROW) {
        result.aborted = `Stopped after ${FAILURES_IN_A_ROW} failures in a row. The last one said: ${error?.message || "no reason given"}`;
        result.notStarted = queue.length - index - 1;
        break;
      }
    }
  }
  return result;
}

export const runStore = {
  subscribe(callback) {
    subscribers.add(callback);
    return () => subscribers.delete(callback);
  },
  getSnapshot: () => state,
  /** Hears about each row the run changes, a letter it could not do, and the end of the run. Returns the way to stop listening. */
  listen(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  isRunning: () => running,

  /**
   * `queue` is [{ id, status, company }]. Starts the run and resolves when it is over, to false at once when a run is already going (or
   * there is nothing to do).
   */
  async start(queue) {
    if (running || !queue.length) return false;
    running = true;
    stopping = false;
    patches.clear();
    window.addEventListener("beforeunload", warnBeforeLeaving);
    publish({ summary: null });
    let result = null;
    try {
      result = await execute(queue);
    } finally {
      running = false;
      stopping = false;
      window.removeEventListener("beforeunload", warnBeforeLeaving);
      publish({ progress: null, summary: result });
    }
    emit({ type: "finished", result });
    return true;
  },

  // The letter being worked on finishes first: stopping never throws away a call that has already been paid for.
  stop() {
    if (!running) return;
    stopping = true;
    if (state.progress) publish({ progress: { ...state.progress, stopping: true } });
  },

  dismiss: () => publish({ summary: null }),
};

/** The rows the run has changed since it started (see `patches`). */
export const runPatches = () => patches;
