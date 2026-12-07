import { REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { databaseCode } from '../../platform/database/codes';
import { Database } from '../../platform/database/database';
import { forbidden } from '../../platform/errors/api-error';
import { Commits } from '../../platform/http/transaction.interceptor';

type LiftBody = z.infer<(typeof REQUEST_BODIES)['staff']['POST /cases/:id/insolvency-lift']>;

@ApiTags('cases')
@Controller('staff/cases/:id/insolvency-lift')
export class InsolvencyController {
  constructor(@Inject(Database) private readonly database: Database) {}

  /**
   * « Lever la suspension »: the manager, or the Director on a case of their own, with a reason kept on the case. As the
   * case showed it: the latest notice and how many (409 otherwise, as on a closed case). A notice published afterwards
   * suspends the case again. The audit says it; the history keeps the reason.
   */
  @Post()
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async lift(@Param('id') id: string, @Body({ schema: REQUEST_BODIES.staff['POST /cases/:id/insolvency-lift'] }) body: LiftBody): Promise<void> {
    try {
      await this.database.tx.$queryRaw`SELECT app.lift_insolvency(${id}::uuid, ${body.notice}::uuid, ${body.count}::integer, ${body.reason}) AS lifted`;
    } catch (error) {
      if (databaseCode(error) === '42501') throw forbidden();
      throw error;
    }
  }
}
