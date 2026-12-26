import { legalNotice, legalNoticeOf, type LegalNotice } from '@legarec/contracts';
import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Anonymous } from '../../platform/access/access';
import { Database } from '../../platform/database/database';

/**
 * The legal notice of each portal (26/12/2026), read by whoever opens the page. One route for each portal, before any
 * sign-in: the answer is open to its own origin only, as every other.
 */
function noticeOf(portal: 'staff' | 'partner' | 'debtor') {
  @ApiTags('legal')
  @Controller(portal)
  class LegalNoticeController {
    constructor(@Inject(Database) private readonly database: Database) {}

    @Get('legal-notice')
    @Anonymous(portal)
    @ApiOkResponse({ standardSchema: legalNotice })
    async read(): Promise<LegalNotice> {
      const [row] = await this.database.tx.$queryRaw<{ notice: unknown }[]>`SELECT app.legal_notice() AS notice`;
      return legalNoticeOf(row?.notice);
    }
  }
  Object.defineProperty(LegalNoticeController, 'name', { value: `${portal[0]!.toUpperCase()}${portal.slice(1)}LegalNoticeController` });
  return LegalNoticeController;
}
export const LEGAL_NOTICE_CONTROLLERS = [noticeOf('staff'), noticeOf('partner'), noticeOf('debtor')];
