export const pieceKeys = {
  all: ['piece-work'] as const,
  workers: () => [...pieceKeys.all, 'workers'] as const,
  work: (orderId: string) => [...pieceKeys.all, 'work', orderId] as const,
  log: (orderId: string) => [...pieceKeys.all, 'log', orderId] as const,
  workerWork: (workerId: string) => [...pieceKeys.all, 'worker-work', workerId] as const,
};
