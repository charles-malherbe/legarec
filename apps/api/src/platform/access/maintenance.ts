import { maintenanceEnd } from '@legarec/contracts';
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
  private known: { on: boolean; endsAt: string | null; until: number } | null = null;
  private readonly keptMs: number;

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(CONFIG) config: Config,
  ) {
    this.keptMs = config.NODE_ENV === 'production' ? KEPT_MS : 0;
  }

  async on(now = Date.now()): Promise<boolean> {
    return (await this.read(now)).on;
  }

  /** « Retour prévu » (13/12/2026), as an instant in ISO 8601, when it is typed and still to come; null otherwise. */
  async endsAt(now = Date.now()): Promise<string | null> {
    return (await this.read(now)).endsAt;
  }

  private async read(now: number): Promise<{ on: boolean; endsAt: string | null }> {
    if (this.known && this.known.until > now) return this.known;
    let on: boolean;
    let typed: string | null;
    try {
      const [row] = await this.database.run(
        { kind: 'public' },
        (tx) => tx.$queryRaw<{ on: boolean; ends: string | null }[]>`SELECT app.maintenance() AS on, app.maintenance_end() AS ends`,
      );
      on = row?.on === true;
      typed = row?.ends ?? null;
    } catch {
      // A base out of reach answers for itself on the request; it is not taken for a maintenance.
      return this.known ?? { on: false, endsAt: null };
    }
    const end = typed ? maintenanceEnd(typed) : null;
    this.known = { on, endsAt: end ? end.toISOString() : null, until: now + this.keptMs };
    return this.known;
  }
}

/** Who still gets an answer while the maintenance is on. */
export function passesMaintenance(access: AccessRule, actor: Actor): boolean {
  if (access.portal === 'health' || access.portal === 'hook') return true;
  if (actor.kind === 'staff') return actor.role === 'DIRECTOR' || actor.role === 'DEVELOPER';
  // The sign-in of the team, and what it reads before anyone is known (the session, the proof of identity).
  return access.portal === 'staff' && actor.kind === 'anonymous';
}

export const underMaintenance = (endsAt: string | null = null) => new ApiError(503, 'MAINTENANCE', endsAt ? { endsAt } : {});
