import {
  reportComment,
  reportCommentQuery,
  reportsBlocks,
  reportsData,
  reportsExportQuery,
  reportsQuery,
  REQUEST_BODIES,
  statementPdfAsked,
  templateExportOf,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { ApiError, forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { dayOf, moment, startOfDay } from '../../platform/format';
import { exportFile } from '../../platform/http/csv';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { CONFIG, type Config } from '../../platform/config/config';
import { aiSettings } from '../../ai/ai.jobs';
import { readAiSetup } from '../settings/services';
import { reportCommentOutput } from '../../ai/prompts/report-comment';
import { REPORT_COMMENT_FEATURE } from '../../ai/report-comment.jobs';
import { SettingValues } from '../settings/values';
import { Outbox } from '../../platform/queue/outbox';
import { askReportPdf, REPORT_PDFS, takeReportPdf } from './report-pdf';
import { extrasOf, readReportExtras } from './report-extras';
import { readTemplate } from './report-templates';
import { ReportsService } from './reports.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const MONTHS = { month: 1, quarter: 3, year: 12 } as const;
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
    @Inject(CONFIG) private readonly config: Config,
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
  @ApiOkResponse({ description: 'Fichier Excel (ou CSV avec format=csv), sous un nom neutre.' })
  async export(@Query({ schema: reportsExportQuery }) { creditor, period, format, template }: z.infer<typeof reportsExportQuery>) {
    // A template of the firm (17/12/2026): its sheets and columns, from the same figures; unknown or removed: nothing.
    const chosen = template ? await readTemplate(this.database.tx, template) : null;
    if (template && !chosen) throw notFound();
    const data = await this.reports.read(creditor);
    await this.audit.log({ action: 'REPORTS_EXPORTED', ...(creditor === 'all' ? {} : { entity: { type: 'creditor', id: creditor } }) });
    if (!chosen) return exportFile(reportsBlocks(data, period), 'rapports', dayOf(new Date()), format);
    const extras = await readReportExtras(this.database.tx, creditor, period, dayOf(new Date()), data, extrasOf(chosen));
    const { bytes, type, name } = templateExportOf(data, period, chosen, dayOf(new Date()), format, extras);
    return new StreamableFile(Buffer.from(bytes), { type, disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }

  /** « Générer le PDF » (question 272): the figures of the screen for one period, written by the worker for whoever asked. */
  @Post('pdf')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: statementPdfAsked })
  async askPdf(@Body({ schema: bodies['POST /reports/pdf'] }) { creditor, period, template }: In<'POST /reports/pdf'>) {
    await this.limits.take(REPORT_PDFS, (currentActor() as { userId: string }).userId);
    if (creditor !== 'all' && !UUID.test(creditor)) throw notFound();
    // A template of the firm, or the standard report; one the caller cannot read is nothing.
    if (template !== undefined && !(await readTemplate(this.database.tx, template))) throw notFound();
    return askReportPdf(this.database.tx, this.outbox, creditor, period, template ?? null);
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

  /** Set on the server and switched on in Paramètres › Assistant IA: otherwise nothing is offered nor asked. */
  private async commentOn(): Promise<boolean> {
    return !!(await readAiSetup(this.database.tx, this.config.NODE_ENV)) && aiSettings(await SettingValues.read(this.database.tx), REPORT_COMMENT_FEATURE).on;
  }

  /**
   * « Commentaire de la période » (06/12/2026): today's last comment of one's own for this creditor and this period, and how
   * many were tried today; the screen reads it again after asking. Each one sees only their own.
   */
  @Get('ai-comment')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @ApiOkResponse({ standardSchema: reportComment })
  async comment(@Query({ schema: reportCommentQuery }) { creditor, period }: z.infer<typeof reportCommentQuery>): Promise<z.infer<typeof reportComment>> {
    const available = await this.commentOn();
    // Never a proposal for a written report to a creditor (question 313): those have their own card.
    // Nor a proposal of a template (17/12/2026).
    const where = { creditorId: creditor === 'all' ? null : creditor, period, reportId: null, askId: null, createdAt: { gte: startOfDay(dayOf(new Date())) } };
    const { tx } = this.database;
    // Own rows only: PostgreSQL shows nobody the comments of anyone else.
    const [attempts, last] = await Promise.all([
      tx.aiReportComment.count({ where }),
      tx.aiReportComment.findFirst({
        where,
        orderBy: { createdAt: 'desc' },
        select: { id: true, outcome: true, output: true, decision: true, createdAt: true },
      }),
    ]);
    const parsed = reportCommentOutput.safeParse(last?.output);
    return {
      available,
      attempts,
      last: last && {
        id: last.id,
        outcome: last.outcome,
        paragraphs: last.outcome === 'SUGGESTED' && parsed.success ? parsed.data.paragraphs : [],
        decision: last.decision === 'ACCEPTED' || last.decision === 'IGNORED' ? last.decision : 'PENDING',
        made: moment(last.createdAt).replace(' ', ' à '),
      },
    };
  }

  /** Asked of the worker, never here: the figures of one's own screen, as aggregates only. 409 AI_OFF when it is off. */
  @Post('ai-comment')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async askComment(@Body({ schema: bodies['POST /reports/ai-comment'] }) { creditor, period }: In<'POST /reports/ai-comment'>) {
    if (creditor !== 'all' && !UUID.test(creditor)) throw notFound();
    if (creditor !== 'all' && !(await this.database.tx.creditor.findUnique({ where: { id: creditor }, select: { id: true } }))) throw notFound();
    if (!(await this.commentOn())) throw new ApiError(409, 'AI_OFF');
    const by = (currentActor() as { userId: string }).userId;
    // The budget is the firm's: ten an hour per colleague.
    await this.limits.take({ name: 'ai-report-comment', max: 10, seconds: 3600 }, by);
    // A task carries identifiers only: the period as its number of months, no creditor for all of them.
    await this.outbox.add({ queue: 'ai', name: 'report-comment', payload: { ...(creditor === 'all' ? {} : { creditor }), months: MONTHS[period], by } });
  }

  /** Appliquer, Ignorer, or Annuler: one's own proposal only; who and when set by PostgreSQL. */
  @Put('ai-comment/:id')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async decideComment(@Param('id') id: string, @Body({ schema: bodies['PUT /reports/ai-comment/:id'] }) { decision }: In<'PUT /reports/ai-comment/:id'>) {
    if (!UUID.test(id)) throw notFound();
    const { count } = await this.database.tx.aiReportComment.updateMany({
      where: { id, outcome: 'SUGGESTED', reportId: null, askId: null },
      data: { decision },
    });
    if (count !== 1) throw notFound();
  }

  /** A scheduled report, sent by e-mail to members of the team only: the Director and the manager. */
  @Post('scheduled')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @Commits()
  @ApiCreatedResponse({ description: 'Identifiant du rapport programmé.' })
  @ApiUnprocessableEntityResponse({ description: 'INVALID : destinataire qui ne peut pas recevoir de rapport.' })
  async add(@Body({ schema: bodies['POST /reports/scheduled'] }) body: In<'POST /reports/scheduled'>): Promise<{ id: string }> {
    await this.allowed(body.recipients);
    const template = await this.templateOf(body.template);
    const made = await this.database.tx.scheduledReport.create({
      data: { title: body.title, frequency: body.frequency, recipients: body.recipients, templateId: template },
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
    const template = await this.templateOf(body.template);
    await this.update(id, { title: body.title, frequency: body.frequency, recipients: body.recipients, templateId: template });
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

  /** A template of the firm the caller reads (17/12/2026), or the standard report; an unknown one is refused. */
  private async templateOf(template: string | null | undefined): Promise<string | null> {
    if (template === null || template === undefined) return null;
    if (!(await readTemplate(this.database.tx, template))) throw invalid({ field: 'template' });
    return template;
  }

  /** PostgreSQL lets the Director and the manager alone change one; anyone else finds none. */
  private async update(
    id: string,
    data: { title?: string; frequency?: In<'POST /reports/scheduled'>['frequency']; recipients?: string[]; active?: boolean; templateId?: string | null },
  ) {
    if (!(await this.reports.steers())) throw forbidden();
    if (!UUID.test(id)) throw notFound();
    const { count } = await this.database.tx.scheduledReport.updateMany({ where: { id }, data: { ...data, updatedAt: new Date() } });
    if (count !== 1) throw notFound();
  }
}
