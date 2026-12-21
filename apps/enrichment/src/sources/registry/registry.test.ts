import { describe, expect, it, vi } from 'vitest';
import { Digests } from '../../crypto/digest';
import { Enricher } from '../../enrich/enricher';
import type { AppLogger } from '../../logging/logger';
import { recordInput } from '../../model/fields';
import type { Hop, HopAnswer } from '../../net/safe-fetch';
import { Throttle } from '../../net/throttle';
import { OptOutList } from '../../optout/optout';
import { Cache } from '../../storage/cache';
import { openDatabase } from '../../storage/database';
import { RegistryClient } from './client';
import { RegistrySource } from './registry';

/** Fictitious companies, in the shape the API answered on 18/12/2026. */
const company = (siren: string, name: string, more: Record<string, unknown> = {}) => ({
  siren,
  siren_conserve: null,
  nom_complet: name,
  nom_raison_sociale: name,
  sigle: null,
  etat_administratif: 'A',
  activite_principale: '70.22Z',
  activite_principale_naf25: '70.20Y',
  tranche_effectif_salarie: '11',
  date_creation: '2015-03-02',
  statut_diffusion: 'O',
  opposition_diffusion_commerciale: false,
  siege: place(`${siren}00074`, '12 RUE DES TESTS 75008 PARIS', '75008', 'PARIS'),
  matching_etablissements: [],
  dirigeants: [
    {
      type_dirigeant: 'personne physique',
      nom: 'FICTIVE',
      prenoms: 'JEANNE ALICE',
      date_de_naissance: '1970-01',
      nationalite: 'Française',
      qualite: 'Présidente',
    },
    { type_dirigeant: 'personne morale', denomination: 'AUDIT FICTIF', siren: '111111118', qualite: 'Commissaire aux comptes titulaire' },
  ],
  ...more,
});
const place = (siret: string, adresse: string, code_postal: string, libelle_commune: string, etat = 'A') => ({
  siret,
  adresse,
  code_postal,
  libelle_commune,
  etat_administratif: etat,
  nom_commercial: null,
  liste_enseignes: null,
});
const A = '732829320';
const B = '552100554';

type Reply = unknown[] | { status: number; headers?: Record<string, string>; body?: string };
function world(reply: (params: URLSearchParams, count: number) => Reply, purpose: 'prospecting' | 'other' = 'prospecting') {
  const asked: URLSearchParams[] = [];
  const hops: Hop[] = [];
  const transport = async (hop: Hop): Promise<HopAnswer> => {
    hops.push(hop);
    const params = hop.url.searchParams;
    const answer = reply(params, asked.push(params));
    const {
      status,
      headers = {},
      body,
    } = Array.isArray(answer) ? { status: 200, body: JSON.stringify({ results: answer, total_results: answer.length }) } : answer;
    return { status, headers, body: Buffer.from(body ?? ''), truncated: false };
  };
  const db = openDatabase(':memory:');
  const digests = new Digests('test-only-hash-key-0123456789abcdef');
  const optOut = new OptOutList(db, digests);
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies AppLogger;
  let day = new Date('2026-12-18T10:00:00.000Z');
  const now = () => day;
  const cache = new Cache(db, digests, 30, now);
  const pauses: number[] = [];
  let time = 0;
  const throttle = new Throttle(
    5,
    () => time,
    async (ms) => {
      pauses.push(ms);
      time += ms;
    },
  );
  const client = new RegistryClient({
    cache,
    throttle,
    userAgent: 'Test/1.0 (+https://exemple.fr)',
    transport,
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
  });
  const enricher = new Enricher([[new RegistrySource(client, purpose)]], optOut, logger, now);
  return {
    asked,
    hops,
    db,
    cache,
    optOut,
    logger,
    pauses,
    later: (date: string) => (day = new Date(date)),
    enrich: (record: Record<string, string>, overwrite = false) => enricher.enrich(recordInput.parse(record), { overwrite, timeoutMs: 5_000 }),
  };
}

describe('by SIREN or SIRET', () => {
  it('fills the company in, each value with its provenance', async () => {
    const { enrich, hops } = world(() => [company(A, 'EXEMPLE CONSEIL')]);
    const { fields, complete } = await enrich({ siren: '732 829 320' });
    expect(complete).toBe(true);
    expect(fields.siren).toEqual({
      value: '732 829 320',
      status: 'VERIFIED',
      confidence: 0.99,
      source: 'registry',
      sourceUrl: `https://annuaire-entreprises.data.gouv.fr/entreprise/${A}`,
      method: 'number-lookup',
      checkedAt: '2026-12-18T10:00:00.000Z',
      retryable: false,
    });
    const values = Object.fromEntries(Object.entries(fields).map(([field, result]) => [field, result.value]));
    expect(values).toMatchObject({
      siret: `${A}00074`,
      headOfficeSiret: `${A}00074`,
      company: 'EXEMPLE CONSEIL',
      legalName: 'EXEMPLE CONSEIL',
      nafCode: '70.22Z',
      nafRevision: 'NAF rév. 2',
      naf2025Code: '70.20Y',
      headcountRange: '10 à 19 salariés',
      createdOn: '2015-03-02',
      address: '12 RUE DES TESTS 75008 PARIS',
      administrativeStatus: 'ACTIVE',
      managers: ['JEANNE FICTIVE, Présidente'],
    });
    expect(values.nafLabel).toBeTruthy();
    expect(values.naf2025Label).toBeTruthy();
    expect(hops[0]?.headers['User-Agent']).toBe('Test/1.0 (+https://exemple.fr)');
  });

  it('never asks about a number whose key is wrong, and says so', async () => {
    const { enrich, asked } = world(() => []);
    const { fields } = await enrich({ siren: '732829321', siret: '73282932000075' });
    expect(asked).toHaveLength(0);
    expect(fields.siren).toMatchObject({ value: '732829321', status: 'INVALID', method: 'checksum' });
    expect(fields.siret).toMatchObject({ status: 'INVALID', method: 'checksum' });
  });

  it('a wrong number with a good name: the number is kept, the one found is shown', async () => {
    const { enrich } = world(() => [company(A, 'EXEMPLE CONSEIL')]);
    const { fields } = await enrich({ siren: '732829321', company: 'Exemple Conseil', postalCode: '75008' });
    expect(fields.siren).toMatchObject({ value: '732829321', status: 'CONFLICT', found: { value: A } });
  });

  it('the SIRET of another establishment is right, and its address is the one answered', async () => {
    const other = `${A}00082`;
    const { enrich } = world(() => [
      company(A, 'EXEMPLE CONSEIL', { matching_etablissements: [place(other, '3 QUAI FICTIF 69003 LYON', '69003', 'LYON', 'F')] }),
    ]);
    const { fields } = await enrich({ siret: other });
    expect(fields.siret).toMatchObject({ value: other, status: 'VERIFIED' });
    expect(fields.siren).toMatchObject({ value: A, status: 'VERIFIED' });
    expect(fields.headOfficeSiret).toMatchObject({ value: `${A}00074` });
    expect(fields.address).toMatchObject({ value: '3 QUAI FICTIF 69003 LYON' });
    expect(fields.administrativeStatus).toMatchObject({ value: 'ESTABLISHMENT_CLOSED' });
  });

  it('a SIRET of another company than the SIREN is a conflict', async () => {
    const { enrich, asked } = world(() => [company(A, 'EXEMPLE CONSEIL')]);
    const { fields } = await enrich({ siren: A, siret: '35600000000048' });
    expect(asked.map((params) => params.get('q'))).toEqual([A]);
    expect(fields.siret).toMatchObject({ value: '35600000000048', status: 'CONFLICT', found: { value: `${A}00074` } });
  });

  it('a SIRET the register does not know, of a company it knows, is unknown, not wrong', async () => {
    const { enrich } = world((params) => (params.get('q') === A ? [company(A, 'EXEMPLE CONSEIL')] : []));
    const { fields } = await enrich({ siret: `${A}00082` });
    expect(fields.siret).toMatchObject({ value: `${A}00082`, status: 'UNKNOWN', retryable: false });
    expect(fields.siren).toMatchObject({ value: A, status: 'VERIFIED' });
  });

  it('a SIREN absent from the register is unknown: some companies refuse any diffusion', async () => {
    const { enrich } = world(() => []);
    const { fields } = await enrich({ siren: A });
    expect(fields.siren).toMatchObject({ value: A, status: 'UNKNOWN', retryable: false });
    expect(fields.legalName).toMatchObject({ status: 'NOT_FOUND' });
  });

  it('a SIREN given twice to one company leads to the one kept', async () => {
    const { enrich } = world((params) => [params.get('q') === A ? company(A, 'EXEMPLE CONSEIL', { siren_conserve: B }) : company(B, 'EXEMPLE CONSEIL')]);
    const { fields } = await enrich({ siren: A });
    expect(fields.siren).toMatchObject({ value: A, status: 'CONFLICT', found: { value: B, method: 'duplicate-siren' } });
  });

  it('a name that does not go with the SIREN is said, and nothing of that company is filled in', async () => {
    const { enrich } = world(() => [company(A, 'DUBREUIL TRANSPORTS')]);
    const { fields } = await enrich({ siren: A, company: 'Exemple Conseil' });
    expect(fields.company).toMatchObject({ value: 'Exemple Conseil', status: 'CONFLICT', found: { value: 'DUBREUIL TRANSPORTS' } });
    expect(fields.siren).toMatchObject({ value: A, status: 'PROBABLE', method: 'number-lookup-name-mismatch' });
    expect(fields.address).toMatchObject({ value: null, status: 'AMBIGUOUS' });
    const same = await enrich({ siren: A, company: 'Transports Dubreuil SARL' });
    expect(same.fields.company).toMatchObject({ value: 'Transports Dubreuil SARL', status: 'VERIFIED' });
  });

  it('leaves out what the register withholds, and answers for a company with almost nothing', async () => {
    const bare = {
      ...company(A, 'X', {
        nom_raison_sociale: null,
        nom_complet: '[PROTÉGÉ]',
        etat_administratif: null,
        activite_principale: null,
        activite_principale_naf25: null,
      }),
    };
    const { enrich } = world(() => [
      {
        ...bare,
        siege: { siret: null, adresse: null },
        dirigeants: [{ nom: '[PROTÉGÉ]', prenoms: '[PROTÉGÉ]', qualite: 'Gérant' }],
        matching_etablissements: null,
      },
    ]);
    const { fields } = await enrich({ siren: A });
    expect(fields.siren).toMatchObject({ status: 'VERIFIED' });
    for (const field of ['legalName', 'managers', 'address', 'nafCode', 'administrativeStatus'] as const)
      expect(fields[field]).toMatchObject({ value: null, status: 'NOT_FOUND' });
  });
});

describe('by name', () => {
  it('finds the SIREN of an exact name at the address given', async () => {
    const { enrich, asked } = world(() => [company(A, 'EXEMPLE CONSEIL')]);
    const { fields } = await enrich({ company: 'Exemple Conseil SAS', postalCode: '75008' });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.get('code_postal')).toBe('75008');
    expect(fields.siren).toMatchObject({ value: A, status: 'VERIFIED', confidence: 0.92, method: 'name-search' });
    expect(fields.company).toMatchObject({ value: 'Exemple Conseil SAS', status: 'VERIFIED' });
  });

  it('without an address, stays probable, and so does everything that follows', async () => {
    const { enrich } = world(() => [company(A, 'EXEMPLE CONSEIL')]);
    const { fields } = await enrich({ company: 'Exemple Conseil' });
    expect(fields.siren).toMatchObject({ value: A, status: 'PROBABLE', confidence: 0.75 });
    expect(fields.address).toMatchObject({ status: 'PROBABLE', confidence: 0.75 });
  });

  it('does not guess between namesakes: the candidates are listed, nothing is filled in', async () => {
    const { enrich } = world(() => [company(A, 'EXEMPLE CONSEIL'), company(B, 'EXEMPLE CONSEIL')]);
    const { fields } = await enrich({ company: 'Exemple Conseil', postalCode: '75008' });
    expect(fields.siren).toMatchObject({ value: null, status: 'AMBIGUOUS' });
    expect(fields.siren?.candidates?.map((item) => item.value).sort()).toEqual([B, A]);
    expect(fields.siren?.candidates?.[0]?.label).toBe('EXEMPLE CONSEIL, 75008 PARIS');
    expect(fields.legalName).toMatchObject({ value: null, status: 'UNKNOWN' });
  });

  it('a legal name wins over a shop that only carries the sign', async () => {
    const franchise = company(B, 'DUBREUIL DISTRIBUTION', {
      siege: { ...place(`${B}00013`, '1 RUE DES TESTS 75008 PARIS', '75008', 'PARIS'), liste_enseignes: ['EXEMPLE CONSEIL'] },
    });
    const both = await world(() => [franchise, company(A, 'EXEMPLE CONSEIL')]).enrich({ company: 'Exemple Conseil', postalCode: '75008' });
    expect(both.fields.siren).toMatchObject({ value: A, status: 'VERIFIED' });
    const alone = await world(() => [franchise]).enrich({ company: 'Exemple Conseil', postalCode: '75008' });
    expect(alone.fields.siren).toMatchObject({ value: B, status: 'PROBABLE', confidence: 0.75 });
  });

  it('a postal code that leads nowhere, or is refused, widens the search, and what is found elsewhere is only a candidate', async () => {
    for (const nothing of [[], { status: 400, body: '{"erreur":"…"}' }]) {
      const { enrich, asked } = world((params) => (params.has('code_postal') ? nothing : [company(A, 'EXEMPLE CONSEIL')]));
      const { fields } = await enrich({ company: 'Exemple Conseil', postalCode: '69003' });
      expect(asked).toHaveLength(2);
      expect(fields.siren).toMatchObject({ value: null, status: 'AMBIGUOUS', candidates: [{ value: A }] });
    }
  });

  it('is not asked for a company abroad, nor for a name too short', async () => {
    const { enrich, asked } = world(() => []);
    await enrich({ company: 'Exemple Conseil', country: 'BE' });
    await enrich({ company: 'AB' });
    expect(asked).toHaveLength(0);
  });
});

describe('refusals', () => {
  it.each([{ opposition_diffusion_commerciale: true }, { statut_diffusion: 'P' }])(
    'a company that refuses in the register is not processed: %o',
    async (flag) => {
      const { enrich } = world(() => [company(A, 'EXEMPLE CONSEIL', flag)]);
      for (const record of [{ siren: A }, { company: 'Exemple Conseil', postalCode: '75008' }] as Record<string, string>[]) {
        const { fields, refusedBy } = await enrich(record);
        expect(refusedBy).toBe('REGISTER');
        for (const result of Object.values(fields)) expect(result).toMatchObject({ value: null, status: 'OPTED_OUT' });
      }
    },
  );

  it('an opposition to prospecting does not bind another purpose; our own list always does', async () => {
    const { enrich, optOut } = world(() => [company(A, 'EXEMPLE CONSEIL', { opposition_diffusion_commerciale: true })], 'other');
    expect((await enrich({ siren: A })).fields.legalName).toMatchObject({ value: 'EXEMPLE CONSEIL' });
    optOut.add('siren', A, 'k');
    expect(await enrich({ siren: A })).toMatchObject({ refusedBy: 'OPT_OUT_LIST' });
  });

  it('a refusal is not a reason to choose its namesake instead', async () => {
    const { enrich } = world(() => [company(A, 'EXEMPLE CONSEIL', { opposition_diffusion_commerciale: true }), company(B, 'EXEMPLE CONSEIL')]);
    const { fields } = await enrich({ company: 'Exemple Conseil', postalCode: '75008' });
    expect(fields.siren).toMatchObject({ value: null, status: 'AMBIGUOUS', candidates: [{ value: B }] });
    expect(JSON.stringify(fields)).not.toContain(A);
  });

  it('our own list is said to be the reason when it is', async () => {
    const { enrich, optOut } = world(() => [company(A, 'EXEMPLE CONSEIL')]);
    optOut.add('siren', A, 'k');
    expect(await enrich({ company: 'Exemple Conseil', postalCode: '75008' })).toMatchObject({
      refusedBy: 'OPT_OUT_LIST',
      fields: { legalName: { status: 'OPTED_OUT' } },
    });
  });
});

describe('the API itself', () => {
  it('after a 429, waits as long as asked, then asks once more', async () => {
    const { enrich, asked, pauses } = world((_params, count) =>
      count === 1 ? { status: 429, headers: { 'retry-after': '2' } } : [company(A, 'EXEMPLE CONSEIL')],
    );
    expect((await enrich({ siren: A })).fields.siren).toMatchObject({ status: 'VERIFIED' });
    expect(asked).toHaveLength(2);
    expect(Math.max(...pauses)).toBeGreaterThanOrEqual(2_000);
  });

  it.each([
    { status: 429, headers: { 'retry-after': '3600' } },
    { status: 503 },
    { status: 200, body: '<html>' },
    { status: 200, body: '{"results":[{"siren":1}],"total_results":1}' },
  ])('when it does not answer as expected, the fields are unknown and may be asked again: $status', async (reply) => {
    const { enrich, asked, logger } = world(() => reply);
    const { fields } = await enrich({ siren: A });
    expect(asked).toHaveLength(1);
    expect(fields.siren).toMatchObject({ value: A, status: 'UNKNOWN', retryable: true });
    expect(logger.warn).toHaveBeenCalledWith({ source: 'registry', errorType: 'RegistryUnavailable' }, 'source failed');
  });

  it('is not asked twice the same thing before the end of the retention', async () => {
    const { enrich, asked, later, cache } = world(() => [company(A, 'EXEMPLE CONSEIL')]);
    await enrich({ siren: A });
    later('2027-01-10T10:00:00.000Z');
    const { fields } = await enrich({ siren: A });
    expect(asked).toHaveLength(1);
    expect(fields.siren?.checkedAt).toBe('2026-12-18T10:00:00.000Z');
    expect(cache.purge()).toBe(0);
    later('2027-01-20T10:00:00.000Z');
    expect(cache.purge()).toBe(1);
    await enrich({ siren: A });
    expect(asked).toHaveLength(2);
  });

  it('keeps neither the question nor the birth dates, nationalities and empty answers', async () => {
    const { enrich, db } = world((params) => (params.get('q') === 'Introuvable' ? [] : [company(A, 'EXEMPLE CONSEIL')]));
    await enrich({ company: 'Exemple Conseil et Associes' });
    await enrich({ company: 'Introuvable' });
    const rows = db.prepare('SELECT * FROM cache').all();
    expect(rows).toHaveLength(1);
    const kept = JSON.stringify(rows);
    for (const text of ['Associes', '1970', 'Française', 'nationalite']) expect(kept).not.toContain(text);
  });
});
