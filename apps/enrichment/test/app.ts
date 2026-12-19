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
import type { Digests } from '../src/crypto/digest';
import { MailDns, type DnsClient } from '../src/verify/dns';
import { DailyProbes } from '../src/verify/limits';
import { DisposableDomains } from '../src/verify/lists';
import type { Connector } from '../src/verify/smtp';
import { Verifier, type VerifierSettings } from '../src/verify/verifier';
import { openDatabase, type Database } from '../src/storage/database';

/** A key of the tests only: drawn for them, it protects nothing. */
export const TEST_HASH_KEY = 'test-only-hash-key-0123456789abcdef';

/** A DNS of the tests: every question fails as a timeout unless a test answers it. */
export const silentDns: DnsClient = {
  resolveMx: () => Promise.reject(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })),
  resolve4: () => Promise.reject(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })),
  resolve6: () => Promise.reject(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })),
};

/** What a test may change of the verification of e-mails. */
export interface VerifyParts {
  /** Connections a day with one domain. */
  perDay?: number;
  dns?: DnsClient;
  connect?: Connector;
  settings?: Partial<VerifierSettings>;
  now?: () => number;
  randomLocal?: () => string;
}

export const TEST_SMTP: VerifierSettings = {
  smtpEnabled: true,
  helo: 'verify.test.invalid',
  mailFrom: 'probe@legarec.test',
  port: 25,
  timeoutMs: 2000,
  maxMx: 2,
  concurrency: 10,
  perHost: 2,
  cacheTtlMs: 3_600_000,
};

export function testVerifier(db: Database, digests: Digests, optOut: OptOutList, parts: VerifyParts = {}): Verifier {
  return new Verifier({
    dns: new MailDns(parts.dns ?? silentDns, parts.now),
    connect: parts.connect ?? (() => Promise.reject(new Error('no SMTP in this test'))),
    disposable: DisposableDomains.load(null),
    optOut,
    probes: new DailyProbes(db, digests, parts.perDay ?? 1000),
    settings: { ...TEST_SMTP, ...parts.settings },
    now: parts.now,
    randomLocal: parts.randomLocal,
  });
}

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
  verify: VerifyParts = {},
  outside: { transport?: Transport; resolve?: Resolve } = {},
): Promise<TestService> {
  const config = readConfig({ ENRICHMENT_HASH_KEY: TEST_HASH_KEY, ENRICHMENT_DATABASE: ':memory:', NODE_ENV: 'test', ...env });
  const logs: string[] = [];
  const logger = createLogger('debug', new Writable({ write: (chunk, _encoding, done) => (logs.push(String(chunk)), done()) }) as never);
  const db = openDatabase(':memory:');
  const parts = compose(config, db, logger, {
    verifier: (optOut, digests) => testVerifier(db, digests, optOut, verify),
    ...outside,
    stages: stages.map((stage) => [...stage]),
  });
  const app: INestApplication = await createApp({
    ...parts,
    logger,
    docs: config.ENRICHMENT_DOCS,
    jobLimits: { records: config.ENRICHMENT_JOBS_MAX_RECORDS, waiting: config.ENRICHMENT_JOBS_MAX_RECORDS * 10 },
    maxVerifyBatch: config.ENRICHMENT_VERIFY_MAX_BATCH,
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
