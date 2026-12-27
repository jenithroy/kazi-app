// Writing brand after brand while the Outreach page is open: take a question from the server, put it to the model on this computer, hand
// the answer back (worker/lib/outreach/letters/local.js). Everything it talks to is passed in, so the tests drive it without a browser or a
// model, and this imports nothing.

const BUSY_MS = 20_000;
const IDLE_MS = 60_000;
// Doubles with every failure in a row, up to ten minutes: an outage must not read a brand's website twice a minute for hours.
const RETRY_MS = 30_000;
const MAX_RETRY_MS = 600_000;

/** Follows one brand's questions to the end. Resolves to its letter. */
export async function finishJob(first, { ask, save, signal }) {
  let job = first;
  let letter = null;
  while (job) {
    let text;
    try {
      if (signal?.aborted) throw new Error("Stopped.");
      text = await ask(job.ask, { signal });
    } catch (error) {
      // Give the brand back, so it isn't held for ten minutes.
      await save({ id: job.id, kind: job.kind, version: job.version, error: true, refused: error.refused ? error.message : undefined }).catch(() => {});
      throw error;
    }
    const answer = await save({ id: job.id, kind: job.kind, only: job.only, version: job.version, try: job.try, pages: job.pages, text });
    if (answer.failed) throw new Error(answer.failed);
    letter = answer.letter ?? letter;
    job = answer.job;
  }
  return letter;
}

// A brand takes a slow computer well under this long, so a button pressed while one is being written gets its turn.
const BUSY_TRIES = 18;

/** One brand a person asked for: waits while another is being written, then does it. next() -> local_next's answer. Resolves to its letter. */
export async function writeNow({ next, save, ask, sleep, tries = BUSY_TRIES }) {
  for (let i = 1; ; i++) {
    const step = await next();
    if (step.wait === "busy" && i < tries) {
      await sleep(5000);
      continue;
    }
    if (step.wait === "busy") throw new Error("The AI is busy with other brands. Try again in a few minutes.");
    const letter = step.job ? await finishJob(step.job, { ask, save }) : step.letter;
    if (!letter) throw new Error("Nothing was written. Try again.");
    return letter;
  }
}

/**
 * Until `signal` stops it. ready() -> what is wrong with the model, if anything (the server isn't asked for work meanwhile, so no website
 * is read for nothing), next() -> local_next's answer, start() -> how many newly imported brands were given a draft, onState gets
 * { writing: company }, { done: company }, { idle: true } or { problem: sentence }.
 */
export async function runLocalWriter({ ready, start, next, save, ask, onState, signal, sleep }) {
  let failures = 0;
  while (!signal.aborted) {
    try {
      const wrong = await ready?.();
      if (wrong) {
        onState({ problem: wrong });
        await sleep(RETRY_MS);
        continue;
      }
      const step = await next();
      if (step.job) {
        onState({ writing: step.job.company });
        await finishJob(step.job, { ask, save, signal });
        failures = 0;
        onState({ done: step.job.company });
      } else if (signal.aborted) {
        break;
      } else if (step.wait === "again") {
        await sleep(1000);
      } else if (step.wait === "busy") {
        await sleep(BUSY_MS);
      } else if (step.wait === "nothing") {
        failures = 0;
        if (!(await start())) {
          onState({ idle: true });
          await sleep(IDLE_MS);
        }
      } else {
        onState({ problem: step.wait });
        await sleep(IDLE_MS);
      }
    } catch (error) {
      if (signal.aborted) break;
      onState({ problem: error.message });
      await sleep(Math.min(RETRY_MS * 2 ** failures++, MAX_RETRY_MS));
    }
  }
}
