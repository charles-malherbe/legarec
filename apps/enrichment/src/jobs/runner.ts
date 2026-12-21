import type { OnApplicationShutdown } from '@nestjs/common';
import type { Enricher } from '../enrich/enricher';
import { merge } from '../enrich/recheck';
import type { AppLogger } from '../logging/logger';
import type { JobStore, Task } from './store';

/** A value that could not be had is asked again after these times: a mail server that greylists, VIES that is down. */
const RETRIES_MS = [5 * 60_000, 30 * 60_000];
const POLL_MS = 1_000;

/**
 * Works through the jobs inside the service, a few records at a time. Everything lives in the store: the process may stop at
 * any moment, and goes on where it was.
 */
export class JobRunner implements OnApplicationShutdown {
  private readonly running = new Map<Promise<void>, Task>();
  private readonly stopping = new AbortController();
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly parts: {
      store: JobStore;
      enricher: Enricher;
      logger: AppLogger;
      concurrency: number;
      recordTimeoutMs: number;
      /** Tells the clients of the finished jobs. */
      notify?: (() => Promise<void>) | undefined;
    },
  ) {}

  start(): void {
    this.parts.store.recover();
    this.timer = setInterval(() => this.wake(), POLL_MS);
    this.timer.unref();
    this.wake();
  }

  /** Fills the free places. Called when a job arrives, when a record is done, and every second for the retries due. */
  wake(): void {
    while (this.running.size < this.parts.concurrency && !this.stopping.signal.aborted) {
      const task = this.parts.store.take();
      if (!task) break;
      const work = this.work(task).finally(() => {
        this.running.delete(work);
        this.wake();
      });
      this.running.set(work, task);
    }
    void this.parts.notify?.().catch((error: unknown) => this.parts.logger.error(error instanceof Error ? error : 'notify', 'notify failed'));
  }

  private async work(task: Task): Promise<void> {
    const { store, enricher, logger, recordTimeoutMs } = this.parts;
    const { record } = task.input;
    if (!record) return;
    try {
      const found = await enricher.enrich(record, { overwrite: task.overwrite, timeoutMs: recordTimeoutMs, signal: this.stopping.signal });
      if (this.stopping.signal.aborted) return store.release(task);
      const result = merge(task.previous, found);
      const open = !result.refusedBy && Object.values(result.fields).some((field) => field.retryable);
      store.save(task, result, open ? (RETRIES_MS[task.attempts - 1] ?? null) : null);
    } catch (error) {
      // The enricher never rejects for a source: this is ours. The record is closed, the job goes on.
      logger.error(error instanceof Error ? error : { errorType: 'unknown' }, 'record failed');
      store.save(task, task.previous ?? { complete: false, fields: {} }, null);
    }
  }

  onApplicationShutdown(): Promise<void> {
    return this.stop();
  }

  /** Lets go of what runs, to be taken again at the next start. */
  async stop(): Promise<void> {
    clearInterval(this.timer);
    this.stopping.abort();
    await Promise.all(this.running.keys());
  }
}
