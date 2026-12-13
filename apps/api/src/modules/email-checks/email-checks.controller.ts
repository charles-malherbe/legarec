import { emailChecksState, emailChecksToRun, hasDelegation, REQUEST_BODIES, type EmailChecksState } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { ActsOnCases, Staff, StaffOrOfficeDelegate } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database, type Transaction } from '../../platform/database/database';
import { conflict, notFound } from '../../platform/errors/api-error';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { CasesService, type StaffActor } from '../cases/cases.service';
import { readServices, type EmailChecksSetup } from '../settings/services';
import { monthOf } from './email-checks.jobs';
import { checksOpen } from './verdicts';

const body = REQUEST_BODIES.staff['POST /email-checks'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** The verifications of the month (Paris), as they are recorded: what was used, and whether Hunter.io said it was all. */
const monthNow = (tx: Transaction) => tx.emailCheckMonth.findUnique({ where: { month: monthOf(new Date()) }, select: { used: true, exhaustedAt: true } });

/**
 * The e-mail addresses of the debtors checked by Hunter.io (13/12/2026): asked here, checked by the worker (queue
 * `checks`), never in the request. Nothing typed by anyone and no address goes into the task or the audit.
 */
@ApiTags('email-checks')
@Controller('staff')
export class EmailChecksController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(CasesService) private readonly cases: CasesService,
  ) {}

  private async setup(): Promise<EmailChecksSetup> {
    return (await readServices(this.database.tx, this.config.NODE_ENV)).emailChecks;
  }

  /**
   * « Vérifier l'adresse », beside an e-mail address on the page of a case: by whoever acts on the case. 409 CHANGED for an
   * address set aside meanwhile; CASE_CLOSED for a closed case; EMAIL_CHECKS_OFF in production while the mode says
   * « Simulée », or « Production » without the key; EMAIL_CHECKS_SPENT when the month has no verification left.
   */
  @Post('cases/:id/coordinates/:coordinateId/check')
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async check(@Param('id') id: string, @Param('coordinateId') coordinateId: string): Promise<void> {
    const { tx } = this.database;
    if (!UUID.test(id) || !UUID.test(coordinateId)) throw notFound();
    // Unknown, of someone else, anonymized: as every action on a case.
    await this.cases.acting(id);
    const contact = await tx.caseContact.findFirst({
      where: { id: coordinateId, caseId: id, kind: 'EMAIL' },
      select: { status: true, case: { select: { closedOn: true } } },
    });
    if (!contact) throw notFound();
    if (contact.status === 'INVALID') throw conflict('CHANGED');
    // Nothing is sent any more for a closed case: its addresses are not worth a credit.
    if (contact.case.closedOn) throw conflict('CASE_CLOSED');
    const setup = await this.setup();
    if (!(await checksOpen(tx, setup))) throw conflict('EMAIL_CHECKS_OFF');
    const month = await monthNow(tx);
    if (month?.exhaustedAt || (month?.used ?? 0) >= setup.monthly) throw conflict('EMAIL_CHECKS_SPENT');
    // The credits are the firm's: thirty an hour per colleague.
    await this.limits.take({ name: 'email-check', max: 30, seconds: 3600 }, (currentActor() as StaffActor).userId);
    await this.outbox.add({ queue: 'checks', name: 'verify-email', payload: { contact: coordinateId, case: id } });
    await this.audit.log({ action: 'EMAIL_CHECK_ASKED', entity: { type: 'case', id } });
  }

  /** Paramètres techniques › Vérification des e-mails: the verifications of the month and the addresses never checked. */
  @Get('email-checks')
  @Staff('DIRECTOR', 'DEVELOPER')
  @ApiOkResponse({ standardSchema: emailChecksState })
  async state(): Promise<EmailChecksState> {
    const { tx } = this.database;
    const actor = currentActor() as StaffActor;
    const setup = await this.setup();
    const month = await monthNow(tx);
    // A number, counted by PostgreSQL: the Developer reads no case.
    const [row] = await tx.$queryRaw<{ count: number }[]>`SELECT app.unchecked_emails() AS count`;
    return {
      mode: setup.real ? ((await checksOpen(tx, setup)) ? 'REAL' : 'NO_KEY') : setup.active ? 'SIMULATED' : 'OFF',
      monthly: setup.monthly,
      used: month?.used ?? 0,
      exhausted: Boolean(month?.exhaustedAt),
      unchecked: row?.count ?? 0,
      canRun: actor.role === 'DIRECTOR' || hasDelegation({ role: actor.role, activeDelegations: [...actor.delegations], userId: actor.userId }, 'TECHNICAL'),
    };
  }

  /**
   * « Vérifier les adresses existantes », once: the addresses never checked, within what the month has left. `count` is the
   * number the confirmation announced: 409 CHANGED when it is no longer the one the API finds.
   */
  @Post('email-checks')
  @StaffOrOfficeDelegate(['TECHNICAL'], 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async run(@Body({ schema: body }) { count }: z.infer<typeof body>): Promise<void> {
    const state = await this.state();
    if (state.mode === 'OFF' || state.mode === 'NO_KEY') throw conflict('EMAIL_CHECKS_OFF');
    if (emailChecksToRun(state) !== count) throw conflict('CHANGED');
    await this.limits.take({ name: 'email-checks', max: 10, seconds: 3600 }, (currentActor() as StaffActor).userId);
    await this.outbox.add({ queue: 'checks', name: 'verify-emails', payload: { count } });
    await this.audit.log({ action: 'EMAIL_CHECKS_BATCH', params: { count } });
  }
}
