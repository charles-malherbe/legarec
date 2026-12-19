import {
  REPORT_TEMPLATES_MAX,
  reportTemplateAsked,
  reportTemplateBody,
  reportTemplateProposal,
  reportTemplatesData,
  reportTemplateSuggestion,
  REQUEST_BODIES,
} from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { aiSettings } from '../../ai/ai.jobs';
import { REPORT_TEMPLATE_FEATURE } from '../../ai/report-template.jobs';
import { Staff } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { CONFIG, type Config } from '../../platform/config/config';
import { databaseCode } from '../../platform/database/codes';
import { Database } from '../../platform/database/database';
import { ApiError, conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { dayOf, moment } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { readAiSetup } from '../settings/services';
import { SettingValues } from '../settings/values';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** Who may change or remove any template; a Gestionnaire, their own (as PostgreSQL decides it). */
const STEERING = ['DIRECTOR', 'DEVELOPER', 'COLLECTION_MANAGER'];

/**
 * Templates of the reports (17/12/2026): the parts of the PDF and the sheets of the Excel file of Rapports, built from the
 * closed catalogue of `packages/contracts`. The firm's: read and added by whoever reads the reports, changed or removed by
 * its author, the Director or the manager; each change audited without its text. The assistant proposes one from a
 * sentence; nothing is saved without a click.
 */
@ApiTags('reports')
@Controller('staff/report-templates')
@Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
export class ReportTemplatesController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** Set on the server and « Modèles de rapport » on in Paramètres › Assistant IA. */
  private async aiOn(): Promise<boolean> {
    return !!(await readAiSetup(this.database.tx, this.config.NODE_ENV)) && aiSettings(await SettingValues.read(this.database.tx), REPORT_TEMPLATE_FEATURE).on;
  }

  /** The role and the person as PostgreSQL knows them. */
  private async me(): Promise<{ role: string; id: string }> {
    const [row] = await this.database.tx.$queryRaw<
      { role: string | null; id: string | null }[]
    >`SELECT app.staff_role()::text AS role, app.user_id()::text AS id`;
    return { role: row?.role ?? '', id: row?.id ?? '' };
  }

  @Get()
  @ApiOkResponse({ standardSchema: reportTemplatesData })
  async list(): Promise<z.infer<typeof reportTemplatesData>> {
    const { tx } = this.database;
    const me = await this.me();
    const rows = await tx.reportTemplate.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, period: true, sections: true, sheets: true, createdBy: true, updatedBy: true, updatedAt: true },
    });
    const authors = await tx.user.findMany({
      where: { id: { in: [...new Set(rows.map((row) => row.updatedBy))] } },
      select: { id: true, firstName: true, lastName: true },
    });
    const names = new Map(authors.map((item) => [item.id, `${item.firstName} ${item.lastName}`]));
    return {
      ai: await this.aiOn(),
      templates: rows.flatMap((row) => {
        const parsed = reportTemplateBody.safeParse(row);
        if (!parsed.success) return [];
        const [year, month, day] = dayOf(row.updatedAt).split('-');
        return [
          {
            ...parsed.data,
            id: row.id,
            updatedBy: names.get(row.updatedBy) ?? 'Un collaborateur',
            updated: `${day}/${month}/${year}`,
            editable: STEERING.includes(me.role) || row.createdBy === me.id,
          },
        ];
      }),
    };
  }

  /** « Enregistrer le modèle »: thirty at most for the firm. */
  @Post()
  @Commits()
  @ApiCreatedResponse({ standardSchema: reportTemplateAsked })
  @ApiConflictResponse({ description: 'TOO_MANY : trente modèles au plus.' })
  async add(@Body({ schema: bodies['POST /report-templates'] }) body: In<'POST /report-templates'>): Promise<{ id: string }> {
    const { tx } = this.database;
    if ((await tx.reportTemplate.count()) >= REPORT_TEMPLATES_MAX) throw conflict('TOO_MANY');
    const made = await tx.reportTemplate.create({
      data: { name: body.name, period: body.period, sections: body.sections, sheets: body.sheets },
      select: { id: true },
    });
    await this.audit.log({ action: 'REPORT_TEMPLATE_ADDED', entity: { type: 'report_template', id: made.id } });
    return made;
  }

  @Put(':id')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async change(@Param('id') id: string, @Body({ schema: bodies['PUT /report-templates/:id'] }) body: In<'PUT /report-templates/:id'>) {
    await this.writable(id);
    const { count } = await this.database.tx.reportTemplate.updateMany({
      where: { id },
      data: { name: body.name, period: body.period, sections: body.sections, sheets: body.sheets },
    });
    if (count !== 1) throw forbidden();
    await this.audit.log({ action: 'REPORT_TEMPLATE_CHANGED', entity: { type: 'report_template', id } });
  }

  /** Confirmed on the screen. A template that a scheduled report uses stays (409 IN_USE). */
  @Delete(':id')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  @ApiConflictResponse({ description: 'IN_USE : un rapport programmé l’utilise.' })
  async remove(@Param('id') id: string) {
    await this.writable(id);
    let count: number;
    try {
      ({ count } = await this.database.tx.reportTemplate.deleteMany({ where: { id } }));
    } catch (error) {
      if (databaseCode(error) === '23503' || databaseCode(error) === 'P2003') throw conflict('IN_USE');
      throw error;
    }
    if (count !== 1) throw forbidden();
    await this.audit.log({ action: 'REPORT_TEMPLATE_REMOVED', entity: { type: 'report_template', id } });
  }

  /** Known to the caller (404 otherwise), and theirs to change (403 otherwise; PostgreSQL decides again). */
  private async writable(id: string) {
    if (!UUID.test(id)) throw notFound();
    const found = await this.database.tx.reportTemplate.findUnique({ where: { id }, select: { createdBy: true } });
    if (!found) throw notFound();
    const me = await this.me();
    if (!STEERING.includes(me.role) && found.createdBy !== me.id) throw forbidden();
  }

  /**
   * « Créer un modèle avec l’IA »: the sentence is kept until the worker reads it; the task carries identifiers only.
   * 409 AI_OFF when the assistant is off; ten an hour per colleague. Asking again forgets one's previous request.
   */
  @Post('ai')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: reportTemplateAsked })
  @ApiConflictResponse({ description: 'AI_OFF' })
  async ask(@Body({ schema: bodies['POST /report-templates/ai'] }) { request }: In<'POST /report-templates/ai'>): Promise<{ id: string }> {
    if (!(await this.aiOn())) throw new ApiError(409, 'AI_OFF');
    const by = (currentActor() as { userId: string }).userId;
    await this.limits.take({ name: 'ai-report-template', max: 10, seconds: 3600 }, by);
    const { tx } = this.database;
    await tx.reportTemplateAsk.deleteMany({});
    const made = await tx.reportTemplateAsk.create({ data: { request }, select: { id: true } });
    await this.outbox.add({ queue: 'ai', name: 'report-template', payload: { ask: made.id, by } });
    return made;
  }

  /** One's own proposal: waiting while the request is there, the proposal once written; nothing of anyone else. */
  @Get('ai/:id')
  @ApiOkResponse({ standardSchema: reportTemplateSuggestion })
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async suggestion(@Param('id') id: string): Promise<z.infer<typeof reportTemplateSuggestion>> {
    if (!UUID.test(id)) throw notFound();
    const { tx } = this.database;
    const last = await tx.aiReportComment.findFirst({
      where: { askId: id },
      select: { outcome: true, output: true, decision: true, createdAt: true },
    });
    if (!last) {
      if ((await tx.reportTemplateAsk.count({ where: { id } })) === 1) return { waiting: true, last: null };
      throw notFound();
    }
    const parsed = reportTemplateProposal.safeParse(last.output);
    const proposal = last.outcome === 'SUGGESTED' && parsed.success ? parsed.data : null;
    return {
      waiting: false,
      last: {
        outcome: last.outcome,
        template: proposal && { name: proposal.name, period: proposal.period, sections: proposal.sections, sheets: proposal.sheets },
        unavailable: proposal?.unavailable ?? [],
        decision: last.decision === 'ACCEPTED' || last.decision === 'IGNORED' ? last.decision : 'PENDING',
        made: moment(last.createdAt).replace(' ', ' à '),
      },
    };
  }

  /** Appliquer, Ignorer, or Annuler: one's own proposal only; who and when set by PostgreSQL. */
  @Put('ai/:id')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async decide(@Param('id') id: string, @Body({ schema: bodies['PUT /report-templates/ai/:id'] }) { decision }: In<'PUT /report-templates/ai/:id'>) {
    if (!UUID.test(id)) throw notFound();
    const { count } = await this.database.tx.aiReportComment.updateMany({ where: { askId: id, outcome: 'SUGGESTED' }, data: { decision } });
    if (count !== 1) throw notFound();
  }
}
