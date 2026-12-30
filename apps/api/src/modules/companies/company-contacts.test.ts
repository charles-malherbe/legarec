import { contactSuggestions } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import {
  publishedContacts,
  searchedContacts,
  SocieteContactsClient,
  type ContactDirectory,
  type ContactsFetch,
  type PublishedContacts,
} from '../../companies/societe-contacts';
import { ProviderRefused } from '../../emails/resend';
import type { AppLogger } from '../../platform/logging/logger';
import type { JobDefinition } from '../../platform/queue/jobs';
import { Vault } from '../vault/vault';
import { companyContactJobs, followContactSearches, purgeCompanyContacts } from './company-contacts.jobs';

/** The contacts a company publishes (22/12/2026), made up: nothing reaches Société Contacts. */
let test: TestApp;
let worker: MailWorker;
let reference = 96_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const caseOf = async (siren: string | null, kind = 'COMPANY') => {
  reference += 1;
  const [debtor] = await rows<{ id: string }>('INSERT INTO debtors (kind, name, siren) VALUES ($1::debtor_kind, $2, $3) RETURNING id', [
    kind,
    `Société ${reference}`,
    siren,
  ]);
  const [made] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status) VALUES ($1, $2, $3, $4, 'REMINDER') RETURNING id",
    [`LGR-2026-${reference}`, test.s.creditorA, debtor!.id, test.s.officerA],
  );
  return made!.id;
};
const read = async (id: string) => contactSuggestions.parse((await test.call('GET', `/staff/cases/${id}/contact-suggestions`, { as: 'officerA' })).body);
const ask = (id: string, as = 'officerA') => test.call('POST', `/staff/cases/${id}/contact-suggestions`, { as, headers: { 'idempotency-key': randomUUID() } });
const saveKey = async () => {
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'SOCIETE_CONTACTS_API_KEY', $2)", [
    id,
    new Vault(test.config).seal(id, 'cle-fictive'),
  ]);
};

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test, {});
});
beforeEach(async () => {
  await rows("DELETE FROM vault_secrets WHERE name = 'SOCIETE_CONTACTS_API_KEY'");
  await rows('DELETE FROM company_contacts');
  await rows('DELETE FROM company_contact_searches');
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the contacts a company publishes', () => {
  it('asks nothing without the key of the firm', async () => {
    const id = await caseOf('900100010');
    expect(await read(id)).toEqual({ state: 'OFF', checkedAt: null, search: 'NONE', failure: null, searchedAt: null, emails: [], phones: [] });
    expect((await ask(id)).body).toMatchObject({ code: 'CONTACTS_OFF' });
  });

  it('are read once by the worker and only proposed: nothing is added to the case', async () => {
    await saveKey();
    const id = await caseOf('900100001');
    expect((await read(id)).state).toBe('NEVER');
    expect((await ask(id)).status).toBe(204);
    await worker.run();
    expect(await read(id)).toMatchObject({
      state: 'READ',
      emails: ['compta@societe-exemple.example', 'contact@societe-exemple.example'],
      phones: ['0142000001'],
    });
    expect(await rows('SELECT 1 FROM case_contacts WHERE case_id = $1', [id])).toEqual([]);
    expect((await ask(id)).body).toMatchObject({ code: 'CONTACTS_RECENT' });
  });

  it('are searched by SIRET on a click only, once, and the number found comes first', async () => {
    const siret = '90010002000017';
    const search = (id: string) =>
      test.call('POST', `/staff/cases/${id}/contact-suggestions/search`, { as: 'officerA', headers: { 'idempotency-key': randomUUID() } });
    const id = await caseOf('900100020');
    expect((await search(id)).body).toMatchObject({ code: 'CONTACTS_NOT_APPLICABLE' });
    await rows('UPDATE cases SET debtor_siret = $2 WHERE id = $1', [id, siret]);
    expect((await search(id)).body).toMatchObject({ code: 'CONTACTS_OFF' });
    await saveKey();
    expect((await read(id)).search).toBe('READY');
    const asked = await search(id);
    expect(asked.status, JSON.stringify(asked.body)).toBe(204);
    await worker.run();
    expect(await read(id)).toMatchObject({ search: 'READ', phones: ['0142000002'] });
    expect((await search(id)).body).toMatchObject({ code: 'CONTACTS_RECENT' });
    expect(await rows('SELECT 1 FROM case_contacts WHERE case_id = $1', [id])).toEqual([]);
    // Still running at the provider: said so, then given up after an hour, and possible again.
    await rows("UPDATE company_contact_searches SET outcome = NULL, phones = '{}'");
    expect((await read(id)).search).toBe('RUNNING');
    await rows("UPDATE company_contact_searches SET asked_at = now() - interval '2 hours'");
    expect((await read(id)).search).toBe('RUNNING');
    await rows("UPDATE company_contact_searches SET asked_at = now() - interval '31 days'");
    await purgeCompanyContacts(worker.asWorker);
    expect(await rows('SELECT 1 FROM company_contact_searches')).toEqual([]);
  });

  it('are followed until the search ends, however long it takes, without asking for another one', async () => {
    const siret = '90010003000015';
    await saveKey();
    const id = await caseOf('900100030');
    await rows('UPDATE cases SET debtor_siret = $2 WHERE id = $1', [id, siret]);
    let answer: PublishedContacts | Error | null = null;
    let searches = 0;
    const directory: ContactDirectory = {
      keyState: () => Promise.resolve('ACCEPTED'),
      contacts: () => Promise.resolve({ emails: ['siege@autre-exemple.example'], phones: [] }),
      search: () => Promise.resolve((searches += 1)),
      found: () => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)),
    };
    const quiet = { warn: () => undefined } as unknown as AppLogger;
    const parts = { directory, vault: new Vault(test.config), logger: quiet, pauseMs: 0 };
    const follow = () => followContactSearches(parts, worker.asWorker);
    // Taken by the provider and still at work: the task ends there, the sweep goes on, a restart or an hour later.
    await companyContactJobs(parts)['company-contacts-search']!.run({
      taskId: `${Date.now()
        .toString(16)
        .padStart(12, '0')
        .replace(/^(.{8})/u, '$1-')}-7000-8000-000000000000`,
      payload: { case: id },
      authorize: () => Promise.resolve(worker.asWorker),
    } as unknown as Parameters<JobDefinition['run']>[0]);
    await rows("UPDATE company_contact_searches SET asked_at = now() - interval '3 hours'");
    expect(await follow()).toBe(0);
    answer = new Error('PROVIDER_UNREACHABLE');
    expect(await follow()).toBe(0);
    expect(await read(id)).toMatchObject({ search: 'RUNNING', failure: null });
    // It ends with nothing of its own: the page of the company, that it completed, is read.
    answer = { emails: [], phones: [] };
    expect(await follow()).toBe(1);
    expect(await read(id)).toMatchObject({ search: 'READ', emails: ['siege@autre-exemple.example'] });
    expect(searches).toBe(1);
    // Refused for good, or too long: said with its reason.
    await rows('UPDATE company_contact_searches SET outcome = NULL');
    answer = new ProviderRefused('PROVIDER_KEY_REFUSED');
    expect(await follow()).toBe(1);
    expect(await read(id)).toMatchObject({ search: 'FAILED', failure: 'KEY' });
    await rows("UPDATE company_contact_searches SET outcome = NULL, failure = NULL, asked_at = now() - interval '25 hours'");
    answer = null;
    await follow();
    expect(await read(id)).toMatchObject({ search: 'FAILED', failure: 'SLOW' });
    // Never taken by the provider: possible again.
    await rows("UPDATE company_contact_searches SET outcome = NULL, failure = NULL, request = NULL, asked_at = now() - interval '20 minutes'");
    await follow();
    expect(await read(id)).toMatchObject({ search: 'FAILED', failure: 'PROVIDER' });
  });

  it('are never asked for an individual, a sole trader nor a closed case', async () => {
    await saveKey();
    for (const id of [await caseOf(null, 'INDIVIDUAL'), await caseOf('900100009', 'SOLE_TRADER')]) {
      expect((await read(id)).state).toBe('NOT_A_COMPANY');
      expect((await ask(id)).body).toMatchObject({ code: 'CONTACTS_NOT_APPLICABLE' });
    }
    const closed = await caseOf('900100002');
    await rows("UPDATE cases SET status = 'LOST', closed_on = current_date WHERE id = $1", [closed]);
    expect((await ask(closed)).body).toMatchObject({ code: 'CASE_CLOSED' });
  });

  it('are unknown to an officer who does not hold the case', async () => {
    const id = await caseOf('900100012');
    expect((await ask(id, 'officerB')).status).toBe(404);
  });

  it('leave after thirty days, or with the last debtor of that company', async () => {
    await caseOf('900100007');
    await rows("INSERT INTO company_contacts (siren, checked_at, emails, phones) VALUES ('900100007', now(), '{}', '{}'), ('900100008', now(), '{}', '{}')");
    await purgeCompanyContacts(worker.asWorker);
    expect(await rows('SELECT siren FROM company_contacts')).toEqual([{ siren: '900100007' }]);
    await rows("UPDATE company_contacts SET checked_at = now() - interval '31 days'");
    await purgeCompanyContacts(worker.asWorker);
    expect(await rows('SELECT 1 FROM company_contacts')).toEqual([]);
  });
});

describe('the answer of Société Contacts', () => {
  const body = (contacts: object | null, siren = '900100001') => ({ data: { fiche: { siren }, contacts } });
  it('keeps the valid ones once, those no longer on the website last', () => {
    expect(
      publishedContacts(
        body({
          emails: ['Ancien@exemple.example', ' Contact@exemple.example ', 'contact@exemple.example', 'pas une adresse', 4],
          phones: ['+33 1 42 00 00 01', '01.42.00.00.01', '12'],
          notSeenOnSite: { emails: ['ancien@exemple.example'], phones: null },
        }),
        '900100001',
      ),
    ).toEqual({ emails: ['contact@exemple.example', 'ancien@exemple.example'], phones: ['0142000001'] });
    expect(publishedContacts(body(null), '900100001')).toEqual({ emails: [], phones: [] });
  });
  it('reads a search by SIRET until it ends, its phone as a word or a list', () => {
    const siret = '90010000100017';
    const answer = (status: string, result: object | null = null, siren = '900100001') => ({ data: { id: 7, siren, status, result } });
    expect(searchedContacts(answer('pending'), siret)).toBeNull();
    expect(searchedContacts(answer('completed', { title: 'Exemple', phone: '01 42 00 00 01', emails: ['contact@exemple.example'] }), siret)).toEqual({
      emails: ['contact@exemple.example'],
      phones: ['0142000001'],
    });
    expect(searchedContacts(answer('completed', { phones: ['0142000001', '0142000003'] }), siret)?.phones).toEqual(['0142000001', '0142000003']);
    expect(searchedContacts(answer('completed'), siret)).toEqual({ emails: [], phones: [] });
    // The SIRET sent back whole is the same company.
    expect(searchedContacts(answer('completed', null, siret), siret)).toEqual({ emails: [], phones: [] });
    // A word, a number, objects: whatever the shape, the e-mails and the phones are found.
    expect(
      searchedContacts(
        answer('completed', {
          phone: { value: '+33 (0)1 42 00 00 01' },
          phones: [33142000003],
          emails: [{ email: 'Contact@exemple.example', source: 'site' }],
        }),
        siret,
      ),
    ).toEqual({ emails: ['contact@exemple.example'], phones: ['0142000001', '0142000003'] });
    expect(searchedContacts(answer('queued'), siret)).toBeNull();
    expect(() => searchedContacts(answer('error'), siret)).toThrow('PROVIDER_SEARCH_FAILED');
    expect(() => searchedContacts(answer('completed', null, '900100002'), siret)).toThrow('PROVIDER_FAILED');
  });
  it('sends the SIRET alone when it asks for a search', async () => {
    const sent: { url: string; method?: string; body?: string }[] = [];
    const http: ContactsFetch = (url, { method, body }) => {
      sent.push({ url, ...(method ? { method } : {}), ...(body ? { body } : {}) });
      return Promise.resolve({ status: 200, json: () => Promise.resolve({ result: 'success', data: { id: 42 } }) });
    };
    expect(await new SocieteContactsClient(http, 0).search('90010000100017', 'cle-fictive')).toBe(42);
    expect(sent).toEqual([{ url: 'https://api.societe-contacts.com/api/v2/scraping?key=cle-fictive', method: 'POST', body: '{"siren":"90010000100017"}' }]);
  });
  it('refuses the answer of another company', () => {
    expect(() => publishedContacts(body(null, '900100002'), '900100001')).toThrow('PROVIDER_FAILED');
  });
  it.each([
    [400, 'PROVIDER_REFUSED'],
    [401, 'PROVIDER_KEY_REFUSED'],
    [403, 'PROVIDER_SUBSCRIPTION_ENDED'],
    [429, 'PROVIDER_BUSY'],
    [500, 'PROVIDER_FAILED'],
  ])('says %i as %s, never with the key', async (status, code) => {
    const http: ContactsFetch = () => Promise.resolve({ status, json: () => Promise.resolve({}) });
    const failure = await new SocieteContactsClient(http, 0).contacts('900100001', 'cle-fictive').catch((error: unknown) => error as Error);
    expect((failure as Error).message).toBe(code);
    expect(String((failure as Error).stack)).not.toContain('cle-fictive');
  });
  it('tells a quota reached from another refusal, and takes any answer that says yes', async () => {
    const http =
      (status: number, body: object): ContactsFetch =>
      () =>
        Promise.resolve({ status, json: () => Promise.resolve(body) });
    await expect(new SocieteContactsClient(http(400, { result: 'error', message: 'Quota exceeded' }), 0).search('90010000100017', 'k')).rejects.toThrow(
      'PROVIDER_QUOTA_REACHED',
    );
    expect(await new SocieteContactsClient(http(201, { data: { id: '43' } }), 0).search('90010000100017', 'k')).toBe(43);
  });
  it('knows nothing of a SIREN the provider does not have', async () => {
    const http: ContactsFetch = () => Promise.resolve({ status: 404, json: () => Promise.resolve({}) });
    expect(await new SocieteContactsClient(http, 0).contacts('900100001', 'k')).toBeNull();
  });
});
