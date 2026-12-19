import { ApiKeys } from './auth/api-keys';
import type { Config } from './config/config';
import { Digests } from './crypto/digest';
import { Vault } from './crypto/vault';
import { Enricher } from './enrich/enricher';
import { secondChance } from './enrich/second-chance';
import type { Source } from './enrich/source';
import { JobRunner } from './jobs/runner';
import { JobStore } from './jobs/store';
import { WebhookNotifier } from './jobs/notifier';
import type { AppLogger } from './logging/logger';
import type { Resolve, Transport } from './net/safe-fetch';
import { Throttle } from './net/throttle';
import { OptOutList } from './optout/optout';
import { PhoneSource } from './sources/phone/phone';
import { RegistryClient } from './sources/registry/client';
import { RegistrySource } from './sources/registry/registry';
import { SiteCrawler } from './sources/site/crawler';
import { BraveSearch } from './sources/site/search';
import { SiteSource } from './sources/site/site';
import { VatSource } from './sources/vat/vat';
import { ViesClient } from './sources/vat/vies';
import { Cache } from './storage/cache';
import { Backups } from './storage/backup';
import type { Database } from './storage/database';
import { MailDns, systemDns } from './verify/dns';
import { identityFaults, systemIdentityDns, type IdentityDns } from './verify/identity';
import { DailyProbes } from './verify/limits';
import { DisposableDomains } from './verify/lists';
import { publicConnector } from './verify/smtp';
import { Verifier, type VerifierSettings } from './verify/verifier';
import { EmailSource } from './sources/email/email';
import { KnownFormats } from './sources/email/known-formats';

/** What the tests put in the place of the world. */
export interface Outside {
  stages?: Source[][] | undefined;
  transport?: Transport | undefined;
  resolve?: Resolve | undefined;
  verifier?: ((optOut: OptOutList, digests: Digests) => Verifier) | undefined;
}

/** The parts of the service, put together once: for the HTTP service and for its command line. */
export function compose(config: Config, db: Database, logger: AppLogger, outside: Outside = {}) {
  const digests = new Digests(config.ENRICHMENT_HASH_KEY);
  const cache = new Cache(db, digests, config.ENRICHMENT_CACHE_RETENTION_DAYS);
  const keys = new ApiKeys(db, digests, config.ENRICHMENT_DEFAULT_RATE_PER_MINUTE);
  const optOut = new OptOutList(db, digests);
  const userAgent = `LegarecEnrichment/1.0 (+${config.ENRICHMENT_CONTACT_URL})`;
  const { transport, resolve } = outside;

  const backups = config.ENRICHMENT_BACKUP_DIR
    ? new Backups(db, new Vault(config.ENRICHMENT_HASH_KEY), config.ENRICHMENT_BACKUP_DIR, config.ENRICHMENT_BACKUP_RETENTION_DAYS)
    : null;
  const formats = new KnownFormats(db, digests, config.ENRICHMENT_FORMATS_RETENTION_DAYS);
  const probes = new DailyProbes(db, digests, config.ENRICHMENT_SMTP_MAX_PER_DOMAIN_PER_DAY);
  // Off until `openSmtp` says we introduce ourselves properly, whatever the configuration asks.
  const smtp: VerifierSettings = {
    smtpEnabled: false,
    helo: config.ENRICHMENT_SMTP_HELO_HOSTNAME,
    mailFrom: config.ENRICHMENT_SMTP_MAIL_FROM,
    port: config.ENRICHMENT_SMTP_PORT,
    timeoutMs: config.ENRICHMENT_SMTP_TIMEOUT * 1000,
    maxMx: config.ENRICHMENT_SMTP_MAX_MX,
    concurrency: config.ENRICHMENT_SMTP_CONCURRENCY,
    perHost: config.ENRICHMENT_SMTP_PER_HOST,
    cacheTtlMs: config.ENRICHMENT_VERIFY_CACHE_TTL_SECONDS * 1000,
  };
  const realVerifier = () => {
    const dns = systemDns(config.ENRICHMENT_DNS_TIMEOUT);
    const disposable = DisposableDomains.load(config.ENRICHMENT_DISPOSABLE_DOMAINS_FILE);
    return new Verifier({ dns: new MailDns(dns), connect: publicConnector(dns), disposable, optOut, probes, settings: smtp });
  };
  const verifier = outside.verifier?.(optOut, digests) ?? realVerifier();
  /** Asked once, at start: the probe opens only if it is wanted and nothing is wrong. Otherwise the addresses stay unverified. */
  const openSmtp = async (dns: IdentityDns = systemIdentityDns()) => {
    if (!config.ENRICHMENT_SMTP_CHECK) return logger.info({ kind: 'smtp', reason: 'off' }, 'probe closed');
    const faults = await identityFaults({ helo: smtp.helo, mailFrom: smtp.mailFrom, address: config.ENRICHMENT_SMTP_ADDRESS }, dns);
    smtp.smtpEnabled = faults.length === 0;
    if (smtp.smtpEnabled) logger.info({ kind: 'smtp', reason: 'on' }, 'probe open');
    else logger.error({ kind: 'smtp', reason: faults.join('_') }, 'probe closed');
  };

  const stages = (): Source[][] => {
    const registry = new RegistryClient({ cache, throttle: new Throttle(config.ENRICHMENT_REGISTRY_RATE_PER_SECOND), userAgent, transport, resolve });
    const vies = new ViesClient({ cache, throttle: new Throttle(1), userAgent, transport, resolve });
    const crawler = new SiteCrawler({ cache, digests, userAgent, maxPages: config.ENRICHMENT_SITE_MAX_PAGES, transport, resolve });
    const key = config.ENRICHMENT_BRAVE_SEARCH_KEY;
    const search = key ? new BraveSearch({ key, throttle: new Throttle(1), userAgent, transport, resolve }) : null;
    const [register, registerAgain] = secondChance(new RegistrySource(registry, config.ENRICHMENT_PURPOSE));
    const vat = config.ENRICHMENT_VIES_ENABLED ? secondChance(new VatSource(vies)) : [];
    // A provider of data, one day, would be one more source in a last stage of its own: asked only for what is still missing.
    // The register first: its SIREN leads everywhere. Then the site, which may in turn give the SIREN nobody had.
    // The mail servers last: no question goes to the one of a company the register has yet to say is opposed.
    return [
      [register],
      [new SiteSource(crawler, search), ...vat.slice(0, 1)],
      [registerAgain, new PhoneSource()],
      [new EmailSource(verifier, crawler, formats), ...vat.slice(1)],
    ];
  };
  const enricher = new Enricher(outside.stages ?? stages(), optOut, logger);
  const jobs = new JobStore(db, new Vault(config.ENRICHMENT_HASH_KEY), config.ENRICHMENT_JOBS_RETENTION_DAYS, undefined, () =>
    logger.error({ kind: 'jobs', reason: 'unreadable' }, 'job erased'),
  );
  const notifier = new WebhookNotifier({ store: jobs, keys, digests, logger, userAgent, transport, resolve });
  const runner = new JobRunner({
    store: jobs,
    enricher,
    logger,
    concurrency: config.ENRICHMENT_JOBS_CONCURRENCY,
    recordTimeoutMs: config.ENRICHMENT_JOBS_RECORD_TIMEOUT_MS,
    notify: () => notifier.send(),
  });
  const purge = () => {
    logger.info({ kind: 'cache', removed: cache.purge() }, 'purged');
    logger.info({ kind: 'jobs', removed: jobs.purge() }, 'purged');
    formats.purge();
    probes.purge();
    if (!backups) return;
    try {
      if (backups.daily()) logger.info({ kind: 'backup' }, 'backup made');
    } catch (error) {
      logger.error({ kind: 'backup', error }, 'backup failed');
    }
  };
  return { digests, keys, optOut, enricher, verifier, openSmtp, jobs, notifier, runner, purge };
}
