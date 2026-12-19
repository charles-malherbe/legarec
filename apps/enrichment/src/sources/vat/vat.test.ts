import { describe, expect, it, vi } from 'vitest';
import { Digests } from '../../crypto/digest';
import { Enricher } from '../../enrich/enricher';
import type { Source } from '../../enrich/source';
import type { AppLogger } from '../../logging/logger';
import { recordInput } from '../../model/fields';
import type { Hop, HopAnswer } from '../../net/safe-fetch';
import { Throttle } from '../../net/throttle';
import { OptOutList } from '../../optout/optout';
import { Cache } from '../../storage/cache';
import { openDatabase } from '../../storage/database';
import { frenchVatNumber, VatSource } from './vat';
import { VIES, ViesClient } from './vies';

const SIREN = '732829320';
const NUMBER = 'FR44732829320';
const busy = (error: string) => ({ actionSucceed: false, errorWrappers: [{ error }] });
const said = (valid: boolean, vatNumber = NUMBER.slice(2)) => ({
  countryCode: 'FR',
  vatNumber,
  requestDate: '2026-12-19T00:19:34.630Z',
  valid,
  name: 'EXEMPLE FICTIF',
  address: '1 RUE DES TESTS',
});

function world(reply: (count: number, hop: Hop) => unknown, register: Source['run'] = async () => {}) {
  const hops: Hop[] = [];
  const transport = async (hop: Hop): Promise<HopAnswer> => {
    const body = await reply(hops.push(hop), hop);
    if (typeof body === 'number') return { status: body, headers: {}, body: Buffer.from('<html>'), truncated: false };
    return { status: 200, headers: {}, body: Buffer.from(JSON.stringify(body)), truncated: false };
  };
  const db = openDatabase(':memory:');
  const digests = new Digests('test-only-hash-key-0123456789abcdef');
  const optOut = new OptOutList(db, digests);
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies AppLogger;
  let day = new Date('2026-12-19T10:00:00.000Z');
  const now = () => day;
  const pauses: number[] = [];
  const vies = new ViesClient({
    cache: new Cache(db, digests, 30, now),
    throttle: new Throttle(1_000_000),
    userAgent: 'Test/1.0 (+https://exemple.fr)',
    transport,
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    now: () => day.getTime(),
    pause: async (ms) => void pauses.push(ms),
  });
  const registry: Source = { id: 'registry', provides: ['siren', 'administrativeStatus'], applies: () => true, run: register };
  const enricher = new Enricher([[registry], [new VatSource(vies)]], optOut, logger, now);
  return {
    hops,
    pauses,
    db,
    vies,
    optOut,
    logger,
    later: (date: string) => (day = new Date(date)),
    vat: async (record: Record<string, string> = { siren: SIREN }, timeoutMs = 5_000) => {
      const { fields } = await enricher.enrich(recordInput.parse(record), { overwrite: false, timeoutMs });
      return fields.vatNumber;
    },
  };
}

describe('frenchVatNumber', () => {
  it.each([
    ['356000000', 'FR39356000000'],
    ['732829320', 'FR44732829320'],
    // A key under ten keeps its zero.
    ['552100555', 'FR02552100555'],
  ])('%s → %s', (siren, number) => expect(frenchVatNumber(siren)).toBe(number));

  it('always has two digits for a key', () => {
    for (let siren = 100_000_000; siren < 100_000_097; siren += 1) expect(frenchVatNumber(String(siren))).toMatch(/^FR\d{11}$/u);
  });
});

describe('the VAT number of a record', () => {
  it('is answered once VIES says it is active, with its provenance', async () => {
    const { vat, hops } = world(() => said(true));
    expect(await vat()).toEqual({
      value: NUMBER,
      status: 'VERIFIED',
      confidence: 0.99,
      source: 'vies',
      sourceUrl: 'https://ec.europa.eu/taxation_customs/vies/',
      method: 'computed-from-siren',
      checkedAt: '2026-12-19T10:00:00.000Z',
      retryable: false,
    });
    expect(hops[0]).toMatchObject({ method: 'POST', headers: { 'User-Agent': 'Test/1.0 (+https://exemple.fr)' } });
    expect(hops[0]?.url.href).toBe(VIES);
    expect(JSON.parse(String(hops[0]?.body))).toEqual({ countryCode: 'FR', vatNumber: '44732829320' });
  });

  it('inactive, is never shown', async () => {
    const { vat } = world(() => said(false));
    const result = await vat();
    expect(result).toMatchObject({ value: null, status: 'NOT_FOUND', retryable: false });
    expect(JSON.stringify(result)).not.toContain(SIREN);
  });

  it.each(['MS_UNAVAILABLE', 'SERVICE_UNAVAILABLE', 'TIMEOUT', 'INVALID_INPUT', 'SOMETHING_NEW'])(
    '%s: unknown, never shown, to be asked again',
    async (code) => {
      const { vat, hops, logger } = world(() => busy(code));
      const result = await vat();
      expect(result).toMatchObject({ value: null, status: 'UNKNOWN', retryable: true });
      expect(JSON.stringify(result)).not.toContain(SIREN);
      expect(hops).toHaveLength(1);
      expect(logger.warn).toHaveBeenCalledWith({ source: 'vies', errorType: 'ViesUnavailable' }, 'source failed');
    },
  );

  it.each([[503], [{ valid: 'yes' }], [said(true, '39356000000')], [null]])('an answer that is not the one expected says nothing: %j', async (body) => {
    expect(await world(() => body).vat()).toMatchObject({ value: null, status: 'UNKNOWN', retryable: true });
  });

  it.each(['MS_MAX_CONCURRENT_REQ', 'GLOBAL_MAX_CONCURRENT_REQ', 'GLOBAL_MAX_CONCURRENT_REQ_TIME'])(
    '%s: asked again after a pause, three times at most',
    async (code) => {
      const free = world((count) => (count < 3 ? busy(code) : said(true)));
      expect(await free.vat()).toMatchObject({ value: NUMBER, status: 'VERIFIED' });
      expect(free.pauses).toEqual([1_000, 3_000]);
      const full = world(() => busy(code));
      expect(await full.vat()).toMatchObject({ status: 'UNKNOWN', retryable: true });
      expect(full.hops).toHaveLength(3);
    },
  );

  it('blocked, VIES is left alone for an hour', async () => {
    const { vat, hops, later } = world((count) => (count === 1 ? busy('IP_BLOCKED') : said(true)));
    expect(await vat()).toMatchObject({ status: 'UNKNOWN' });
    expect(await vat()).toMatchObject({ status: 'UNKNOWN' });
    expect(hops).toHaveLength(1);
    later('2026-12-19T11:00:01.000Z');
    expect(await vat()).toMatchObject({ status: 'VERIFIED' });
  });

  it('is no surer than the SIREN it comes from', async () => {
    const report =
      (confidence: number): Source['run'] =>
      async (context) =>
        context.report('siren', { value: SIREN, method: 'name-search', confidence, verifies: confidence >= 0.9 });
    expect(await world(() => said(true), report(0.75)).vat({ company: 'Exemple' })).toMatchObject({ value: NUMBER, status: 'PROBABLE', confidence: 0.75 });
    expect(await world(() => said(true), report(0.92)).vat({ company: 'Exemple' })).toMatchObject({ status: 'VERIFIED', confidence: 0.92 });
    // Given, but carrying another name in the register.
    expect(await world(() => said(true), report(0.5)).vat()).toMatchObject({ status: 'PROBABLE', confidence: 0.5 });
  });

  it('is not asked without a single SIREN, for a company that has ceased, abroad, or refused', async () => {
    const candidate: Source['run'] = async (context) => context.report('siren', { value: SIREN, method: 'name-search', confidence: 0.9, candidate: true });
    const ceased: Source['run'] = async (context) =>
      context.report('administrativeStatus', { value: 'CLOSED', method: 'number-lookup', confidence: 0.99, verifies: true });
    const worlds = [
      world(() => said(true), candidate),
      world(() => said(true), ceased),
      world(() => said(true)),
      world(() => said(true)),
      world(() => said(true)),
    ] as const;
    worlds[3].optOut.add('siren', SIREN, 'k');
    const results = [
      await worlds[0].vat({ company: 'Exemple' }),
      await worlds[1].vat(),
      await worlds[2].vat({ siren: SIREN, country: 'BE' }),
      await worlds[3].vat(),
      await worlds[4].vat({ siren: '732829321' }),
    ];
    expect(results.map((result) => result?.status)).toEqual(['NOT_FOUND', 'NOT_FOUND', 'NOT_FOUND', 'OPTED_OUT', 'NOT_FOUND']);
    for (const { hops } of worlds) expect(hops).toHaveLength(0);
  });
});

describe('a slow VIES', () => {
  it('answers too late for this time, in time for the next: nothing is asked twice', async () => {
    let answer: (body: unknown) => void = () => {};
    const { vat, vies, hops } = world(() => new Promise((resolve) => (answer = resolve)));
    expect(await vat({ siren: SIREN }, 100)).toMatchObject({ value: null, status: 'INCOMPLETE', retryable: true });
    const waiting = vies.check(NUMBER);
    answer(said(true));
    expect(await waiting).toMatchObject({ active: true });
    expect(await vat()).toMatchObject({ value: NUMBER, status: 'VERIFIED' });
    expect(hops).toHaveLength(1);
  });

  it('a failure nobody waits for any more harms nothing', async () => {
    let fail: (error: Error) => void = () => {};
    const { vat } = world(() => new Promise((_resolve, reject) => (fail = reject)));
    expect(await vat({ siren: SIREN }, 100)).toMatchObject({ status: 'INCOMPLETE' });
    fail(new Error('socket'));
    await new Promise((resolve) => setImmediate(resolve));
  });
});

describe('what is kept', () => {
  it('an active number for the retention, an inactive one for a day, and neither the number nor a name', async () => {
    let valid = false;
    const { vat, hops, later, db } = world(() => said(valid));
    await vat();
    later('2026-12-19T20:00:00.000Z');
    await vat();
    expect(hops).toHaveLength(1);
    valid = true;
    later('2026-12-20T20:00:00.000Z');
    expect(await vat()).toMatchObject({ status: 'VERIFIED' });
    later('2027-01-15T10:00:00.000Z');
    expect(await vat()).toMatchObject({ status: 'VERIFIED', checkedAt: '2026-12-20T20:00:00.000Z' });
    expect(hops).toHaveLength(2);
    const rows = JSON.stringify(db.prepare('SELECT * FROM cache').all());
    for (const text of [SIREN, 'FICTIF', 'TESTS']) expect(rows).not.toContain(text);
  });
});
