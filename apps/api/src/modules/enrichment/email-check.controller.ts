import { emailCheck, REQUEST_BODIES, type EmailCheck } from '@legarec/contracts';
import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Anonymous, AnyStaff, Partner } from '../../platform/access/access';
import { currentActor } from '../../platform/http/context';
import { RateLimits } from '../../platform/limits/rate-limits';
import { EnrichmentClient } from './client';

type In = z.infer<(typeof REQUEST_BODIES.staff)['POST /email-check']>;
const HOUR = 3600;

/**
 * An e-mail address checked as it is typed (19/12/2026), on the three portals. A reading: nothing is written, the address is
 * kept nowhere, and it travels in the body alone. Outside the firm, only its domain is looked at, never its mailbox: the
 * answer tells nobody whether a person has an address.
 */
@ApiTags('enrichment')
@Controller()
export class EmailCheckController {
  constructor(
    @Inject(EnrichmentClient) private readonly client: EnrichmentClient,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  @Post('staff/email-check')
  @AnyStaff()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: emailCheck })
  async staff(@Body({ schema: REQUEST_BODIES.staff['POST /email-check'] }) { email }: In): Promise<EmailCheck> {
    await this.limits.take({ name: 'email-check-staff', max: 300, seconds: HOUR }, person());
    return this.client.check(email, true);
  }

  @Post('partner/portal/email-check')
  @Partner()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: emailCheck })
  async partner(@Body({ schema: REQUEST_BODIES.partner['POST /portal/email-check'] }) { email }: In): Promise<EmailCheck> {
    await this.limits.take({ name: 'email-check-partner', max: 60, seconds: HOUR }, person());
    return this.client.check(email, false);
  }

  /** « Accès limité », open to anyone: few of them by network. */
  @Post('debtor/limited/email-check')
  @Anonymous('debtor')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: emailCheck })
  async debtor(@Body({ schema: REQUEST_BODIES.debtor['POST /debtor/limited/email-check'] }) { email }: In): Promise<EmailCheck> {
    await this.limits.take({ name: 'email-check-debtor', max: 20, seconds: HOUR });
    return this.client.check(email, false);
  }
}

const person = () => (currentActor() as { userId: string }).userId;
