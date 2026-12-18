import type { Digests } from '../crypto/digest';
import type { Database } from './database';

const DAY = 86_400_000;

/**
 * What a public service answered, kept for a limited time so as not to ask again. The question is kept as its digest only:
 * it may be the name of a person. The answers are what the service needs of them, nothing more.
 */
export class Cache {
  constructor(
    private readonly db: Database,
    private readonly digests: Digests,
    private readonly days: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private oldest(): string {
    return new Date(this.now().getTime() - this.days * DAY).toISOString();
  }

  get(kind: string, question: string): { value: unknown; checkedAt: string } | null {
    const row = this.db
      .prepare('SELECT value, checked_at FROM cache WHERE digest = ? AND checked_at > ?')
      .get(this.digests.of(`cache:${kind}`, question), this.oldest()) as { value: string; checked_at: string } | undefined;
    return row ? { value: JSON.parse(row.value) as unknown, checkedAt: row.checked_at } : null;
  }

  /** Returns the day of the check, as `get` will. */
  set(kind: string, question: string, value: unknown): string {
    const checkedAt = this.now().toISOString();
    this.db
      .prepare('INSERT OR REPLACE INTO cache (digest, value, checked_at) VALUES (?, ?, ?)')
      .run(this.digests.of(`cache:${kind}`, question), JSON.stringify(value), checkedAt);
    return checkedAt;
  }

  /** Erases what is too old; the number of answers erased. */
  purge(): number {
    return Number(this.db.prepare('DELETE FROM cache WHERE checked_at <= ?').run(this.oldest()).changes);
  }
}
