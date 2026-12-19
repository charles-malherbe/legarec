import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { isIP, type BlockList } from 'node:net';
import { AppModule, type AppParts } from './app.module';
import { accessLog, securityHeaders } from './http/security';
import { NestLogger } from './logging/logger';

/** The largest JSON body: one record, or a batch of records (CSV files have their own route and limit). */
export const JSON_MAX_BYTES = 2 * 1024 * 1024;

/** A CSV file, sent as the body itself. */
export const CSV_MAX_BYTES = 10 * 1024 * 1024;
const CSV_TYPES = ['text/csv', 'application/csv', 'application/vnd.ms-excel', 'application/octet-stream'];

/** Express asks, for each hop of `X-Forwarded-For`, whether its sender is a proxy we trust. */
function trustOf(trusted: BlockList | null) {
  return (address: string) => {
    if (!trusted) return false;
    const plain = address.startsWith('::ffff:') && isIP(address.slice(7)) === 4 ? address.slice(7) : address;
    const family = isIP(plain);
    return family !== 0 && trusted.check(plain, family === 6 ? 'ipv6' : 'ipv4');
  };
}

/** The HTTP service, ready to listen. The same one is tested and served. */
export async function createApp(parts: AppParts & { trusted: BlockList | null }): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.with(parts), {
    bodyParser: false,
    logger: new NestLogger(parts.logger),
    abortOnError: false,
  });
  app.disable('x-powered-by');
  app.set('etag', false);
  app.set('query parser', 'simple');
  app.set('trust proxy', trustOf(parts.trusted));
  app.use(accessLog(parts.logger), securityHeaders);
  app.useBodyParser('json', { limit: JSON_MAX_BYTES, type: 'application/json' });
  app.useBodyParser('raw', { limit: CSV_MAX_BYTES, type: CSV_TYPES });
  app.enableShutdownHooks();
  return app;
}
