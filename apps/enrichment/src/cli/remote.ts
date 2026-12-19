import { setTimeout as sleep } from 'node:timers/promises';
import type { CsvFormat } from '../csv/write';
import type { Enrichment } from '../enrich/enricher';
import type { RecordInput } from '../model/fields';

/** The service refused: its status and its code, which never quote what was sent. */
export class RemoteRefused extends Error {
  override readonly name = 'RemoteRefused';
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`${status} ${code}`);
  }
}

/** The service, seen from another machine with a key: what the command line uses with `--api`. */
export class RemoteService {
  private readonly base: string;

  constructor(
    address: string,
    private readonly key: string,
    private readonly wait: (ms: number) => Promise<unknown> = sleep,
  ) {
    const url = new URL(address);
    // A key never travels in clear, except to this very machine.
    if (url.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new RangeError('https');
    this.base = url.origin;
  }

  private async ask(path: string, init: RequestInit = {}): Promise<Response> {
    for (;;) {
      const response = await fetch(`${this.base}${path}`, { ...init, redirect: 'error', headers: { ...init.headers, Authorization: `Bearer ${this.key}` } });
      if (response.status === 429) {
        await this.wait(Math.min(600, Number(response.headers.get('retry-after')) || 10) * 1000);
        continue;
      }
      if (response.ok) return response;
      const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
      throw new RemoteRefused(response.status, body?.error?.code ?? 'UNKNOWN');
    }
  }

  async enrich(record: RecordInput): Promise<Enrichment> {
    const response = await this.ask('/v1/enrich', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ record }) });
    return (await response.json()) as Enrichment;
  }

  /** Sends the file, waits for the end, brings it back; then erases it there. */
  async csv(
    file: Buffer,
    options: { overwrite: boolean; columns: string; format: CsvFormat; onProgress: (done: number, total: number) => void },
  ): Promise<string> {
    const query = new URLSearchParams({ overwrite: String(options.overwrite), ...(options.columns ? { columns: options.columns } : {}) });
    const sent = await this.ask(`/v1/jobs/csv?${query}`, { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: new Uint8Array(file) });
    const { id } = (await sent.json()) as { id: string };
    for (;;) {
      const job = (await (await this.ask(`/v1/jobs/${id}?limit=0`)).json()) as { status: string; done: number; total: number };
      options.onProgress(job.done, job.total);
      if (job.status === 'FINISHED') break;
      await this.wait(5_000);
    }
    const text = await (await this.ask(`/v1/jobs/${id}/csv?format=${options.format}`)).arrayBuffer();
    await this.ask(`/v1/jobs/${id}`, { method: 'DELETE' });
    return Buffer.from(text).toString('utf8');
  }
}
