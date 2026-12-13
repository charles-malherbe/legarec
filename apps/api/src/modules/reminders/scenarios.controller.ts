import { REQUEST_BODIES, reminderScenarioCreated, reminderScenarios } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { AnyStaff, StaffOrOfficeDelegate } from '../../platform/access/access';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import type { StaffActor } from '../account/account.service';
import { ScenariosService } from './scenarios.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
/** Paramètres du cabinet: the Director, or the holder of the administrative delegation (PostgreSQL checks it again). */
const Edits = () => StaffOrOfficeDelegate(['ADMINISTRATIVE'], 'DIRECTOR');

/** Reminder scenarios of the firm (13/12/2026): read by the team for the forms of mandates and cases. */
@ApiTags('reminders')
@Controller('staff/reminder-scenarios')
export class ScenariosController {
  constructor(@Inject(ScenariosService) private readonly scenarios: ScenariosService) {}

  @Get()
  @AnyStaff()
  @ApiOkResponse({ standardSchema: reminderScenarios })
  list() {
    return this.scenarios.list(currentActor() as StaffActor);
  }

  @Post()
  @Edits()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: reminderScenarioCreated })
  create(@Body({ schema: bodies['POST /reminder-scenarios'] }) body: In<'POST /reminder-scenarios'>) {
    return this.scenarios.create(body);
  }

  @Put(':id')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  change(@Param('id') id: string, @Body({ schema: bodies['PUT /reminder-scenarios/:id'] }) body: In<'PUT /reminder-scenarios/:id'>) {
    return this.scenarios.change(id, body);
  }

  /** Hidden or shown again; none is removed. */
  @Put(':id/visibility')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  visibility(@Param('id') id: string, @Body({ schema: bodies['PUT /reminder-scenarios/:id/visibility'] }) body: In<'PUT /reminder-scenarios/:id/visibility'>) {
    return this.scenarios.show(id, body);
  }
}
