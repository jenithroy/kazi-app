/**
 * Data-source selector for piece-rate workers and the work handed to them.
 *   reads  → Supabase when configured (a failed read throws; no mock fallback)
 *   writes → Supabase when configured, and the result of the LIVE write is what comes back
 *
 * Unlike the other modules, a write here is not mirrored into the mock afterwards (`liveWrite` does that, and hands back the MOCK's
 * answer): the hand-over has to know the id the database gave a new worker or a new piece of work, and nothing reads the mock store
 * once Supabase is configured. Unconfigured (no `.env`) it is the mock and only the mock.
 */

import { isSupabaseConfigured } from '@/lib/supabase';
import { DataWriteError, liveRead } from '@/lib/supabase/read';

import * as live from './supabase';
import * as writeLive from './supabase-write';
import * as mock from './mock-api';

function liveOnly<A extends unknown[], R>(tag: string, liveFn: (...args: A) => Promise<R>, mockFn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  if (!isSupabaseConfigured) return mockFn;
  return async (...args: A) => {
    try {
      return await liveFn(...args);
    } catch (err) {
      console.error(`[supabase] ${tag}: live write FAILED (RLS / shape / offline?) — surfacing to the user`, err);
      throw new DataWriteError(tag, err);
    }
  };
}

export const fetchWorkers = isSupabaseConfigured ? liveRead('piece-work/workers', live.fetchWorkers) : mock.fetchWorkers;
export const fetchPieceWork = isSupabaseConfigured ? liveRead('piece-work/work', live.fetchPieceWork) : mock.fetchPieceWork;
export const fetchPieceLog = isSupabaseConfigured ? liveRead('piece-work/log', live.fetchPieceLog) : mock.fetchPieceLog;
export const fetchWorkerWork = isSupabaseConfigured ? liveRead('piece-work/worker-work', live.fetchWorkerWork) : mock.fetchWorkerWork;

export const createWorker = liveOnly('piece-work/createWorker', writeLive.createWorker, mock.createWorker);
export const updateWorker = liveOnly('piece-work/updateWorker', writeLive.updateWorker, mock.updateWorker);
export const deleteWorker = liveOnly('piece-work/deleteWorker', writeLive.deleteWorker, mock.deleteWorker);
export const handOver = liveOnly('piece-work/handOver', writeLive.handOver, mock.handOver);
export const updateWork = liveOnly('piece-work/updateWork', writeLive.updateWork, mock.updateWork);
export const removeWork = liveOnly('piece-work/removeWork', writeLive.removeWork, mock.removeWork);
