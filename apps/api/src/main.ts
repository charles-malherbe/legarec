import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { readConfig, retiredIn } from './platform/config/config';
import { Database } from './platform/database/database';
import { createLogger } from './platform/logging/logger';
import { connectValkey } from './platform/queue/valkey';

const config = readConfig(process.env);
const logger = createLogger(config.LOG_LEVEL);
// Moved to Paramètres techniques (07/12/2026): a line left in api.env is ignored, and said, without its value.
for (const name of retiredIn(process.env)) logger.warn({ context: name }, 'retired startup value ignored, set in Paramètres techniques');
const valkey = connectValkey(config.VALKEY_URL, 'api');
// Without a listener, a lost connection would stop the process; the client reconnects by itself.
valkey.on('error', () => logger.warn('valkey unreachable'));
await valkey.connect().catch(() => undefined);

// The e-mail templates beside `dist/`, as the worker reads them: « E-mails transactionnels » of Paramètres › Modèles.
const emailTemplates = fileURLToPath(new URL('../templates/emails/', import.meta.url));
const pdfTemplates = fileURLToPath(new URL('../templates/pdf/', import.meta.url));
const app = await createApp({ config, logger, database: new Database(config.DATABASE_URL), valkey, emailTemplates, pdfTemplates });
await app.listen(config.PORT, config.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
logger.info({ port: config.PORT, environment: config.NODE_ENV }, 'api ready');
