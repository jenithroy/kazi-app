// The switch that makes this browser the one that writes drafts (lib/outreach/localAi.js), shared by the settings panel that turns it on and
// the page that does the writing. Kept in this browser only; a change made in another tab is picked up too.
import { useSyncExternalStore } from "react";
import { loadLocalAi, saveLocalAi } from "../../lib/outreach/localAi";

const listeners = new Set();
let current = loadLocalAi();

function publish(next) {
  current = next;
  for (const listener of [...listeners]) listener();
}

export const setLocalAi = (patch) => publish(saveLocalAi(patch));

function subscribe(listener) {
  listeners.add(listener);
  const fromAnotherTab = () => publish(loadLocalAi());
  window.addEventListener("storage", fromAnotherTab);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", fromAnotherTab);
  };
}

/** { on, url } for this computer. */
export const useLocalAi = () => useSyncExternalStore(subscribe, () => current);
