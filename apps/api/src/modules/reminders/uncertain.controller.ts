import { REQUEST_BODIES, uncertainSendings } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Put } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { ActsAsManager } from '../../platform/access/access';
import { Commits } from '../../platform/http/transaction.interceptor';
import { UncertainSendingsService } from './uncertain.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;

/**
 * Sendings that nobody can say left or not: decided by the Collection manager, the Director on their cases, and the Developer
 * under the administrative delegation for the Director, on the cases he acts on (question 410).
 */
@ApiTags('reminders')
@Controller('staff/sendings')
@ActsAsManager()
export class UncertainSendingsController {
  constructor(@Inject(UncertainSendingsService) private readonly sendings: UncertainSendingsService) {}

  @Get('uncertain')
  @ApiOkResponse({ standardSchema: uncertainSendings })
  list() {
    return this.sendings.list();
  }

  @Put(':id/settlement')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  settle(@Param('id') id: string, @Body({ schema: bodies['PUT /sendings/:id/settlement'] }) body: In<'PUT /sendings/:id/settlement'>) {
    return this.sendings.settle(id, body.outcome);
  }
}
