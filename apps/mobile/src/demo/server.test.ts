import {
  accessCodeResponse,
  bankAccountForm,
  caseExchangeList,
  composeData,
  creditorAgreement,
  creditorCreated,
  creditorFile,
  documentHistory,
  documentTrash,
  letterImports,
  newCreditor,
  sendingOutcome,
  caseCheckResult,
  caseChoices,
  caseCommentCreated,
  caseComments,
  caseDetail,
  caseList,
  caseOpened,
  creditorDetail,
  depositsData,
  documentList,
  importedDocument,
  importReport,
  newCase,
  planSimulation,
  reminderScenarios,
  plansData,
  creditorListItem,
  dashboard,
  loginResponse,
  searchHit,
  shellData,
  staffSessionAnswer,
} from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { asMandate, EMPTY_MANDATE } from '../features/creditors/mandate';
import { standing } from '../features/documents/importStanding';
import { letterText } from '../features/documents/letter';
import { client } from '../lib/client';
import { DEMO_ACCOUNTS, demoFetch } from './server';

// As metro.config.cjs does for the phone.
vi.mock('../../../espace/node_modules/msw', () => import('./msw'));
vi.mock('expo-crypto', () => ({ randomUUID }));

const { api, download } = client({ send: demoFetch, key: randomUUID });
const nothing = z.undefined();
const IDENTITY = { sector: '', vatNumber: '', managerId: null, portalEnabled: true };
const signIn = async (wanted: string) => {
  const { identifier, password } = DEMO_ACCOUNTS.find(({ role }) => role === wanted)!;
  const answer = await api(loginResponse, '/auth/login', { method: 'POST', body: { identifier, password, portal: 'espace', remember: false } });
  expect(answer.status).toBe('OK');
};

describe('demonstration', () => {
  it('starts signed out, and offers only accounts that one press opens', async () => {
    await expect(api(staffSessionAnswer, '/auth/session')).rejects.toMatchObject({ status: 401 });
    expect(DEMO_ACCOUNTS.map(({ role }) => role)).toContain('Directeur');
  });
  describe('signed in', () => {
    beforeAll(() => signIn('Directeur'));
    it.each([
      ['/dashboard', dashboard],
      ['/shell', shellData],
      ['/creditors', z.array(creditorListItem).min(1)],
      ['/creditors/md', creditorDetail],
      ['/cases/demo', caseDetail],
      ['/cases/demo/comments', caseComments],
      ['/payment-plans', plansData],
    ])('answers every screen: %s', async (path, schema) => expect(await api(schema as z.ZodType, path)).toBeTruthy());
    it('finds a debtor from the list and from the search', async () => {
      const list = await api(caseList, '/cases/search?creditor=all&status=all&age=all&officer=all&page=1&size=25', {
        method: 'POST',
        body: { query: 'batiplus' },
      });
      expect(list.items.map((item) => item.name)).toContain('Bâtiplus SAS');
      expect(await api(z.array(searchHit).min(1), '/search', { method: 'POST', body: { query: 'batiplus' } })).toBeTruthy();
    });
    it('gives what only whoever acts on the case reads', async () => {
      await expect(api(accessCodeResponse, '/cases/demo/access-code')).rejects.toMatchObject({ status: 403 });
      await signIn('Responsable du recouvrement');
      expect(await api(accessCodeResponse, '/cases/demo/access-code')).toBeTruthy();
      expect(await api(planSimulation, '/payment-plans/simulation/demo')).toBeTruthy();
    });
    const readCase = () => api(caseDetail, '/cases/demo');
    const post = (path: string, body: unknown) => api(z.unknown(), path, { method: 'POST', body });
    it('makes the changes of a case, and shows them', async () => {
      const before = await readCase();
      await post('/cases/demo/notes', { text: 'Rappeler lundi', visibleToCreditor: false });
      await post('/cases/demo/payments', { method: 'TRANSFER', amount: 10_000, receivedOn: '2026-11-20', label: 'VIR', reconciled: true });
      const after = await readCase();
      expect(after.history.length).toBeGreaterThan(before.history.length);
      expect(after.payments).toHaveLength(before.payments.length + 1);
      expect(after.payments.at(-1)).toMatchObject({ amount: 10_000, status: 'RECONCILED' });
      await api(caseCommentCreated, '/cases/demo/comments', { method: 'POST', body: { invoiceId: null, text: 'À revoir' } });
      expect((await api(caseComments, '/cases/demo/comments')).items.map((item) => item.text)).toContain('À revoir');
    });
    it('holds a case, then takes it back', async () => {
      const { status } = await readCase();
      await post('/cases/demo/hold', { reason: 'Geste commercial en cours' });
      expect((await readCase()).status).toBe('ON_HOLD');
      await api(z.unknown(), '/cases/demo/hold/lift', { method: 'POST' });
      expect((await readCase()).status).toBe(status);
    });
    it('opens a document of a case, and takes another one', async () => {
      const list = () => api(documentList, '/documents/search?case=demo&category=all&page=1&size=25', { method: 'POST', body: { query: '' } });
      const { items, found } = await list();
      const ready = items.find((item) => item.kind === 'PDF' && item.state !== 'SCANNING' && item.state !== 'BLOCKED')!;
      expect(new TextDecoder().decode((await download(`/documents/${ready.id}/file`)).bytes.slice(0, 5))).toBe('%PDF-');
      await api(importedDocument, '/documents/import?caseId=demo', {
        method: 'POST',
        file: { bytes: new TextEncoder().encode('%PDF-1.4 essai'), type: 'application/pdf' },
      });
      expect((await list()).found).toBe(found + 1);
    });
    it('opens a case, and finds it in the list', async () => {
      const choices = await api(caseChoices, '/cases/choices');
      const found = await Promise.all(
        choices.creditors.map(async ({ id }) => ({
          id,
          ...(await api(caseCheckResult, '/cases/check', { method: 'POST', body: { creditorId: id, number: '' } })),
        })),
      );
      const { id: creditorId, mandate } = found.find((item) => item.mandate)!;
      const body = newCase.parse({
        creditorId,
        mandateId: mandate!.id,
        externalReference: '',
        kind: 'INDIVIDUAL',
        number: '',
        name: 'Essai Mobile',
        nameConfirmed: true,
        legalForm: '',
        address: '1 rue de la Paix',
        postalCode: '75002',
        city: 'Paris',
        contactName: '',
        contactTitle: '',
        contacts: [],
        invoices: [{ number: 'M-1', externalRef: '', issuedOn: '2026-10-01', dueOn: '2026-11-01', amount: 12_000, left: 12_000 }],
        scenario: mandate!.scenario,
        scenarioId: mandate!.scenarioId,
        toMe: true,
        expected: { principal: 12_000, invoices: 1 },
      });
      const { id } = await api(caseOpened, '/cases', { method: 'POST', body });
      const listed = await api(caseList, '/cases/search?creditor=all&status=all&age=all&officer=all&page=1&size=25', {
        method: 'POST',
        body: { query: 'Essai Mobile' },
      });
      expect(listed.items.map((item) => item.id)).toEqual([id]);
    });
    it('gives what the list of debtors asks for: deposits, scenarios, export', async () => {
      await api(depositsData, '/deposits');
      await api(reminderScenarios, '/reminder-scenarios');
      expect((await download('/cases/export?creditor=all&status=all&age=all&officer=all', { query: '' })).bytes.length).toBeGreaterThan(0);
    });
    it('reads a file of invoices for a creditor', async () => {
      await signIn('Directeur');
      const { creditors } = await api(caseChoices, '/cases/choices');
      const csv =
        'debiteur;siret;email;telephone;adresse;code_postal;ville;numero_facture;date_emission;date_echeance;montant_ttc\r\nAcme;;;;1 rue A;75001;Paris;F1;01/10/2026;01/11/2026;120,00\r\n';
      const file = { bytes: new TextEncoder().encode(csv), type: 'text/csv' };
      expect((await api(importReport, `/imports/creditors/${creditors[0]!.id}`, { method: 'POST', file })).lines).toBeGreaterThan(0);
      await signIn('Responsable du recouvrement');
    });
    it('opens a creditor with its mandate, changes it, amends the mandate, and records its account', async () => {
      const mandate = asMandate({ ...EMPTY_MANDATE, startsOn: '2026-01-05', amicableRate: '12', litigationRate: '15' });
      const contacts = [{ name: 'Anne Essai', title: '', email: 'anne@exemple.fr', phone: '', isMain: true }];
      const identity = { ...IDENTITY, legalName: 'Essai Mobile SAS', name: 'Essai Mobile', address: '1 rue A', postalCode: '75002', city: 'Paris' };
      const body = newCreditor.parse({ siren: '552120222', identity, contacts, mandate });
      const { id } = await api(creditorCreated, '/creditors', { method: 'POST', body });
      await expect(api(creditorCreated, '/creditors', { method: 'POST', body })).rejects.toMatchObject({ status: 409 });
      const file = await api(creditorFile, `/creditors/${id}/file`);
      await api(nothing, `/creditors/${id}`, {
        method: 'PUT',
        body: { version: file.version, siren: body.siren, identity: { ...body.identity, city: 'Lyon' }, contacts: body.contacts },
      });
      await api(nothing, `/creditors/${id}/amendments`, {
        method: 'POST',
        body: { amends: file.mandates[0]!.id, mandate: { ...body.mandate, startsOn: '2027-01-01', amicableRateBp: 1000 } },
      });
      const account = bankAccountForm.parse({ holder: 'Essai Mobile SAS', iban: 'FR76 3000 6000 0112 3456 7890 189', bic: 'AGRIFRPP' });
      await api(nothing, `/creditors/${id}/bank-accounts`, { method: 'POST', body: { replaces: null, account } });
      const after = await api(creditorFile, `/creditors/${id}/file`);
      expect(after).toMatchObject({ identity: { city: 'Lyon' }, bankAccount: { enteredByMe: true, confirmed: null } });
      expect(after.mandates).toHaveLength(2);
      await api(creditorAgreement, `/creditors/${id}/agreement`);
    });
    it('gives the documents, the letters and their imports', async () => {
      const search = '/documents/search?category=all&state=all&creditor=all&sort=date&page=1&size=25';
      const { items } = await api(documentList, search, { method: 'POST', body: { query: '' } });
      await api(documentHistory, `/documents/${items[0]!.id}/history`);
      const going = items.find((item) => item.trash === 'ALLOWED')!;
      await api(nothing, `/documents/${going.id}/trash`, { method: 'POST' });
      expect((await api(documentTrash, '/documents/trash')).items.map((item) => item.id)).toContain(going.id);
      await api(nothing, `/documents/${going.id}/restore`, { method: 'POST' });
      const letters = 'creditor=all&channel=POSTAL&direction=OUT&state=all&period=90';
      await api(caseExchangeList, `/cases/exchanges?${letters}&page=1&size=25`, { method: 'POST', body: { query: '' } });
      expect((await download(`/cases/exchanges/export?${letters}`, { query: '' })).bytes.length).toBeGreaterThan(0);
      const { run } = await api(letterImports, '/letters/imports');
      if (run) expect(standing(run).text).not.toBe('');
    });
    it('writes a letter for a debtor', async () => {
      const { recipients } = await api(composeData, '/documents/compose?creditor=all&age=31-60');
      const recipient = recipients.find((item) => item.firstLetter)!;
      const choices = { template: 'FORMAL_NOTICE', delay: 8, months: 4, indemnity: false, today: '2026-12-24' } as const;
      expect(letterText(recipient, choices).paragraphs.join(' ')).toContain(recipient.firstLetter!.reference);
      expect(letterText(recipient, { ...choices, template: 'PAYMENT_PLAN' }).lines).toHaveLength(4);
      const outcome = await api(sendingOutcome, '/documents/compose', {
        method: 'POST',
        body: {
          template: 'FORMAL_NOTICE',
          caseIds: [recipient.caseId],
          filters: null,
          expected: 1,
          channel: 'DOWNLOAD',
          delay: 8,
          months: 4,
          options: { table: true, pay: true, indemnity: false },
        },
      });
      expect(outcome.queued + outcome.skipped.length).toBe(1);
    });
    it('locks, opens again with its code, and signs out', async () => {
      await api(nothing, '/auth/lock', { method: 'POST' });
      expect(await api(staffSessionAnswer, '/auth/session')).toMatchObject({ locked: true });
      await expect(api(nothing, '/auth/unlock', { method: 'POST', body: { code: '1357' } })).rejects.toMatchObject({ code: 'INVALID_CODE' });
      await api(nothing, '/auth/unlock', { method: 'POST', body: { code: '2580' } });
      await api(nothing, '/auth/logout', { method: 'POST' });
      await expect(api(staffSessionAnswer, '/auth/session')).rejects.toMatchObject({ status: 401 });
    });
  });
});
