import type { PieceLogEntry, PieceStageId, PieceWork, Worker } from './types';

/**
 * Seed data for the offline mock (no `.env`): a handful of workers and the piece work on the mock orders (`data/sales/mock.ts`), so the
 * screens can be looked at and clicked through without the database. The live app never reads any of it.
 */

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

const worker = (n: number, name: string, stages: PieceStageId[], over: Partial<Worker> = {}): Worker => ({
  id: `w${n}`,
  name,
  phone: `98511111${n}`,
  stages,
  notes: '',
  status: 'active',
  createdBy: 'Dina Director',
  updatedBy: 'Dina Director',
  createdAt: hoursAgo(24 * (40 - n)),
  updatedAt: hoursAgo(24 * (10 - n)),
  ...over,
});

export const seedWorkers: Worker[] = [
  worker(1, 'Ram Bahadur', ['cutting']),
  worker(2, 'Sita Rai', ['stitching', 'finishing']),
  worker(3, 'Gita Magar', ['finishing']),
  worker(4, 'Anil Tamang', []),
  worker(5, 'Bina Gurung', ['cutting', 'stitching']),
  worker(6, 'Old Timer', ['cutting'], { status: 'inactive' }),
];

/** Mock orders: o1 cutting 2,400 pcs, o3 finishing 900, o6 stitching 3,200 (on hold), o7 quality check 600. */
const order = {
  o1: { ref: 'ORD-2291', customer: 'Northfield Apparel', qty: 2400 },
  o3: { ref: 'ORD-2289', customer: 'Base Layer Studio', qty: 900 },
  o6: { ref: 'ORD-2286', customer: 'Ridgeline Supply', qty: 3200 },
  o7: { ref: 'ORD-2285', customer: 'Halden & Co.', qty: 600 },
} as const;

const work = (
  n: number,
  orderId: keyof typeof order,
  stage: PieceStageId,
  workerN: number,
  rate: number,
  done: number,
  by: string,
  handedHoursAgo: number,
  changedHoursAgo: number,
): PieceWork => {
  const w = seedWorkers.find((x) => x.id === `w${workerN}`)!;
  return {
    id: `pw${n}`,
    orderId,
    orderRef: order[orderId].ref,
    customer: order[orderId].customer,
    orderQty: order[orderId].qty,
    stage,
    workerId: w.id,
    workerName: w.name,
    rate,
    done,
    updatedBy: by,
    updatedAt: hoursAgo(changedHoursAgo),
    createdAt: hoursAgo(handedHoursAgo),
  };
};

export const seedWork: PieceWork[] = [
  work(1, 'o1', 'cutting', 1, 8.5, 1200, 'Pema Production', 70, 30),
  work(2, 'o1', 'cutting', 5, 9, 600, 'Dina Director', 50, 5),
  work(3, 'o6', 'stitching', 2, 42, 800, 'Pema Production', 120, 20),
  work(4, 'o3', 'cutting', 1, 8, 900, 'Pema Production', 400, 300),
  work(5, 'o3', 'stitching', 2, 40, 900, 'Pema Production', 300, 150),
  work(6, 'o3', 'finishing', 3, 12, 300, 'Pema Production', 40, 8),
  work(7, 'o7', 'cutting', 1, 8, 600, 'Pema Production', 600, 500),
  work(8, 'o7', 'stitching', 2, 38, 600, 'Pema Production', 500, 300),
  work(9, 'o7', 'finishing', 3, 11, 600, 'Dina Director', 200, 60),
];

/** The log those rows would have: handed over by whoever last changed them, then the pieces. */
export const seedLog: PieceLogEntry[] = seedWork
  .flatMap((w, i): PieceLogEntry[] => {
    const base = { orderId: w.orderId, stage: w.stage, workerName: w.workerName, personId: null, via: 'app', rateBefore: null };
    const handed: PieceLogEntry = {
      ...base, id: `l${i}a`, at: w.createdAt, kind: 'assigned', piecesBefore: null, piecesAfter: 0, rateAfter: w.rate, personName: 'Pema Production',
    };
    if (w.done <= 0) return [handed];
    const counted: PieceLogEntry = {
      ...base, id: `l${i}b`, at: w.updatedAt, kind: 'pieces', piecesBefore: Math.floor(w.done / 2), piecesAfter: w.done, rateAfter: null, personName: w.updatedBy,
    };
    return [handed, counted];
  })
  .sort((a, b) => b.at.localeCompare(a.at));
