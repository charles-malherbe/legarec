import {
  billingPdfAsked,
  importDone,
  importReport,
  portalAgreement,
  portalCase,
  portalBilling,
  portalCases,
  portalDashboard,
  portalDocuments,
  portalPayouts,
  portalReports,
  portalStatementQuery,
  statementPdfAsked,
  REQUEST_BODIES,
  uploadedFile,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Partner } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { currentActor } from '../../platform/http/context';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { uploadedType } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { Database } from '../../platform/database/database';
import { askBillingPdf, BILLING_PDFS, takeBillingPdf } from '../remittances/billing-pdf.jobs';
import { AGREEMENT_FILE_NAME, CreditorAgreements } from '../creditors/agreements';
import { ClaimImports } from './imports';
import { payouts } from './payouts';
import { PortalService } from './portal.service';
import { reports } from './reports';
import { statement } from './statement';
import { askStatementPdf, STATEMENT_PDFS, takeStatementPdf } from './statement-pdf';

const bodies = REQUEST_BODIES.partner;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;

/** partenaires.legarec.fr: a creditor and nothing but its own cases. */
@ApiTags('partner')
@Controller('partner/portal')
export class PortalController {
  constructor(
    @Inject(PortalService) private readonly portal: PortalService,
    @Inject(ClaimImports) private readonly imports: ClaimImports,
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(CreditorAgreements) private readonly agreements: CreditorAgreements,
  ) {}

  @Get('dashboard')
  @Partner()
  @ApiOkResponse({ standardSchema: portalDashboard })
  dashboard() {
    return this.portal.dashboard();
  }

  /** Its remittances: those made, and the next one as computed today. */
  @Get('payouts')
  @Partner()
  @ApiOkResponse({ standardSchema: portalPayouts })
  payouts() {
    return payouts(this.database.tx);
  }

  /** The files shared with this creditor, on its own cases. */
  @Get('documents')
  @Partner()
  @ApiOkResponse({ standardSchema: portalDocuments })
  documents() {
    return this.portal.documents();
  }

  /** « Rapports mensuels »: the months whose statement it may download, and from which day (lot P). */
  @Get('reports')
  @Partner()
  @ApiOkResponse({ standardSchema: portalReports })
  reports() {
    return reports(this.database.tx);
  }

  /** « Convention de mandat signée » (question 198): the latest one the firm put, once found clean. */
  @Get('agreement')
  @Partner()
  @ApiOkResponse({ standardSchema: portalAgreement })
  agreement() {
    return this.agreements.partnerView();
  }

  @Get('agreement/file')
  @Partner()
  @ApiOkResponse({ description: 'La convention signée, sous un nom neutre.' })
  async agreementFile() {
    const actor = currentActor() as { creditorId: string };
    const bytes = await this.agreements.partnerFile(actor.creditorId);
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${AGREEMENT_FILE_NAME}"`, length: bytes.byteLength });
  }

  /** A shared document, under a neutral name (question 199). */
  @Get('documents/:id/file')
  @Partner()
  @ApiOkResponse({ description: 'Le fichier, sous un nom neutre.' })
  async file(@Param('id') id: string) {
    const { bytes, type, name } = await this.portal.file(id);
    return new StreamableFile(bytes, { type, disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }

  /** Its cases, payments and remittances between two days, in a CSV file named after the period alone (question 197). */
  @Get('statement')
  @Partner()
  @ApiOkResponse({ description: 'Le relevé de la période, en CSV.' })
  async statement(@Query({ schema: portalStatementQuery }) { from, to }: z.infer<typeof portalStatementQuery>) {
    const { bytes, name } = await statement(this.database.tx, from, to);
    return new StreamableFile(bytes, { type: 'text/csv; charset=utf-8', disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }

  /** The same statement in PDF: written by the worker for the creditor alone, then read once (lot S); with a remittance, its own lines first (lot P). */
  @Post('statement/pdf')
  @Partner()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: statementPdfAsked })
  async askStatementPdf(@Body({ schema: bodies['POST /portal/statement/pdf'] }) { from, to, remittanceId }: In<'POST /portal/statement/pdf'>) {
    const actor = currentActor() as { userId: string; creditorId: string };
    await this.limits.take(STATEMENT_PDFS, actor.userId);
    return askStatementPdf(this.database.tx, this.outbox, actor.creditorId, from, to, remittanceId);
  }

  @Get('statement/pdfs/:id/file')
  @Partner()
  @ApiOkResponse({ description: 'Le relevé de la période, en PDF.' })
  async statementPdf(@Param('id') id: string) {
    const { bytes, name, creditorId, remittance } = await takeStatementPdf(this.database.tx, id);
    await this.audit.log({ action: remittance ? 'REMITTANCE_STATEMENT_DOWNLOADED' : 'STATEMENT_PDF_DOWNLOADED', entity: { type: 'creditor', id: creditorId } });
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }

  /** « Factures et avoirs »: the invoices and credit notes of the firm addressed to this creditor, its own only (lot S). */
  @Get('billing')
  @Partner()
  @ApiOkResponse({ standardSchema: portalBilling })
  async billing(): Promise<z.infer<typeof portalBilling>> {
    const [{ data }] = (await this.database.tx.$queryRaw<{ data: z.infer<typeof portalBilling>['items'] }[]>`SELECT app.partner_billing() AS data`) as [
      { data: z.infer<typeof portalBilling>['items'] },
    ];
    return { items: data };
  }

  /** The PDF of one of its invoices or credit notes: the worker of Facturation writes it; another creditor's is nothing (404). */
  @Post('billing/:id/pdf')
  @Partner()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: billingPdfAsked })
  async askBillingPdf(@Param('id') id: string) {
    await this.limits.take(BILLING_PDFS, (currentActor() as { userId: string }).userId);
    return askBillingPdf(this.database.tx, this.outbox, id);
  }

  @Get('billing/pdfs/:id/file')
  @Partner()
  @ApiOkResponse({ description: 'La facture ou l’avoir en PDF.' })
  async billingPdf(@Param('id') id: string) {
    const { bytes, name, documentId } = await takeBillingPdf(this.database.tx, id);
    await this.audit.log({ action: 'BILLING_PDF_DOWNLOADED', entity: { type: 'billing_document', id: documentId } });
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }

  @Get('cases')
  @Partner()
  @ApiOkResponse({ standardSchema: portalCases })
  cases() {
    return this.portal.cases();
  }

  @Get('cases/:id')
  @Partner()
  @ApiOkResponse({ standardSchema: portalCase })
  detail(@Param('id') id: string) {
    return this.portal.detail(id);
  }

  /** Agreement of the creditor on a long plan (question 86): after the manager, before the debtor. */
  @Post('plans/:id/decision')
  @Partner()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  decide(@Param('id') id: string, @Body({ schema: bodies['POST /portal/plans/:id/decision'] }) { accepted, reason }: In<'POST /portal/plans/:id/decision'>) {
    return this.portal.decide(id, accepted, reason);
  }

  /** A claim opens a case held by nobody: the manager takes it. */
  @Post('claims')
  @Partner()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  deposit(@Body({ schema: bodies['POST /portal/claims'] }) body: In<'POST /portal/claims'>) {
    return this.portal.deposit(body);
  }

  /** The body is the file alone, without its name. */
  @Post('attachments')
  @Partner()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: uploadedFile })
  attach(@Body({ schema: bodies['POST /portal/attachments'] }) bytes: Uint8Array) {
    return this.portal.upload(bytes, uploadedType());
  }

  /** A CSV or Excel file of claims, read line by line: nothing is created before the confirmation. */
  @Post('imports')
  @Partner()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: importReport })
  readImport(@Body({ schema: bodies['POST /portal/imports'] }) bytes: Uint8Array) {
    return this.imports.read(bytes, uploadedType());
  }

  @Post('imports/:id/confirm')
  @Partner()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: importDone })
  confirm(@Param('id') id: string) {
    return this.imports.confirm(id);
  }
}
