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
import type { Database } from './storage/database';

/** The parts of the service, put together once: for the HTTP service and for its command line. */
export function compose(
  config: Config,
  db: Database,
  logger: AppLogger,
  outside: { stages?: Source[][]; transport?: Transport | undefined; resolve?: Resolve | undefined } = {},
) {
  const digests = new Digests(config.ENRICHMENT_HASH_KEY);
  const cache = new Cache(db, digests, config.ENRICHMENT_CACHE_RETENTION_DAYS);
  const keys = new ApiKeys(db, digests, config.ENRICHMENT_DEFAULT_RATE_PER_MINUTE);
  const optOut = new OptOutList(db, digests);
  const userAgent = `LegarecEnrichment/1.0 (+${config.ENRICHMENT_CONTACT_URL})`;
  const { transport, resolve } = outside;

  const stages = (): Source[][] => {
    const registry = new RegistryClient({ cache, throttle: new Throttle(config.ENRICHMENT_REGISTRY_RATE_PER_SECOND), userAgent, transport, resolve });
    const vies = new ViesClient({ cache, throttle: new Throttle(1), userAgent, transport, resolve });
    const crawler = new SiteCrawler({ cache, digests, userAgent, maxPages: config.ENRICHMENT_SITE_MAX_PAGES, transport, resolve });
    const key = config.ENRICHMENT_BRAVE_SEARCH_KEY;
    const search = key ? new BraveSearch({ key, throttle: new Throttle(1), userAgent, transport, resolve }) : null;
    const [register, registerAgain] = secondChance(new RegistrySource(registry, config.ENRICHMENT_PURPOSE));
    const vat = config.ENRICHMENT_VIES_ENABLED ? secondChance(new VatSource(vies)) : [];
    // The register first: its SIREN leads everywhere. Then the site, which may in turn give the SIREN nobody had.
    return [[register], [new SiteSource(crawler, search), ...vat.slice(0, 1)], [registerAgain, new PhoneSource()], vat.slice(1)];
  };
  const enricher = new Enricher(outside.stages ?? stages(), optOut, logger);
  const jobs = new JobStore(db, new Vault(config.ENRICHMENT_HASH_KEY), config.ENRICHMENT_JOBS_RETENTION_DAYS);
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
  };
  return { digests, keys, optOut, enricher, jobs, notifier, runner, purge };
}
