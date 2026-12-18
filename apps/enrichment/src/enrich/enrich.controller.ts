import { Body, Controller, HttpCode, Inject, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import type { Config } from '../config/config';
import { recordInput } from '../model/fields';
import { Enricher, type Enrichment } from './enricher';

export const SYNC_TIMEOUT = Symbol('SYNC_TIMEOUT');

export const enrichBody = z.strictObject({
  record: recordInput,
  options: z
    .strictObject({
      /** Replaces a given value by the one found; without it, the disagreement is only said. */
      overwrite: z.boolean().default(false),
      /** Shortens the time allowed; never beyond the limit of the service. */
      timeoutMs: z.number().int().min(100).optional(),
    })
    .default({ overwrite: false }),
});

@Controller('v1/enrich')
export class EnrichController {
  constructor(
    @Inject(Enricher) private readonly enricher: Enricher,
    @Inject(SYNC_TIMEOUT) private readonly limit: Config['ENRICHMENT_SYNC_TIMEOUT_MS'],
  ) {}

  /** One record, at once. When the time runs out, what was found is answered, with 200: the rest is said incomplete. */
  @Post()
  @HttpCode(200)
  async enrich(
    @Body({ schema: enrichBody }) { record, options }: z.infer<typeof enrichBody>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Enrichment> {
    const gone = new AbortController();
    response.on('close', () => gone.abort());
    return this.enricher.enrich(record, {
      overwrite: options.overwrite,
      timeoutMs: Math.min(options.timeoutMs ?? this.limit, this.limit),
      signal: gone.signal,
    });
  }
}
