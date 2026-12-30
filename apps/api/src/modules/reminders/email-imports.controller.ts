import { EMAIL_IMPORT_FIRST_DAY, emailImports, REQUEST_BODIES, type EmailImportRun } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Injectable, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { StaffOrOfficeDelegate } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { Clock } from '../../platform/clock';
import { Database } from '../../platform/database/database';
import { forbidden, invalid } from '../../platform/errors/api-error';
import { dayOf, timeOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import type { StaffActor } from '../cases/cases.service';

const IMPORTS: RateLimit = { name: 'email-imports', max: 10, seconds: 3_600 };
/** An import asked or running for longer has stopped on the way. */
const STALLED_MS = 3_600_000;
const written = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
const momentText = (at: Date) => `${written(dayOf(at))} à ${timeOf(at)}`;

/** « Importer depuis Resend » (30/12/2026): asked here, done by the worker (`import-emails`) in the name of who asked. */
@Injectable()
export class EmailImportsService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  async ask(since: string): Promise<void> {
    if (since < EMAIL_IMPORT_FIRST_DAY || since > dayOf(this.clock.now())) throw invalid({ fields: ['since'] });
    const { tx } = this.database;
    // Read in the database, never in the session.
    const [row] = await tx.$queryRaw<{ may: boolean | null }[]>`
      SELECT app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL) AS may`;
    if (row?.may !== true) throw forbidden();
    await this.limits.take(IMPORTS, (currentActor() as StaffActor).userId);
    const [run] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO email_import_runs (since) VALUES (${since}::date) RETURNING id`;
    await this.outbox.add({ queue: 'checks', name: 'import-emails', payload: { since, run: run!.id } });
    await this.audit.log({ action: 'EMAILS_IMPORT_ASKED', params: { since } });
  }

  async list(): Promise<{ run: EmailImportRun | null }> {
    const last = await this.database.tx.emailImportRun.findFirst({
      orderBy: [{ askedAt: 'desc' }, { id: 'desc' }],
      omit: { askedBy: true },
    });
    if (!last) return { run: null };
    const going = last.status === 'ASKED' || last.status === 'RUNNING';
    return {
      run: {
        state: going && this.clock.now().getTime() - last.askedAt.getTime() > STALLED_MS ? 'STALLED' : last.status,
        since: written(last.since.toISOString().slice(0, 10)),
        askedAt: momentText(last.askedAt),
        finishedAt: last.finishedAt ? momentText(last.finishedAt) : null,
        read: last.readCount,
        added: last.addedCount,
        known: last.knownCount,
        several: last.severalCount,
        failure: last.failure,
      },
    };
  }
}

const bodies = REQUEST_BODIES.staff;

/** The Director, the Responsable du recouvrement, and the Developer for the Director under the administrative delegation. */
@ApiTags('emails')
@Controller('staff/emails/imports')
@StaffOrOfficeDelegate(['ADMINISTRATIVE'], 'DIRECTOR', 'COLLECTION_MANAGER')
export class EmailImportsController {
  constructor(@Inject(EmailImportsService) private readonly imports: EmailImportsService) {}

  @Get()
  @ApiOkResponse({ standardSchema: emailImports })
  list() {
    return this.imports.list();
  }

  @Post()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  ask(@Body({ schema: bodies['POST /emails/imports'] }) body: z.infer<(typeof bodies)['POST /emails/imports']>) {
    return this.imports.ask(body.since);
  }
}
