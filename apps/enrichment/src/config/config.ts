import { BlockList, isIP } from 'node:net';
import { z } from 'zod';

const flag = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((value) => value === 'true' || value === '1');
const positive = (fallback: number, max: number) => z.coerce.number().int().min(1).max(max).default(fallback);

/** A list of addresses or networks, « 192.0.2.10, 198.51.100.0/24, 2001:db8::/32 »: each one is checked here, at start. */
const networks = z
  .string()
  .optional()
  .transform((text, context) => {
    const items = (text ?? '')
      .split(/[\s,]+/u)
      .map((item) => item.trim())
      .filter(Boolean);
    for (const item of items) {
      const [address = '', bits] = item.split('/');
      const family = isIP(address);
      const prefix = bits === undefined ? (family === 6 ? 128 : 32) : Number(bits);
      if (!family || !Number.isInteger(prefix) || prefix < 0 || prefix > (family === 6 ? 128 : 32)) {
        context.addIssue({ code: 'custom', message: 'Not an address or a network.' });
        return z.NEVER;
      }
    }
    return items;
  });

/**
 * Everything the service reads from its environment, checked once at start: a wrong value stops it there, never later in a
 * request. The secret and the durations are the only things to set in production; every other value has a safe default.
 */
const schema = z.object({
  NODE_ENV: z.enum(['production', 'development', 'test']).default('development'),
  ENRICHMENT_PORT: z.coerce.number().int().min(1).max(65_535).default(3100),
  /** The SQLite file: keys, opt-out list, jobs, cache, e-mail formats per domain. Never a contact. */
  ENRICHMENT_DATABASE: z.string().min(1).default('./data/enrichment.sqlite'),
  /** Key of the HMAC that hides the values of the opt-out list and the API keys. At least 32 characters, drawn at random. */
  ENRICHMENT_HASH_KEY: z.string().min(32, { error: 'ENRICHMENT_HASH_KEY: at least 32 characters.' }),
  ENRICHMENT_LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  /** Requests per minute of a key created without its own limit. */
  ENRICHMENT_DEFAULT_RATE_PER_MINUTE: positive(60, 10_000),
  /**
   * Second barrier behind the filter of the proxy: callers outside these networks are refused (403), whatever key they hold.
   * Empty: no check here, the proxy alone filters (development).
   */
  ENRICHMENT_ALLOWED_NETWORKS: networks,
  /** The proxies whose `X-Forwarded-For` is believed (the Docker network of Caddy). Empty: the address of the socket. */
  ENRICHMENT_TRUSTED_PROXIES: networks,
  /** The most time `POST /v1/enrich` takes; past it, what was found is answered, the rest said incomplete. */
  ENRICHMENT_SYNC_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(15_000),
  /**
   * What the answers are for. `prospecting`, the strict one by default: a company whose opposition to prospecting is recorded
   * in the public register is not processed at all. `other` (debt recovery, supplier file…): that opposition does not apply.
   * Our own opt-out list applies in both cases.
   */
  ENRICHMENT_PURPOSE: z.enum(['prospecting', 'other']).default('prospecting'),
  /** Requests per second to the API Recherche d'entreprises, which accepts 7 per address: the application asks it too. */
  ENRICHMENT_REGISTRY_RATE_PER_SECOND: z.coerce.number().int().min(1).max(7).default(5),
  /** Asks VIES, the European service, whether the French VAT number of a company is active. Its terms of use: question 527. */
  ENRICHMENT_VIES_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  /** Pages read at most on the site of a company, robots.txt not counted. */
  ENRICHMENT_SITE_MAX_PAGES: positive(5, 20),
  /** Key of the Brave Search API, to find the site of a company. Empty, the default: no search engine is asked. */
  ENRICHMENT_BRAVE_SEARCH_KEY: z.string().trim().default(''),
  /** The page that says who is asking, sent in the User-Agent of every request. */
  ENRICHMENT_CONTACT_URL: z.url({ protocol: /^https$/u }).default('https://legarec.fr'),
  /** Records worked on at the same time by the jobs; the direct requests are not counted. */
  ENRICHMENT_JOBS_CONCURRENCY: positive(3, 20),
  /** Records of one job, and lines of one CSV file, at most. */
  ENRICHMENT_JOBS_MAX_RECORDS: positive(5000, 50_000),
  /** The most time a job spends on one record, in milliseconds; what was not finished is asked again later. */
  ENRICHMENT_JOBS_RECORD_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600_000).default(60_000),
  /** Days a job and its results are kept, then purged. */
  ENRICHMENT_JOBS_RETENTION_DAYS: positive(30, 3650),
  /** Days a verification (register, VIES, MX, SMTP) is reused before being asked again. */
  ENRICHMENT_CACHE_RETENTION_DAYS: positive(30, 3650),
  /**
   * The SMTP probe of `POST /v1/verify` (src/verify): a conversation with the mail servers of the address that stops after
   * RCPT TO, never DATA. Off by default: on only once the server has its own name, PTR and SPF (README, « Vérification
   * d'adresses e-mail », and lot 11).
   */
  ENRICHMENT_SMTP_CHECK: flag,
  /** The name given in EHLO: the one the PTR of the server's address points to. */
  ENRICHMENT_SMTP_HELO_HOSTNAME: z
    .string()
    .regex(/^[a-z0-9.-]{1,253}$/iu)
    .default('localhost'),
  /** The sender of MAIL FROM, on a domain of the firm. */
  ENRICHMENT_SMTP_MAIL_FROM: z.email().default('verification@verif.legarec.fr'),
  /** The public IPv4 address the probe calls from: its name, its reverse and the SPF are checked against it at start. */
  ENRICHMENT_SMTP_ADDRESS: z.union([z.ipv4(), z.literal('')]).default(''),
  ENRICHMENT_SMTP_PORT: z.coerce.number().int().min(1).max(65_535).default(25),
  /** Seconds allowed to each step of a conversation (connection, each reply). */
  ENRICHMENT_SMTP_TIMEOUT: z.coerce.number().int().min(1).max(120).default(10),
  /** Mail hosts tried at most, by priority. */
  ENRICHMENT_SMTP_MAX_MX: positive(2, 10),
  /** SMTP conversations at once, all hosts together. */
  ENRICHMENT_SMTP_CONCURRENCY: positive(10, 100),
  /** SMTP conversations at once with one mail host. */
  ENRICHMENT_SMTP_PER_HOST: positive(2, 20),
  /** SMTP conversations a day with one domain: past it, `unknown` until tomorrow. */
  ENRICHMENT_SMTP_MAX_PER_DOMAIN_PER_DAY: positive(200, 100_000),
  /** Seconds allowed to each DNS question. */
  ENRICHMENT_DNS_TIMEOUT: z.coerce.number().int().min(1).max(60).default(5),
  /** Life, in memory, of what DNS and the servers said (MX, catch-all), in seconds. */
  ENRICHMENT_VERIFY_CACHE_TTL_SECONDS: z.coerce.number().int().min(1).max(86_400).default(3600),
  /** Addresses at most in `POST /v1/verify/batch`. */
  ENRICHMENT_VERIFY_MAX_BATCH: positive(100, 1000),
  /** The list of throwaway domains, one a line, read at start; missing, the built-in list alone. */
  ENRICHMENT_DISPOSABLE_DOMAINS_FILE: z.string().min(1).default('./data/disposable_domains.txt'),
  /** Days the e-mail format confirmed for a domain is believed. Never an address. */
  ENRICHMENT_FORMATS_RETENTION_DAYS: positive(180, 3650),
  /** Where the daily backup goes (src/storage/backup.ts). Empty, the default: none is made. */
  ENRICHMENT_BACKUP_DIR: z.string().default(''),
  ENRICHMENT_BACKUP_RETENTION_DAYS: positive(30, 365),
  /** `/v1/docs` and `/v1/openapi.json`, behind a key; off unless asked. */
  ENRICHMENT_DOCS: flag,
});

export type Config = z.infer<typeof schema> & { allowed: BlockList | null; trusted: BlockList | null };

function blockListOf(items: string[] | undefined): BlockList | null {
  if (!items?.length) return null;
  const list = new BlockList();
  for (const item of items) {
    const [address = '', bits] = item.split('/');
    const type = isIP(address) === 6 ? 'ipv6' : 'ipv4';
    if (bits === undefined) list.addAddress(address, type);
    else list.addSubnet(address, Number(bits), type);
  }
  return list;
}

/** Only the names of the wrong variables: a value may be a secret. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  constructor(readonly variables: string[]) {
    super(`Invalid configuration: ${variables.join(', ')}`);
  }
}

export function readConfig(env: Record<string, string | undefined> = process.env): Config {
  // A line left empty in the file of values is a line not filled: its default applies.
  const parsed = schema.safeParse(Object.fromEntries(Object.entries(env).filter(([, value]) => value !== '')));
  if (!parsed.success) throw new ConfigError([...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? '?')))]);
  // The probe speaks under a name of ours: never under « localhost » nor a bare word (README, « Vérification d'adresses e-mail »).
  if (parsed.data.ENRICHMENT_SMTP_CHECK && !parsed.data.ENRICHMENT_SMTP_HELO_HOSTNAME.includes('.')) throw new ConfigError(['ENRICHMENT_SMTP_HELO_HOSTNAME']);
  if (parsed.data.ENRICHMENT_SMTP_CHECK && !parsed.data.ENRICHMENT_SMTP_ADDRESS) throw new ConfigError(['ENRICHMENT_SMTP_ADDRESS']);
  return { ...parsed.data, allowed: blockListOf(parsed.data.ENRICHMENT_ALLOWED_NETWORKS), trusted: blockListOf(parsed.data.ENRICHMENT_TRUSTED_PROXIES) };
}
