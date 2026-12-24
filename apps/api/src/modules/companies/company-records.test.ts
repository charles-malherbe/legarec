import { caseDetail, caseList, creditorDetail } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { CompanyRegisterClient, recordOf } from '../../companies/register';
import { completeFromRegister, sweepCompanyRecords } from './company-records.jobs';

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

/** The records already kept, improved (23/12/2026): blanks filled from the register, nothing typed ever replaced. */
describe('a record with blanks', () => {
  const recorded = (siren: string, name: string, active = true) =>
    rows(
      `INSERT INTO company_records (siren, found, name, active, siret, street, postal_code, city)
       VALUES ($1, true, $2, $3, $1 || '00015', '4 RUE DU REGISTRE', '69003', 'LYON')
       ON CONFLICT (siren) DO UPDATE SET name = excluded.name, active = excluded.active`,
      [siren, name, active],
    );
  const kept = async (id: string) =>
    (await rows('SELECT debtor_siret AS siret, debtor_address AS street, debtor_postal_code AS code, debtor_city AS city FROM cases WHERE id = $1', [id]))[0];
  const told = (id: string) =>
    rows("SELECT detail, actor_kind::text AS author FROM case_events WHERE case_id = $1 AND kind = 'DEBTOR_DETAILS_COMPLETED'", [id]);
  const made = async (siren: string, details: { siret?: string; street?: string; code?: string; city?: string } = {}) => {
    const one = await caseOf(siren);
    await rows('UPDATE cases SET debtor_siret = $2, debtor_address = $3, debtor_postal_code = $4, debtor_city = $5 WHERE id = $1', [
      one.id,
      details.siret ?? null,
      details.street ?? null,
      details.code ?? null,
      details.city ?? null,
    ]);
    return { ...one, name: `Nom saisi ${reference}` };
  };
  const office = { street: '4 RUE DU REGISTRE', code: '69003', city: 'LYON' };

  it('takes the SIRET and the address of the head office, once, and says it in the history', async () => {
    const one = await made('900200001');
    await recorded('900200001', `${one.name.toUpperCase()} SAS`);
    await completeFromRegister(worker.asWorker);
    expect(await kept(one.id)).toEqual({ siret: '90020000100015', ...office });
    expect(await told(one.id)).toEqual([{ detail: 'SIRET et adresse du siège', author: 'SYSTEM' }]);
    // Emptied afterwards by a colleague: it stays empty.
    await rows('UPDATE cases SET debtor_address = NULL, debtor_postal_code = NULL, debtor_city = NULL WHERE id = $1', [one.id]);
    await completeFromRegister(worker.asWorker);
    expect(await kept(one.id)).toMatchObject({ street: null });
    expect(await told(one.id)).toHaveLength(1);
  });

  it('never replaces what was typed, nor mixes two establishments', async () => {
    const typed = await made('900200002', { street: '1 rue Saisie', code: '75011', city: 'Paris' });
    const other = await made('900200003', { siret: '90020000300099' });
    const near = await made('900200004', { street: '1 rue Saisie', code: '69003', city: 'Lyon' });
    const half = await made('900200005', { city: 'Lille' });
    for (const [siren, one] of [
      ['900200002', typed],
      ['900200003', other],
      ['900200004', near],
      ['900200005', half],
    ] as const)
      await recorded(siren, one.name);
    await completeFromRegister(worker.asWorker);
    // Another town: neither the SIRET of the head office. The same postal code: its SIRET alone.
    expect(await kept(typed.id)).toEqual({ siret: null, street: '1 rue Saisie', code: '75011', city: 'Paris' });
    expect(await kept(other.id)).toEqual({ siret: '90020000300099', street: null, code: null, city: null });
    expect(await kept(near.id)).toEqual({ siret: '90020000400015', street: '1 rue Saisie', code: '69003', city: 'Lyon' });
    expect(await told(near.id)).toEqual([{ detail: 'SIRET du siège', author: 'SYSTEM' }]);
    expect(await kept(half.id)).toEqual({ siret: null, street: null, code: null, city: 'Lille' });
  });

  it('is left alone when the register names another company, a ceased one, or when the case is closed', async () => {
    const stranger = await made('900200006');
    const ceased = await made('900200007');
    const closed = await made('900200008');
    await rows("UPDATE cases SET status = 'SETTLED', closed_on = CURRENT_DATE WHERE id = $1", [closed.id]);
    await recorded('900200006', 'BOULANGERIE DU PORT');
    await recorded('900200007', ceased.name, false);
    await recorded('900200008', closed.name);
    await completeFromRegister(worker.asWorker);
    for (const one of [stranger, ceased, closed]) expect(await kept(one.id)).toEqual({ siret: null, street: null, code: null, city: null });
  });

  it('is completed for a creditor too, with a line in the journal', async () => {
    const [found] = await rows<{ id: string; version: number }>(
      "INSERT INTO creditors (name, siren) VALUES ('Atelier Registre', '900200009') RETURNING id, version",
    );
    await recorded('900200009', 'ATELIER REGISTRE SARL');
    await completeFromRegister(worker.asWorker);
    expect(await rows('SELECT siret, address, postal_code, city, version FROM creditors WHERE id = $1', [found!.id])).toEqual([
      { siret: '90020000900015', address: '4 RUE DU REGISTRE', postal_code: '69003', city: 'LYON', version: found!.version + 1 },
    ]);
    expect(await rows("SELECT 1 FROM audit_log WHERE action = 'CREDITOR_COMPLETED' AND entity_id = $1", [found!.id])).toHaveLength(1);
    expect(await completeFromRegister(worker.asWorker)).toBe(0);
  });

  it('is found by the filter « Fiche » of the list, with what it lacks', async () => {
    const one = await made('900200010', { street: '1 rue Saisie', code: '75011', city: 'Paris' });
    await rows(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source) VALUES ($1, $2, 'EMAIL', 'E-mail', 'a@exemple.fr', 'a@exemple.fr', 'CALL')",
      [one.id, test.s.creditorA],
    );
    const lacking = async (missing: string) =>
      caseList
        .parse(
          (await test.call('POST', `/staff/cases/search?creditor=all&status=all&officer=all&missing=${missing}`, { as: 'officerA', body: { query: '' } })).body,
        )
        .items.find((item) => item.id === one.id)?.missing;
    expect(await lacking('ANY')).toEqual(['SIRET', 'PHONE']);
    expect(await lacking('PHONE')).toEqual(['SIRET', 'PHONE']);
    expect(await lacking('ADDRESS')).toBeUndefined();
    expect(await lacking('EMAIL')).toBeUndefined();
  });

  it('was tidied once by the migration: the SIREN its cases knew, and an address written twice', async () => {
    const lone = await made('900200011', { siret: '90020001100011' });
    const twin = await made('900200012', { siret: '90020001200011' });
    const again = await caseOf(null, 'COMPANY');
    await rows('UPDATE debtors SET siren = NULL WHERE id = $1', [lone.debtor]);
    // The SIREN of `twin`, held already by its debtor: this one stays without.
    await rows("UPDATE cases SET debtor_siret = '90020001200022' WHERE id = $1", [again.id]);
    const whole = await made('900200013', { street: '12 rue Haute, 69003 Lyon', code: '69003', city: 'LYON' });
    const partly = await made('900200014', { street: '12 rue Haute, 69003 Lyon', code: '69003' });
    const elsewhere = await made('900200015', { street: '12 rue Haute, 69003 Lyon', code: '75011', city: 'Paris' });
    const file = readFileSync(new URL('../../../prisma/migrations/20261224090000_complete_records/migration.sql', import.meta.url), 'utf8');
    await rows(file.split('-- ---------------------------------------------------------------- 2.')[0]!);
    expect(await rows('SELECT siren FROM debtors WHERE id = $1', [lone.debtor])).toEqual([{ siren: '900200011' }]);
    expect(await rows('SELECT siren FROM debtors WHERE id = $1', [again.debtor])).toEqual([{ siren: null }]);
    expect(await rows('SELECT siren FROM debtors WHERE id = $1', [twin.debtor])).toEqual([{ siren: '900200012' }]);
    expect(await kept(whole.id)).toMatchObject({ street: '12 rue Haute', code: '69003', city: 'LYON' });
    expect(await kept(partly.id)).toMatchObject({ street: '12 rue Haute', code: '69003', city: 'Lyon' });
    expect(await kept(elsewhere.id)).toMatchObject({ street: '12 rue Haute, 69003 Lyon', code: '75011', city: 'Paris' });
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
