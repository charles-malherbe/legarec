import type { INestApplication } from '@nestjs/common';
import { Writable } from 'node:stream';
import { ApiKeys } from '../src/auth/api-keys';
import type { RateLimiter } from '../src/auth/rate-limit';
import { createApp } from '../src/app';
import { readConfig } from '../src/config/config';
import { Digests } from '../src/crypto/digest';
import type { Source } from '../src/enrich/source';
import { createLogger } from '../src/logging/logger';
import { OptOutList } from '../src/optout/optout';
import { openDatabase, type Database } from '../src/storage/database';
import { MailDns, type DnsClient } from '../src/verify/dns';
import { DailyProbes } from '../src/verify/limits';
import { DisposableDomains } from '../src/verify/lists';
import type { Connector } from '../src/verify/smtp';
import { Verifier, type VerifierSettings } from '../src/verify/verifier';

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
    probes: new DailyProbes(db, digests, 1000),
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
  /** Every line written to the log, as it was written. */
  logs: string[];
  close: () => Promise<void>;
}

export async function startService(
  env: Record<string, string> = {},
  limiter?: RateLimiter,
  stages: readonly (readonly Source[])[] = [],
  verify: VerifyParts = {},
): Promise<TestService> {
  const config = readConfig({ ENRICHMENT_HASH_KEY: TEST_HASH_KEY, ENRICHMENT_DATABASE: ':memory:', NODE_ENV: 'test', ...env });
  const logs: string[] = [];
  const logger = createLogger('debug', new Writable({ write: (chunk, _encoding, done) => (logs.push(String(chunk)), done()) }) as never);
  const db = openDatabase(':memory:');
  const digests = new Digests(config.ENRICHMENT_HASH_KEY);
  const keys = new ApiKeys(db, digests, config.ENRICHMENT_DEFAULT_RATE_PER_MINUTE);
  const optOut = new OptOutList(db, digests);
  const app: INestApplication = await createApp({
    logger,
    keys,
    optOut,
    stages,
    syncTimeoutMs: config.ENRICHMENT_SYNC_TIMEOUT_MS,
    verifier: testVerifier(db, digests, optOut, verify),
    maxVerifyBatch: config.ENRICHMENT_VERIFY_MAX_BATCH,
    allowed: config.allowed,
    trusted: config.trusted,
    limiter,
  });
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`,
    db,
    keys,
    optOut,
    logs,
    close: async () => {
      await app.close();
      db.close();
    },
  };
}
