/**
 * Live writers for piece work (migration 0085). They hit the real tables (`workers`, `order_piece_work`), so row-level security applies
 * directly. Who did a change is not sent from here: the database stamps it from the token and writes the log itself (`order_piece_log`),
 * so nothing here can leave a change unrecorded or record it under somebody else's name.
 *
 * Row-level security drops a refused update or delete without an error, so a write that is not read back looks like success: the
 * updates and the delete read the row again and say so when it did not take (the website's writers do the same).
 */

import { num } from '@/lib/data/normalise';
import { readDocument } from '@/lib/supabase/read';
import { createDocument, patchDocument, removeDocument } from '@/lib/supabase/write';

import { PIECE_STAGE_LABEL } from './types';
import type { HandOverInput, UpdateWorkInput, WorkerDraft } from './types';

const clean = (v: string) => v.trim();

/** The columns of a worker, in the database's own words (steps in the order the order card lists them). */
function workerRow(d: WorkerDraft): Record<string, unknown> {
  return {
    name: clean(d.name),
    phone: clean(d.phone) || null,
    stages: (['cutting', 'stitching', 'finishing'] as const).filter((s) => d.stages.includes(s)).map((s) => PIECE_STAGE_LABEL[s]),
    notes: clean(d.notes) || null,
    status: d.status === 'inactive' ? 'Inactive' : 'Active',
  };
}

/** Add a worker; resolves to the new row's id (the hand-over needs it). */
export async function createWorker(draft: WorkerDraft): Promise<string> {
  return createDocument('workers', workerRow(draft));
}

export async function updateWorker(id: string, draft: WorkerDraft): Promise<void> {
  await patchDocument('workers', id, workerRow(draft));
  const row = await readDocument('workers', id);
  if (!row) throw new Error('That worker is no longer on the list.');
  if (String(row.name ?? '').trim() !== clean(draft.name)) throw new Error('Not saved. You may not have permission to change workers.');
}

/** Delete a worker who has no work on record (the database refuses one who has). */
export async function deleteWorker(id: string): Promise<void> {
  await removeDocument('workers', id);
  if (await readDocument('workers', id)) throw new Error('Not deleted. You may not have permission to delete workers.');
}

/** Hand one step of an order to a worker, at a price per piece, with the pieces already done. Resolves to the new work's id. */
export async function handOver(input: HandOverInput): Promise<string> {
  return createDocument('order_piece_work', {
    orderId: input.orderId,
    stage: PIECE_STAGE_LABEL[input.stage],
    workerId: input.workerId,
    ratePerPiece: input.rate,
    piecesDone: input.done,
  });
}

/** Change the pieces done and / or the price of work already handed over. Only what changed is written. */
export async function updateWork(id: string, patch: UpdateWorkInput): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.rate !== undefined) row.ratePerPiece = patch.rate;
  if (patch.done !== undefined) row.piecesDone = patch.done;
  if (Object.keys(row).length === 0) return;
  await patchDocument('order_piece_work', id, row);
  const saved = await readDocument('order_piece_work', id);
  if (!saved) throw new Error('That work is no longer on the order (somebody took the worker off).');
  if ((patch.rate !== undefined && num(saved.ratePerPiece) !== patch.rate) || (patch.done !== undefined && num(saved.piecesDone) !== patch.done)) {
    throw new Error('Not saved. You may not have permission to change piece work.');
  }
}

/** Take a worker off a step of an order. The database keeps what they had in the log. */
export async function removeWork(id: string): Promise<void> {
  await removeDocument('order_piece_work', id);
  if (await readDocument('order_piece_work', id)) throw new Error('Not taken off. You may not have permission to change piece work.');
}
