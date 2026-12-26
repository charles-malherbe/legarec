import {
  administersOffice,
  filterPlans,
  interestRates,
  planSignatureProof,
  planSimulation,
  planProposed,
  plansBlocks,
  plansData,
  plansExportQuery,
  REQUEST_BODIES,
  type PlanProposed,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { ActsOnCases, Staff, StaffOrOfficeDelegate } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { exportFile } from '../../platform/http/csv';
import { dayOf } from '../../platform/format';
import type { StaffActor } from '../cases/cases.service';
import { CasesService } from '../cases/cases.service';
import { SendingsService } from '../reminders/sendings.service';
import { Ledgers } from './ledger';
import { PlanSignatureProofs } from './plan-signatures';
import { Plans } from './plans';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const me = () => currentActor() as StaffActor;
// Question 410: the delegated Developer acts on the cases he reads for the Director.
const WithCases = ActsOnCases;

/** Cheques and transfers typed by hand, on the cases one acts on. */
@ApiTags('payments')
@Controller('staff/cases/:id/payments')
export class PaymentsController {
  constructor(
    @Inject(CasesService) private readonly cases: CasesService,
    @Inject(Ledgers) private readonly ledgers: Ledgers,
  ) {}

  @Post()
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async record(@Param('id') id: string, @Body({ schema: bodies['POST /cases/:id/payments'] }) body: In<'POST /cases/:id/payments'>) {
    await this.cases.acting(id);
    await this.ledgers.record(id, body);
  }

  @Put(':paymentId')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async change(
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
    @Body({ schema: bodies['PUT /cases/:id/payments/:paymentId'] }) { status, reason, version }: In<'PUT /cases/:id/payments/:paymentId'>,
  ) {
    await this.cases.acting(id);
    await this.ledgers.change(id, paymentId, status, reason ?? '', version);
  }
}

@ApiTags('payment-plans')
@Controller('staff/payment-plans')
export class PlansController {
  constructor(
    @Inject(Plans) private readonly plans: Plans,
    @Inject(SendingsService) private readonly sendings: SendingsService,
    @Inject(PlanSignatureProofs) private readonly proofs: PlanSignatureProofs,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  @Get()
  @WithCases()
  @ApiOkResponse({ standardSchema: plansData })
  list() {
    return this.plans.list(me());
  }

  /**
   * « Exporter » (17/12/2026): the plans of the list with its filters, as an Excel file (or CSV), written in the audit log.
   * The search stays in the body, never in the URL.
   */
  @Post('export')
  @WithCases()
  @HttpCode(200)
  @ApiOkResponse({ description: 'Fichier Excel (ou CSV avec format=csv), sous un nom neutre.' })
  async export(
    @Body({ schema: bodies['POST /payment-plans/export'] }) { query }: In<'POST /payment-plans/export'>,
    @Query({ schema: plansExportQuery }) filters: z.infer<typeof plansExportQuery>,
  ) {
    const today = dayOf(new Date());
    const shown = filterPlans((await this.plans.list(me(), today)).plans, { ...filters, query }, today);
    await this.audit.log({ action: 'PLANS_EXPORTED', params: { count: shown.length } });
    return exportFile(plansBlocks(shown), 'echeanciers', today, filters.format);
  }

  @Get('simulation/:id')
  @WithCases()
  @ApiOkResponse({ standardSchema: planSimulation })
  simulation(@Param('id') id: string) {
    return this.plans.simulation(id);
  }

  /** Proposed, the debtor is told by e-mail at once when it may sign (26/12/2026); the answer says whether it left. */
  @Post()
  @WithCases()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: planProposed })
  async create(@Body({ schema: bodies['POST /payment-plans'] }) body: In<'POST /payment-plans'>) {
    return this.told(body.caseId, await this.plans.create(body));
  }

  private async told(caseId: string, proposed: boolean): Promise<PlanProposed> {
    return { notice: proposed ? ((await this.sendings.noticeOfPlan(caseId)) ?? 'SENT') : null };
  }

  /** « Modifier le plan » (17/12/2026): a new version that replaces the open one, never beside it. */
  @Post(':id/revision')
  @WithCases()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: planProposed })
  async revise(@Param('id') id: string, @Body({ schema: bodies['POST /payment-plans/:id/revision'] }) body: In<'POST /payment-plans/:id/revision'>) {
    const { caseId, proposed } = await this.plans.revise(id, body);
    return this.told(caseId, proposed);
  }

  /** « Annuler le plan » (17/12/2026): whoever acts on the case, with a reason; PostgreSQL checks it again. */
  @Post(':id/cancellation')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  cancel(@Param('id') id: string, @Body({ schema: bodies['POST /payment-plans/:id/cancellation'] }) body: In<'POST /payment-plans/:id/cancellation'>) {
    return this.plans.cancel(id, body);
  }

  /** « Supprimer » a plan never signed (19/12/2026): whoever acts on the case; PostgreSQL checks it again. */
  @Post(':id/deletion')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  discard(@Param('id') id: string, @Body({ schema: bodies['POST /payment-plans/:id/deletion'] }) body: In<'POST /payment-plans/:id/deletion'>) {
    return this.plans.discard(id, body);
  }

  /** The manager only (question 86): PostgreSQL checks it again. */
  @Put('requests/:id')
  @Staff('COLLECTION_MANAGER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  decide(@Param('id') id: string, @Body({ schema: bodies['PUT /payment-plans/requests/:id'] }) body: In<'PUT /payment-plans/requests/:id'>) {
    return this.plans.decide(id, body.decision, body.reason, body.version);
  }

  /** « Vérifier la signature » (question 449): the proof of a plan signed by its debtor, its seal and fingerprint checked again. */
  @Get(':id/signature')
  @WithCases()
  @ApiOkResponse({ standardSchema: planSignatureProof })
  signature(@Param('id') id: string) {
    return this.proofs.proof(id);
  }

  /** « Rappeler l’échéance » (question 221): one e-mail for the next installment, on the colleague's request. */
  @Post(':id/reminder')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  remind(@Param('id') id: string, @Body({ schema: bodies['POST /payment-plans/:id/reminder'] }) body: In<'POST /payment-plans/:id/reminder'>) {
    return this.sendings.remindInstallment(id, body);
  }
}

/** Rates of each semester (question 75): read by the team, typed by the Director or the manager on their behalf. */
@ApiTags('interest-rates')
@Controller('staff/interest-rates')
export class InterestRatesController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  @Get()
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER', 'DEVELOPER')
  @ApiOkResponse({ standardSchema: interestRates })
  async list(): Promise<z.infer<typeof interestRates>> {
    const { tx } = this.database;
    const rows = await tx.interestRate.findMany({ orderBy: [{ validFrom: 'desc' }, { kind: 'asc' }] });
    const people = new Map(
      (await tx.user.findMany({ where: { id: { in: rows.map((row) => row.enteredBy) } }, select: { id: true, firstName: true, lastName: true } })).map(
        (user) => [user.id, `${user.firstName} ${user.lastName}`],
      ),
    );
    const actor = me();
    return {
      items: rows.map((row) => ({
        kind: row.kind,
        validFrom: row.validFrom.toISOString().slice(0, 10),
        rateBp: row.rateBp,
        enteredBy: people.get(row.enteredBy) ?? '',
        updatedAt: row.updatedAt.toISOString(),
      })),
      canEdit: administersOffice({ role: actor.role, activeDelegations: [...actor.delegations], userId: actor.userId }),
    };
  }

  @Put()
  @StaffOrOfficeDelegate(['ADMINISTRATIVE'], 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async save(@Body({ schema: bodies['PUT /interest-rates'] }) { kind, validFrom, rateBp, expected }: In<'PUT /interest-rates'>) {
    await this.database.tx
      .$executeRaw`SELECT app.save_interest_rate(${kind}::interest_rate_kind, ${validFrom}::date, ${rateBp}::integer, ${expected}::integer)`;
    await this.audit.log({ action: kind === 'ECB' ? 'ECB_RATE_SAVED' : 'LEGAL_RATE_SAVED', params: { day: validFrom } });
  }

  /** A rate typed by mistake: the semester has no rate any more, and no interest until one is typed. */
  @Post('removal')
  @StaffOrOfficeDelegate(['ADMINISTRATIVE'], 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@Body({ schema: bodies['POST /interest-rates/removal'] }) { kind, validFrom, expected }: In<'POST /interest-rates/removal'>) {
    await this.database.tx.$executeRaw`SELECT app.remove_interest_rate(${kind}::interest_rate_kind, ${validFrom}::date, ${expected}::integer)`;
    await this.audit.log({ action: kind === 'ECB' ? 'ECB_RATE_REMOVED' : 'LEGAL_RATE_REMOVED', params: { day: validFrom } });
  }
}
