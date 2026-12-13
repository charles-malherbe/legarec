import { Module, StandardSchemaValidationPipe, type DynamicModule, type OnApplicationBootstrap, type OnApplicationShutdown, type Type } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE, DiscoveryModule, ModuleRef } from '@nestjs/core';
import { EmailRenderer, TEMPLATES_DIR } from './emails/renderer';
import { HealthController } from './health/health.controller';
import { controllers, providers } from './modules';
import { SessionResolver } from './modules/auth/sessions';
import { archivePassword } from './modules/vault/storage-keys';
import { Vault } from './modules/vault/vault';
import { ACTOR_RESOLVER, type ActorResolver } from './platform/access/access';
import { AccessGuard } from './platform/access/access.guard';
import { Maintenance } from './platform/access/maintenance';
import { checkRoutes, routesOf } from './platform/access/routes';
import { Audit } from './platform/audit/audit';
import { CONFIG, type Config } from './platform/config/config';
import { PASSWORDS, Passwords } from './platform/crypto/passwords';
import { Database } from './platform/database/database';
import { invalid } from './platform/errors/api-error';
import { ApiErrorFilter } from './platform/errors/api-error.filter';
import { TransactionInterceptor } from './platform/http/transaction.interceptor';
import { HookAlerts } from './platform/limits/hook-alerts';
import { RateLimits } from './platform/limits/rate-limits';
import { LOGGER, type AppLogger } from './platform/logging/logger';
import { Outbox } from './platform/queue/outbox';
import { fileLeft, Storage, storageFor } from './platform/storage/storage';
import { Recordings, recordingsFor } from './platform/storage/recordings';
import { silentWav } from './modules/calls/telephony';
import { readServices } from './modules/settings/services';
import { VALKEY, type Valkey } from './platform/queue/valkey';

export interface AppParts {
  config: Config;
  logger: AppLogger;
  database: Database;
  valkey: Valkey;
  /** Of the tests: the sessions otherwise. */
  resolver?: ActorResolver;
  passwords?: Passwords;
  controllers?: Type[];
  /** Of the tests: a bucket of the recordings of the calls, which outside production is never there. */
  recordings?: Recordings;
  /**
   * The folder of the e-mail templates, beside `dist/` once built (`main.ts`, as the worker); the sources' one for the
   * tests. Read for « E-mails transactionnels » of Paramètres › Modèles, which the API renders, never sends.
   */
  emailTemplates?: string;
}

@Module({})
export class AppModule implements OnApplicationBootstrap, OnApplicationShutdown {
  constructor(
    @Inject(ModuleRef) private readonly moduleRef: ModuleRef,
    @Inject(Database) private readonly database: Database,
    @Inject(VALKEY) private readonly valkey: Valkey,
  ) {}

  static with(parts: AppParts): DynamicModule {
    return {
      module: AppModule,
      imports: [DiscoveryModule],
      controllers: [HealthController, ...controllers, ...(parts.controllers ?? [])],
      providers: [
        { provide: CONFIG, useValue: parts.config },
        { provide: LOGGER, useValue: parts.logger },
        { provide: Database, useValue: parts.database },
        { provide: VALKEY, useValue: parts.valkey },
        { provide: PASSWORDS, useValue: parts.passwords ?? new Passwords() },
        ...(parts.resolver ? [{ provide: ACTOR_RESOLVER, useValue: parts.resolver }] : [{ provide: ACTOR_RESOLVER, useExisting: SessionResolver }]),
        Audit,
        Outbox,
        {
          provide: Storage,
          // The disk of the server alone (13/12/2026): the API has no way out, and never calls the bucket during a request.
          // The worker keeps the copies of the files in the bucket (Paramètres techniques › Stockage des fichiers).
          useFactory: (config: Config, logger: AppLogger) => storageFor(config, { left: fileLeft(logger) }),
          inject: [CONFIG, LOGGER],
        },
        parts.recordings
          ? { provide: Recordings, useValue: parts.recordings }
          : {
              provide: Recordings,
              // Where 3CX archives the recordings (12/12/2026): its folder, given read only when the SFTP server is on this
              // machine; otherwise that server and the password of `legarec-lecture`, read in the transaction of the request.
              // Outside production, a short silence.
              useFactory: (config: Config, database: Database, vault: Vault, storage: Storage) =>
                recordingsFor(config.NODE_ENV, storage, {
                  folder: config.ARCHIVES_DIR,
                  place: async () => (await readServices(database.tx, config.NODE_ENV)).archive,
                  password: archivePassword(vault, (work) => work(database.tx)),
                  simulated: { read: () => Promise.resolve(Buffer.from(silentWav(2))) },
                }),
              inject: [CONFIG, Database, Vault, Storage],
            },
        { provide: EmailRenderer, useValue: new EmailRenderer(parts.emailTemplates ?? TEMPLATES_DIR) },
        RateLimits,
        HookAlerts,
        Maintenance,
        ...providers,
        { provide: APP_FILTER, useClass: ApiErrorFilter },
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_INTERCEPTOR, useClass: TransactionInterceptor },
        {
          provide: APP_PIPE,
          useValue: new StandardSchemaValidationPipe({
            // Only the place of each error: a message could quote what was typed.
            exceptionFactory: (issues) =>
              invalid({
                fields: [...new Set(issues.map((issue) => (issue.path ?? []).map((part) => String(typeof part === 'object' ? part.key : part)).join('.')))],
              }),
          }),
        },
      ],
    };
  }

  onApplicationBootstrap(): void {
    checkRoutes(routesOf(this.moduleRef as never));
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all([this.database.close(), this.valkey.quit().catch(() => undefined)]);
  }
}
