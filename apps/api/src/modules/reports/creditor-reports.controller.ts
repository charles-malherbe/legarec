import { creditorReport, creditorReportQuery, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import type { z } from 'zod';
import { CREDITOR_REPORT_FEATURE } from '../../ai/creditor-report.jobs';
import { aiSettings } from '../../ai/ai.jobs';
import { creditorReportOutput } from '../../ai/prompts/creditor-report';
import { StaffOrDelegate } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database } from '../../platform/database/database';
import { ApiError, conflict, forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { dayOf, moment } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { readAiSetup } from '../settings/services';
import { SettingValues } from '../settings/values';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
type Answer = z.infer<typeof creditorReport>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const EMPTY = { synthesis: '', actions: '', attention: '', recommendations: '' };
/** How far back a report may be written: the last two years of ended months. */
const MONTHS_BACK = 24;

/**
 * « Rapport rédigé au créancier » (question 313, 07/12/2026): four written parts of an ended month, pre-written by the
 * assistant on request, read, changed and sent by the Director, or by the Responsable du recouvrement under the
 * administrative delegation (question 431, 11/12/2026), never by the Developer. Sent, they join the monthly report of that
 * month in the creditor's space, and never change again. PostgreSQL lets no one else read or write a draft.
 */
@ApiTags('reports')
@Controller('staff/creditor-reports')
@StaffOrDelegate('ADMINISTRATIVE', 'DIRECTOR')
export class CreditorReportsController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** An ended month of the last two years, and a creditor that exists: otherwise nothing. The Developer never writes one. */
  private async month(creditor: string, month: string): Promise<Date> {
    if ((currentActor() as { role?: string }).role === 'DEVELOPER') throw forbidden();
    const today = dayOf(new Date()).slice(0, 7);
    const [year, number] = today.split('-').map(Number) as [number, number];
    const oldest = new Date(Date.UTC(year, number - 1 - MONTHS_BACK, 1)).toISOString().slice(0, 7);
    if (!UUID.test(creditor) || month >= today || month < oldest) throw notFound();
    if (!(await this.database.tx.creditor.findUnique({ where: { id: creditor }, select: { id: true } }))) throw notFound();
    return new Date(`${month}-01T00:00:00Z`);
  }

  private async aiOn(): Promise<boolean> {
    return !!(await readAiSetup(this.database.tx, this.config.NODE_ENV)) && aiSettings(await SettingValues.read(this.database.tx), CREDITOR_REPORT_FEATURE).on;
  }

  /** The draft or the report sent, and one's last proposal of the assistant for it. */
  @Get()
  @ApiOkResponse({ standardSchema: creditorReport })
  async read(@Query({ schema: creditorReportQuery }) { creditor, month }: z.infer<typeof creditorReportQuery>): Promise<Answer> {
    const first = await this.month(creditor, month);
    const { tx } = this.database;
    const report = await tx.creditorReport.findUnique({
      where: { creditorId_month: { creditorId: creditor, month: first } },
      select: { id: true, status: true, version: true, synthesis: true, actions: true, attention: true, recommendations: true, sentAt: true },
    });
    const available = await this.aiOn();
    if (!report) return { available, status: 'DRAFT', version: 0, parts: EMPTY, sent: null, attempts: 0, last: null };
    // Own rows only: PostgreSQL shows nobody the proposals of anyone else.
    const [attempts, last] = await Promise.all([
      tx.aiReportComment.count({ where: { reportId: report.id } }),
      tx.aiReportComment.findFirst({
        where: { reportId: report.id },
        orderBy: { createdAt: 'desc' },
        select: { id: true, outcome: true, output: true, decision: true, createdAt: true },
      }),
    ]);
    const parsed = creditorReportOutput.safeParse(last?.output);
    return {
      available,
      status: report.status === 'SENT' ? 'SENT' : 'DRAFT',
      version: report.version,
      parts: { synthesis: report.synthesis, actions: report.actions, attention: report.attention, recommendations: report.recommendations },
      sent: report.sentAt ? moment(report.sentAt).replace(' ', ' à ') : null,
      attempts,
      last: last && {
        id: last.id,
        outcome: last.outcome,
        parts: last.outcome === 'SUGGESTED' && parsed.success ? parsed.data : null,
        decision: last.decision === 'ACCEPTED' || last.decision === 'IGNORED' ? last.decision : 'PENDING',
        made: moment(last.createdAt).replace(' ', ' à '),
      },
    };
  }

  /** The draft, kept as typed: nothing leaves. A report sent no longer changes (409). */
  @Put()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'ALREADY_SENT' })
  async save(@Body({ schema: bodies['PUT /creditor-reports'] }) { creditor, month, ...parts }: In<'PUT /creditor-reports'>) {
    const first = await this.month(creditor, month);
    await this.draftOf(creditor, first, parts);
  }

  /** The draft of the month, made if need be, and changed with `parts`; refused once sent. */
  private async draftOf(creditor: string, month: Date, parts?: typeof EMPTY): Promise<string> {
    const { tx } = this.database;
    const found = await tx.creditorReport.findUnique({ where: { creditorId_month: { creditorId: creditor, month } }, select: { id: true, status: true } });
    if (found?.status === 'SENT') throw conflict('ALREADY_SENT');
    if (!found) return (await tx.creditorReport.create({ data: { creditorId: creditor, month, ...parts }, select: { id: true } })).id;
    if (parts) await tx.creditorReport.updateMany({ where: { id: found.id, status: 'DRAFT' }, data: parts });
    return found.id;
  }

  /** Asked of the worker, never here: the month in figures, without a name. 409 AI_OFF when it is off. */
  @Post('ai')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'AI_OFF, ALREADY_SENT' })
  async ask(@Body({ schema: bodies['POST /creditor-reports/ai'] }) { creditor, month }: In<'POST /creditor-reports/ai'>) {
    const first = await this.month(creditor, month);
    if (!(await this.aiOn())) throw new ApiError(409, 'AI_OFF');
    const by = (currentActor() as { userId: string }).userId;
    // The budget is the firm's: ten an hour per Director.
    await this.limits.take({ name: 'ai-creditor-report', max: 10, seconds: 3600 }, by);
    const report = await this.draftOf(creditor, first);
    await this.outbox.add({ queue: 'ai', name: 'creditor-report', payload: { report, by } });
  }

  /** Appliquer, Ignorer, or Annuler: one's own proposal only; who and when set by PostgreSQL. */
  @Put('ai/:id')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async decide(@Param('id') id: string, @Body({ schema: bodies['PUT /creditor-reports/ai/:id'] }) { decision }: In<'PUT /creditor-reports/ai/:id'>) {
    if ((currentActor() as { role?: string }).role === 'DEVELOPER') throw forbidden();
    if (!UUID.test(id)) throw notFound();
    const { count } = await this.database.tx.aiReportComment.updateMany({ where: { id, outcome: 'SUGGESTED', reportId: { not: null } }, data: { decision } });
    if (count !== 1) throw notFound();
  }

  /**
   * « Envoyer au créancier », after its confirmation: the text confirmed (`version`, 409 CHANGED otherwise), with its
   * synthesis (422). Sent, it joins the monthly report of the creditor's space, announced to its accounts by e-mail
   * (question 430); written in the audit log.
   */
  @Post('send')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'CHANGED, ALREADY_SENT' })
  @ApiUnprocessableEntityResponse({ description: 'INVALID : synthèse vide.' })
  async send(@Body({ schema: bodies['POST /creditor-reports/send'] }) { creditor, month, version }: In<'POST /creditor-reports/send'>) {
    const first = await this.month(creditor, month);
    const { tx } = this.database;
    const report = await tx.creditorReport.findUnique({
      where: { creditorId_month: { creditorId: creditor, month: first } },
      select: { id: true, status: true, version: true, synthesis: true },
    });
    if (!report) throw notFound();
    if (report.status === 'SENT') throw conflict('ALREADY_SENT');
    if (report.version !== version) throw conflict('CHANGED');
    if (!report.synthesis.trim()) throw invalid({ field: 'synthesis' });
    const { count } = await tx.creditorReport.updateMany({ where: { id: report.id, status: 'DRAFT', version }, data: { status: 'SENT' } });
    if (count !== 1) throw conflict('CHANGED');
    // « Votre rapport mensuel est disponible » to each active account of the creditor (question 430), sent by the worker.
    await tx.$queryRaw`SELECT app.queue_written_report_notices(${report.id}::uuid) AS queued`;
    await this.audit.log({ action: 'CREDITOR_REPORT_SENT', entity: { type: 'creditor', id: creditor } });
  }
}
