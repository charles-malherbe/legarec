import { caseDetail, caseList, creditorDetail } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { CompanyRegisterClient, recordOf } from '../../companies/register';
import { sweepCompanyRecords } from './company-records.jobs';

/** The register of companies read for the debtors and the creditors (19/12/2026), made up: nothing reaches the network. */
let test: TestApp;
let worker: MailWorker;
let reference = 93_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const get = (as: string, path: string) => test.call('GET', `/staff${path}`, { as });
const detail = async (id: string) => caseDetail.parse((await get('officerA', `/cases/${id}`)).body);
const caseOf = async (siren: string | null, kind = 'COMPANY') => {
  reference += 1;
  const [debtor] = await rows<{ id: string }>('INSERT INTO debtors (kind, name, siren) VALUES ($1::debtor_kind, $2, $3) RETURNING id', [
    kind,
    `Nom saisi ${reference}`,
    siren,
  ]);
  const [made] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status) VALUES ($1, $2, $3, $4, 'REMINDER') RETURNING id",
    [`LGR-2026-${reference}`, test.s.creditorA, debtor!.id, test.s.officerA],
  );
  return { id: made!.id, debtor: debtor!.id };
};
const queued = (kind: string, id: string) =>
  rows("SELECT payload, actor_kind::text AS author FROM outbox WHERE name = 'company-record' AND payload ->> $1 = $2", [kind, id]);
const read = async () => {
  await sweepCompanyRecords(worker.asWorker);
  await worker.run();
};

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test, {});
});
beforeEach(async () => {
  await rows("UPDATE outbox SET done_at = now() WHERE name = 'company-record' AND done_at IS NULL AND failed_at IS NULL");
  await rows('DELETE FROM company_records');
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the record of a company', () => {
  it('is read for a company debtor with an open case, shown with its day, and replaces nothing typed', async () => {
    const made = await caseOf('900100001');
    expect((await detail(made.id)).company).toBeNull();
    await read();
    expect(await queued('debtor', made.debtor)).toEqual([{ payload: { debtor: made.debtor }, author: 'SYSTEM' }]);
    const seen = await detail(made.id);
    expect(seen.company).toMatchObject({
      active: true,
      siret: '90010000100010',
      city: 'PARIS',
      workforce: '11',
      size: 'PME',
      managers: [{ name: 'JULIEN FERRAND', role: 'Président' }],
    });
    expect(seen.company?.checkedAt).toMatch(/^\d{4}-/u);
    expect(seen.name).toBe(`Nom saisi ${reference}`);
    expect(seen.mainContact.address).toBe('');
    // Read already: not asked again before a month.
    await sweepCompanyRecords(worker.asWorker);
    expect(await queued('debtor', made.debtor)).toHaveLength(1);
    await rows("UPDATE company_records SET checked_at = now() - interval '31 days'");
    await sweepCompanyRecords(worker.asWorker);
    expect(await queued('debtor', made.debtor)).toHaveLength(2);
  });

  it('says in the list that a company has ceased', async () => {
    const made = await caseOf('900100002');
    await read();
    const list = caseList.parse(
      (
        await test.call('POST', '/staff/cases/search?creditor=all&status=all&officer=all', {
          as: 'officerA',
          body: { query: '' },
        })
      ).body,
    );
    expect(list.items.find((item) => item.id === made.id)?.companyCeased).toBe(true);
    expect((await detail(made.id)).company).toMatchObject({ active: false, ceasedOn: '2026-06-30' });
  });

  it('never asks for an individual nor a sole trader', async () => {
    const trader = await caseOf('900100009', 'SOLE_TRADER');
    const person = await caseOf(null, 'INDIVIDUAL');
    await read();
    expect([...(await queued('debtor', trader.debtor)), ...(await queued('debtor', person.debtor))]).toEqual([]);
    expect((await detail(trader.id)).company).toBeNull();
  });

  it('is read for a creditor, without its managers', async () => {
    const [before] = await rows<{ siren: string | null }>('SELECT siren FROM creditors WHERE id = $1', [test.s.creditorA]);
    await rows("UPDATE creditors SET siren = '900100003' WHERE id = $1", [test.s.creditorA]);
    await read();
    const seen = creditorDetail.parse((await get('director', `/creditors/${test.s.creditorA}`)).body);
    expect(seen.company).toMatchObject({ siren: '900100003', size: 'ETI', managers: [] });
    expect(await rows("SELECT managers FROM company_records WHERE siren = '900100003'")).toEqual([{ managers: [] }]);
    // The SIREN corrected: the record of the former company leaves with the next sweep.
    await rows('UPDATE creditors SET siren = $2 WHERE id = $1', [test.s.creditorA, before!.siren]);
    await sweepCompanyRecords(worker.asWorker);
    expect(await rows("SELECT 1 FROM company_records WHERE siren = '900100003'")).toEqual([]);
  });

  it('leaves with the debtor once anonymized', async () => {
    const known = await rows<{ id: string }>("SELECT id FROM debtors WHERE siren = '900100001'");
    await read();
    expect(await rows("SELECT 1 FROM company_records WHERE siren = '900100001'")).toHaveLength(1);
    await rows('UPDATE debtors SET siren = NULL WHERE id = $1', [known[0]!.id]);
    await sweepCompanyRecords(worker.asWorker);
    expect(await rows("SELECT 1 FROM company_records WHERE siren = '900100001'")).toEqual([]);
  });
});

describe('the answer of the register', () => {
  const body = (more: object = {}) => ({
    results: [
      {
        siren: '900100001',
        nom_complet: 'SOCIETE FICTIVE',
        etat_administratif: 'A',
        date_creation: '2012-04-02',
        date_fermeture: '2020-01-01',
        categorie_entreprise: 'PME',
        siege: { siret: '90010000100010', numero_voie: '3', type_voie: 'RUE', libelle_voie: 'DES LILAS', code_postal: '75011', libelle_commune: 'PARIS' },
        dirigeants: [
          { nom: 'MARTIN', prenoms: 'ANNE LISE', qualite: 'Autre', type_dirigeant: 'personne physique', date_de_naissance: '1975-06' },
          { denomination: 'AUDIT FICTIF', qualite: 'Commissaire aux comptes titulaire', type_dirigeant: 'personne morale' },
          { nom: 'FERRAND', prenoms: 'JULIEN MARC', qualite: 'Président de SAS', type_dirigeant: 'personne physique', annee_de_naissance: '1970' },
          { nom: '[NON-DIFFUSIBLE]', prenoms: '', qualite: 'Gérant', type_dirigeant: 'personne physique' },
        ],
        ...more,
      },
    ],
  });
  it('keeps the managers, the representative first, without auditors, birth dates nor what is not to be shown', () => {
    const record = recordOf(body(), '900100001');
    expect(record?.managers).toEqual([
      { name: 'JULIEN FERRAND', role: 'Président de SAS' },
      { name: 'ANNE MARTIN', role: 'Autre' },
    ]);
    expect(record).toMatchObject({ street: '3 RUE DES LILAS', ceasedOn: null, activity: null, workforce: null });
    expect(JSON.stringify(record)).not.toMatch(/197\d/u);
  });
  it('is null for another company, and drops what it does not understand', () => {
    expect(recordOf(body(), '900100002')).toBeNull();
    expect(recordOf(body({ date_creation: '2012-02-31', tranche_effectif_salarie: 'NN', siege: null }), '900100001')).toMatchObject({
      createdOn: null,
      workforce: null,
      siret: null,
    });
  });
  it('is asked with the SIREN alone, and fails with a code only', async () => {
    const asked: string[] = [];
    const answering = (status: number) =>
      new CompanyRegisterClient((url) => {
        asked.push(url);
        return Promise.resolve({ status, json: () => Promise.resolve(body()) });
      }, 0);
    expect((await answering(200).company('900100001'))?.name).toBe('SOCIETE FICTIVE');
    expect(asked).toEqual(['https://recherche-entreprises.api.gouv.fr/search?q=900100001&per_page=1&page=1']);
    await expect(answering(429).company('900100001')).rejects.toThrow('PROVIDER_BUSY');
    await expect(answering(500).company('900100001')).rejects.toThrow('PROVIDER_FAILED');
    await expect(answering(200).company(randomUUID())).rejects.toThrow('INVALID_SIREN');
  });
});
