import {
  billingData,
  billingPdfAsked,
  billingRecipients,
  billingPeriodDays,
  billingPreview,
  type BillingPreview,
  billingSaved,
  billingStatistics,
  billingStatisticsQuery,
  billingTotals,
  COMMERCIAL_SUBJECTS,
  isOwnTemplate,
  commercialStatus,
  type CommercialRead,
  formatCents,
  type BillingRecipients,
  formatSiren,
  MANUAL_INVOICE_TEMPLATES,
  readContractTerms,
  REQUEST_BODIES,
} from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiConflictResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { StaffOrDelegate } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { firmSigner } from '../settings/signature';
import { conflict, forbidden, invalid } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import type { StaffActor } from '../cases/cases.service';
import { SettingValues } from '../settings/values';
import { TemplateEngine } from '../templates/engine';
import { firmToIssue } from './firm';
import { previewBilling } from './billing-preview';
import { askBillingPdf, BILLING_PDFS, billingFileName, readBillingPrint, takeBillingPdf } from './billing-pdf.jobs';
import { commercialFileName, readCommercialPrint } from './commercial-pdf';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
/** The preview follows what is typed: a long day of it, never a flood. Shared with the credit notes. */
export const BILLING_PREVIEWS: RateLimit = { name: 'billing-previews', max: 1_200, seconds: 3_600 };
type Data = z.infer<typeof billingData>;
interface Read {
  invoices: {
    id: string;
    number: string;
    issuedOn: string;
    dueOn: string | null;
    creditorId: string;
    gross: number;
    left: number;
    settledOn: string | null;
    credited: number;
    labels: string[];
  }[];
  drafts: { id: string; templateId: string; creditorId: string; lines: { label: string; quantity: number; unit_cents: number }[]; updatedAt: string }[];
  nextInvoice: string;
}
/** As `app.billing_statistics` reads them. */
interface Figures {
  invoicedNet: number;
  invoicedGross: number;
  invoices: number;
  invoicedBefore: number;
  creditedNet: number;
  creditNotes: number;
  collected: number;
  settled: number;
  collectedBefore: number;
  delayDays: number | null;
  delayCount: number;
  due: number;
  dueCount: number;
  late: number;
  lateCount: number;
  months: { month: string; invoiced: number; collected: number }[];
  creditors: { id: string; invoiced: number; collected: number; due: number }[];
}
type Line = { label: string; quantity: number; unit_cents: number };
type Prospect = { name: string; address: string; siren: string | null; signer: string };
/** Quotes and contracts (question 299), as `app.commercial_overview` reads them. */
interface Commercial {
  documents: (CommercialRead & {
    id: string;
    templateId: string;
    /** The name of the template of the firm it was written from; null for one of the catalogue. */
    topic: string | null;
    number: string;
    creditorId: string | null;
    client: { name: string; siren: string | null; prospect?: boolean };
    issuedOn: string;
    gross: number | null;
  })[];
  drafts: {
    id: string;
    kind: 'QUOTE' | 'CONTRACT';
    templateId: string;
    creditorId: string | null;
    prospect: Prospect | null;
    lines: Line[];
    terms: { id: string; label: string; value: string }[];
    updatedAt: string;
  }[];
  nextQuote: string;
  nextContract: string;
}
const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

/**
 * The status of an invoice is never written: the credit notes that cite it, the remittance that retained it, or, for one
 * typed by hand, its settlement noted and its due day say it.
 */
function statusOf(invoice: Read['invoices'][number], today: string): Pick<Data['documents'][number], 'status' | 'tone'> {
  if (invoice.settledOn) return invoice.dueOn ? { status: 'Réglée', tone: 'success' } : { status: 'Déduite du reversement', tone: 'success' };
  if (invoice.credited > 0) return invoice.left > 0 ? { status: 'Avoir partiel', tone: 'warning' } : { status: 'Annulée par avoir', tone: 'neutral' };
  if (invoice.dueOn && invoice.dueOn < today && invoice.left > 0) return { status: 'En retard', tone: 'danger' };
  return { status: 'Émise', tone: 'marine' };
}
const linesOf = (lines: { label: string; quantity: number; unitPrice: number }[]) =>
  JSON.stringify(lines.map((line) => ({ label: line.label, quantity: line.quantity, unit_cents: line.unitPrice })));

/**
 * The screen « Facturation »: the invoices the firm really issued, those of the commission made by the remittances and those
 * typed by hand (question 298), with the quotes and the contracts (question 299). The Director, or the manager acting for
 * them, as the credit notes.
 */
@ApiTags('remittances')
@Controller('staff/billing')
@StaffOrDelegate('ADMINISTRATIVE', 'DIRECTOR')
export class BillingController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(TemplateEngine) private readonly engine: TemplateEngine,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: billingData })
  async read(): Promise<Data> {
    const tx = this.database.tx;
    // PostgreSQL checks again who reads, before anything else is fetched.
    const [{ data }] = (await tx.$queryRaw<{ data: Read }[]>`SELECT app.billing_overview() AS data`) as [{ data: Read }];
    const [{ offers }] = (await tx.$queryRaw<{ offers: Commercial }[]>`SELECT app.commercial_overview() AS offers`) as [{ offers: Commercial }];
    const named = [...data.invoices, ...data.drafts, ...offers.drafts].flatMap((item) => (item.creditorId ? [item.creditorId] : []));
    const creditors = await tx.creditor.findMany({
      where: { OR: [{ status: 'ACTIVE' }, { id: { in: [...new Set(named)] } }] },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        legalName: true,
        siren: true,
        status: true,
        address: true,
        postalCode: true,
        city: true,
        contacts: { where: { isMain: true }, select: { name: true, title: true } },
      },
    });
    const byId = new Map(creditors.map((item) => [item.id, item]));
    // « Directeur signataire » of Paramètres › Cabinet (question 378), or else the first Director in office.
    const director = await firmSigner(tx);
    const values = await SettingValues.read(tx);
    const firm = (field: string) => values.text('firm', 'cabinet', field);
    const today = dayOf(new Date());
    return {
      firm: {
        name: firm('name'),
        address: firm('address'),
        phone: firm('phone'),
        email: firm('billingEmail'),
        siren: firm('siren'),
        vat: firm('vat'),
        legalForm: firm('legalForm'),
        rcs: firm('rcs'),
        lateRate: firm('lateRate'),
        signer: director ? `${director.first_name} ${director.last_name}, direction` : '',
      },
      // Whom the firm may bill: its creditors in activity. A prospect is typed on its quote (question 299).
      clients: creditors
        .filter((item) => item.status === 'ACTIVE')
        .map((item) => {
          const [contact] = item.contacts;
          return {
            id: item.id,
            name: item.name,
            legal: item.legalName || item.name,
            siren: item.siren ? formatSiren(item.siren) : '',
            address: [item.address, [item.postalCode, item.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
            signer: contact ? [contact.name, contact.title].filter(Boolean).join(', ') : '',
          };
        }),
      documents: data.invoices
        .map((invoice): Data['documents'][number] => {
          const creditor = byId.get(invoice.creditorId);
          return {
            id: invoice.id,
            type: 'INVOICE' as const,
            number: invoice.number,
            client: creditor?.name ?? '',
            idLine: creditor?.siren ? `SIREN ${formatSiren(creditor.siren)}` : 'SIREN à renseigner',
            subject: [...new Set(invoice.labels)].join(' · '),
            date: invoice.issuedOn,
            amount: invoice.gross,
            duration: null,
            ...statusOf(invoice, today),
            dueOn: invoice.dueOn,
            settledOn: invoice.settledOn,
            left: invoice.left,
            settleable: invoice.dueOn !== null && invoice.settledOn === null && invoice.left > 0,
          };
        })
        .concat(
          offers.documents.map((offer): Data['documents'][number] => {
            const { status, tone, duration, decidable } = commercialStatus(offer, today);
            const prospect = offer.client.prospect === true;
            const siren = offer.client.siren ? `SIREN ${formatSiren(offer.client.siren)}` : '';
            return {
              id: offer.id,
              type: offer.kind,
              number: offer.number,
              client: offer.client.name,
              idLine: prospect ? ['Prospect', siren].filter(Boolean).join(' · ') : siren || 'SIREN à renseigner',
              subject: offer.topic ?? COMMERCIAL_SUBJECTS[offer.templateId] ?? '',
              date: offer.issuedOn,
              amount: offer.kind === 'QUOTE' ? offer.gross : null,
              duration,
              status,
              tone,
              validUntil: offer.validUntil,
              decidable,
              toProspect: prospect,
            };
          }),
        ),
      drafts: data.drafts
        .map((draft): NonNullable<Data['drafts']>[number] => {
          const lines = draft.lines.map((line) => ({ label: line.label, quantity: line.quantity, unitPrice: line.unit_cents }));
          return {
            id: draft.id,
            templateId: draft.templateId,
            clientId: draft.creditorId,
            client: byId.get(draft.creditorId)?.name ?? '',
            lines,
            amount: billingTotals(lines).gross,
            updatedAt: new Date(draft.updatedAt).toISOString(),
          };
        })
        .concat(
          offers.drafts.map((draft): NonNullable<Data['drafts']>[number] => {
            const lines = draft.lines.map((line) => ({ label: line.label, quantity: line.quantity, unitPrice: line.unit_cents }));
            return {
              id: draft.id,
              type: draft.kind,
              templateId: draft.templateId,
              clientId: draft.creditorId,
              client: draft.creditorId ? (byId.get(draft.creditorId)?.name ?? '') : (draft.prospect?.name ?? ''),
              prospect: draft.prospect,
              lines,
              terms: draft.terms,
              amount: draft.kind === 'QUOTE' ? billingTotals(lines).gross : null,
              updatedAt: new Date(draft.updatedAt).toISOString(),
            };
          }),
        ),
      nextNumbers: { INVOICE: data.nextInvoice, QUOTE: offers.nextQuote, CONTRACT: offers.nextContract },
      stats: this.offerStats(offers, today),
    };
  }

  /** « Statistiques »: what was invoiced and settled over a period, against the one before, and what is due today. */
  @Get('statistics')
  @ApiOkResponse({ standardSchema: billingStatistics })
  async statistics(
    @Query({ schema: billingStatisticsQuery }) { period, back }: z.infer<typeof billingStatisticsQuery>,
  ): Promise<z.infer<typeof billingStatistics>> {
    const tx = this.database.tx;
    const days = billingPeriodDays(period, back, dayOf(new Date()));
    const [{ data }] = (await tx.$queryRaw<{ data: Figures }[]>`
      SELECT app.billing_statistics(${days.from}::date, ${days.to}::date, ${days.previousFrom}::date, ${days.previousTo}::date) AS data`) as [
      { data: Figures },
    ];
    const named = await tx.creditor.findMany({ where: { id: { in: data.creditors.map((item) => item.id) } }, select: { id: true, name: true } });
    const names = new Map(named.map((item) => [item.id, item.name]));
    return {
      from: days.from,
      to: days.to,
      label: days.label,
      inLabel: days.inLabel,
      previousLabel: days.previousLabel,
      invoiced: { net: data.invoicedNet, gross: data.invoicedGross, count: data.invoices, previous: data.invoicedBefore },
      collected: { amount: data.collected, count: data.settled, previous: data.collectedBefore },
      creditNotes: { net: data.creditedNet, count: data.creditNotes },
      due: { amount: data.due, count: data.dueCount },
      late: { amount: data.late, count: data.lateCount },
      delay: { days: data.delayDays, count: data.delayCount },
      months: data.months,
      creditors: data.creditors.map((item) => ({ ...item, name: names.get(item.id) ?? '' })),
    };
  }

  /**
   * « Créer depuis un modèle › Facture » (question 298): saved as a draft, its author's alone and without a number; or issued,
   * numbered in the series of the remittances' invoices, due in 30 days, immutable. A commission is invoiced by its remittance
   * only (409 COMMISSION_BY_REMITTANCE); a quote or a contract goes to `createOffer` (question 299). A refusal
   * rolls the transaction back: nothing is kept under the Idempotency-Key, and a retry goes through the guard again.
   */
  @Post()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: billingSaved })
  @ApiConflictResponse({ description: 'COMMISSION_BY_REMITTANCE, FIRM_INCOMPLETE, CHANGED' })
  async create(@Body({ schema: bodies['POST /billing'] }) body: In<'POST /billing'>): Promise<z.infer<typeof billingSaved>> {
    const { tx } = this.database;
    // Who acts first, as PostgreSQL knows it: a delegation claimed and not held learns nothing, not even this refusal.
    const [{ allowed }] = (await tx.$queryRaw<{ allowed: boolean }[]>`SELECT app.acts_as_director('ADMINISTRATIVE') AS allowed`) as [{ allowed: boolean }];
    if (!allowed) throw forbidden();
    if (body.type !== 'INVOICE') return this.createOffer(body);
    if (!body.clientId) throw invalid();
    // One of the firm (24/12/2026): PostgreSQL checks that it writes invoices and that a version is in service.
    if (!(MANUAL_INVOICE_TEMPLATES as readonly string[]).includes(body.templateId) && !isOwnTemplate(body.templateId))
      throw conflict('COMMISSION_BY_REMITTANCE');
    const draftId = body.draftId ?? null;
    if (body.draft) {
      const [{ id }] = (await tx.$queryRaw<{ id: string }[]>`
        SELECT app.save_invoice_draft(${draftId}::uuid, ${body.templateId}, ${body.clientId}::uuid, ${linesOf(body.lines)}::jsonb) AS id`) as [{ id: string }];
      return { id, number: null };
    }
    // The total confirmed is required: nothing is numbered on a total no one saw.
    if (body.expectedGross === undefined) throw conflict('CHANGED');
    const firm = firmToIssue(await SettingValues.read(tx));
    const [made] = await tx.$queryRaw<{ id: string; number: string }[]>`
      SELECT invoice AS id, invoice_number AS number FROM app.issue_invoice(${draftId}::uuid, ${body.templateId}, ${body.clientId}::uuid,
        ${linesOf(body.lines)}::jsonb, ${body.expectedGross}::bigint, ${JSON.stringify(firm)}::jsonb)`;
    return made!;
  }

  /**
   * The document as it would be issued now (27/12/2026): the template in service, the firm and the client, written by what
   * writes its PDF. Nothing is kept nor numbered. PostgreSQL says who acts, as for the issuance.
   */
  @Post('preview')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: billingPreview })
  async preview(@Body({ schema: bodies['POST /billing/preview'] }) body: In<'POST /billing/preview'>): Promise<BillingPreview> {
    const { tx } = this.database;
    const [{ allowed }] = (await tx.$queryRaw<{ allowed: boolean }[]>`SELECT app.acts_as_director('ADMINISTRATIVE') AS allowed`) as [{ allowed: boolean }];
    if (!allowed) throw forbidden();
    await this.limits.take(BILLING_PREVIEWS, (currentActor() as StaffActor).userId);
    return previewBilling(tx, this.engine, body, dayOf(new Date()));
  }

  /** « Supprimer » a draft of invoice, quote or contract: its author's only; another's, or none, is not found. */
  @Delete('drafts/:id')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async removeDraft(@Param('id') id: string) {
    await this.database.tx.$executeRaw`SELECT app.delete_billing_draft(${id}::uuid)`;
  }

  /**
   * The answer of the client, noted by hand once (question 299; no electronic signature): a quote accepted within its
   * validity, or refused; a contract signed, the day of its second signature. 409 CHANGED when it was noted already.
   */
  @Post(':id/decision')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'CHANGED' })
  async decide(@Param('id') id: string, @Body({ schema: bodies['POST /billing/:id/decision'] }) body: In<'POST /billing/:id/decision'>) {
    await this.database.tx.$executeRaw`SELECT app.decide_commercial(${id}::uuid, ${body.decision}, ${body.decidedOn}::date)`;
  }

  /**
   * A quote or a contract (question 299): saved as a draft, its author's alone; or issued, numbered in its own series (DE-,
   * CT-), the client and the firm kept with it, immutable. A quote to a creditor or to a prospect, its total with tax as
   * confirmed; a contract to a creditor, its dates read from its terms.
   */
  private async createOffer(body: In<'POST /billing'>): Promise<z.infer<typeof billingSaved>> {
    const { tx } = this.database;
    const quote = body.type === 'QUOTE';
    const prospect = body.prospect ?? null;
    const lines = quote ? linesOf(body.lines) : '[]';
    const terms = quote ? '[]' : JSON.stringify(body.terms);
    const draftId = body.draftId ?? null;
    if (body.draft) {
      const [{ id }] = (await tx.$queryRaw<{ id: string }[]>`
        SELECT app.save_commercial_draft(${draftId}::uuid, ${body.type}, ${body.templateId}, ${body.clientId}::uuid,
          ${prospect && JSON.stringify(prospect)}::jsonb, ${lines}::jsonb, ${terms}::jsonb) AS id`) as [{ id: string }];
      return { id, number: null };
    }
    const dates = quote ? null : readContractTerms(body.terms);
    if (!quote && !dates) throw invalid({ field: 'terms' });
    if (quote && body.expectedGross === undefined) throw conflict('CHANGED');
    const firm = firmToIssue(await SettingValues.read(tx));
    const [made] = await tx.$queryRaw<{ id: string; number: string }[]>`
      SELECT document AS id, document_number AS number FROM app.issue_commercial(${draftId}::uuid, ${body.type}, ${body.templateId},
        ${body.clientId}::uuid, ${prospect && JSON.stringify(prospect)}::jsonb, ${lines}::jsonb, ${terms}::jsonb, ${dates?.startsOn ?? null}::date,
        ${dates?.termMonths ?? null}::integer, ${dates?.renewable ?? null}::boolean, ${dates?.noticeMonths ?? null}::integer,
        ${quote ? (body.expectedGross ?? null) : null}::bigint, ${JSON.stringify(firm)}::jsonb)`;
    return made!;
  }

  /** « Devis en attente » and « Contrats » of the header, from the statuses the list shows. */
  private offerStats(offers: Commercial, today: string) {
    const read = offers.documents.map((offer) => ({ offer, ...commercialStatus(offer, today) }));
    const waiting = read.filter((item) => item.offer.kind === 'QUOTE' && item.status === 'En attente');
    const contracts = read.filter((item) => item.offer.kind === 'CONTRACT');
    const count = (status: string) => contracts.filter((item) => item.status === status).length;
    const active = count('Signé') + count('À renouveler');
    return [
      {
        label: 'Devis en attente',
        value: `${waiting.length} · ${formatCents(
          waiting.reduce((sum, item) => sum + (item.offer.gross ?? 0), 0),
          { decimals: 'never' },
        )}`,
        sub: 'réponse du client à noter',
        ...(waiting.length > 0 ? { tone: 'warning' as const } : {}),
      },
      {
        label: 'Contrats',
        value: plural(active, 'actif', 'actifs'),
        sub: `${count('À renouveler')} à renouveler, ${count('En attente de signature')} à signer`,
      },
    ];
  }

  /**
   * « Marquer réglée » an invoice typed by hand: the day and the way (cheque or transfer), for what is still due on it as
   * confirmed (409 CHANGED otherwise, or when it is settled already). A commission is settled by its remittance.
   */
  @Post(':id/settlement')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'CHANGED' })
  async settle(@Param('id') id: string, @Body({ schema: bodies['POST /billing/:id/settlement'] }) body: In<'POST /billing/:id/settlement'>) {
    await this.database.tx.$executeRaw`
      SELECT app.settle_invoice(${id}::uuid, ${body.paidOn}::date, ${body.method}::payment_method, ${body.expectedLeft}::bigint)`;
  }

  /**
   * « PDF » of an invoice or a credit note: the worker writes it, as the preview of a template. PostgreSQL checks who reads
   * the billing, then that the document exists (404); one's former requests are removed: one at most for each colleague.
   */
  @Post(':id/pdf')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: billingPdfAsked })
  async askPdf(@Param('id') id: string): Promise<{ id: string }> {
    await this.limits.take(BILLING_PDFS, (currentActor() as StaffActor).userId);
    return askBillingPdf(this.database.tx, this.outbox, id, true);
  }

  /** « Envoyer » an invoice or a credit note (V3): the contacts of its creditor, the main one first, and the name of its file. */
  @Get(':id/recipients')
  @ApiOkResponse({ standardSchema: billingRecipients })
  async recipients(@Param('id') id: string): Promise<BillingRecipients> {
    const { tx } = this.database;
    // A quote or a contract (question 300): to its creditor; a quote to a prospect has no contact here.
    const offer = await readCommercialPrint(tx, id);
    if (offer && !offer.creditorId) return { number: offer.number, fileName: commercialFileName(offer), contacts: [] };
    const print = offer
      ? { number: offer.number, fileName: commercialFileName(offer) }
      : await readBillingPrint(tx, id).then((read) => ({ number: read.number, fileName: billingFileName(read) }));
    const [{ creditor }] = (await tx.$queryRaw<{ creditor: string }[]>`SELECT app.billing_creditor(${id}::uuid) AS creditor`) as [{ creditor: string }];
    const contacts = await tx.creditorContact.findMany({
      where: { creditorId: creditor },
      select: { name: true, email: true, isMain: true },
      orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
    });
    return {
      number: print.number,
      fileName: print.fileName,
      contacts: contacts.map((item) => ({ name: item.name, email: item.email, main: item.isMain })),
    };
  }

  /** The PDF once written, under a name without anyone's name; 409 while the worker writes it. Each download is audited. */
  @Get('pdfs/:id/file')
  @ApiOkResponse({ description: 'La facture ou l’avoir en PDF.' })
  async pdfFile(@Param('id') id: string) {
    const { tx } = this.database;
    // Who reads first, as PostgreSQL knows it: a delegation claimed and not held learns nothing, not even that a file exists.
    const [{ allowed }] = (await tx.$queryRaw<{ allowed: boolean }[]>`SELECT app.acts_as_director('ADMINISTRATIVE') AS allowed`) as [{ allowed: boolean }];
    if (!allowed) throw forbidden();
    const { bytes, name, documentId, commercial } = await takeBillingPdf(tx, id, true);
    await this.audit.log({ action: 'BILLING_PDF_DOWNLOADED', entity: { type: commercial ? 'commercial_document' : 'billing_document', id: documentId } });
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }
}
