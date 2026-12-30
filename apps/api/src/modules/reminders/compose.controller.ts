import { composeData, composeQuery, letterPreview, letterRecipients, reminderEmail, REQUEST_BODIES, sendingOutcome } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Post, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { ActsOnCases } from '../../platform/access/access';
import { Commits } from '../../platform/http/transaction.interceptor';
import { currentActor } from '../../platform/http/context';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import type { StaffActor } from '../cases/cases.service';
import { ComposeService } from './compose.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;

/** The preview follows each choice of the screen: a long day of letters, never a flood. */
const PREVIEWS: RateLimit = { name: 'letter-previews', max: 1_200, seconds: 3_600 };

/** « Rédaction »: whoever acts on cases. */
@ApiTags('documents')
@Controller('staff/documents/compose')
@ActsOnCases()
export class ComposeController {
  constructor(
    @Inject(ComposeService) private readonly service: ComposeService,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: composeData })
  data(@Query({ schema: composeQuery }) query: z.infer<typeof composeQuery>) {
    return this.service.data(query);
  }

  /** What was queued, and the cases a rule left out with the reason (a single case is refused instead, 409). */
  @Post()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: sendingOutcome })
  compose(@Body({ schema: bodies['POST /documents/compose'] }) body: In<'POST /documents/compose'>) {
    return this.service.compose(body);
  }

  /** The letter as it would leave now, or the rule that forbids it (26/12/2026); nothing is kept nor sent. */
  @Post('preview')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: letterPreview })
  async preview(@Body({ schema: bodies['POST /documents/compose/preview'] }) body: In<'POST /documents/compose/preview'>) {
    await this.limits.take(PREVIEWS, (currentActor() as StaffActor).userId);
    return this.service.preview(body);
  }

  /** The e-mail of a reminder as this debtor would receive it (30/12/2026), the access code masked; nothing is kept nor sent. */
  @Post('email')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: reminderEmail })
  async email(@Body({ schema: bodies['POST /documents/compose/email'] }) body: In<'POST /documents/compose/email'>) {
    await this.limits.take(PREVIEWS, (currentActor() as StaffActor).userId);
    return this.service.email(body);
  }

  /** The debtors found by their words, among all the cases one acts on, or the one of a case (26/12/2026). */
  @Post('recipients')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: letterRecipients })
  recipients(@Body({ schema: bodies['POST /documents/compose/recipients'] }) body: In<'POST /documents/compose/recipients'>) {
    return this.service.recipients(body);
  }

  @Post('draft')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  draft(@Body({ schema: bodies['POST /documents/compose/draft'] }) body: In<'POST /documents/compose/draft'>) {
    return this.service.draft(body);
  }
}
