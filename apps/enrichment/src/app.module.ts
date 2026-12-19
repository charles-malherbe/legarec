import { Digests } from './crypto/digest';
import { Module, StandardSchemaValidationPipe, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import type { BlockList } from 'node:net';
import { ApiKeys } from './auth/api-keys';
import { KeyGuard, NETWORKS } from './auth/guard';
import { RateLimiter } from './auth/rate-limit';
import { DocsController } from './docs/docs.controller';
import { EnrichController, SYNC_TIMEOUT } from './enrich/enrich.controller';
import { Enricher } from './enrich/enricher';
import { HealthController } from './health/health.controller';
import { ApiErrorFilter, invalid } from './http/errors';
import { JOB_LIMITS, JobsController, type JobLimits } from './jobs/jobs.controller';
import { JobRunner } from './jobs/runner';
import { JobStore } from './jobs/store';
import { LOGGER, type AppLogger } from './logging/logger';
import { OptOutController } from './optout/optout.controller';
import { OptOutList } from './optout/optout';
import { MAX_BATCH, VerifyController } from './verify/verify.controller';
import { Verifier } from './verify/verifier';

export interface AppParts {
  digests: Digests;
  logger: AppLogger;
  keys: ApiKeys;
  optOut: OptOutList;
  allowed: BlockList | null;
  enricher: Enricher;
  jobs: JobStore;
  runner: JobRunner;
  jobLimits: JobLimits;
  docs: boolean;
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
      controllers: [HealthController, OptOutController, EnrichController, JobsController, VerifyController, ...(parts.docs ? [DocsController] : [])],
      providers: [
        { provide: LOGGER, useValue: parts.logger },
        { provide: ApiKeys, useValue: parts.keys },
        { provide: Digests, useValue: parts.digests },
        { provide: OptOutList, useValue: parts.optOut },
        { provide: RateLimiter, useValue: parts.limiter ?? new RateLimiter() },
        { provide: Enricher, useValue: parts.enricher },
        { provide: JobStore, useValue: parts.jobs },
        { provide: JobRunner, useValue: parts.runner },
        { provide: JOB_LIMITS, useValue: parts.jobLimits },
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
