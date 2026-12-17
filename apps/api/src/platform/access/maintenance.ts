import { MAINTENANCE_DEFAULTS, maintenanceSettingsFrom, maintenanceState, type MaintenanceSettings, type MaintenanceState } from '@legarec/contracts';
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
  private known: { settings: MaintenanceSettings; until: number } | null = null;
  private readonly keptMs: number;

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(CONFIG) config: Config,
  ) {
    this.keptMs = config.NODE_ENV === 'production' ? KEPT_MS : 0;
  }

  async on(now = Date.now()): Promise<boolean> {
    return (await this.state(now)).on;
  }

  /**
   * What the settings mean at this moment (scheduled, 17/12/2026): computed from the dates at each request, so that the
   * scheduled start and the automatic end need no task. Only the settings are kept, never the state.
   */
  async state(now = Date.now()): Promise<MaintenanceState> {
    return maintenanceState(await this.settings(now), now);
  }

  private async settings(now: number): Promise<MaintenanceSettings> {
    if (this.known && this.known.until > now) return this.known.settings;
    let stored: unknown;
    try {
      const [row] = await this.database.run({ kind: 'public' }, (tx) => tx.$queryRaw<{ state: unknown }[]>`SELECT app.maintenance_state() AS state`);
      stored = row?.state;
    } catch {
      // A base out of reach answers for itself on the request; it is not taken for a maintenance.
      return this.known?.settings ?? MAINTENANCE_DEFAULTS;
    }
    this.known = { settings: maintenanceSettingsFrom(stored), until: now + this.keptMs };
    return this.known.settings;
  }

  /** The settings have just changed: the next request reads them again, without waiting for the end of `KEPT_MS`. */
  forget(): void {
    this.known = null;
  }
}

/** Who still gets an answer while the maintenance is on. */
export function passesMaintenance(access: AccessRule, actor: Actor): boolean {
  if (access.portal === 'health' || access.portal === 'hook') return true;
  if (actor.kind === 'staff') return actor.role === 'DIRECTOR' || actor.role === 'DEVELOPER';
  // The sign-in of the team, and what it reads before anyone is known (the session, the proof of identity).
  return access.portal === 'staff' && actor.kind === 'anonymous';
}

/** The 503 of the maintenance, with what its page says: the start, the return and the message, when they are set. */
export const underMaintenance = (state: Pick<MaintenanceState, 'startsAt' | 'endsAt' | 'message'> = { startsAt: null, endsAt: null, message: null }) =>
  new ApiError(503, 'MAINTENANCE', {
    ...(state.startsAt ? { startsAt: state.startsAt } : {}),
    ...(state.endsAt ? { endsAt: state.endsAt } : {}),
    ...(state.message ? { message: state.message } : {}),
  });

/** The headers that announce a scheduled maintenance to the screens, during « Prévenir les utilisateurs » (17/12/2026). */
export const MAINTENANCE_STARTS_HEADER = 'X-Maintenance-Starts';
export const MAINTENANCE_ENDS_HEADER = 'X-Maintenance-Ends';
