import { exportFileName, reportsCsv, reportsData, reportsExportQuery, reportsQuery, REQUEST_BODIES, statementPdfAsked } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { csvFile } from '../../platform/http/csv';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { askReportPdf, REPORT_PDFS, takeReportPdf } from './report-pdf';
import { ReportsService } from './reports.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** The Developer reads no case: no figure of the portfolio for them. */
@ApiTags('reports')
@Controller('staff/reports')
export class ReportsController {
  constructor(
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  @Get()
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @ApiOkResponse({ standardSchema: reportsData })
  read(@Query({ schema: reportsQuery }) { creditor }: z.infer<typeof reportsQuery>) {
    return this.reports.read(creditor);
  }

  /** The figures of the screen for one period, as the same person reads them: a CSV, written in the audit log. */
  @Get('export')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @ApiOkResponse({ description: 'Fichier CSV, sous un nom neutre.' })
  async export(@Query({ schema: reportsExportQuery }) { creditor, period }: z.infer<typeof reportsExportQuery>) {
    const data = await this.reports.read(creditor);
    await this.audit.log({ action: 'REPORTS_EXPORTED', ...(creditor === 'all' ? {} : { entity: { type: 'creditor', id: creditor } }) });
    return csvFile(reportsCsv(data, period), exportFileName('rapports', dayOf(new Date())));
  }

  /** « Générer le PDF » (question 272): the figures of the screen for one period, written by the worker for whoever asked. */
  @Post('pdf')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: statementPdfAsked })
  async askPdf(@Body({ schema: bodies['POST /reports/pdf'] }) { creditor, period }: In<'POST /reports/pdf'>) {
    await this.limits.take(REPORT_PDFS, (currentActor() as { userId: string }).userId);
    if (creditor !== 'all' && !UUID.test(creditor)) throw notFound();
    return askReportPdf(this.database.tx, this.outbox, creditor, period);
  }

  /** The PDF once written, read once under a neutral name; 409 while the worker writes it. Each download audited. */
  @Get('pdfs/:id/file')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @ApiOkResponse({ description: 'Les rapports de la période, en PDF.' })
  async pdfFile(@Param('id') id: string) {
    if (!UUID.test(id)) throw notFound();
    const { bytes, name, creditorId } = await takeReportPdf(this.database.tx, id);
    await this.audit.log({ action: 'REPORT_PDF_DOWNLOADED', ...(creditorId ? { entity: { type: 'creditor', id: creditorId } } : {}) });
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }

  /** A scheduled report, sent by e-mail to members of the team only: the Director and the manager. */
  @Post('scheduled')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @Commits()
  @ApiCreatedResponse({ description: 'Identifiant du rapport programmé.' })
  @ApiUnprocessableEntityResponse({ description: 'INVALID : destinataire qui ne peut pas recevoir de rapport.' })
  async add(@Body({ schema: bodies['POST /reports/scheduled'] }) body: In<'POST /reports/scheduled'>): Promise<{ id: string }> {
    await this.allowed(body.recipients);
    const made = await this.database.tx.scheduledReport.create({
      data: { title: body.title, frequency: body.frequency, recipients: body.recipients },
      select: { id: true },
    });
    await this.audit.log({ action: 'SCHEDULED_REPORT_ADDED', entity: { type: 'scheduled_report', id: made.id }, params: { count: body.recipients.length } });
    return made;
  }

  /** Its title, frequency and recipients. */
  @Put('scheduled/:id/settings')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  @ApiUnprocessableEntityResponse({ description: 'INVALID : destinataire qui ne peut pas recevoir de rapport.' })
  async change(@Param('id') id: string, @Body({ schema: bodies['PUT /reports/scheduled/:id/settings'] }) body: In<'PUT /reports/scheduled/:id/settings'>) {
    await this.allowed(body.recipients);
    await this.update(id, { title: body.title, frequency: body.frequency, recipients: body.recipients });
    await this.audit.log({ action: 'SCHEDULED_REPORT_CHANGED', entity: { type: 'scheduled_report', id }, params: { count: body.recipients.length } });
  }

  /** Switched on or off; the screen offers to undo it. */
  @Put('scheduled/:id')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async toggle(@Param('id') id: string, @Body({ schema: bodies['PUT /reports/scheduled/:id'] }) { active }: In<'PUT /reports/scheduled/:id'>) {
    await this.update(id, { active });
    await this.audit.log({ action: 'SCHEDULED_REPORT_SWITCHED', entity: { type: 'scheduled_report', id } });
  }

  /** The role as PostgreSQL knows it, then each recipient: an active member of the team who reads figures of the portfolio. */
  private async allowed(recipients: string[]) {
    if (!(await this.reports.steers())) throw forbidden();
    const known = new Set((await this.reports.recipients()).map((item) => item.id));
    if (recipients.some((id) => !known.has(id))) throw invalid({ field: 'recipients' });
  }

  /** PostgreSQL lets the Director and the manager alone change one; anyone else finds none. */
  private async update(id: string, data: { title?: string; frequency?: In<'POST /reports/scheduled'>['frequency']; recipients?: string[]; active?: boolean }) {
    if (!(await this.reports.steers())) throw forbidden();
    if (!UUID.test(id)) throw notFound();
    const { count } = await this.database.tx.scheduledReport.updateMany({ where: { id }, data: { ...data, updatedAt: new Date() } });
    if (count !== 1) throw notFound();
  }
}
