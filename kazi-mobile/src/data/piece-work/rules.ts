/**
 * Piece work: the rules and the sums, with nothing here that draws or talks to the database. A port of the website's
 * `../kazi-app/src/lib/pieceWork.js`, so the phone and the browser check, add up and word things the same way.
 *
 *   worker  somebody paid per piece (not a person who signs in)
 *   step    Cutting, Stitching or Finishing & Pressing: the only stages with piece work
 *   work    one worker's share of one step of one order: the price per piece for that order, and the pieces done so far
 *
 * Money here is always NPR: a worker is paid in rupees whatever currency the app is showing.
 */

import type { SheetOption } from '@/components/ui/option-sheet';
import { stageById } from '@/data/sales/mock';
import type { StageId } from '@/data/sales/types';

import {
  PIECE_STAGE_IDS,
  PIECE_STAGE_LABEL,
  type PieceLogEntry,
  type PieceStageId,
  type PieceWork,
  type Worker,
  type WorkerDraft,
} from './types';

export const isPieceStage = (stage: StageId | null | undefined): stage is PieceStageId =>
  PIECE_STAGE_IDS.includes(stage as PieceStageId);

/** The step in a sentence, as the workers say it. */
export const stepWord = (stage: PieceStageId): string => ({ cutting: 'cutting', stitching: 'stitching', finishing: 'finishing' })[stage];
export const stepShort = (stage: PieceStageId): string => stageById(stage).short;

/** The database's word for a step, back to the phone's id; null for any stage that has no piece work. */
export function pieceStageOf(label: unknown): PieceStageId | null {
  const s = String(label ?? '').trim();
  return PIECE_STAGE_IDS.find((id) => PIECE_STAGE_LABEL[id] === s) ?? null;
}

/* ── Numbers ───────────────────────────────────────────────────── */

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** "NPR 8.50", "NPR 765", "NPR 1,24,000": whole rupees show without paisa, anything else with two decimals. */
export function nprText(n: number): string {
  const v = round2(n);
  return `NPR ${v.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** What one worker has earned on one piece of work so far: pieces done × the price of a piece. */
export const payOf = (w: Pick<PieceWork, 'done' | 'rate'>): number => round2((Number(w.done) || 0) * (Number(w.rate) || 0));

export const totalPay = (rows: Pick<PieceWork, 'done' | 'rate'>[]): number => round2(rows.reduce((sum, w) => sum + payOf(w), 0));

/** A whole number from 0 typed in a box (a comma for thousands is fine), or null when it is not one. */
export function parsePieces(text: string): number | null {
  const s = String(text ?? '').trim().replace(/,/g, '');
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n <= 10_000_000 ? n : null;
}

/** A price per piece typed in a box: more than 0, at most two decimals, and nothing absurd. Null when it is not one. */
export function parseRate(text: string): number | null {
  const s = String(text ?? '').trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n < 100_000 ? n : null;
}

/* ── One step of one order ─────────────────────────────────────── */

/** The work on one step, in the order it was handed over. */
export const workOn = (rows: PieceWork[], stage: PieceStageId): PieceWork[] =>
  rows.filter((w) => w.stage === stage).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export interface StepSummary {
  list: PieceWork[];
  workers: number;
  done: number;
  total: number;
  left: number;
  pct: number;
  complete: boolean;
  pay: number;
}

/** How one step stands: the pieces done by everybody on it out of the order's quantity, and what it has cost so far. */
export function stepSummary(rows: PieceWork[], stage: PieceStageId, quantity: number): StepSummary {
  const list = workOn(rows, stage);
  const total = Math.max(0, Math.floor(Number(quantity) || 0));
  const done = list.reduce((sum, w) => sum + (Number(w.done) || 0), 0);
  return {
    list,
    workers: list.length,
    done,
    total,
    left: Math.max(0, total - done),
    pct: total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0,
    complete: total > 0 && done >= total,
    pay: totalPay(list),
  };
}

/**
 * Whether moving an order into `stage` has to stop to ask who gets the work: it is a step with piece work and nobody has it yet.
 * Work already on record for the step (an order stepped back and moved on again) is enough: it is not asked twice.
 */
export const needsHandover = (rows: PieceWork[], stage: StageId): boolean => isPieceStage(stage) && !rows.some((w) => w.stage === stage);

/** The pieces a step can still take for one worker: the order's quantity less what the others on that step have done. */
export function roomLeft(rows: PieceWork[], stage: PieceStageId, quantity: number, exceptId = '') {
  const total = Math.max(0, Math.floor(Number(quantity) || 0));
  const others = rows.filter((w) => w.stage === stage && w.id !== exceptId).reduce((sum, w) => sum + (Number(w.done) || 0), 0);
  return { total, others, room: Math.max(0, total - others), limited: total > 0 };
}

/** The price to offer for the next worker on a step: what the last one on it is paid (the price is set for the order, not the worker). */
export function suggestedRate(rows: PieceWork[], stage: PieceStageId): string {
  const list = workOn(rows, stage);
  const last = list[list.length - 1];
  return last && last.rate > 0 ? String(last.rate) : '';
}

export type WorkCheck =
  | { ok: true; value: { workerId: string; rate: number; done: number } }
  | { ok: false; field: 'worker' | 'rate' | 'pieces'; message: string };

/** Checks what was typed in the hand-over / update sheet: the numbers to write, or the first thing that is wrong. */
export function checkWork(args: {
  workerId: string;
  rate: string;
  pieces: string;
  rows: PieceWork[];
  stage: PieceStageId;
  quantity: number;
  exceptId?: string;
  needWorker?: boolean;
}): WorkCheck {
  const { workerId, rate, pieces, rows, stage, quantity, exceptId = '', needWorker = true } = args;
  if (needWorker && !workerId) return { ok: false, field: 'worker', message: 'Choose the worker who is getting this work.' };
  const price = parseRate(rate);
  if (price == null) return { ok: false, field: 'rate', message: 'Enter the price per piece for this order: a number more than 0, like 8.50.' };
  const done = parsePieces(pieces);
  if (done == null) return { ok: false, field: 'pieces', message: 'Enter how many pieces are done so far, as a whole number (0 if none yet).' };
  const { total, others, room, limited } = roomLeft(rows, stage, quantity, exceptId);
  if (limited && done > room) {
    return {
      ok: false,
      field: 'pieces',
      message:
        others > 0
          ? `The order has ${total.toLocaleString('en-US')} pieces and ${others.toLocaleString('en-US')} are already counted for the others on ${stepWord(stage)}, so ${room.toLocaleString('en-US')} at most.`
          : `The order has only ${total.toLocaleString('en-US')} pieces.`,
    };
  }
  return { ok: true, value: { workerId, rate: price, done } };
}

/* ── Workers ───────────────────────────────────────────────────── */

export const isActiveWorker = (w: Pick<Worker, 'status'>): boolean => w.status !== 'inactive';

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/** "Cutting, Stitching" or "Any step": what a worker usually does, in a few words. */
export function usualWork(worker: Pick<Worker, 'stages'>): string {
  return worker.stages.length ? worker.stages.map(stepShort).join(', ') : 'Any step';
}

/**
 * The workers to offer for a step: active ones (and `keepId`), not those already on this step, the ones who usually do this step first,
 * then those who do any step, then the rest. Each says what they usually do.
 */
export function workerOptions(workers: Worker[], stage: PieceStageId, takenIds: string[] = [], keepId = ''): SheetOption<string>[] {
  const taken = new Set(takenIds);
  const rank = (w: Worker) => (w.stages.includes(stage) ? 0 : w.stages.length === 0 ? 1 : 2);
  return workers
    .filter((w) => (isActiveWorker(w) || w.id === keepId) && !taken.has(w.id))
    .sort((a, b) => rank(a) - rank(b) || byName(a, b))
    .map((w) => ({ id: w.id, label: w.name, hint: isActiveWorker(w) ? usualWork(w) : 'Inactive' }));
}

const clean = (v: unknown) => String(v ?? '').trim();

export const emptyWorkerDraft = (): WorkerDraft => ({ id: null, name: '', phone: '', stages: [], notes: '', status: 'active' });

export const draftOfWorker = (w: Worker): WorkerDraft => ({
  id: w.id,
  name: w.name,
  phone: w.phone,
  stages: [...w.stages],
  notes: w.notes,
  status: w.status,
});

/** What is wrong with a worker's form, in words, or "". */
export function workerProblem(d: Pick<WorkerDraft, 'name' | 'phone' | 'notes'>): string {
  if (!clean(d.name)) return "Enter the worker's name.";
  if (clean(d.name).length > 120) return 'The name is too long (120 letters at most).';
  if (clean(d.phone).length > 40) return 'The phone number is too long.';
  if (clean(d.notes).length > 1000) return 'The notes are too long (1,000 letters at most).';
  return '';
}

/** Whether somebody already has this name (any capitals, stray spaces), so the sheet can say so before the database does. */
export function nameTaken(workers: Worker[], name: string, exceptId = ''): boolean {
  const key = clean(name).replace(/\s+/g, ' ').toLowerCase();
  return Boolean(key) && workers.some((w) => w.id !== exceptId && clean(w.name).replace(/\s+/g, ' ').toLowerCase() === key);
}

/* ── The log ───────────────────────────────────────────────────── */

/** "14 Dec, 3:42 pm" for a moment; "" for something that is not one. */
export function whenText(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.toLocaleString('en-GB', { day: 'numeric', month: 'short' });
  const time = d.toLocaleString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\b(am|pm)\b/gi, (m) => m.toLowerCase());
  return `${day}, ${time}`;
}

/** One line of the log in words: what changed and for whom. `tone` is good for work handed over or pieces added, warn for a price, bad for a take-off. */
export function logLine(e: PieceLogEntry): { tone: 'good' | 'warn' | 'bad' | ''; text: string } {
  const who = e.workerName || 'A worker';
  const step = stepShort(e.stage);
  const n = (v: number | null) => (v ?? 0).toLocaleString('en-US');
  if (e.kind === 'assigned') {
    const pieces = (e.piecesAfter ?? 0) > 0 ? `, ${n(e.piecesAfter)} pieces already done` : '';
    return { tone: 'good', text: `${step} handed to ${who} at ${nprText(e.rateAfter ?? 0)} a piece${pieces}` };
  }
  if (e.kind === 'pieces') {
    const delta = (e.piecesAfter ?? 0) - (e.piecesBefore ?? 0);
    return {
      tone: delta >= 0 ? 'good' : 'bad',
      text: `${who}: pieces done ${n(e.piecesBefore)} → ${n(e.piecesAfter)} (${delta >= 0 ? '+' : '−'}${Math.abs(delta).toLocaleString('en-US')})`,
    };
  }
  if (e.kind === 'rate') return { tone: 'warn', text: `${who}: price ${nprText(e.rateBefore ?? 0)} → ${nprText(e.rateAfter ?? 0)} a piece` };
  const had = (e.piecesBefore ?? 0) > 0 ? `, had ${n(e.piecesBefore)} pieces done` : '';
  return { tone: 'bad', text: `${who} taken off ${step}${had}` };
}

/* ── Refusals, in words ────────────────────────────────────────── */

/** The database's refusal as something a person can act on; anything else keeps the database's own words. */
export function writeProblem(err: unknown): string {
  const inner = err instanceof Error && err.cause instanceof Error ? err.cause : err;
  const msg = String(inner instanceof Error ? inner.message : inner ?? 'no reason given');
  if (/workers_full_name_key/i.test(msg) || (/duplicate key/i.test(msg) && /workers/i.test(msg) && !/order_piece_work/i.test(msg))) {
    return 'Somebody on the workers list already has that name. If this is a different person, add something to tell them apart, like “Ram (cutter)”.';
  }
  if (/order_piece_work_one_per_worker/i.test(msg)) return 'That worker is already on this step of the order. Update their pieces instead.';
  const own = /This order has \d+ pieces[^"]*/i.exec(msg);
  if (own) return own[0].replace(/\s+\[[A-Z0-9]+\]\s*$/, '');
  if (/cannot be changed/i.test(msg)) return msg;
  if (/on table "workers" violates foreign key/i.test(msg)) return 'That worker has work on record, so they cannot be deleted. Make them inactive instead.';
  if (/row-level security|permission denied/i.test(msg)) return 'You do not have permission to change this.';
  return msg.replace(/^(create|patch|delete) [\w/-]+: /, '');
}

/** True when the database has no piece-work tables yet (migration 0085 is not applied): the screens carry on without the feature. */
export function isMissingTable(err: unknown): boolean {
  const inner = err instanceof Error && err.cause instanceof Error ? err.cause : err;
  const msg = String(inner instanceof Error ? inner.message : inner ?? '');
  return /PGRST205|42P01|schema cache|relation .* does not exist/i.test(msg);
}
