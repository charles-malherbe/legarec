import type { Digests } from '../../crypto/digest';
import type { Database } from '../../storage/database';
import { isFormat, type Format } from './formats';

/**
 * The format confirmed for each domain: « exemple.fr writes prenom.nom ». The domain is kept as its digest, and no address
 * ever: the next person of that domain costs one question instead of ten.
 */
export class KnownFormats {
  constructor(
    private readonly db: Database,
    private readonly digests: Digests,
    private readonly days: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private oldest(): string {
    return new Date(this.now().getTime() - this.days * 86_400_000).toISOString();
  }

  get(domain: string): Format | null {
    const row = this.db
      .prepare('SELECT format FROM email_formats WHERE digest = ? AND confirmed_at > ?')
      .get(this.digests.of('email-format', domain), this.oldest()) as { format: string } | undefined;
    return row && isFormat(row.format) ? row.format : null;
  }

  confirm(domain: string, format: Format): void {
    this.db
      .prepare('INSERT OR REPLACE INTO email_formats (digest, format, confirmed_at) VALUES (?, ?, ?)')
      .run(this.digests.of('email-format', domain), format, this.now().toISOString());
  }

  purge(): number {
    return Number(this.db.prepare('DELETE FROM email_formats WHERE confirmed_at <= ?').run(this.oldest()).changes);
  }
}
