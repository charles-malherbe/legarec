import { z } from 'zod';
import { enrichmentJob, enrichmentStarted, type EmailCheck, type EnrichmentJob, type EnrichmentStarted } from '@legarec/contracts';
import type { Config } from '../../platform/config/config';
import { ApiError, conflict, notFound } from '../../platform/errors/api-error';

/** Less than a transaction lasts (Database.run): a service that hangs never keeps a connection to PostgreSQL. */
const LIST_MS = 3_000;
const FILE_MS = 8_000;
const refusal = z.object({ error: z.object({ code: z.string(), problem: z.string().optional() }) });
const verification = z.object({
  status: z.enum(['deliverable', 'undeliverable', 'risky', 'unknown']),
  suggestion: z.string().nullable(),
  checks: z.object({ domain_exists: z.boolean().nullable(), smtp_check: z.string(), disposable: z.boolean() }),
});
export const UNCHECKED: EmailCheck = { verdict: 'UNKNOWN', suggestion: null };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/**
 * The enrichment service (apps/enrichment), a container of the same machine on a closed network, reached as the database and
 * Valkey are: nothing here goes out to the Internet. One key for the application; each colleague is told apart by their own
 * mark (their identifier, of which the service keeps a digest), so that a file is seen by the person who sent it alone.
 */
export class EnrichmentClient {
  /**
   * `stored`: the key of Secrets et clés (ENRICHMENT_API_KEY, 19/12/2026), read in the transaction of the request. While the
   * vault holds none, the former value of /etc/legarec/api.env is used.
   */
  constructor(
    private readonly config: Pick<Config, 'ENRICHMENT_URL' | 'ENRICHMENT_API_KEY'>,
    private readonly stored: () => Promise<string | null> = async () => null,
  ) {}

  /** The key to send, or null: the service is then off. */
  private async key(): Promise<string | null> {
    if (!this.config.ENRICHMENT_URL) return null;
    return (await this.stored()) ?? this.config.ENRICHMENT_API_KEY ?? null;
  }

  async connected(): Promise<boolean> {
    return (await this.key()) !== null;
  }

  async list(owner: string): Promise<EnrichmentJob[]> {
    const answer = await this.ask(owner, 'GET', '/v1/jobs');
    return z.object({ jobs: z.array(enrichmentJob) }).parse(await answer.json()).jobs;
  }

  async send(owner: string, bytes: Uint8Array): Promise<EnrichmentStarted> {
    const answer = await this.ask(owner, 'POST', '/v1/jobs/csv', bytes);
    return enrichmentStarted.parse(await answer.json());
  }

  async file(owner: string, id: string): Promise<Uint8Array> {
    const answer = await this.ask(owner, 'GET', `/v1/jobs/${checked(id)}/csv`);
    return new Uint8Array(await answer.arrayBuffer());
  }

  async remove(owner: string, id: string): Promise<void> {
    await this.ask(owner, 'DELETE', `/v1/jobs/${checked(id)}`);
  }

  /**
   * One address, in the body, never kept. Whatever goes wrong is `UNKNOWN`: the form goes on without the advice. `mailbox`:
   * ask the mail server too, if the service is allowed to (off by default); never for someone outside the firm.
   */
  async check(email: string, mailbox: boolean): Promise<EmailCheck> {
    try {
      const key = await this.key();
      if (!key) return UNCHECKED;
      const answer = await fetch(`${this.config.ENRICHMENT_URL}/v1/verify`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(mailbox ? FILE_MS : LIST_MS),
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ email, ...(mailbox ? {} : { smtp: false }) }),
      });
      if (!answer.ok) return UNCHECKED;
      return verdictOf(email, verification.parse(await answer.json()));
    } catch {
      return UNCHECKED;
    }
  }

  private async ask(owner: string, method: string, path: string, body?: Uint8Array): Promise<Response> {
    const key = await this.key();
    if (!key) throw conflict('ENRICHMENT_OFF');
    let answer: Response;
    try {
      answer = await fetch(`${this.config.ENRICHMENT_URL}${path}`, {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(path === '/v1/jobs' ? LIST_MS : FILE_MS),
        headers: {
          authorization: `Bearer ${key}`,
          'enrichment-owner': owner,
          ...(body ? { 'content-type': 'text/csv' } : {}),
        },
        ...(body ? { body: new Uint8Array(body) } : {}),
      });
    } catch {
      throw unavailable();
    }
    if (answer.ok) return answer;
    const said = refusal.safeParse(await answer.json().catch(() => null));
    const { code = '', problem = '' } = said.success ? said.data.error : {};
    if (answer.status === 404) throw notFound();
    if (answer.status === 409) throw conflict('ENRICHMENT_RUNNING');
    if (answer.status === 413 || problem === 'too-many-rows') throw new ApiError(422, 'CSV_TOO_LONG');
    if (answer.status === 422) throw new ApiError(422, code === 'CSV_COLUMNS' ? 'CSV_COLUMNS' : 'CSV_UNREADABLE');
    if (answer.status === 429) throw new ApiError(429, 'ENRICHMENT_BUSY');
    // A key refused, a breakdown: nothing the person at the screen can do.
    throw unavailable();
  }
}

function verdictOf(email: string, { status, suggestion, checks }: z.infer<typeof verification>): EmailCheck {
  // Neither DNS nor anyone answered, or the person objected to any processing: nothing is said.
  if (checks.domain_exists === null) return UNCHECKED;
  const verdict =
    status === 'deliverable'
      ? 'DELIVERABLE'
      : status === 'undeliverable'
        ? checks.smtp_check === 'rejected'
          ? 'REFUSED'
          : 'NO_MAIL'
        : checks.disposable
          ? 'DISPOSABLE'
          : 'DOMAIN_OK';
  return { verdict, suggestion: suggestion ? `${email.slice(0, email.lastIndexOf('@'))}@${suggestion}` : null };
}

const unavailable = () => new ApiError(503, 'ENRICHMENT_UNAVAILABLE');
function checked(id: string): string {
  if (!UUID.test(id)) throw notFound();
  return id;
}
