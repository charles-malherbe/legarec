import {
  billingData,
  billingPdfAsked,
  billingRecipients,
  billingSaved,
  billingTotals,
  formatCents,
  type BillingRecipients,
  formatSiren,
  MANUAL_INVOICE_TEMPLATES,
  REQUEST_BODIES,
} from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, StreamableFile } from '@nestjs/common';
import { ApiConflictResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { StaffOrDelegate } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { conflict, forbidden } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import type { StaffActor } from '../cases/cases.service';
import { SettingValues } from '../settings/values';
import { firmToIssue } from './firm';
import { askBillingPdf, BILLING_PDFS, billingFileName, readBillingPrint, takeBillingPdf } from './billing-pdf.jobs';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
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
  yearNet: number;
  yearCount: number;
  monthNet: number;
  monthCount: number;
  dueGross: number;
  dueCount: number;
}
const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;
const paris = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: 'Europe/Paris' }).format(new Date());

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
 * typed by hand (question 298). The Director, or the manager acting for them, as the credit notes. Quotes and contracts have
 * no table yet (questions 195 and 196): none is listed, none is created.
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
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: billingData })
  async read(): Promise<Data> {
    const tx = this.database.tx;
    // PostgreSQL checks again who reads, before anything else is fetched.
    const [{ data }] = (await tx.$queryRaw<{ data: Read }[]>`SELECT app.billing_overview() AS data`) as [{ data: Read }];
    const creditors = await tx.creditor.findMany({
      where: { OR: [{ status: 'ACTIVE' }, { id: { in: [...new Set([...data.invoices, ...data.drafts].map((item) => item.creditorId))] } }] },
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
    const director = await tx.user.findFirst({ where: { role: 'DIRECTOR', status: 'ACTIVE' }, select: { firstName: true, lastName: true } });
    const values = await SettingValues.read(tx);
    const firm = (field: string) => values.text('firm', 'cabinet', field);
    const year = paris({ year: 'numeric' });
    const today = dayOf(new Date());
    return {
      firm: {
        name: firm('name'),
        address: firm('address'),
        phone: firm('phone'),
        siren: firm('siren'),
        vat: firm('vat'),
        signer: director ? `${director.firstName} ${director.lastName}, direction` : '',
      },
      // Whom the firm may bill: its creditors in activity. A prospect has no record (question 196).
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
      documents: data.invoices.map((invoice) => {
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
          left: invoice.left,
          settleable: invoice.dueOn !== null && invoice.settledOn === null && invoice.left > 0,
        };
      }),
      drafts: data.drafts.map((draft) => {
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
      }),
      nextNumbers: { INVOICE: data.nextInvoice },
      stats: [
        {
          label: `Facturé en ${year}`,
          value: `${formatCents(data.yearNet, { decimals: 'never' })} HT`,
          sub: `${plural(data.yearCount, 'facture', 'factures')}, avoirs déduits`,
        },
        {
          label: `Facturé en ${paris({ month: 'long' })}`,
          value: `${formatCents(data.monthNet, { decimals: 'never' })} HT`,
          sub: `${plural(data.monthCount, 'facture', 'factures')}, avoirs déduits`,
        },
        {
          label: 'À encaisser',
          value: formatCents(data.dueGross, { decimals: 'never' }),
          sub: plural(data.dueCount, 'facture non réglée', 'factures non réglées'),
          ...(data.dueCount > 0 ? { tone: 'warning' as const } : {}),
        },
      ],
    };
  }

  /**
   * « Créer depuis un modèle › Facture » (question 298): saved as a draft, its author's alone and without a number; or issued,
   * numbered in the series of the remittances' invoices, due in 30 days, immutable. A commission is invoiced by its remittance
   * only (409 COMMISSION_BY_REMITTANCE); quotes and contracts wait for questions 195 and 196 (409 NOT_AVAILABLE). A refusal
   * rolls the transaction back: nothing is kept under the Idempotency-Key, and a retry goes through the guard again.
   */
  @Post()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: billingSaved })
  @ApiConflictResponse({ description: 'NOT_AVAILABLE, COMMISSION_BY_REMITTANCE, FIRM_INCOMPLETE, CHANGED' })
  async create(@Body({ schema: bodies['POST /billing'] }) body: In<'POST /billing'>): Promise<z.infer<typeof billingSaved>> {
    const { tx } = this.database;
    // Who acts first, as PostgreSQL knows it: a delegation claimed and not held learns nothing, not even this refusal.
    const [{ allowed }] = (await tx.$queryRaw<{ allowed: boolean }[]>`SELECT app.acts_as_director('ADMINISTRATIVE') AS allowed`) as [{ allowed: boolean }];
    if (!allowed) throw forbidden();
    if (body.type !== 'INVOICE') throw conflict('NOT_AVAILABLE', { type: body.type });
    if (!(MANUAL_INVOICE_TEMPLATES as readonly string[]).includes(body.templateId)) throw conflict('COMMISSION_BY_REMITTANCE');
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

  /** « Supprimer » a draft of invoice: its author's only; another's, or none, is not found. */
  @Delete('drafts/:id')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async removeDraft(@Param('id') id: string) {
    await this.database.tx.$executeRaw`SELECT app.delete_invoice_draft(${id}::uuid)`;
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
    return askBillingPdf(this.database.tx, this.outbox, id);
  }

  /** « Envoyer » an invoice or a credit note (V3): the contacts of its creditor, the main one first, and the name of its file. */
  @Get(':id/recipients')
  @ApiOkResponse({ standardSchema: billingRecipients })
  async recipients(@Param('id') id: string): Promise<BillingRecipients> {
    const { tx } = this.database;
    const print = await readBillingPrint(tx, id);
    const [{ creditor }] = (await tx.$queryRaw<{ creditor: string }[]>`SELECT app.billing_creditor(${id}::uuid) AS creditor`) as [{ creditor: string }];
    const contacts = await tx.creditorContact.findMany({
      where: { creditorId: creditor },
      select: { name: true, email: true, isMain: true },
      orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
    });
    return {
      number: print.number,
      fileName: billingFileName(print),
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
    const { bytes, name, documentId } = await takeBillingPdf(tx, id);
    await this.audit.log({ action: 'BILLING_PDF_DOWNLOADED', entity: { type: 'billing_document', id: documentId } });
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }
}
