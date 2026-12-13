import { agenda, agendaCalendar, CALENDAR_TYPE, calendarFileName, REQUEST_BODIES, reminderPlanned, reminderTargets } from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, StreamableFile } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { ActsOnCases } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { CONFIG, type Config } from '../../platform/config/config';
import { dayOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import type { StaffActor } from '../account/account.service';
import { RemindersService } from './reminders.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const me = () => currentActor() as StaffActor;

/** The agenda of the reminders: whoever reads cases; the Developer reads none. */
@ApiTags('reminders')
@Controller('staff/reminders')
@ActsOnCases()
export class RemindersController {
  constructor(
    @Inject(RemindersService) private readonly reminders: RemindersService,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: agenda })
  agenda() {
    return this.reminders.agenda(me());
  }

  /**
   * « Exporter l'agenda » (13/12/2026): the reminders of one's own cases, as an iCalendar file under a neutral name, for
   * Outlook, Google Agenda or Calendrier. Written in the audit log, by their number alone.
   */
  @Get('calendar')
  @ApiOkResponse({ description: 'Fichier iCalendar (.ics), sous un nom neutre.' })
  async calendar() {
    const events = await this.reminders.calendar(me());
    await this.audit.log({ action: 'AGENDA_EXPORTED', params: { count: events.length } });
    const bytes = Buffer.from(agendaCalendar(events, { origin: this.config.STAFF_PORTAL_URL }), 'utf8');
    const name = calendarFileName(dayOf(new Date()));
    return new StreamableFile(bytes, { type: CALENDAR_TYPE, disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }

  @Get('targets')
  @ApiOkResponse({ standardSchema: reminderTargets })
  targets() {
    return this.reminders.targets(me());
  }

  @Post()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: reminderPlanned })
  plan(@Body({ schema: bodies['POST /reminders'] }) body: In<'POST /reminders'>) {
    return this.reminders.plan(me(), body);
  }

  @Put(':id')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async change(@Param('id') id: string, @Body({ schema: bodies['PUT /reminders/:id'] }) body: In<'PUT /reminders/:id'>) {
    await this.reminders.change(me(), id, body);
  }

  @Delete(':id')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@Param('id') id: string) {
    await this.reminders.remove(me(), id);
  }
}
