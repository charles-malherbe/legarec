import { REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { Database } from '../../platform/database/database';
import { conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { Commits } from '../../platform/http/transaction.interceptor';

type Body = z.infer<(typeof REQUEST_BODIES)['staff']['POST /cases/:id/dispute/lift']>;

/**
 * « Lever le litige » from the case (question 305, 07/12/2026): whoever acts on a case in dispute gives it back to the
 * amicable collection, with a reason of the list. The case goes back to « En relance », the history says « Litige levé »
 * with the reason, and the reminders resume by the scenario (app.lift_dispute). A litigation is not lifted here.
 */
@ApiTags('cases')
@Controller('staff/cases/:id/dispute/lift')
export class DisputeLiftController {
  constructor(@Inject(Database) private readonly database: Database) {}

  @Post()
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async lift(@Param('id') id: string, @Body({ schema: REQUEST_BODIES.staff['POST /cases/:id/dispute/lift'] }) body: Body) {
    const { tx } = this.database;
    const found = await tx.case.findFirst({ where: { id }, select: { id: true, officerId: true, status: true, closedOn: true, anonymizedAt: true } });
    if (!found) throw notFound();
    const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.can_act_on_case(${found.officerId}::uuid) AS may`;
    if (row?.may !== true) throw forbidden();
    if (found.closedOn || found.anonymizedAt) throw conflict('CASE_CLOSED');
    // The confirmation showed a case in dispute: anything else since, nothing is done.
    if (found.status !== 'DISPUTE') throw conflict('CHANGED');
    await tx.$executeRaw`SELECT app.lift_dispute(${found.id}::uuid, ${body.reason})`;
  }
}
