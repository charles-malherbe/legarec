import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../platform/database/database';
import { ApiError, conflict } from '../../platform/errors/api-error';
import { codeDigest } from '../payments/plan-seal';
import { keysIn } from '../vault/internal-keys';
import { Vault } from '../vault/vault';

/**
 * The code of signature of a plan (question 449), typed by its debtor: counted before it is compared, in a transaction of
 * its own, so that a wrong code stays counted although the request ends in an error. The fifth wrong one closes it.
 */
@Injectable()
export class PlanCodeCheck {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Vault) private readonly vault: Vault,
  ) {}

  async check(debtorId: string, caseId: string, code: string): Promise<void> {
    const [row] = await this.database.run({ kind: 'debtor', debtorId }, async (tx) => {
      // Its digest under each value of the key, the current one first: a renewal in the meantime breaks nothing.
      const candidates = (await keysIn(tx, this.vault, 'PLAN_SEAL_KEY')).map((key) => codeDigest(key, caseId, code).toString('hex'));
      return tx.$queryRaw<{ outcome: string; attempts_left: number }[]>`
        SELECT * FROM app.debtor_check_plan_code(${caseId}::uuid, (SELECT array_agg(decode(h, 'hex')) FROM unnest(${candidates}::text[]) AS h))`;
    });
    switch (row?.outcome) {
      case 'OK':
        return;
      case 'WRONG':
        throw new ApiError(422, 'WRONG_CODE', { attemptsLeft: row.attempts_left });
      case 'CLOSED':
        throw new ApiError(422, 'CODE_CLOSED');
      default:
        throw conflict('NO_CODE');
    }
  }
}
