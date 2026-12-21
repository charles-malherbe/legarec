import { REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { ActsOnCases } from '../../platform/access/access';
import { Database } from '../../platform/database/database';
import { conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { Commits } from '../../platform/http/transaction.interceptor';

type Body = z.infer<(typeof REQUEST_BODIES)['staff']['POST /cases/:id/hold']>;
/** What a hold does not touch: held already, or held by something stronger. */
const NOT_HELD = new Set(['ON_HOLD', 'DISPUTE', 'LITIGATION', 'SETTLED', 'LOST']);

/**
 * « Suspendre à la demande du créancier » and « Reprendre le recouvrement » (21/12/2026): whoever acts on the case. Its
 * reminders, installment reminders, payment links and call campaigns wait; the case gets back the status it had
 * (app.hold_case, app.resume_case).
 */
@ApiTags('cases')
@Controller('staff/cases/:id/hold')
export class CaseHoldController {
  constructor(@Inject(Database) private readonly database: Database) {}

  @Post()
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async hold(@Param('id') id: string, @Body({ schema: REQUEST_BODIES.staff['POST /cases/:id/hold'] }) body: Body) {
    const found = await this.mine(id);
    if (NOT_HELD.has(found.status)) throw conflict('CHANGED');
    await this.database.tx.$executeRaw`SELECT app.hold_case(${found.id}::uuid, ${body.reason})`;
  }

  @Post('lift')
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async resume(@Param('id') id: string) {
    const found = await this.mine(id);
    if (found.status !== 'ON_HOLD') throw conflict('CHANGED');
    await this.database.tx.$executeRaw`SELECT app.resume_case(${found.id}::uuid)`;
  }

  /** The case, read (404), acted on (403) and still open (409). */
  private async mine(id: string) {
    const { tx } = this.database;
    const found = await tx.case.findFirst({ where: { id }, select: { id: true, officerId: true, status: true, closedOn: true, anonymizedAt: true } });
    if (!found) throw notFound();
    const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.can_act_on_case(${found.officerId}::uuid) AS may`;
    if (row?.may !== true) throw forbidden();
    if (found.closedOn || found.anonymizedAt) throw conflict('CASE_CLOSED');
    return found;
  }
}
