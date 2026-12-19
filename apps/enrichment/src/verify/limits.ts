import type { Digests } from '../crypto/digest';
import type { Database } from '../storage/database';

/** At most `size` tasks at once; the others wait their turn, in order. */
export class Semaphore {
  private active = 0;
  private readonly queue: (() => void)[] = [];

  constructor(private readonly size: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    // A waiter woken up inherits the place of the task that ended: `active` is not lowered in between, so a run() called
    // before the waiter resumes cannot take that place too.
    if (this.active >= this.size) await new Promise<void>((resolve) => this.queue.push(resolve));
    else this.active += 1;
    try {
      return await task();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.active -= 1;
    }
  }
}

/** One semaphore per key (a mail host), forgotten once idle. */
export class KeyedSemaphore {
  private readonly semaphores = new Map<string, { semaphore: Semaphore; users: number }>();

  constructor(private readonly size: number) {}

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const entry = this.semaphores.get(key) ?? { semaphore: new Semaphore(this.size), users: 0 };
    entry.users += 1;
    this.semaphores.set(key, entry);
    try {
      return await entry.semaphore.run(task);
    } finally {
      entry.users -= 1;
      if (!entry.users) this.semaphores.delete(key);
    }
  }
}

/** A map whose entries live `ttlMs`, in memory: what DNS or a server said, not worth a disk. */
export class TtlCache<T> {
  private readonly entries = new Map<string, { value: T; until: number }>();

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
    private readonly max = 50_000,
  ) {}

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.until <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.entries.size >= this.max) this.entries.delete(this.entries.keys().next().value as string);
    this.entries.set(key, { value, until: this.now() + this.ttlMs });
  }
}

/**
 * How many SMTP conversations were held with a domain today (Paris day), kept in the database under the digest of the domain
 * only. Past the limit, the domain is not asked again before tomorrow: a server that sees too many questions from us blocks
 * our address.
 */
export class DailyProbes {
  constructor(
    private readonly db: Database,
    private readonly digests: Digests,
    private readonly limit: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private day(): string {
    return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(this.now());
  }

  /** Takes one probe of the day for this domain; false when none is left. */
  take(domain: string): boolean {
    const digest = this.digests.of('smtp-domain', domain);
    const day = this.day();
    const row = this.db.prepare('SELECT count FROM smtp_probes WHERE digest = ? AND day = ?').get(digest, day) as { count: number } | undefined;
    if ((row?.count ?? 0) >= this.limit) return false;
    this.db.prepare('INSERT INTO smtp_probes (digest, day, count) VALUES (?, ?, 1) ON CONFLICT (digest, day) DO UPDATE SET count = count + 1').run(digest, day);
    return true;
  }

  /** Forgets the days before today. */
  purge(): number {
    return Number(this.db.prepare('DELETE FROM smtp_probes WHERE day < ?').run(this.day()).changes);
  }
}
