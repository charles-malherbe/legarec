import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../database/database';
import { LOGGER, type AppLogger } from '../logging/logger';
import { RateLimits, type FailureWatch } from './rate-limits';

/** What is told to the Developer when a provider's hook keeps being refused (`app.hook_alert`). */
export type HookProblem = 'RESEND_HOOK_REFUSED' | 'RESEND_HOOK_BUSY';

/**
 * Refusals counted from every network, over an hour; beyond them, the Developer is told once. A refusal suspends no
 * network (`least` out of reach): the addresses of Resend are those of its other clients too, and it sends again.
 */
export const HOOK_WATCHES: Record<HookProblem, FailureWatch> = {
  // A secret pasted wrong refuses everything: a dozen events in an hour are a few reminders.
  RESEND_HOOK_REFUSED: { name: 'hook-resend-refused', max: 10, seconds: 3600, suspendSeconds: 1, least: Number.MAX_SAFE_INTEGER },
  // Beyond 600 a minute from one network: once may be a burst, ten times is not.
  RESEND_HOOK_BUSY: { name: 'hook-resend-busy', max: 10, seconds: 3600, suspendSeconds: 1, least: Number.MAX_SAFE_INTEGER },
};

/**
 * Repeated refusals of a hook, told in the application. The transaction of the request is rolled back with its refusal:
 * the alert is written in one of its own, with the rights of the hook. Never in the way of the answer: what fails here is
 * said in the journal, and the next refusal beyond the limit tries again to tell.
 */
@Injectable()
export class HookAlerts {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(LOGGER) private readonly logger: AppLogger,
  ) {}

  async refused(problem: HookProblem): Promise<void> {
    const watch = HOOK_WATCHES[problem];
    let due: boolean;
    try {
      due = await this.limits.failed(watch);
    } catch {
      this.logger.error({ kind: 'resend', problem }, 'hook refusal not counted');
      return;
    }
    if (!due) return;
    try {
      // At most once a day for each problem, whoever calls it: two refusals at the same time tell once.
      await this.database.run({ kind: 'hook' }, (tx) => tx.$queryRaw`SELECT app.hook_alert(${problem}) AS told`);
      await this.limits.told(watch);
    } catch {
      this.logger.error({ kind: 'resend', problem }, 'hook alert not told');
    }
  }
}
