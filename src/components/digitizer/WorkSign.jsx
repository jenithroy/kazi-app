/**
 * What the Digitizer is busy with and how far it is: the sign over the canvas, and the word beside a heading. They are drawn from a store of their own
 * (lib/digitizer/progress.js), so on a slow computer the page itself is not drawn again for every step.
 */
import { useEffect, useReducer, useSyncExternalStore } from "react";

const SAYS = { look: "Looking at the picture", person: "Looking for people in the photo", trace: "Reading the picture", shapes: "Making the shapes", generate: "Making the stitches" };
const PICTURE = ["person", "look", "trace", "shapes"], STITCHES = ["generate"];

/** The first of these jobs that has gone on for `after` milliseconds, or null: a quick one needs no sign. */
function useWork(progress, kinds, after) {
  const list = useSyncExternalStore(progress.subscribe, progress.get), [, look] = useReducer((n) => n + 1, 0);
  const job = list.find((j) => kinds.includes(j.what)), wait = job ? job.since + after - performance.now() : 0;
  const id = job && wait > 0 ? job.id : 0;
  useEffect(() => {
    if (!id) return undefined;
    const t = setTimeout(look, after + 10);
    return () => clearTimeout(t);
  }, [id, after]);
  return job && wait <= 0 ? job : null;
}

const percent = (job) => (job && job.at != null ? `${Math.round(job.at * 100)}%` : "");

export default function WorkSign({ api }) {
  const reading = useWork(api.progress, PICTURE, 0), sewing = useWork(api.progress, STITCHES, 800);
  const job = api.converting ? reading || { what: "trace", at: null } : sewing;
  if (!job) return null;
  return (
    <div className="dz-busy-bar" role="status">
      {SAYS[job.what]}…
      {job.at != null && <b aria-hidden="true">{percent(job)}</b>}
      {job.at != null && <i aria-hidden="true" style={{ transform: `scaleX(${job.at})` }} />}
    </div>
  );
}

/** "Working…" with how far the stitches are, once it takes a moment. */
export function Working({ api }) {
  return <span className="dz-busy">Working… {percent(useWork(api.progress, STITCHES, 400))}</span>;
}
