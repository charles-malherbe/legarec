import { ApiKeys } from './auth/api-keys';
import { createApp } from './app';
import { readConfig } from './config/config';
import { Digests } from './crypto/digest';
import { createLogger } from './logging/logger';
import { OptOutList } from './optout/optout';
import { openDatabase } from './storage/database';

const config = readConfig();
const logger = createLogger(config.ENRICHMENT_LOG_LEVEL);
const db = openDatabase(config.ENRICHMENT_DATABASE);
const digests = new Digests(config.ENRICHMENT_HASH_KEY);
const app = await createApp({
  logger,
  keys: new ApiKeys(db, digests, config.ENRICHMENT_DEFAULT_RATE_PER_MINUTE),
  optOut: new OptOutList(db, digests),
  // The sources come one lot at a time (README, « Avancement »).
  stages: [],
  syncTimeoutMs: config.ENRICHMENT_SYNC_TIMEOUT_MS,
  allowed: config.allowed,
  trusted: config.trusted,
});
await app.listen(config.ENRICHMENT_PORT, '0.0.0.0');
logger.info({ port: config.ENRICHMENT_PORT, environment: config.NODE_ENV }, 'listening');
