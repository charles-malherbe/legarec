import { BODACC_REFRESH_MINUTES, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { ActsOnCases, Staff } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { CONFIG, type Config } from '../../platform/config/config';
import { databaseCode } from '../../platform/database/codes';
import { Database } from '../../platform/database/database';
import { conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { CasesService, type StaffActor } from '../cases/cases.service';
import { readServices } from '../settings/services';

type RestoreBody = z.infer<(typeof REQUEST_BODIES)['staff']['POST /cases/:id/insolvency-restore']>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/**
 * The BODACC of the debtor of a case (17/12/2026): « Actualiser », read by the worker (queue `checks`), never in the
 * request; and « Annuler » after « Lever la suspension ». Neither the SIREN nor a name goes into the task or the audit.
 */
@ApiTags('cases')
@Controller('staff/cases/:id')
export class BodaccController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(CasesService) private readonly cases: CasesService,
  ) {}

  /**
   * « Actualiser »: whoever acts on the open case of a company with a SIREN asks the BODACC again for its debtor. 409
   * BODACC_NOT_APPLICABLE for an individual, a sole trader or a company without SIREN; CASE_CLOSED; BODACC_OFF while
   * « BODACC » is off; BODACC_RECENT when it was read less than ten minutes ago. Once in ten minutes per debtor, thirty an
   * hour per colleague.
   */
  @Post('bodacc-refresh')
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async refresh(@Param('id') id: string): Promise<void> {
    const { tx } = this.database;
    if (!UUID.test(id)) throw notFound();
    // Unknown, of someone else, anonymized: as every action on a case.
    await this.cases.acting(id);
    const found = await tx.case.findUnique({
      where: { id },
      select: { closedOn: true, debtorId: true, debtor: { select: { kind: true, siren: true, bodacc: { select: { checkedAt: true, siren: true } } } } },
    });
    if (!found) throw notFound();
    if (found.debtor.kind !== 'COMPANY' || !found.debtor.siren) throw conflict('BODACC_NOT_APPLICABLE');
    if (found.closedOn) throw conflict('CASE_CLOSED');
    if (!(await readServices(tx, this.config.NODE_ENV)).bodacc.active) throw conflict('BODACC_OFF');
    const read = found.debtor.bodacc;
    if (read && read.siren === found.debtor.siren && read.checkedAt.getTime() > Date.now() - BODACC_REFRESH_MINUTES * 60_000) throw conflict('BODACC_RECENT');
    // A public service, asked politely: once in ten minutes per debtor, whoever asks, thirty an hour per colleague.
    await this.limits.take({ name: 'bodacc-debtor', max: 1, seconds: BODACC_REFRESH_MINUTES * 60 }, found.debtorId);
    await this.limits.take({ name: 'bodacc-refresh', max: 30, seconds: 3600 }, (currentActor() as StaffActor).userId);
    await this.outbox.add({ queue: 'checks', name: 'bodacc-debtor', payload: { debtor: found.debtorId } });
    await this.audit.log({ action: 'BODACC_REFRESH_ASKED', entity: { type: 'case', id } });
  }

  /**
   * « Annuler » in the message that follows « Lever la suspension »: the notices the same colleague lifted in the last 15
   * minutes hold the case again, as many as the toast says (409 otherwise). PostgreSQL asks the rights again, writes the
   * history and the audit.
   */
  @Post('insolvency-restore')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async restore(@Param('id') id: string, @Body({ schema: REQUEST_BODIES.staff['POST /cases/:id/insolvency-restore'] }) body: RestoreBody): Promise<void> {
    if (!UUID.test(id)) throw notFound();
    try {
      await this.database.tx.$queryRaw`SELECT app.restore_insolvency(${id}::uuid, ${body.count}::integer) AS restored`;
    } catch (error) {
      if (databaseCode(error) === '42501') throw forbidden();
      throw error;
    }
  }
}
