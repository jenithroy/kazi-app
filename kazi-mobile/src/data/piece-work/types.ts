import type { StageId } from '@/data/sales/types';

/**
 * Piece-rate workers: people paid per piece, not a month, and the pieces they make in the three steps of an order that are paid that
 * way. Ported from the website (`../kazi-app/src/lib/pieceWork.js`, migration 0085): the same tables, the same rules, the same words.
 *
 * A worker is not an employee: they do not sign in and are not a row of `people`. Their work is one row per worker per step of an
 * order (`order_piece_work`): the price for each piece of THAT order, and the pieces done so far. Who changed what is written by the
 * database itself (`order_piece_log`), never by the app.
 */

/** The steps that have piece work, by the phone's stage ids. */
export type PieceStageId = Extract<StageId, 'cutting' | 'stitching' | 'finishing'>;

export const PIECE_STAGE_IDS: PieceStageId[] = ['cutting', 'stitching', 'finishing'];

/** The exact words the database holds (migration 0085's own checks). */
export const PIECE_STAGE_LABEL: Record<PieceStageId, string> = {
  cutting: 'Cutting',
  stitching: 'Stitching',
  finishing: 'Finishing & Pressing',
};

export type WorkerStatus = 'active' | 'inactive';

export interface Worker {
  id: string;
  name: string;
  phone: string;
  /** What they usually do; empty means "any step". It only orders the list when work is handed over. */
  stages: PieceStageId[];
  notes: string;
  status: WorkerStatus;
  /** Names, stamped by the database. */
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

/** What the worker sheet edits. `id` is null for a new worker. */
export interface WorkerDraft {
  id: string | null;
  name: string;
  phone: string;
  stages: PieceStageId[];
  notes: string;
  status: WorkerStatus;
}

/** One worker's share of one step of one order. */
export interface PieceWork {
  id: string;
  orderId: string;
  orderRef: string;
  customer: string;
  /** The order's quantity: the total the pieces of a step are counted against. 0 when none is set. */
  orderQty: number;
  stage: PieceStageId;
  workerId: string;
  workerName: string;
  /** NPR for each piece of this order at this step. */
  rate: number;
  /** Pieces done so far. */
  done: number;
  updatedBy: string;
  updatedAt: string;
  createdAt: string;
}

export type PieceLogKind = 'assigned' | 'pieces' | 'rate' | 'removed';

/** A line of what the database recorded about piece work: who did what, and when. */
export interface PieceLogEntry {
  id: string;
  at: string;
  orderId: string;
  stage: PieceStageId;
  workerName: string;
  kind: PieceLogKind;
  piecesBefore: number | null;
  piecesAfter: number | null;
  rateBefore: number | null;
  rateAfter: number | null;
  personId: string | null;
  personName: string | null;
  via: string;
}

export interface HandOverInput {
  orderId: string;
  stage: PieceStageId;
  workerId: string;
  rate: number;
  done: number;
  /** Only the offline mock needs these: the database joins them in from the order. */
  orderRef?: string;
  customer?: string;
  orderQty?: number;
}

export interface UpdateWorkInput {
  /** Only what changed: an unchanged number is not written. */
  rate?: number;
  done?: number;
}
