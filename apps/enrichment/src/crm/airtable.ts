import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { safeFetch, type Resolve, type Transport } from '../net/safe-fetch';
import { Throttle } from '../net/throttle';
import type { Crm, CrmRecord } from './crm';

/** Documentation read on 19/12/2026: 5 requests a second for one base, then 429 and a pause of 30 seconds. */
const API = 'https://api.airtable.com/v0';
const PAUSE_MS = 30_000;
const record = z.object({ id: z.string(), fields: z.record(z.string(), z.unknown()) });
const page = z.object({ records: z.array(record), offset: z.string().optional() });

export class CrmRefused extends Error {
  override readonly name = 'CrmRefused';
  constructor(readonly status: number) {
    super(`CRM: ${status}`);
  }
}

/** The text of a cell. A picture, a button or a linked record is not a text: it counts as filled, so that it stays. */
function textOf(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value.join(', ');
  return value === null || value === undefined ? '' : '(non textuel)';
}
const cellsOf = ({ id, fields }: z.infer<typeof record>): CrmRecord => ({
  id,
  cells: Object.fromEntries(
    Object.entries(fields)
      .map(([name, value]) => [name, textOf(value)])
      .filter(([, text]) => text),
  ) as Record<string, string>,
});

export class Airtable implements Crm {
  private readonly throttle = new Throttle(4);
  private readonly address: string;

  constructor(
    private readonly parts: {
      token: string;
      base: string;
      table: string;
      view?: string | undefined;
      userAgent: string;
      transport?: Transport | undefined;
      resolve?: Resolve | undefined;
      pause?: (ms: number) => Promise<unknown>;
    },
  ) {
    this.address = `${API}/${parts.base}/${encodeURIComponent(parts.table)}`;
  }

  async *pages(): AsyncGenerator<CrmRecord[]> {
    let offset: string | undefined;
    do {
      // By POST: no name of a view in a URL.
      const answer = page.parse(await this.ask('POST', `${this.address}/listRecords`, { pageSize: 100, view: this.parts.view, offset }));
      yield answer.records.map(cellsOf);
      offset = answer.offset;
    } while (offset);
  }

  async fresh(id: string): Promise<CrmRecord | null> {
    try {
      return cellsOf(record.parse(await this.ask('GET', `${this.address}/${encodeURIComponent(id)}`)));
    } catch (error) {
      if (error instanceof CrmRefused && error.status === 404) return null;
      throw error;
    }
  }

  /** PATCH changes the cells named and leaves the others. Without `typecast`: it would add choices to a list nobody asked for. */
  async write(id: string, cells: Record<string, string>): Promise<void> {
    await this.ask('PATCH', this.address, { records: [{ id, fields: cells }] });
  }

  private async ask(method: 'GET' | 'POST' | 'PATCH', url: string, body?: unknown, attempt = 0): Promise<unknown> {
    const { token, userAgent, transport, resolve, pause = sleep } = this.parts;
    await this.throttle.turn();
    const answer = await safeFetch(url, {
      method,
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': userAgent },
      body: body === undefined ? undefined : JSON.stringify(body),
      timeoutMs: 30_000,
      maxBytes: 20 * 1024 * 1024,
      // The token goes to Airtable and nowhere else.
      maxRedirects: 0,
      transport,
      resolve,
    });
    if (answer.status === 429 && attempt < 3) {
      await pause(PAUSE_MS);
      return this.ask(method, url, body, attempt + 1);
    }
    if (answer.status !== 200) throw new CrmRefused(answer.status);
    return JSON.parse(answer.body.toString('utf8')) as unknown;
  }
}
