/**
 * The app's side of the conversation with the embroidery engine page: jobs go out as messages and come back as promises.
 * Plain TypeScript with no React Native in it, so it is the same on a phone and on the web build.
 *
 * Messages are strings of JSON. One bigger than `FRAME` characters is sent in frames (`{ "~frame", i, n, d }`) and put back
 * together at the other end; the bridge of a phone's WebView is not made for megabytes at a time.
 */

/** Characters in one frame. */
const FRAME = 200_000;

/** An error that means the page was replaced, so the design that was in it is gone. */
export interface LostError extends Error {
  lost: true;
}
export const isLost = (error: unknown): boolean => !!error && typeof error === 'object' && (error as { lost?: boolean }).lost === true;
const lost = (message: string): LostError => Object.assign(new Error(message), { lost: true as const });

/** The engine of a phone is slow: a big picture can take a minute or two. The website gives up after one minute. */
const JOB_LIMIT_MS = 150_000;
const BOOT_LIMIT_MS = 45_000;

interface Pending {
  resolve: (value: never) => void;
  reject: (error: Error) => void;
  onProgress?: (stage: string) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface CallOptions {
  onProgress?: (stage: string) => void;
  timeoutMs?: number;
}

export class EngineClient {
  private seq = 0;
  private pending = new Map<number, Pending>();
  private frames = new Map<string, { parts: string[]; got: number }>();
  private isReady = false;
  private readyWaiters: { resolve: () => void; reject: (e: Error) => void }[] = [];

  /**
   * @param link.send   holds the function that hands one piece of text to the page (filled in once the page is mounted)
   * @param link.stuck  holds what to do when a job runs out of time: the host replaces the page (the work in it may be stuck)
   */
  constructor(private link: { send: { current: ((text: string) => void) | null }; stuck: { current: (reason: string) => void } }) {}

  private transmit(text: string): void {
    this.link.send.current?.(text);
  }

  private onStuck(reason: string): void {
    this.link.stuck.current(reason);
  }

  get ready(): boolean {
    return this.isReady;
  }

  /** Every piece of text the page posts comes here. */
  receive = (text: string): void => {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (message['~frame'] != null) {
      const key = String(message['~frame']);
      const n = Number(message.n);
      let box = this.frames.get(key);
      if (!box) {
        box = { parts: new Array<string>(n), got: 0 };
        this.frames.set(key, box);
      }
      const i = Number(message.i);
      if (box.parts[i] === undefined) {
        box.parts[i] = String(message.d);
        box.got += 1;
      }
      if (box.got === n) {
        this.frames.delete(key);
        this.receive(box.parts.join(''));
      }
      return;
    }
    this.dispatch(message);
  };

  private dispatch(message: Record<string, unknown>): void {
    if (message.type === 'ready') {
      this.isReady = true;
      this.readyWaiters.splice(0).forEach((w) => w.resolve());
      return;
    }
    const id = Number(message.id);
    const job = this.pending.get(id);
    if (!job) return;
    if (message.type === 'progress') {
      job.onProgress?.(String(message.stage));
      return;
    }
    clearTimeout(job.timer);
    this.pending.delete(id);
    if (message.ok) job.resolve(message.result as never);
    else job.reject(Object.assign(new Error(String(message.error || 'The stitch engine stopped.')), { stale: !!message.stale }));
  }

  /** Resolves once the page has started; rejects if it never does. */
  whenReady(): Promise<void> {
    if (this.isReady) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const waiter = { resolve: () => { clearTimeout(timer); resolve(); }, reject: (e: Error) => { clearTimeout(timer); reject(e); } };
      const timer = setTimeout(() => {
        this.readyWaiters = this.readyWaiters.filter((w) => w !== waiter);
        reject(new Error('The stitch engine did not start. Close this screen and open it again.'));
        this.onStuck('boot');
      }, BOOT_LIMIT_MS);
      this.readyWaiters.push(waiter);
    });
  }

  /** Run a job in the page. */
  async call<T>(op: string, payload: object = {}, options: CallOptions = {}): Promise<T> {
    await this.whenReady();
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.failAll(lost('That took too long and was stopped. Try a smaller picture, fewer colours or less detail.'));
        this.onStuck('job');
      }, options.timeoutMs ?? JOB_LIMIT_MS);
      this.pending.set(id, { resolve: resolve as (v: never) => void, reject, onProgress: options.onProgress, timer });
      this.send(JSON.stringify({ id, op, payload }));
    });
  }

  private send(text: string): void {
    if (text.length <= FRAME) {
      this.transmit(text);
      return;
    }
    const token = `i${++this.seq}`;
    const n = Math.ceil(text.length / FRAME);
    for (let i = 0; i < n; i += 1) this.transmit(JSON.stringify({ '~frame': token, i, n, d: text.slice(i * FRAME, (i + 1) * FRAME) }));
  }

  /** Fail everything that is waiting. */
  private failAll(error: Error): void {
    this.pending.forEach((job) => {
      clearTimeout(job.timer);
      job.reject(error);
    });
    this.pending.clear();
    this.frames.clear();
  }

  /** The page was replaced or closed: whatever was waiting will never be answered. */
  reset(reason: string): void {
    this.isReady = false;
    this.failAll(lost(reason));
    this.readyWaiters.splice(0).forEach((w) => w.reject(lost(reason)));
  }
}
