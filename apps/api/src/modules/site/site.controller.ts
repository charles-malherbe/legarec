import { PUBLIC_BODIES, website, websiteOf, type Website } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Public } from '../../platform/access/access';
import { Database } from '../../platform/database/database';
import { conflict } from '../../platform/errors/api-error';
import { RateLimits } from '../../platform/limits/rate-limits';
import { withoutCodes } from '../debtor-access/code-out';

const body = PUBLIC_BODIES['POST /public/contact'];
/** Messages of one network, then of everyone: a robot fills neither the mailbox of the firm nor the quota of Resend. */
const BY_NETWORK = { name: 'site-contact', max: 5, seconds: 3600, sliding: true };
const BY_ALL = { name: 'site-contact-all', max: 200, seconds: 86_400, sliding: true };

/**
 * The public site of the firm, www.legarec.fr (request of the user, 26/12/2026), alone allowed to call these routes
 * (`SITE_URL`): what it shows of the settings, and its contact form. Nobody signs in, and no case is read here.
 */
@ApiTags('public')
@Controller('public')
export class SiteController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  @Get('site')
  @Public()
  @ApiOkResponse({ standardSchema: website })
  async read(): Promise<Website> {
    const [row] = await this.database.tx.$queryRaw<{ stored: unknown }[]>`SELECT app.website() AS stored`;
    return websiteOf(row?.stored);
  }

  /** 204 once kept for the worker, which sends it with Resend; 409 `FORM_CLOSED` when the form is out of service. */
  @Post('contact')
  @Public()
  @HttpCode(204)
  @ApiNoContentResponse()
  async contact(@Body({ schema: body }) sent: z.infer<typeof body>): Promise<void> {
    await this.limits.take(BY_NETWORK);
    // A robot: answered as anyone, and nothing is written.
    if (sent.website) return;
    await this.limits.take(BY_ALL, 'all');
    const creditor = sent.profile === 'CREDITOR' ? sent : null;
    const debtor = sent.profile === 'DEBTOR' ? sent : null;
    // The page asks not to send an access code: what looks like one is not even written.
    const message = withoutCodes(sent.message, []);
    const reference = debtor ? withoutCodes(debtor.reference, []) : null;
    const [row] = await this.database.tx.$queryRaw<{ kept: boolean }[]>`
      SELECT app.receive_contact(
        ${sent.id}::uuid, ${sent.profile}, ${sent.name}, ${sent.company ?? null}, ${sent.email}, ${sent.phone ?? null}, ${creditor?.amount ?? null}::bigint,
        ${creditor?.claimAge ?? null}, ${creditor?.debtorKind ?? null}, ${debtor?.reason ?? null}, ${reference}, ${message}
      ) AS kept`;
    if (!row?.kept) throw conflict('FORM_CLOSED');
  }
}
