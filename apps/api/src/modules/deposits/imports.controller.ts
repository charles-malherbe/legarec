import { importAiColumns, importDone, importReport, REQUEST_BODIES, type ImportReport } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { aiSettings } from '../../ai/ai.jobs';
import { IMPORT_COLUMNS_FEATURE } from '../../ai/import-columns.jobs';
import { readAiSetup } from '../settings/services';
import { Staff } from '../../platform/access/access';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database } from '../../platform/database/database';
import { ApiError, notFound } from '../../platform/errors/api-error';
import { currentActor, uploadedType } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import type { StaffActor } from '../account/account.service';
import { SettingValues } from '../settings/values';
import { ClaimImports } from '../partners/imports';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;

/**
 * The import of a file of claims by the Director, for a creditor (30/11/2026): read as the creditor's own import is, then
 * each debtor opened at once, since the Director is the one who accepts deposits. A file without the columns of the model
 * is read again with the columns the Director chooses, helped by a proposal of the assistant (06/12/2026).
 */
@ApiTags('deposits')
@Controller('staff/imports')
@Staff('DIRECTOR')
export class StaffImportsController {
  constructor(
    @Inject(ClaimImports) private readonly imports: ClaimImports,
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  /** Off on the server, or in Paramètres › Assistant IA. */
  private async aiOn() {
    return Boolean(await readAiSetup(this.database.tx, this.config.NODE_ENV)) && aiSettings(await SettingValues.read(this.database.tx), IMPORT_COLUMNS_FEATURE).on;
  }
  private async withAi(report: ImportReport): Promise<ImportReport> {
    return report.headers ? { ...report, aiColumns: await this.aiOn() } : report;
  }

  /** Read line by line: nothing is created before the confirmation. */
  @Post('creditors/:id')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: importReport })
  async read(@Param('id') creditorId: string, @Body({ schema: bodies['POST /imports/creditors/:id'] }) bytes: Uint8Array) {
    return this.withAi(await this.imports.read(bytes, uploadedType(), creditorId));
  }

  /** The same file, read again with the columns chosen. */
  @Post(':id/columns')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: importReport })
  async columns(@Param('id') id: string, @Body({ schema: bodies['POST /imports/:id/columns'] }) { columns }: In<'POST /imports/:id/columns'>) {
    return this.withAi(await this.imports.columns(id, columns));
  }

  /** A proposal of the columns, asked from the worker: the names of the columns and the shape of their values only. */
  @Post(':id/ai-columns')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async askColumns(@Param('id') id: string) {
    const by = (currentActor() as StaffActor).userId;
    const found = await this.database.tx.claimImport.findFirst({
      where: { id, byStaff: true, uploadedBy: by, status: 'PENDING', expiresAt: { gt: new Date() } },
      select: { pendingRows: true },
    });
    if (!(found?.pendingRows as unknown[] | null | undefined)?.length) throw notFound();
    if (!(await this.aiOn())) throw new ApiError(409, 'AI_OFF');
    // The budget is the firm's: ten an hour.
    await this.limits.take({ name: 'ai-import-columns', max: 10, seconds: 3600 }, by);
    await this.outbox.add({ queue: 'ai', name: 'import-columns', payload: { import: id, by } });
  }

  /** The last proposal for this import, once the worker has written it; none yet, null. */
  @Get(':id/ai-columns')
  @ApiOkResponse({ standardSchema: importAiColumns })
  async proposal(@Param('id') id: string): Promise<z.infer<typeof importAiColumns>> {
    // Read by whoever asked it alone (policy staff_own).
    const last = await this.database.tx.aiImportColumns.findFirst({
      where: { importId: id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, outcome: true, decision: true, output: true },
    });
    return {
      proposal: last && {
        id: last.id,
        at: last.createdAt.toISOString(),
        outcome: last.outcome,
        decision: last.decision,
        columns: last.outcome === 'SUGGESTED' ? (last.output as Record<string, string | null>) : null,
      },
    };
  }

  /** Applied or ignored: kept in the journal; who and when come from the session. */
  @Post('ai-columns/:id/decision')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async decide(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /imports/ai-columns/:id/decision'] }) { decision }: In<'POST /imports/ai-columns/:id/decision'>,
  ) {
    const { tx } = this.database;
    const found = await tx.aiImportColumns.findFirst({ where: { id, outcome: 'SUGGESTED' }, select: { decision: true } });
    if (!found) throw notFound();
    if (found.decision !== 'PENDING') throw new ApiError(409, 'DECIDED');
    await tx.aiImportColumns.update({ where: { id }, data: { decision }, select: { id: true } });
  }

  @Post(':id/confirm')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: importDone })
  confirm(@Param('id') id: string, @Body({ schema: bodies['POST /imports/:id/confirm'] }) { expected }: In<'POST /imports/:id/confirm'>) {
    return this.imports.open(id, expected);
  }
}
