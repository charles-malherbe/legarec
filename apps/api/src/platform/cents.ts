import { readCentsSeparatorFrom, type CentsSeparator } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { CONFIG, type Config } from './config/config';
import type { Actor } from './database/actor';
import { Database } from './database/database';
import { requestCents } from './http/context';

/**
 * « Séparateur des centimes » (request of the user, 14/12/2026), chosen in Paramètres du cabinet › Cabinet: what
 * `formatCents` writes before the cents in the API. Read once for each request (`FirmCents`, by the access guard, kept in
 * the scope of that request) and for each task of the worker (`withCentsSeparator`), and kept with that request or that task only: two of them running at
 * the same time never see each other's. Outside of both (a test, a command), the point of the decision of 13/12/2026.
 */
const storage = new AsyncLocalStorage<{ separator: CentsSeparator }>();
readCentsSeparatorFrom(() => storage.getStore()?.separator ?? requestCents());

/** The header that tells the screens the separator of the firm, on every answer of a route. */
export const CENTS_HEADER = 'X-Cents-Separator';

/** Runs `work` with this separator, and everything it starts. */
export function withCentsSeparator<T>(separator: CentsSeparator, work: () => T): T {
  return storage.run({ separator }, work);
}

/** The choice of the firm, as recorded: 'point' or 'comma', nothing else of the settings. */
export async function readCentsSeparator(database: Database, actor: Actor): Promise<CentsSeparator> {
  const [row] = await database.run(actor, (tx) => tx.$queryRaw<{ separator: string }[]>`SELECT app.cents_separator() AS separator`);
  return row?.separator === 'comma' ? 'comma' : 'point';
}

/** Asked again after this long in production; at each request elsewhere, so that a test sees its choice at once. */
const KEPT_MS = 5_000;

/** The separator of the firm for the requests, as `Maintenance` reads its switch: before anyone is known. */
@Injectable()
export class FirmCents {
  private known: { separator: CentsSeparator; until: number } | null = null;
  private readonly keptMs: number;

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(CONFIG) config: Config,
  ) {
    this.keptMs = config.NODE_ENV === 'production' ? KEPT_MS : 0;
  }

  async read(now = Date.now()): Promise<CentsSeparator> {
    if (this.known && this.known.until > now) return this.known.separator;
    try {
      this.known = { separator: await readCentsSeparator(this.database, { kind: 'public' }), until: now + this.keptMs };
    } catch {
      // A base out of reach answers for itself on the request; the amounts are not what fails.
      return this.known?.separator ?? 'point';
    }
    return this.known.separator;
  }

  /** The firm has just changed its choice: the next request reads it again, without waiting for the end of `KEPT_MS`. */
  forget(): void {
    this.known = null;
  }
}
