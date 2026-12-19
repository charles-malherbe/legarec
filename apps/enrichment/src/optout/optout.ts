import { transaction, type Database } from '../storage/database';
import type { Digests } from '../crypto/digest';
import { normalize, normalizeDomain, comparableEmail, normalizeSiren, type OptOutKind } from './normalize';

export interface Subject {
  email?: string | null | undefined;
  domain?: string | null | undefined;
  siren?: string | null | undefined;
}

/** « shop.exemple.fr » belongs to « exemple.fr »: refusing a domain refuses what is under it. Never up to the bare « fr ». */
function withParents(domain: string | null): string[] {
  const labels = domain?.split('.') ?? [];
  return labels.slice(0, -1).map((_label, index) => labels.slice(index).join('.'));
}

/**
 * The opt-out list: e-mails, domains and SIREN whose holders refused to be processed. Only their HMAC digests are kept, never
 * the values. It is read before anything leaves for a record (no request, no SMTP probe towards a refused domain or
 * company), and again before answering (an e-mail found that is on the list is never returned).
 */
export class OptOutList {
  constructor(
    private readonly db: Database,
    private readonly digests: Digests,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private digest(kind: OptOutKind, normalized: string): string {
    return this.digests.of(`optout:${kind}`, normalized);
  }

  /** False when the value is not one of its kind. Adding twice is adding once. */
  add(kind: OptOutKind, value: string, by: string): boolean {
    const normalized = normalize(kind, value);
    if (!normalized) return false;
    this.db
      .prepare('INSERT OR IGNORE INTO optout (kind, digest, created_at, created_by) VALUES (?, ?, ?, ?)')
      .run(kind, this.digest(kind, normalized), this.now().toISOString(), by);
    return true;
  }

  /** Null when the value is not one of its kind; otherwise whether it was on the list. */
  remove(kind: OptOutKind, value: string): boolean | null {
    const normalized = normalize(kind, value);
    if (!normalized) return null;
    return transaction(
      this.db,
      () => Number(this.db.prepare('DELETE FROM optout WHERE kind = ? AND digest = ?').run(kind, this.digest(kind, normalized)).changes) > 0,
    );
  }

  private has(kind: OptOutKind, normalized: string | null): boolean {
    return normalized !== null && this.db.prepare('SELECT 1 FROM optout WHERE kind = ? AND digest = ?').get(kind, this.digest(kind, normalized)) !== undefined;
  }

  /** The kinds that refuse this subject; empty: it may be processed. An e-mail is refused by its own entry or by its domain's. */
  refusals(subject: Subject): OptOutKind[] {
    const email = subject.email ? comparableEmail(subject.email) : null;
    // The domain counts however the rest is written.
    const host = subject.email?.includes('@') ? normalizeDomain(subject.email.slice(subject.email.lastIndexOf('@') + 1)) : null;
    const domains = [subject.domain ? normalizeDomain(subject.domain) : null, host];
    const refused = new Set<OptOutKind>();
    if (this.has('email', email)) refused.add('email');
    if (domains.some((domain) => withParents(domain).some((name) => this.has('domain', name)))) refused.add('domain');
    if (subject.siren && this.has('siren', normalizeSiren(subject.siren))) refused.add('siren');
    return [...refused];
  }

  /** Shortcut of `refusals` for one e-mail found during an enrichment. */
  refusesEmail(email: string): boolean {
    return this.refusals({ email }).length > 0;
  }

  counts(): Record<OptOutKind, number> {
    const rows = this.db.prepare('SELECT kind, COUNT(*) AS count FROM optout GROUP BY kind').all() as { kind: OptOutKind; count: number }[];
    const counts: Record<OptOutKind, number> = { email: 0, domain: 0, siren: 0 };
    for (const row of rows) counts[row.kind] = Number(row.count);
    return counts;
  }
}
