/**
 * Live readers for piece work (migration 0085): `fs_workers`, `fs_order_piece_work` and `fs_order_piece_log`, the website's own views.
 * They are `security_invoker`, so row-level security decides what a person gets: workers for anyone who can open Employees, Production
 * or Orders; piece work and its log for Production or Orders.
 */

import { num, str } from '@/lib/data/normalise';
import { readCollection, readCollectionWhere, type DocData } from '@/lib/supabase/read';

import { pieceStageOf } from './rules';
import type { PieceLogEntry, PieceLogKind, PieceStageId, PieceWork, Worker } from './types';
import { PIECE_STAGE_IDS } from './types';

const nullableNum = (v: unknown): number | null => (v == null ? null : num(v));

function mapWorker(id: string, d: DocData): Worker {
  const stages = Array.isArray(d.stages) ? d.stages.map((s) => pieceStageOf(s)).filter((s): s is PieceStageId => s !== null) : [];
  return {
    id,
    name: str(d.name).trim(),
    phone: str(d.phone),
    stages: PIECE_STAGE_IDS.filter((s) => stages.includes(s)),
    notes: str(d.notes),
    status: str(d.status) === 'Inactive' ? 'inactive' : 'active',
    createdBy: str(d.createdBy),
    updatedBy: str(d.updatedBy),
    createdAt: str(d.createdAt),
    updatedAt: str(d.updatedAt),
  };
}

function mapWork(id: string, d: DocData): PieceWork | null {
  const stage = pieceStageOf(d.stage);
  if (!stage) return null;
  return {
    id,
    orderId: str(d.orderId),
    orderRef: str(d.orderNo),
    customer: str(d.customerName),
    orderQty: num(d.orderQuantity),
    stage,
    workerId: str(d.workerId),
    workerName: str(d.workerName),
    rate: num(d.ratePerPiece),
    done: num(d.piecesDone),
    updatedBy: str(d.updatedBy),
    updatedAt: str(d.updatedAt),
    createdAt: str(d.createdAt),
  };
}

const KINDS: PieceLogKind[] = ['assigned', 'pieces', 'rate', 'removed'];

function mapLog(id: string, d: DocData): PieceLogEntry | null {
  const stage = pieceStageOf(d.stage);
  const kind = str(d.kind) as PieceLogKind;
  if (!stage || !KINDS.includes(kind)) return null;
  return {
    id,
    at: str(d.at),
    orderId: str(d.orderId),
    stage,
    workerName: str(d.workerName),
    kind,
    piecesBefore: nullableNum(d.piecesBefore),
    piecesAfter: nullableNum(d.piecesAfter),
    rateBefore: nullableNum(d.rateBefore),
    rateAfter: nullableNum(d.rateAfter),
    personId: d.personId == null ? null : str(d.personId),
    personName: d.personName == null ? null : str(d.personName),
    via: str(d.via, 'app'),
  };
}

/** Every worker, by name. */
export async function fetchWorkers(): Promise<Worker[]> {
  const rows = await readCollection('workers', mapWorker);
  return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** The work handed out on one order, in the order it was handed over. */
export async function fetchPieceWork(orderId: string): Promise<PieceWork[]> {
  const rows = await readCollectionWhere('order_piece_work', { orderId }, mapWork);
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** What the database wrote about that work, newest first. */
export async function fetchPieceLog(orderId: string): Promise<PieceLogEntry[]> {
  const rows = await readCollectionWhere('order_piece_log', { orderId }, mapLog);
  return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 300);
}

/** Everything one worker has been handed, newest first (with the order and customer it is for). */
export async function fetchWorkerWork(workerId: string): Promise<PieceWork[]> {
  const rows = await readCollectionWhere('order_piece_work', { workerId }, mapWork);
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
