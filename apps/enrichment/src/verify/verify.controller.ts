import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { z } from 'zod';
import { invalid } from '../http/errors';
import { Verifier, type Status, type Verification } from './verifier';

export const MAX_BATCH = Symbol('MAX_BATCH');

const email = z.string().min(1).max(320);
/** The address goes in the body, never in the address of the request (CLAUDE.md: no personal data in a URL). */
export const verifyBody = z.strictObject({ email, smtp: z.boolean().optional() });
export const batchBody = z.strictObject({ emails: z.array(email).min(1), smtp: z.boolean().optional() });

export interface BatchAnswer {
  count: number;
  summary: Partial<Record<Status, number>>;
  results: Verification[];
}

/** Verification of e-mail addresses, without ever sending mail (src/verify). Behind a key, as every route of the service. */
@Controller('v1/verify')
export class VerifyController {
  constructor(
    @Inject(Verifier) private readonly verifier: Verifier,
    @Inject(MAX_BATCH) private readonly maxBatch: number,
  ) {}

  /** One address. `smtp`: false skips the probe; true or absent probes it, if the server allows it. */
  @Post()
  @HttpCode(200)
  verify(@Body({ schema: verifyBody }) body: z.infer<typeof verifyBody>): Promise<Verification> {
    return this.verifier.verify(body.email, { smtp: body.smtp });
  }

  /** Up to ENRICHMENT_VERIFY_MAX_BATCH addresses, checked together (the SMTP probes within their shared limits), in order. */
  @Post('batch')
  @HttpCode(200)
  async batch(@Body({ schema: batchBody }) body: z.infer<typeof batchBody>): Promise<BatchAnswer> {
    if (body.emails.length > this.maxBatch) throw invalid({ fields: ['emails'], max: this.maxBatch });
    const results = await Promise.all(body.emails.map((address) => this.verifier.verify(address, { smtp: body.smtp })));
    const summary: Partial<Record<Status, number>> = {};
    for (const result of results) summary[result.status] = (summary[result.status] ?? 0) + 1;
    return { count: results.length, summary, results };
  }
}
