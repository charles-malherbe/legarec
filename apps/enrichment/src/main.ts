import { ApiKeys } from './auth/api-keys';
import { createApp } from './app';
import { readConfig } from './config/config';
import { Digests } from './crypto/digest';
import { createLogger } from './logging/logger';
import { Throttle } from './net/throttle';
import { OptOutList } from './optout/optout';
import { RegistryClient } from './sources/registry/client';
import { RegistrySource } from './sources/registry/registry';
import { VatSource } from './sources/vat/vat';
import { ViesClient } from './sources/vat/vies';
import { Cache } from './storage/cache';
import { openDatabase } from './storage/database';
import { MailDns, systemDns } from './verify/dns';
import { DailyProbes } from './verify/limits';
import { DisposableDomains } from './verify/lists';
import { publicConnector } from './verify/smtp';
import { Verifier } from './verify/verifier';

const config = readConfig();
const logger = createLogger(config.ENRICHMENT_LOG_LEVEL);
const db = openDatabase(config.ENRICHMENT_DATABASE);
const digests = new Digests(config.ENRICHMENT_HASH_KEY);
const cache = new Cache(db, digests, config.ENRICHMENT_CACHE_RETENTION_DAYS);
const purge = () => logger.info({ kind: 'cache', removed: cache.purge() }, 'purged');
purge();
setInterval(purge, 3_600_000).unref();
const userAgent = `LegarecEnrichment/1.0 (+${config.ENRICHMENT_CONTACT_URL})`;
const registry = new RegistryClient({
  cache,
  throttle: new Throttle(config.ENRICHMENT_REGISTRY_RATE_PER_SECOND),
  userAgent,
});
const vies = new ViesClient({ cache, throttle: new Throttle(1), userAgent });
const dnsClient = systemDns(config.ENRICHMENT_DNS_TIMEOUT);
const probes = new DailyProbes(db, digests, config.ENRICHMENT_SMTP_MAX_PER_DOMAIN_PER_DAY);
setInterval(() => probes.purge(), 3_600_000).unref();
const disposable = DisposableDomains.load(config.ENRICHMENT_DISPOSABLE_DOMAINS_FILE);
logger.info({ kind: 'disposable', count: disposable.size }, 'loaded');
logger.info({ kind: 'smtp', reason: config.ENRICHMENT_SMTP_CHECK ? 'on' : 'off' }, 'verification');
const optOut = new OptOutList(db, digests);
const verifier = new Verifier({
  dns: new MailDns(dnsClient),
  connect: publicConnector(dnsClient),
  disposable,
  optOut,
  probes,
  settings: {
    smtpEnabled: config.ENRICHMENT_SMTP_CHECK,
    helo: config.ENRICHMENT_SMTP_HELO_HOSTNAME,
    mailFrom: config.ENRICHMENT_SMTP_MAIL_FROM,
    port: config.ENRICHMENT_SMTP_PORT,
    timeoutMs: config.ENRICHMENT_SMTP_TIMEOUT * 1000,
    maxMx: config.ENRICHMENT_SMTP_MAX_MX,
    concurrency: config.ENRICHMENT_SMTP_CONCURRENCY,
    perHost: config.ENRICHMENT_SMTP_PER_HOST,
    cacheTtlMs: config.ENRICHMENT_VERIFY_CACHE_TTL_SECONDS * 1000,
  },
});
const app = await createApp({
  logger,
  keys: new ApiKeys(db, digests, config.ENRICHMENT_DEFAULT_RATE_PER_MINUTE),
  optOut,
  // The sources come one lot at a time (README, « Avancement »).
  stages: [[new RegistrySource(registry, config.ENRICHMENT_PURPOSE)], config.ENRICHMENT_VIES_ENABLED ? [new VatSource(vies)] : []],
  syncTimeoutMs: config.ENRICHMENT_SYNC_TIMEOUT_MS,
  verifier,
  maxVerifyBatch: config.ENRICHMENT_VERIFY_MAX_BATCH,
  allowed: config.allowed,
  trusted: config.trusted,
});
await app.listen(config.ENRICHMENT_PORT, '0.0.0.0');
logger.info({ port: config.ENRICHMENT_PORT, environment: config.NODE_ENV }, 'listening');
