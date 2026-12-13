import { servicesStatus, type ServicesStatus } from '@legarec/contracts';
import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AnyStaff } from '../../platform/access/access';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database } from '../../platform/database/database';
import { monthOf } from '../email-checks/email-checks.jobs';
import { readServices } from '../settings/services';
import { SettingValues } from '../settings/values';
import { servicesStatusOf, type StatusFacts } from './services-status';

/**
 * « État des services » of the help page (13/12/2026), for every member of the team: what each service is known to be
 * doing, read from the modes of Paramètres techniques and from what the database and the worker recorded. Nothing is asked
 * of a provider here, and nothing secret is answered: what a manager may not read is aggregated by PostgreSQL.
 */
@ApiTags('support')
@Controller('staff')
export class ServicesStatusController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  @Get('services-status')
  @AnyStaff()
  @ApiOkResponse({ standardSchema: servicesStatus })
  async status(): Promise<ServicesStatus> {
    const { tx } = this.database;
    const services = await readServices(tx, this.config.NODE_ENV);
    const values = await SettingValues.read(tx);
    const [facts] = await tx.$queryRaw<StatusFacts[]>`SELECT * FROM app.services_status()`;
    const month = await tx.emailCheckMonth.findUnique({ where: { month: monthOf(new Date()) }, select: { used: true, exhaustedAt: true } });
    return {
      checkedAt: new Date().toISOString(),
      services: servicesStatusOf({
        production: this.config.NODE_ENV === 'production',
        services,
        lettersChosen: values.text('firm', 'cabinet', 'letters') === 'Production',
        checks: { used: month?.used ?? 0, exhausted: Boolean(month?.exhaustedAt) },
        facts: facts!,
      }),
    };
  }
}
