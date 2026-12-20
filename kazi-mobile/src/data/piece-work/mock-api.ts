import { getActor } from '@/data/notifications/actor';

import { simulateLatency } from '../mock/delay';
import { seedLog, seedWork, seedWorkers } from './mock';
import { nameTaken, roomLeft } from './rules';
import { PIECE_STAGE_LABEL } from './types';
import type { HandOverInput, PieceLogEntry, PieceLogKind, PieceWork, UpdateWorkInput, Worker, WorkerDraft } from './types';

/**
 * The offline stand-in for the database. It does by hand what migration 0085's constraints and triggers do (a worker's name is unique, a
 * step's pieces cannot pass the order's quantity, every change is logged under the signed-in person's name), and it refuses with the
 * database's own words, so `writeProblem` reads a refusal the same way in both.
 */

let workers: Worker[] = [...seedWorkers];
let work: PieceWork[] = [...seedWork];
let log: PieceLogEntry[] = [...seedLog];
let seq = 100;

const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;
const actor = () => getActor()?.name ?? 'You';
const clean = (v: string) => v.trim();

function addLog(kind: PieceLogKind, w: PieceWork, extra: Partial<PieceLogEntry>): void {
  log = [
    {
      id: newId('l'), at: new Date().toISOString(), orderId: w.orderId, stage: w.stage, workerName: w.workerName, kind,
      piecesBefore: null, piecesAfter: null, rateBefore: null, rateAfter: null, personId: null, personName: actor(), via: 'app', ...extra,
    },
    ...log,
  ];
}

/** The ceiling the database's trigger holds: the pieces counted for one step, across every worker, cannot pass the order's quantity. */
function checkCeiling(w: PieceWork): void {
  const { total, others, room, limited } = roomLeft(work.filter((x) => x.orderId === w.orderId), w.stage, w.orderQty, w.id);
  if (limited && w.done > room) {
    throw new Error(`This order has ${total} pieces. ${others} are already counted for ${PIECE_STAGE_LABEL[w.stage]}, so only ${room} more can be added.`);
  }
}

function fromDraft(d: WorkerDraft): Pick<Worker, 'name' | 'phone' | 'stages' | 'notes' | 'status'> {
  return { name: clean(d.name), phone: clean(d.phone), stages: [...d.stages], notes: clean(d.notes), status: d.status };
}

export async function fetchWorkers(): Promise<Worker[]> {
  await simulateLatency();
  return [...workers].sort((a, b) => a.name.localeCompare(b.name));
}

export async function fetchPieceWork(orderId: string): Promise<PieceWork[]> {
  await simulateLatency(250);
  return work.filter((w) => w.orderId === orderId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function fetchPieceLog(orderId: string): Promise<PieceLogEntry[]> {
  await simulateLatency(250);
  return log.filter((e) => e.orderId === orderId);
}

export async function fetchWorkerWork(workerId: string): Promise<PieceWork[]> {
  await simulateLatency(250);
  return work.filter((w) => w.workerId === workerId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createWorker(draft: WorkerDraft): Promise<string> {
  await simulateLatency(250);
  if (nameTaken(workers, draft.name)) throw new Error('duplicate key value violates unique constraint "workers_full_name_key"');
  const now = new Date().toISOString();
  const row: Worker = { id: newId('w'), ...fromDraft(draft), createdBy: actor(), updatedBy: actor(), createdAt: now, updatedAt: now };
  workers = [...workers, row];
  return row.id;
}

export async function updateWorker(id: string, draft: WorkerDraft): Promise<void> {
  await simulateLatency(250);
  if (nameTaken(workers, draft.name, id)) throw new Error('duplicate key value violates unique constraint "workers_full_name_key"');
  workers = workers.map((w) => (w.id === id ? { ...w, ...fromDraft(draft), updatedBy: actor(), updatedAt: new Date().toISOString() } : w));
}

export async function deleteWorker(id: string): Promise<void> {
  await simulateLatency(250);
  if (work.some((w) => w.workerId === id)) {
    throw new Error('update or delete on table "workers" violates foreign key constraint "order_piece_work_worker_id_fkey" on table "order_piece_work"');
  }
  workers = workers.filter((w) => w.id !== id);
}

export async function handOver(input: HandOverInput): Promise<string> {
  await simulateLatency(250);
  if (work.some((w) => w.orderId === input.orderId && w.stage === input.stage && w.workerId === input.workerId)) {
    throw new Error('duplicate key value violates unique constraint "order_piece_work_one_per_worker"');
  }
  const who = workers.find((w) => w.id === input.workerId);
  const row: PieceWork = {
    id: newId('pw'), orderId: input.orderId, orderRef: input.orderRef ?? '', customer: input.customer ?? '', orderQty: input.orderQty ?? 0,
    stage: input.stage, workerId: input.workerId, workerName: who?.name ?? '', rate: input.rate, done: input.done,
    updatedBy: actor(), updatedAt: new Date().toISOString(), createdAt: new Date().toISOString(),
  };
  checkCeiling(row);
  work = [...work, row];
  addLog('assigned', row, { piecesAfter: row.done, rateAfter: row.rate });
  return row.id;
}

export async function updateWork(id: string, patch: UpdateWorkInput): Promise<void> {
  await simulateLatency(250);
  const was = work.find((w) => w.id === id);
  if (!was) throw new Error('That work is no longer on the order (somebody took the worker off).');
  const next: PieceWork = {
    ...was, rate: patch.rate ?? was.rate, done: patch.done ?? was.done, updatedBy: actor(), updatedAt: new Date().toISOString(),
  };
  if (next.done !== was.done) checkCeiling(next);
  if (next.done !== was.done) addLog('pieces', was, { piecesBefore: was.done, piecesAfter: next.done });
  if (next.rate !== was.rate) addLog('rate', was, { rateBefore: was.rate, rateAfter: next.rate });
  work = work.map((w) => (w.id === id ? next : w));
}

export async function removeWork(id: string): Promise<void> {
  await simulateLatency(250);
  const was = work.find((w) => w.id === id);
  if (!was) return;
  work = work.filter((w) => w.id !== id);
  addLog('removed', was, { piecesBefore: was.done, rateBefore: was.rate });
}
