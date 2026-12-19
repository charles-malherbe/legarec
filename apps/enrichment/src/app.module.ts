import { Module, StandardSchemaValidationPipe, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import type { BlockList } from 'node:net';
import { ApiKeys } from './auth/api-keys';
import { KeyGuard, NETWORKS } from './auth/guard';
import { RateLimiter } from './auth/rate-limit';
import { EnrichController, SYNC_TIMEOUT } from './enrich/enrich.controller';
import { Enricher } from './enrich/enricher';
import type { Source } from './enrich/source';
import { HealthController } from './health/health.controller';
import { ApiErrorFilter, invalid } from './http/errors';
import { LOGGER, type AppLogger } from './logging/logger';
import { OptOutController } from './optout/optout.controller';
import { OptOutList } from './optout/optout';
import { MAX_BATCH, VerifyController } from './verify/verify.controller';
import { Verifier } from './verify/verifier';

export interface AppParts {
  logger: AppLogger;
  keys: ApiKeys;
  optOut: OptOutList;
  allowed: BlockList | null;
  /** Stage after stage; the sources of a stage run together. */
  stages: readonly (readonly Source[])[];
  syncTimeoutMs: number;
  /** The verification of e-mail addresses (src/verify), and the largest batch it takes. */
  verifier: Verifier;
  maxVerifyBatch: number;
  limiter?: RateLimiter;
}

@Module({})
export class AppModule {
  static with(parts: AppParts): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, OptOutController, EnrichController, VerifyController],
      providers: [
        { provide: LOGGER, useValue: parts.logger },
        { provide: ApiKeys, useValue: parts.keys },
        { provide: OptOutList, useValue: parts.optOut },
        { provide: RateLimiter, useValue: parts.limiter ?? new RateLimiter() },
        { provide: Enricher, useValue: new Enricher(parts.stages, parts.optOut, parts.logger) },
        { provide: SYNC_TIMEOUT, useValue: parts.syncTimeoutMs },
        { provide: Verifier, useValue: parts.verifier },
        { provide: MAX_BATCH, useValue: parts.maxVerifyBatch },
        { provide: NETWORKS, useValue: parts.allowed },
        { provide: APP_FILTER, useClass: ApiErrorFilter },
        { provide: APP_GUARD, useClass: KeyGuard },
        {
          provide: APP_PIPE,
          useValue: new StandardSchemaValidationPipe({
            // Only the place of each error: a message could quote what was sent.
            exceptionFactory: (issues) =>
              invalid({
                fields: [...new Set(issues.map((issue) => (issue.path ?? []).map((part) => String(typeof part === 'object' ? part.key : part)).join('.')))],
              }),
          }),
        },
      ],
    };
  }
}
