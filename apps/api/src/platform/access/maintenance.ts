import { Inject, Injectable } from '@nestjs/common';
import { CONFIG, type Config } from '../config/config';
import type { Actor } from '../database/actor';
import { Database } from '../database/database';
import { ApiError } from '../errors/api-error';
import type { AccessRule } from './access';

/** Asked again after this long in production; at each request elsewhere, so that a test sees its switch at once. */
const KEPT_MS = 5_000;

/**
 * Mode maintenance (request of the user, 12/12/2026), switched in Paramètres techniques › Maintenance: while it is on, the
 * API answers 503 `MAINTENANCE` to everyone but the Directors and the Developers, who keep working, and the screens show
 * their maintenance page. The sign-in of the team stays open, so that they can come in; the hooks of the providers stay
 * open, so that nothing they send is lost; the worker is not stopped.
 */
@Injectable()
export class Maintenance {
  private known: { on: boolean; until: number } | null = null;
  private readonly keptMs: number;

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(CONFIG) config: Config,
  ) {
    this.keptMs = config.NODE_ENV === 'production' ? KEPT_MS : 0;
  }

  async on(now = Date.now()): Promise<boolean> {
    if (this.known && this.known.until > now) return this.known.on;
    let on: boolean;
    try {
      const [row] = await this.database.run({ kind: 'public' }, (tx) => tx.$queryRaw<{ on: boolean }[]>`SELECT app.maintenance() AS on`);
      on = row?.on === true;
    } catch {
      // A base out of reach answers for itself on the request; it is not taken for a maintenance.
      return this.known?.on ?? false;
    }
    this.known = { on, until: now + this.keptMs };
    return on;
  }
}

/** Who still gets an answer while the maintenance is on. */
export function passesMaintenance(access: AccessRule, actor: Actor): boolean {
  if (access.portal === 'health' || access.portal === 'hook') return true;
  if (actor.kind === 'staff') return actor.role === 'DIRECTOR' || actor.role === 'DEVELOPER';
  // The sign-in of the team, and what it reads before anyone is known (the session, the proof of identity).
  return access.portal === 'staff' && actor.kind === 'anonymous';
}

export const underMaintenance = () => new ApiError(503, 'MAINTENANCE');
