import type { INestApplication } from '@nestjs/common';
import { Writable } from 'node:stream';
import type { ApiKeys } from '../src/auth/api-keys';
import type { RateLimiter } from '../src/auth/rate-limit';
import { createApp } from '../src/app';
import { compose } from '../src/compose';
import { readConfig } from '../src/config/config';
import type { Source } from '../src/enrich/source';
import { createLogger } from '../src/logging/logger';
import type { Resolve, Transport } from '../src/net/safe-fetch';
import type { OptOutList } from '../src/optout/optout';
import { openDatabase, type Database } from '../src/storage/database';

/** A key of the tests only: drawn for them, it protects nothing. */
export const TEST_HASH_KEY = 'test-only-hash-key-0123456789abcdef';

export interface TestService {
  url: string;
  db: Database;
  keys: ApiKeys;
  optOut: OptOutList;
  parts: ReturnType<typeof compose>;
  /** Every line written to the log, as it was written. */
  logs: string[];
  close: () => Promise<void>;
}

export async function startService(
  env: Record<string, string> = {},
  limiter?: RateLimiter,
  stages: readonly (readonly Source[])[] = [],
  outside: { transport?: Transport; resolve?: Resolve } = {},
): Promise<TestService> {
  const config = readConfig({ ENRICHMENT_HASH_KEY: TEST_HASH_KEY, ENRICHMENT_DATABASE: ':memory:', NODE_ENV: 'test', ...env });
  const logs: string[] = [];
  const logger = createLogger('debug', new Writable({ write: (chunk, _encoding, done) => (logs.push(String(chunk)), done()) }) as never);
  const db = openDatabase(':memory:');
  const parts = compose(config, db, logger, { ...outside, stages: stages.map((stage) => [...stage]) });
  const app: INestApplication = await createApp({
    ...parts,
    logger,
    docs: config.ENRICHMENT_DOCS,
    jobLimits: { records: config.ENRICHMENT_JOBS_MAX_RECORDS, waiting: config.ENRICHMENT_JOBS_MAX_RECORDS * 10 },
    syncTimeoutMs: config.ENRICHMENT_SYNC_TIMEOUT_MS,
    allowed: config.allowed,
    trusted: config.trusted,
    limiter,
  });
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`,
    db,
    keys: parts.keys,
    optOut: parts.optOut,
    parts,
    logs,
    close: async () => {
      await app.close();
      db.close();
    },
  };
}
