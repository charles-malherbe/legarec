import { afterEach, describe, expect, it } from 'vitest';
import type { Source } from '../src/enrich/source';
import { startService, type TestService } from './app';

let service: TestService | undefined;
afterEach(async () => {
  await service?.close();
  service = undefined;
});

/** The answer as a client reads it. */
interface Answer {
  complete: boolean;
  fields: Record<'phone' | 'genericEmail', { status: string; checkedAt: string }>;
}

const website: Source = {
  id: 'website',
  provides: ['phone', 'genericEmail'],
  applies: () => true,
  run: async (context) => {
    context.report('phone', { value: '01 99 99 99 99', method: 'contact-page', confidence: 0.95, verifies: true, sourceUrl: 'https://exemple.fr/contact' });
    if (context.record.company === 'Lente') await new Promise(() => {});
    if (context.record.company === 'Panne') throw new Error('contact de jeanne.martin@exemple.fr');
  },
};
async function start(env: Record<string, string> = {}) {
  service = await startService(env, undefined, [[website]]);
  const { token } = service.keys.create({ name: 'crm' });
  const { url } = service;
  return async (body: unknown, key: string | null = token) => {
    const response = await fetch(`${url}/v1/enrich`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as Answer };
  };
}

describe('POST /v1/enrich', () => {
  it('asks for a key', async () => {
    const post = await start();
    expect((await post({ record: { company: 'Exemple' } }, null)).status).toBe(401);
  });

  it('answers a record with the provenance of each value', async () => {
    const post = await start();
    const { status, body } = await post({ record: { company: 'Exemple', firstName: '' } });
    expect(status).toBe(200);
    expect(body.complete).toBe(true);
    expect(body.fields.phone).toMatchObject({
      value: '01 99 99 99 99',
      status: 'VERIFIED',
      confidence: 0.95,
      source: 'website',
      sourceUrl: 'https://exemple.fr/contact',
      method: 'contact-page',
    });
    expect(Date.parse(body.fields.phone.checkedAt)).not.toBeNaN();
    expect(body.fields.genericEmail).toMatchObject({ value: null, status: 'NOT_FOUND' });
  });

  it('keeps a given value and says the conflict, or replaces it with overwrite', async () => {
    const post = await start();
    const record = { company: 'Exemple', phone: '0123456789' };
    expect((await post({ record })).body.fields.phone).toMatchObject({
      value: '0123456789',
      status: 'CONFLICT',
      found: { value: '01 99 99 99 99', source: 'website' },
    });
    expect((await post({ record, options: { overwrite: true } })).body.fields.phone).toMatchObject({ value: '01 99 99 99 99', replaced: '0123456789' });
  });

  it('answers the partial result at the end of the time, never an error, and never beyond the limit of the service', async () => {
    const post = await start({ ENRICHMENT_SYNC_TIMEOUT_MS: '200' });
    const { status, body } = await post({ record: { company: 'Lente' }, options: { timeoutMs: 60_000 } });
    expect(status).toBe(200);
    expect(body.complete).toBe(false);
    expect(body.fields.phone.status).toBe('VERIFIED');
    expect(body.fields.genericEmail).toMatchObject({ status: 'INCOMPLETE', retryable: true });
  });

  it('refuses a record nothing can be done with, or a body it does not know (422)', async () => {
    const post = await start();
    for (const record of [
      {},
      { firstName: 'Jeanne', lastName: 'Martin' },
      { company: '-' },
      { email: 'pas une adresse' },
      { company: 'x'.repeat(201) },
      { company: 'Exemple', linkedin: 'x' },
    ]) {
      const { status, body } = await post({ record });
      expect(status).toBe(422);
      expect(JSON.stringify(body)).not.toMatch(/Martin|pas une/u);
    }
    expect((await post({ record: { company: 'Exemple' }, options: { timeoutMs: 5 } })).status).toBe(422);
  });

  it('writes nothing of the record to the log, even when a source fails', async () => {
    const post = await start();
    await post({ record: { company: 'Panne', firstName: 'Jeanne', lastName: 'Martin', email: 'jeanne.martin@exemple.fr', phone: '+33612345678' } });
    const written = service?.logs.join('\n') ?? '';
    expect(written).toContain('"source":"website"');
    for (const value of ['Panne', 'Jeanne', 'jeanne', 'Martin', 'exemple', '612345678', '99 99']) expect(written).not.toContain(value);
  });
});
