/**
 * Everything the app reads and writes for piece work (migration 0085): the workers, the work handed to them in an order, and the log
 * the database keeps of it. The rules and sums are in lib/pieceWork.js.
 *
 * Each write checks that the database really did it: row-level security drops a refused update or delete without an error and hands the
 * row back as it was, so a write that is not read back looks like success (the same care as lib/employeesWrites.js). Every function
 * resolves to { ok: true, ... } or { ok: false, message }; none throws. The message is for the person: the database's own words when
 * they already say what to do ("This order has 120 pieces. 40 are already counted for Cutting, so only 80 more can be added."), a plain
 * sentence for the refusals that happen in practice, and the raw reason after a short "Not saved" for anything else.
 *
 * Who did a change is not sent from here: the database stamps it from the token and writes the log itself (order_piece_log), so nothing
 * here can leave a change unrecorded or record it under somebody else's name.
 */
import { deleteRow, fetchAll, fetchOne, insertRow, updateRow } from "./db";
import { workerPayload, workerProblem } from "./pieceWork";

/** True when the database has no piece-work tables yet (migration 0085 is not applied): the pages carry on without the feature. */
export const isMissing = (err) => ["42P01", "PGRST205"].includes(err?.code) || /schema cache|relation .* does not exist/i.test(String(err?.message || ""));

const reasonOf = (err) => String(err?.message || err || "no reason given");

/** A refusal from the database in words a person can act on. */
export function writeProblem(err) {
  const msg = reasonOf(err);
  if (/workers_full_name_key/i.test(msg) || (/duplicate key/i.test(msg) && /workers/i.test(msg) && !/order_piece_work/i.test(msg))) {
    return "Somebody on the workers list already has that name. If this is a different person, add something to tell them apart, like “Ram (cutter)”.";
  }
  if (/order_piece_work_one_per_worker/i.test(msg)) return "That worker is already on this step of the order. Update their pieces instead.";
  if (/This order has \d+ pieces/i.test(msg) || /cannot be changed/i.test(msg)) return msg;
  if (/on table "workers" violates foreign key/i.test(msg)) return "That worker has work on record, so they cannot be deleted. Make them inactive instead.";
  if (/row-level security|permission denied/i.test(msg)) return "You do not have permission to change this.";
  return msg;
}

const failed = (what, err) => {
  console.error(`${what}:`, err);
  return { ok: false, message: `${what}: ${writeProblem(err)}` };
};

/* ── Reads ─────────────────────────────────────────────────────── */

const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" });

/** Every worker, by name. */
export const fetchWorkers = async () => (await fetchAll("workers")).slice().sort(byName);

/** The work handed out on one order, in the order it was handed over. */
export const fetchPieceWork = (orderId) =>
  fetchAll("order_piece_work", { filters: [{ field: "orderId", value: String(orderId) }], orderBy: "createdAt", orderDir: "asc" });

/** What the database wrote about that work, newest first. */
export const fetchPieceLog = (orderId) =>
  fetchAll("order_piece_log", { filters: [{ field: "orderId", value: String(orderId) }], orderBy: "at", orderDir: "desc", limit: 300 });

/** Everything one worker has been handed, newest first (with the order and customer it is for). */
export const fetchWorkerWork = (workerId) =>
  fetchAll("order_piece_work", { filters: [{ field: "workerId", value: String(workerId) }], orderBy: "createdAt", orderDir: "desc" });

/* ── Workers ───────────────────────────────────────────────────── */

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Add a worker. Resolves { ok, row }. */
export async function createWorker(form) {
  const problem = workerProblem(form);
  if (problem) return { ok: false, message: problem };
  try {
    const row = await insertRow("workers", workerPayload(form));
    return row ? { ok: true, row } : { ok: false, message: "The worker was added, but could not be read back. Reload the page to see them." };
  } catch (err) {
    return failed("Not added", err);
  }
}

/**
 * Change a worker. `was` is the form as the card opened and `form` is what is typed now: only what differs is written, so a field
 * somebody else changed meanwhile is not put back. Resolves { ok, row } or { ok, unchanged: true } when there was nothing to write.
 */
export async function saveWorker(row, was, form) {
  const problem = workerProblem(form);
  if (problem) return { ok: false, message: problem };
  const next = workerPayload(form);
  const prev = workerPayload(was);
  const keys = Object.keys(next).filter((k) => !same(next[k], prev[k]));
  if (!keys.length) return { ok: true, unchanged: true, row };
  try {
    const saved = await updateRow("workers", row.id, Object.fromEntries(keys.map((k) => [k, next[k]])));
    if (!saved) return { ok: false, message: "That worker is no longer on the list." };
    if (keys.some((k) => !same(next[k], saved[k]))) return { ok: false, message: "Not saved. You may not have permission to change workers." };
    return { ok: true, row: saved, changed: keys };
  } catch (err) {
    return failed("Not saved", err);
  }
}

/** Delete a worker who has no work on record, and check they are gone. (One with work on record is refused by the database.) */
export async function removeWorker(row) {
  try {
    await deleteRow("workers", row.id);
  } catch (err) {
    return failed("Not deleted", err);
  }
  let still = null;
  try { still = await fetchOne("workers", row.id); } catch { /* the delete went through; the page looks again */ }
  return still ? { ok: false, message: "Not deleted. You may not have permission to delete workers." } : { ok: true };
}

/* ── Work on an order ──────────────────────────────────────────── */

/**
 * Hand one step of an order to a worker, at a price per piece, with the pieces already done. Resolves { ok, row } (`row` is null only
 * if the viewer cannot read it back). The database refuses a second row for the same worker and step, and pieces that would pass the order.
 */
export async function handOver({ orderId, stage, workerId, ratePerPiece, piecesDone }) {
  try {
    const row = await insertRow("order_piece_work", { orderId, stage, workerId, ratePerPiece, piecesDone });
    return { ok: true, row };
  } catch (err) {
    return failed("Not handed over", err);
  }
}

/** Change the pieces done and / or the price of work already handed over. Only what differs is written. Resolves { ok, row }. */
export async function updateWork(work, { ratePerPiece, piecesDone }) {
  const patch = {};
  if (Number(ratePerPiece) !== Number(work.ratePerPiece)) patch.ratePerPiece = ratePerPiece;
  if (Number(piecesDone) !== Number(work.piecesDone)) patch.piecesDone = piecesDone;
  if (!Object.keys(patch).length) return { ok: true, unchanged: true, row: work };
  try {
    const saved = await updateRow("order_piece_work", work.id, patch);
    if (!saved) return { ok: false, message: "That work is no longer on the order (somebody took the worker off)." };
    if (Object.keys(patch).some((k) => Number(saved[k]) !== Number(patch[k]))) {
      return { ok: false, message: "Not saved. You may not have permission to change piece work." };
    }
    return { ok: true, row: saved };
  } catch (err) {
    return failed("Not saved", err);
  }
}

/** Take a worker off a step of an order, and check they are gone. The database keeps what they had in the log. */
export async function removeWork(work) {
  try {
    await deleteRow("order_piece_work", work.id);
  } catch (err) {
    return failed("Not taken off", err);
  }
  let still = null;
  try { still = await fetchOne("order_piece_work", work.id); } catch { /* the delete went through; the page looks again */ }
  return still ? { ok: false, message: "Not taken off. You may not have permission to change piece work." } : { ok: true };
}
