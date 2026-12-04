import { dashboard, dashboardCsv, dashboardExportQuery, dashboardQuery, exportFileName, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Put, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { dayOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { csvFile } from '../../platform/http/csv';
import type { StaffActor } from '../account/account.service';
import { DashboardService } from './dashboard.service';

const bodies = REQUEST_BODIES.staff;
const me = () => currentActor() as StaffActor;

/** The Developer reads no case: no figure of the portfolio for them. */
@ApiTags('dashboard')
@Controller('staff/dashboard')
@Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
export class DashboardController {
  constructor(
    @Inject(DashboardService) private readonly dashboard: DashboardService,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: dashboard })
  read(@Query({ schema: dashboardQuery }) { creditor }: z.infer<typeof dashboardQuery>) {
    const actor = me();
    return this.dashboard.read(actor.role, actor.userId, creditor);
  }

  /** The figures of the screen, as the same person reads them: a CSV, written in the audit log. */
  @Get('export')
  @ApiOkResponse({ description: 'Fichier CSV, sous un nom neutre.' })
  async export(@Query({ schema: dashboardExportQuery }) { creditor, period }: z.infer<typeof dashboardExportQuery>) {
    const actor = me();
    const data = await this.dashboard.read(actor.role, actor.userId, creditor);
    await this.audit.log({ action: 'DASHBOARD_EXPORTED', ...(creditor === 'all' ? {} : { entity: { type: 'creditor', id: creditor } }) });
    return csvFile(dashboardCsv(data, period), exportFileName('tableau-de-bord', dayOf(new Date())));
  }

  @Put('priorities/:id')
  @HttpCode(204)
  @ApiNoContentResponse()
  async mark(
    @Param('id') id: string,
    @Body({ schema: bodies['PUT /dashboard/priorities/:id'] }) { done }: z.infer<(typeof bodies)['PUT /dashboard/priorities/:id']>,
  ) {
    await this.dashboard.mark(me().role, me().userId, id, done);
  }
}
