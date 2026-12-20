import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as api from './api';
import { pieceKeys } from './keys';
import type { HandOverInput, UpdateWorkInput, WorkerDraft } from './types';

/** Every worker, by name. */
export function useWorkers() {
  return useQuery({ queryKey: pieceKeys.workers(), queryFn: api.fetchWorkers });
}

/** The work handed out on one order. Nothing is read for a null order. */
export function usePieceWork(orderId: string | null) {
  return useQuery({ queryKey: pieceKeys.work(orderId ?? ''), queryFn: () => api.fetchPieceWork(orderId as string), enabled: !!orderId });
}

/** What the database recorded about that work: who handed it over, who changed the pieces or the price. */
export function usePieceLog(orderId: string | null) {
  return useQuery({ queryKey: pieceKeys.log(orderId ?? ''), queryFn: () => api.fetchPieceLog(orderId as string), enabled: !!orderId });
}

/** Everything one worker has been handed. */
export function useWorkerWork(workerId: string | null) {
  return useQuery({ queryKey: pieceKeys.workerWork(workerId ?? ''), queryFn: () => api.fetchWorkerWork(workerId as string), enabled: !!workerId });
}

/**
 * A write that is looked at again afterwards, in full: the log is written by the database (a trigger), so what a write changed is only
 * known by reading it back, and the data is small enough that one prefix covers the workers, the work and the log together.
 */
function useWrite<TVars, TData>(fn: (vars: TVars) => Promise<TData>) {
  const queryClient = useQueryClient();
  return useMutation<TData, Error, TVars>({
    mutationFn: fn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: pieceKeys.all }),
  });
}

/** Add a worker (a draft with no id) or change one; resolves to the worker's id. */
export const useSaveWorker = () =>
  useWrite(async (draft: WorkerDraft) => {
    if (!draft.id) return api.createWorker(draft);
    await api.updateWorker(draft.id, draft);
    return draft.id;
  });

export const useDeleteWorker = () => useWrite((id: string) => api.deleteWorker(id));

/** Hand one step of an order to a worker; resolves to the new work's id. */
export const useHandOver = () => useWrite((input: HandOverInput) => api.handOver(input));

export const useUpdateWork = () => useWrite((v: { id: string; patch: UpdateWorkInput }) => api.updateWork(v.id, v.patch));

export const useRemoveWork = () => useWrite((id: string) => api.removeWork(id));
