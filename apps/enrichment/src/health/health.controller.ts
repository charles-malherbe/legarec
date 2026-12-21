import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/guard';

/** As little as possible: it answers, nothing more. `/health` for Docker inside, `/v1/health` through the proxy. */
@Controller()
export class HealthController {
  @Public()
  @Get(['health', 'v1/health'])
  health(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
