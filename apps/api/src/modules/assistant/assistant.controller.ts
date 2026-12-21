import {
  assistantCase,
  assistantCreditor,
  assistantDashboard,
  assistantSearch,
  assistantWhoami,
  companyName,
  creditorPath,
  formatCents,
  formatDate,
  fullName,
  INVOICE_STATE_LABELS,
  invoiceReferenceText,
  ROLE_LABELS,
  type AssistantCase,
  type AssistantCreditor,
  type AssistantDashboard,
} from '@legarec/contracts';
import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Assistant } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database } from '../../platform/database/database';
import { notFound, unauthorized } from '../../platform/errors/api-error';
import { currentActor } from '../../platform/http/context';
import type { StaffActor } from '../account/account.service';
import { CasesService } from '../cases/cases.service';
import { CreditorsService } from '../creditors/creditors.service';
import { DashboardService } from '../dashboard/dashboard.service';

const me = () => currentActor() as StaffActor;
/** To the euro in a list, with its cents in a case: as the Espace writes them. */
const euros = (cents: number, decimals: 'never' | 'always' = 'always') => formatCents(cents, { decimals });
const HITS = 8;
const HISTORY = 10;
const searchQuery = z.object({ q: z.string().trim().min(2).max(100) });
const SCOPES = { GLOBAL: 'Chiffres du cabinet', TEAM: 'Votre équipe', PERSONAL: 'Vos dossiers' } as const;

/**
 * What Claude reads by MCP (21/12/2026), with the personal token of a member of the team: the same data the Espace shows to
 * this member (PostgreSQL filters them by their rights), as short facts. Never an access code, an IBAN, a phone number, an
 * e-mail address nor a note; nothing is changed. Each reading of a case or of a creditor is written in the audit log.
 */
@ApiTags('assistant')
@Controller('assistant')
@Assistant()
export class AssistantController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(CasesService) private readonly cases: CasesService,
    @Inject(CreditorsService) private readonly creditors: CreditorsService,
    @Inject(DashboardService) private readonly dashboard: DashboardService,
  ) {}

  @Get('whoami')
  @ApiOkResponse({ standardSchema: assistantWhoami })
  async whoami(): Promise<z.infer<typeof assistantWhoami>> {
    const found = await this.database.tx.user.findFirst({ where: { id: me().userId }, select: { firstName: true, lastName: true } });
    if (!found) throw unauthorized();
    return { name: fullName(`${found.firstName} ${found.lastName}`), role: ROLE_LABELS[me().role], firm: 'Legarec' };
  }

  /** Debtors, creditors and invoices this member reads; the text stays out of the audit log, as in the search of the Espace. */
  @Get('search')
  @ApiOkResponse({ standardSchema: assistantSearch })
  async search(@Query({ schema: searchQuery }) { q }: z.infer<typeof searchQuery>): Promise<z.infer<typeof assistantSearch>> {
    const debtors = await this.cases.named(q, HITS);
    const creditors = await this.creditors.named(q, HITS);
    const invoices = await this.cases.invoicesNamed(q, HITS);
    return {
      hits: [
        ...debtors.map((item) => ({
          kind: 'DEBTOR' as const,
          key: item.id,
          title: item.identifier === 'Particulier' ? fullName(item.name) : companyName(item.name),
          detail: [item.reference, item.identifier, companyName(item.creditor), euros(item.amount, 'never'), item.statusLabel].join(' · '),
        })),
        ...creditors.map((item) => ({
          kind: 'CREDITOR' as const,
          key: item.id,
          title: companyName(item.name),
          detail: [item.siren && `SIREN ${item.siren}`, `${item.debtors} débiteur${item.debtors > 1 ? 's' : ''}`].filter(Boolean).join(' · '),
        })),
        ...invoices.map((item) => ({
          kind: 'INVOICE' as const,
          key: item.case_id,
          title: item.number,
          detail: [invoiceReferenceText(item.reference), companyName(item.debtor), companyName(item.creditor), `${euros(Number(item.left))} restant`].join(
            ' · ',
          ),
        })),
      ],
    };
  }

  @Get('cases/:key')
  @ApiOkResponse({ standardSchema: assistantCase })
  async case(@Param('key') key: string): Promise<AssistantCase> {
    const data = await this.cases.detail(me(), key);
    await this.audit.log({ action: 'ASSISTANT_CASE_READ', entity: { type: 'case', id: data.id } });
    const name = data.isIndividual ? fullName(data.name) : companyName(data.name);
    return {
      key: data.id,
      debtor: name,
      identifier: data.identifier,
      reference: data.reference,
      creditor: companyName(data.creditor),
      status: data.daysLate === null ? data.statusLabel : `${data.statusLabel} · ${data.daysLate} j de retard`,
      officer: data.officer ? fullName(data.officer) : 'Sans gestionnaire',
      facts: [
        { label: 'Total à payer', value: euros(data.totals.total) },
        { label: 'Déjà payé', value: euros(data.totals.paid) },
        { label: 'Reste à payer', value: euros(data.totals.left) },
        { label: 'Dont principal', value: euros(data.principal) },
        { label: 'Intérêts', value: euros(data.interest) },
        { label: 'Frais', value: euros(data.fees) },
        { label: 'Relances envoyées', value: `${data.remindersSent} sur ${data.remindersTotal}` },
        { label: 'Prochaine action', value: data.nextAction ? `${data.nextAction}${data.nextDate ? ` · ${data.nextDate}` : ''}` : 'Aucune' },
        { label: 'Référence chez le créancier', value: data.creditorRef || '—' },
      ],
      invoices: data.invoices.map((invoice) => ({
        number: invoice.number,
        reference: invoiceReferenceText(invoice.reference),
        due: formatDate(invoice.due),
        daysLate: invoice.figures.left > 0 ? invoice.daysLate : 0,
        left: euros(invoice.figures.left),
        state: INVOICE_STATE_LABELS[invoice.state],
      })),
      history: data.history.slice(0, HISTORY).map((entry) => ({ date: entry.date, title: entry.title })),
      url: `${this.config.STAFF_PORTAL_URL}/debiteurs/${data.path}`,
    };
  }

  @Get('creditors/:key')
  @ApiOkResponse({ standardSchema: assistantCreditor })
  async creditor(@Param('key') key: string): Promise<AssistantCreditor> {
    const data = await this.creditors.detail(me(), key).catch((error: unknown) => {
      throw error instanceof Error && 'status' in error && error.status === 403 ? notFound() : error;
    });
    await this.audit.log({ action: 'ASSISTANT_CREDITOR_READ', entity: { type: 'creditor', id: data.id } });
    return {
      key: data.id,
      name: companyName(data.name),
      siren: data.siren,
      facts: [
        { label: 'Débiteurs', value: String(data.debtors) },
        { label: 'Factures impayées', value: String(data.invoices) },
        { label: 'Encours confié', value: euros(data.outstanding, 'never') },
        { label: 'Recouvré', value: euros(data.recovered, 'never') },
        { label: 'Taux de recouvrement', value: `${data.rate} %` },
        { label: 'Gestionnaire du créancier', value: data.ownerName || '—' },
        { label: 'Mandat signé le', value: formatDate(data.mandateSince) },
      ],
      mandate: data.mandateTerms,
      debtors: data.portfolio.slice(0, 25).map((debtor) => ({
        key: debtor.id,
        name: debtor.identifier === 'Particulier' ? fullName(debtor.name) : companyName(debtor.name),
        invoices: debtor.invoices.length,
        owed: euros(debtor.amount, 'never'),
        daysLate: debtor.daysLate,
        status: debtor.statusLabel,
      })),
      url: `${this.config.STAFF_PORTAL_URL}/creanciers/${creditorPath(data)}`,
    };
  }

  @Get('dashboard')
  @ApiOkResponse({ standardSchema: assistantDashboard })
  async board(): Promise<AssistantDashboard> {
    const actor = me();
    const data = await this.dashboard.read(actor.role, actor.userId, 'all');
    return {
      scope: SCOPES[data.scope],
      date: formatDate(data.date),
      facts: [
        { label: 'Encours', value: euros(data.outstanding, 'never') },
        { label: 'Débiteurs', value: String(data.debtors) },
        { label: 'Factures', value: String(data.invoices) },
        { label: 'En retard de plus de 30 jours', value: euros(data.overdue30, 'never') },
        { label: 'Recouvré cette semaine', value: euros(data.periods.week.recovered, 'never') },
        { label: 'Recouvré ce mois', value: euros(data.periods.month.recovered, 'never') },
        { label: 'Recouvré cette année', value: euros(data.periods.year.recovered, 'never') },
        { label: 'Délai moyen de paiement', value: `${data.dsoDays} jours` },
        ...(data.depositsWaiting === null ? [] : [{ label: 'Dépôts de créanciers à valider', value: String(data.depositsWaiting) }]),
      ],
      priorities: data.priorities.filter((item) => !item.done).map((item) => `${item.title} · ${item.meta}`),
      topDebtors: data.topDebtors.map((item) => ({ name: companyName(item.name), owed: euros(item.amount, 'never') })),
    };
  }
}
