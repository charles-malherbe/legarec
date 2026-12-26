import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, type AppParts } from './app.module';
import { ApiDescription } from './modules/open/docs.controller';
import { describeApi } from './openapi';
import { openRequest } from './platform/http/context';
import { portalOf } from './platform/http/origin';
import { currentAppOnly, jsonOnly, portalsOnly, securityHeaders } from './platform/http/security';
import { accessLog } from './platform/logging/access-log';
import { FILE_MAX_BYTES } from './platform/storage/storage';
import { HOOK_MAX_BYTES } from '@legarec/contracts';

/** Routes whose body is a file. */
export const UPLOADS = [
  /^\/staff\/documents\/import$/u,
  /^\/debtor\/attachments$/u,
  /^\/partner\/portal\/attachments$/u,
  /^\/partner\/portal\/imports$/u,
  /^\/staff\/imports\/creditors\/[^/]+$/u,
  /^\/staff\/creditors\/[^/]+\/agreement$/u,
  /^\/staff\/firm-signature\/image$/u,
  /^\/staff\/accounting\/bank\/imports$/u,
  /^\/staff\/enrichment\/jobs$/u,
];
import { NestLogger } from './platform/logging/logger';

/** The HTTP API, ready to listen. The same one is tested, documented and served. */
export async function createApp(parts: AppParts): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.with(parts), {
    bodyParser: false,
    logger: new NestLogger(parts.logger),
    abortOnError: false,
  });
  app.disable('x-powered-by');
  app.set('etag', false);
  app.set('query parser', 'simple');
  // The address of the caller is the one set by Caddy, and by nobody else.
  app.set('trust proxy', parts.config.TRUSTED_PROXIES);
  app.use(accessLog(parts.logger), openRequest, securityHeaders, portalsOnly(parts.config), currentAppOnly, jsonOnly(UPLOADS));
  // An event of a provider is signed on its bytes: kept as they came, whatever type is announced, and small.
  app.useBodyParser('raw', { limit: HOOK_MAX_BYTES, type: (request) => portalOf((request as { path?: string }).path ?? '') === 'hook' });
  app.useBodyParser('json', { limit: '1mb', type: 'application/json' });
  // A file is the whole body, up to 15 Mo, on the routes that expect one.
  app.useBodyParser('raw', { limit: FILE_MAX_BYTES, type: (request) => UPLOADS.some((pattern) => pattern.test((request as { path?: string }).path ?? '')) });
  app.get(ApiDescription, { strict: false }).source = () => describeApi(app);
  app.enableShutdownHooks();
  return app;
}
