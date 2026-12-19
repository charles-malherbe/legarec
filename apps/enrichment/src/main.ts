import { createApp } from './app';
import { compose } from './compose';
import { readConfig } from './config/config';
import { createLogger } from './logging/logger';
import { openDatabase } from './storage/database';

const config = readConfig();
const logger = createLogger(config.ENRICHMENT_LOG_LEVEL);
const parts = compose(config, openDatabase(config.ENRICHMENT_DATABASE), logger);
parts.purge();
setInterval(parts.purge, 3_600_000).unref();
const app = await createApp({
  ...parts,
  logger,
  docs: config.ENRICHMENT_DOCS,
  jobLimits: { records: config.ENRICHMENT_JOBS_MAX_RECORDS, waiting: config.ENRICHMENT_JOBS_MAX_RECORDS * 10 },
  syncTimeoutMs: config.ENRICHMENT_SYNC_TIMEOUT_MS,
  maxVerifyBatch: config.ENRICHMENT_VERIFY_MAX_BATCH,
  allowed: config.allowed,
  trusted: config.trusted,
});
await parts.openSmtp();
parts.runner.start();
await app.listen(config.ENRICHMENT_PORT, '0.0.0.0');
logger.info({ port: config.ENRICHMENT_PORT, environment: config.NODE_ENV }, 'listening');
