import { describe, expect, it, vi } from 'vitest';
import { Digests } from '../crypto/digest';
import type { AppLogger } from '../logging/logger';
import { recordInput, type FieldName } from '../model/fields';
import { OptOutList } from '../optout/optout';
import { openDatabase } from '../storage/database';
import { Enricher } from './enricher';
import type { Source, SourceContext } from './source';

const source = (id: string, provides: FieldName[], run: (context: SourceContext) => Promise<void> | void, applies: Source['applies'] = () => true): Source => ({
  id,
  provides,
  applies,
  run: async (context) => run(context),
});
const sure = (value: string) => ({ value, method: 'test', confidence: 0.95, verifies: true });
const never = new Promise<void>(() => {});

function world(stages: Source[][]) {
  const optOut = new OptOutList(openDatabase(':memory:'), new Digests('test-only-hash-key-0123456789abcdef'));
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies AppLogger;
  const enricher = new Enricher(stages, optOut, logger);
  return {
    optOut,
    logger,
    enrich: (record: Record<string, string>, options: { overwrite?: boolean; timeoutMs?: number; signal?: AbortSignal } = {}) =>
      enricher.enrich(recordInput.parse(record), { overwrite: false, timeoutMs: 5_000, ...options }),
  };
}

describe('Enricher', () => {
  it('runs the stages in order, each one knowing what the earlier ones established', async () => {
    const seen: unknown[] = [];
    const { enrich } = world([
      [source('registry', ['siren', 'legalName'], (context) => (context.report('siren', sure('552100554')), context.report('legalName', sure('EXEMPLE SA'))))],
      [source('vies', ['vatNumber'], (context) => (seen.push(context.known('siren')), context.report('vatNumber', sure('FR12552100554'))))],
    ]);
    const { complete, fields } = await enrich({ company: 'Exemple' });
    expect(complete).toBe(true);
    expect(seen).toEqual(['552100554']);
    expect(fields.siren).toMatchObject({ value: '552100554', status: 'VERIFIED', source: 'registry' });
    expect(fields.vatNumber).toMatchObject({ value: 'FR12552100554', source: 'vies' });
    expect(Object.keys(fields).sort()).toEqual(['company', 'legalName', 'siren', 'vatNumber']);
  });

  it('gives the sources a given value in its plain form, unless it is malformed', async () => {
    const seen: unknown[] = [];
    const look = source('registry', ['siren'], (context) => void seen.push(context.known('siren'), context.known('domain'), context.known('email')));
    const { enrich } = world([[look]]);
    const { fields } = await enrich({ siren: '552 100 554', website: 'https://www.Exemple.fr/contact', email: 'pas une adresse' });
    expect(seen).toEqual(['552100554', 'exemple.fr', null]);
    expect(fields.email).toMatchObject({ value: 'pas une adresse', status: 'INVALID', method: 'format', source: 'input' });
    expect(fields.siren).toMatchObject({ value: '552 100 554', status: 'UNVERIFIED' });
  });

  it('a source that fails leaves its fields unknown, the others are answered', async () => {
    const { enrich, logger } = world([
      [
        source('registry', ['legalName'], () => Promise.reject(new TypeError('fiche de marie@exemple.fr'))),
        source('website', ['phone'], (context) => context.report('phone', sure('0123456789'))),
      ],
    ]);
    const { complete, fields } = await enrich({ company: 'Exemple' });
    expect(complete).toBe(true);
    expect(fields.legalName).toMatchObject({ value: null, status: 'UNKNOWN', retryable: true });
    expect(fields.phone).toMatchObject({ status: 'VERIFIED' });
    expect(logger.warn).toHaveBeenCalledWith({ source: 'registry', errorType: 'TypeError' }, 'source failed');
  });

  it('does not call a source that does not apply', async () => {
    const run = vi.fn();
    const { enrich } = world([[source('vies', ['vatNumber'], run, ({ known }) => known('siren') !== null)]]);
    expect((await enrich({ company: 'Exemple' })).fields.vatNumber).toMatchObject({ status: 'NOT_FOUND' });
    expect(run).not.toHaveBeenCalled();
  });

  it('at the end of the time, answers what was found and says what is missing', async () => {
    const late = vi.fn();
    let signal: AbortSignal | undefined;
    const { enrich } = world([
      [source('registry', ['legalName'], (context) => context.report('legalName', sure('EXEMPLE SA')))],
      [
        // Ignores the signal, and speaks too late.
        source('website', ['phone', 'genericEmail'], async (context) => {
          signal = context.signal;
          context.report('phone', sure('0123456789'));
          await never;
        }),
      ],
      [source('smtp', ['email'], late)],
    ]);
    const { complete, fields } = await enrich({ company: 'Exemple', email: 'marie@exemple.fr' }, { timeoutMs: 100 });
    expect(complete).toBe(false);
    expect(signal?.aborted).toBe(true);
    expect(late).not.toHaveBeenCalled();
    expect(fields.legalName).toMatchObject({ status: 'VERIFIED', retryable: false });
    expect(fields.phone).toMatchObject({ value: '0123456789', status: 'VERIFIED' });
    expect(fields.genericEmail).toMatchObject({ value: null, status: 'INCOMPLETE', retryable: true });
    expect(fields.email).toMatchObject({ value: 'marie@exemple.fr', status: 'INCOMPLETE', retryable: true });
  });

  it('stops when the caller leaves', async () => {
    const run = vi.fn();
    const { enrich } = world([[source('registry', ['legalName'], run)]]);
    expect((await enrich({ company: 'Exemple' }, { signal: AbortSignal.abort() })).complete).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('lets a source speak only of the fields it declares', async () => {
    const { enrich } = world([[source('registry', ['legalName'], (context) => context.report('phone', sure('0123456789')))]]);
    expect((await enrich({ company: 'Exemple' })).fields).toMatchObject({ legalName: { status: 'UNKNOWN' } });
  });
});

describe('the opt-out list', () => {
  it.each([
    ['siren', '552100554', { siren: '552 100 554' }],
    ['siren', '552100554', { siret: '55210055400021' }],
    ['domain', 'exemple.fr', { website: 'https://www.exemple.fr' }],
    ['domain', 'exemple.fr', { website: 'https://boutique.exemple.fr/contact' }],
    ['domain', 'exemple.fr', { email: 'marie@exemple.fr' }],
    ['email', 'marie@exemple.fr', { email: 'Marie@Exemple.fr', company: 'Exemple' }],
  ] as const)('before: a refused %s calls no source at all and returns nothing', async (kind, value, record) => {
    const run = vi.fn();
    const { enrich, optOut } = world([[source('registry', ['legalName', 'email'], run)]]);
    optOut.add(kind, value, 'k');
    const { fields } = await enrich(record as Record<string, string>);
    expect(run).not.toHaveBeenCalled();
    for (const result of Object.values(fields)) expect(result).toMatchObject({ value: null, status: 'OPTED_OUT' });
    expect(fields.legalName).toBeDefined();
  });

  it('during: a company learned to be refused stops everything before the next request', async () => {
    const crawl = vi.fn();
    let signal: AbortSignal | undefined;
    const { enrich, optOut } = world([
      [
        source('registry', ['siren', 'legalName'], async (context) => {
          signal = context.signal;
          context.report('legalName', sure('EXEMPLE SA'));
          context.report('siren', sure('552100554'));
          await never;
        }),
      ],
      [source('website', ['phone'], crawl)],
    ]);
    optOut.add('siren', '552100554', 'k');
    const { fields } = await enrich({ company: 'Exemple' });
    expect(signal?.aborted).toBe(true);
    expect(crawl).not.toHaveBeenCalled();
    expect(JSON.stringify(fields)).not.toMatch(/552100554|EXEMPLE/u);
    expect(fields.legalName).toMatchObject({ value: null, status: 'OPTED_OUT' });
  });

  it('after: a found e-mail on the list is withheld alone, as a value, in a conflict or among candidates', async () => {
    const find = source(
      'website',
      ['email', 'phone'],
      (context) => (context.report('email', sure('marie@exemple.fr')), context.report('phone', sure('0123456789'))),
    );
    const { enrich, optOut } = world([[find]]);
    optOut.add('email', 'marie@exemple.fr', 'k');
    const empty = await enrich({ company: 'Exemple' });
    expect(empty.fields.email).toMatchObject({ value: null, status: 'OPTED_OUT' });
    expect(empty.fields.phone).toMatchObject({ status: 'VERIFIED' });
    const conflict = await enrich({ email: 'paul@exemple.fr' }, { overwrite: true });
    expect(conflict.fields.email).toMatchObject({ value: 'paul@exemple.fr', status: 'UNVERIFIED' });
    expect(JSON.stringify([empty, conflict])).not.toContain('marie');
  });

  it('after: a refused candidate leaves the list of candidates', async () => {
    const guess = (value: string) => ({ value, method: 'name', confidence: 0.7, candidate: true });
    const { enrich, optOut } = world([
      [source('registry', ['siren'], (context) => (context.report('siren', guess('552100554')), context.report('siren', guess('732829320'))))],
    ]);
    optOut.add('siren', '552100554', 'k');
    const { fields } = await enrich({ company: 'Exemple' });
    expect(fields.siren).toMatchObject({ status: 'AMBIGUOUS', candidates: [{ value: '732829320' }] });
    expect(JSON.stringify(fields)).not.toContain('552100554');
  });

  it('after: an entry added while the sources were running counts', async () => {
    const { enrich, optOut } = world([
      [source('website', ['phone'], (context) => (context.report('phone', sure('0123456789')), void optOut.add('domain', 'exemple.fr', 'k')))],
    ]);
    expect((await enrich({ website: 'exemple.fr' })).fields.phone).toMatchObject({ value: null, status: 'OPTED_OUT' });
  });
});
