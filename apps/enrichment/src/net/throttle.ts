import { setTimeout as sleep } from 'node:timers/promises';

/** One turn at a time towards a service that counts our requests: spaced evenly, and held back when it asks for it. */
export class Throttle {
  private next = 0;
  private heldUntil = 0;
  private readonly interval: number;

  constructor(
    perSecond: number,
    private readonly now: () => number = () => Date.now(),
    private readonly wait: (ms: number, signal?: AbortSignal) => Promise<unknown> = (ms, signal) => sleep(ms, undefined, { signal }),
  ) {
    this.interval = 1000 / perSecond;
  }

  /** Resolves when the request may leave; rejects if the caller gives up first. */
  async turn(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    const at = Math.max(this.now(), this.next);
    this.next = at + this.interval;
    if (at > this.now()) await this.wait(at - this.now(), signal);
    // The service asked to hold back while this one was waiting: it takes a new turn, after the pause.
    if (this.heldUntil > this.now()) await this.turn(signal);
  }

  /** Nothing leaves before that many milliseconds. */
  hold(ms: number): void {
    this.heldUntil = Math.max(this.heldUntil, this.now() + ms);
    this.next = Math.max(this.next, this.heldUntil);
  }
}
