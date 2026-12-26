import {
  companyName,
  creditorPath,
  fullName,
  INVOICE_STATE_LABELS,
  OPEN_PAGE,
  openAccount,
  openCase,
  openCases,
  type openCaseSearch,
  REQUEST_BODIES,
  openCreditor,
  openCreditors,
  openFiguresOfDay,
  caseSearchQuery,
  type CaseListItem,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Open } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database } from '../../platform/database/database';
import { ApiError, notFound, unauthorized } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import type { StaffActor } from '../account/account.service';
import { CasesService } from '../cases/cases.service';
import { CreditorsService } from '../creditors/creditors.service';
import { DashboardService } from '../dashboard/dashboard.service';

const me = () => currentActor() as StaffActor & { apiKey: string };
/** What is not read by this key does not exist for it. */
const orNotFound = (error: unknown): never => {
  throw error instanceof ApiError && error.getStatus() === 403 ? notFound() : error;
};
const caseItem = (item: CaseListItem) => ({
  id: item.id,
  reference: item.reference,
  debtor: item.identifier === 'Particulier' ? fullName(item.name) : companyName(item.name),
  identifier: item.identifier,
  creditorId: item.creditorId,
  creditor: companyName(item.creditor),
  status: item.status,
  statusLabel: item.statusLabel,
  principalLeft: item.amount,
  daysLate: item.daysLate,
  officer: item.officer && fullName(item.officer),
});

/**
 * What a tool of the firm reads with an API key (26/12/2026). The summaries and the descriptions are those of the public
 * documentation (`/docs`). The same data the Espace shows to whoever made the key, PostgreSQL filtering them by their
 * rights; never an access code, an IBAN, a phone number, an e-mail address nor a note, and nothing is changed.
 */
@ApiTags('open')
@Controller('open')
@Open()
export class OpenController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(CasesService) private readonly cases: CasesService,
    @Inject(CreditorsService) private readonly creditors: CreditorsService,
    @Inject(DashboardService) private readonly dashboard: DashboardService,
  ) {}

  @Get('account')
  @ApiOperation({ summary: 'Vérifier sa clé', description: 'Répond avec le nom de la clé et son dernier jour de validité. À appeler en premier.' })
  @ApiOkResponse({ standardSchema: openAccount })
  async account(): Promise<z.infer<typeof openAccount>> {
    const { apiKey, userId } = me();
    const key = await this.database.tx.apiKey.findFirst({ where: { id: apiKey, revokedAt: null }, select: { name: true, expiresAt: true } });
    const person = await this.database.tx.user.findFirst({ where: { id: userId }, select: { firstName: true, lastName: true } });
    // Revoked between its check and now: nobody.
    if (!key || !person) throw unauthorized();
    return { firm: 'Legarec', key: key.name, expires: dayOf(key.expiresAt), owner: fullName(`${person.firstName} ${person.lastName}`) };
  }

  @Post('cases/search')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Chercher des dossiers',
    description: 'La recherche voyage dans le corps de la requête, jamais dans l’adresse : un nom ne doit pas rester dans un journal.',
  })
  @ApiOkResponse({ standardSchema: openCases })
  async search(
    @Body({ schema: REQUEST_BODIES.open['POST /cases/search'] }) { query, creditorId, page }: z.infer<typeof openCaseSearch>,
  ): Promise<z.infer<typeof openCases>> {
    const filters = caseSearchQuery.parse({ creditor: creditorId ?? 'all' });
    const found = await this.cases.search(query, filters, page * OPEN_PAGE);
    return { total: found.total, page, pages: Math.ceil(found.total / OPEN_PAGE), items: found.items.slice((page - 1) * OPEN_PAGE).map(caseItem) };
  }

  @Get('cases/:id')
  @ApiOperation({
    summary: 'Lire un dossier',
    description: 'Le dossier, ses montants et ses factures. Chaque lecture est notée dans le journal d’audit du cabinet.',
  })
  @ApiOkResponse({ standardSchema: openCase })
  async case(@Param('id') id: string): Promise<z.infer<typeof openCase>> {
    const data = await this.cases.detail(me(), id).catch(orNotFound);
    await this.audit.log({ action: 'API_KEY_CASE_READ', entity: { type: 'case', id: data.id } });
    return {
      ...caseItem(data),
      creditorRef: data.creditorRef,
      amounts: data.totals,
      invoices: data.invoices.map((invoice) => ({
        id: invoice.id,
        number: invoice.number,
        issued: invoice.issued,
        due: invoice.due,
        state: INVOICE_STATE_LABELS[invoice.state],
        daysLate: invoice.figures.left > 0 ? invoice.daysLate : 0,
        amounts: invoice.figures,
      })),
      url: `${this.config.STAFF_PORTAL_URL}/debiteurs/${data.path}`,
    };
  }

  @Get('creditors')
  @ApiOperation({ summary: 'Lister les créanciers', description: 'Tous les créanciers actifs, avec leurs chiffres.' })
  @ApiOkResponse({ standardSchema: openCreditors })
  async creditorList(): Promise<z.infer<typeof openCreditors>> {
    return { items: (await this.creditors.list()).map((item) => this.creditorItem(item)) };
  }

  @Get('creditors/:id')
  @ApiOperation({ summary: 'Lire un créancier', description: 'Le créancier, ses chiffres et la date de son mandat.' })
  @ApiOkResponse({ standardSchema: openCreditor })
  async creditor(@Param('id') id: string): Promise<z.infer<typeof openCreditor>> {
    const data = await this.creditors.detail(me(), id).catch(orNotFound);
    return { ...this.creditorItem(data), mandateSince: data.mandateSince, url: `${this.config.STAFF_PORTAL_URL}/creanciers/${creditorPath(data)}` };
  }

  @Get('figures')
  @ApiOperation({ summary: 'Lire les chiffres du jour', description: 'Les chiffres du tableau de bord du cabinet.' })
  @ApiOkResponse({ standardSchema: openFiguresOfDay })
  async figures(): Promise<z.infer<typeof openFiguresOfDay>> {
    const { role, userId } = me();
    const data = await this.dashboard.read(role, userId, 'all');
    return {
      date: data.date,
      outstanding: data.outstanding,
      debtors: data.debtors,
      invoices: data.invoices,
      overdue30: data.overdue30,
      recoveredWeek: data.periods.week.recovered,
      recoveredMonth: data.periods.month.recovered,
      recoveredYear: data.periods.year.recovered,
    };
  }

  private creditorItem(item: { id: string; name: string; siren: string; debtors: number; invoices: number; outstanding: number; recovered: number }) {
    const { id, name, siren, debtors, invoices, outstanding, recovered } = item;
    return { id, name: companyName(name), siren, debtors, invoices, outstanding, recovered };
  }
}
