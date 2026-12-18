import { Module, StandardSchemaValidationPipe, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import type { BlockList } from 'node:net';
import { ApiKeys } from './auth/api-keys';
import { KeyGuard, NETWORKS } from './auth/guard';
import { RateLimiter } from './auth/rate-limit';
import { HealthController } from './health/health.controller';
import { ApiErrorFilter, invalid } from './http/errors';
import { LOGGER, type AppLogger } from './logging/logger';
import { OptOutController } from './optout/optout.controller';
import { OptOutList } from './optout/optout';

export interface AppParts {
  logger: AppLogger;
  keys: ApiKeys;
  optOut: OptOutList;
  allowed: BlockList | null;
  limiter?: RateLimiter;
}

@Module({})
export class AppModule {
  static with(parts: AppParts): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, OptOutController],
      providers: [
        { provide: LOGGER, useValue: parts.logger },
        { provide: ApiKeys, useValue: parts.keys },
        { provide: OptOutList, useValue: parts.optOut },
        { provide: RateLimiter, useValue: parts.limiter ?? new RateLimiter() },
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
