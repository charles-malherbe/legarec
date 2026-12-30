import {
  accessCodeResponse,
  accountData,
  agenda,
  aiJournal,
  backupCodes,
  bankAccountForm,
  bankData,
  callCampaigns,
  callsData,
  caseCheckResult,
  caseChoices,
  caseCommentCreated,
  caseComments,
  caseDetail,
  caseExchangeList,
  caseList,
  caseOpened,
  commissionSwitch,
  composeData,
  creditorAgreement,
  creditorCreated,
  creditorDetail,
  creditorFile,
  creditorListItem,
  creditorReport,
  dashboard,
  delegationsData,
  depositsData,
  documentHistory,
  documentList,
  documentTrash,
  firmSignature,
  enrichmentJobs,
  enrichmentStarted,
  forwardRecipients,
  gdprErasure,
  gdprRegistry,
  importedDocument,
  importReport,
  interestRates,
  letterImports,
  litigationData,
  loginResponse,
  mailboxData,
  mailboxesData,
  mailboxRefreshed,
  memberActivity,
  membersData,
  newCase,
  newCreditor,
  plansData,
  planSignatureProof,
  planSimulation,
  recipientSuggestions,
  reportComment,
  reportTemplateAsked,
  reportTemplateSuggestion,
  reportTemplatesData,
  reportsData,
  reminderPlanned,
  reminderScenarioCreated,
  reminderScenarios,
  reminderTargets,
  searchHit,
  secretsData,
  sendingOutcome,
  serviceAccountsData,
  apiKeysData,
  servicesStatus,
  settingsHub,
  settingsSection,
  shellData,
  smsData,
  staffSessionAnswer,
  templateCreated,
  templateDetail,
  templateDraft,
  templatePreviewAsked,
  templateRender,
  templatesData,
  ticketSent,
  totpSetup,
  transactionalEmailDetail,
  transactionalEmailPreview,
  transactionalEmailsData,
  statementPdfAsked,
  uncertainSendings,
  vaultEntries,
  vaultSecret,
  teamData,
  handedInvitation,
  todayInParis,
  billingData,
  billingPdfAsked,
  billingRecipients,
  billingSaved,
  billingStatistics,
  creditNotesData,
  bankImported,
  bankMatched,
  bankProposals,
  bankSynced,
  commissionData,
  commissionIssued,
  remittanceBatch,
  remittanceBatches,
  remittanceClawbacks,
  remittanceDraft,
  remittanceLines,
  statementPeriod,
} from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { asMandate, EMPTY_MANDATE } from '../features/creditors/mandate';
import { batchTotals, dayOfBatch, lineTotals, operationsOf, proposedCredits, withRetained } from '../features/accounting/treasury';
import { standing } from '../features/documents/importStanding';
import { letterText } from '../features/documents/letter';
import { newDraft, sheetOf } from '../features/calls/sheet';
import { composed } from '../features/sms/threads';
import { openingPeriod } from '../features/reports/figures';
import { nextStage, outcomeOf } from '../features/litigation/procedure';
import { attempt } from '../features/settings/mailboxes';
import { checkedScenario, draftOf, stepOf } from '../features/settings/scenarios';
import { nextFileName, wordsOf, zonesOf } from '../features/templates/text';
import { answersTo, creditedLines, readLines } from '../features/billing/billing';
import { TYPES } from '../features/billing/templates';
import { client } from '../lib/client';
import { setFirmText } from '../../../espace/src/mocks/routes/settings';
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
const post = (path: string, body: object = {}) => api(nothing, path, { method: 'POST', body });
const put = (path: string, body: object) => api(nothing, path, { method: 'PUT', body });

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
      ['/cases/choices', caseChoices],
      ['/reminders', agenda],
      ['/reminders/targets', reminderTargets],
      ['/sendings/uncertain', uncertainSendings],
      ['/cases/demo/comments', caseComments],
      ['/payment-plans', plansData],
      ['/litigation', litigationData],
      ['/sms', smsData],
      ['/emails', mailboxData],
      ['/calls', callsData],
      ['/calls/campaigns', callCampaigns],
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
      const choices = { template: 'FORMAL_NOTICE', delay: 8, indemnity: false } as const;
      expect(letterText(recipient, choices).paragraphs.join(' ')).toContain(recipient.firstLetter!.reference);
      expect(letterText(recipient, choices).lines).toHaveLength(recipient.invoices.length);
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
  describe('work of the day, by the manager of the cases', () => {
    beforeAll(() => signIn('Responsable du recouvrement'));
    it('plans, moves, does and deletes a reminder, and settles an uncertain sending', async () => {
      const { today } = await api(agenda, '/reminders');
      const { items } = await api(reminderTargets, '/reminders/targets');
      const body = { caseId: items[0]!.id, type: 'CALL', date: today, time: '', title: 'Appel de relance' };
      const { id } = await api(reminderPlanned, '/reminders', { method: 'POST', body });
      await put(`/reminders/${id}`, { type: 'EMAIL', date: today, time: '15:30', title: 'E-mail de relance' });
      const planned = (await api(agenda, '/reminders')).items.find((item) => item.id === id);
      expect(planned).toMatchObject({ type: 'EMAIL', time: '15:30', done: false, canAct: true });
      await api(nothing, `/reminders/${id}`, { method: 'DELETE' });
      expect((await api(agenda, '/reminders')).items.some((item) => item.id === id)).toBe(false);
      const sendings = await api(uncertainSendings, '/sendings/uncertain');
      expect(sendings.items.length).toBeGreaterThan(0);
      await put(`/sendings/${sendings.items[0]!.id}/settlement`, { outcome: 'SENT' });
      expect((await api(uncertainSendings, '/sendings/uncertain')).items).toHaveLength(sendings.items.length - 1);
    });
    it('recalls an installment, cancels a plan, deletes another and validates a request', async () => {
      const read = () => api(plansData, '/payment-plans');
      const { plans, requests, canValidate } = await read();
      expect(canValidate).toBe(true);
      const signed = plans.find((plan) => plan.signature)!;
      expect(await api(planSignatureProof, `/payment-plans/${signed.id}/signature`)).toMatchObject({ signer: signed.signature?.signer });
      const due = signed.installments.find((item) => item.state === 'UPCOMING')!;
      await expect(post(`/payment-plans/${signed.id}/reminder`, { number: due.number, amount: due.amount + 1 })).rejects.toMatchObject({ status: 409 });
      await post(`/payment-plans/${signed.id}/cancellation`, { reason: 'Accord rompu par le débiteur', version: signed.version });
      expect((await read()).plans.find((plan) => plan.id === signed.id)).toMatchObject({ state: 'CANCELLED', cancelReason: 'Accord rompu par le débiteur' });
      const never = plans.find((plan) => plan.canDelete)!;
      await post(`/payment-plans/${never.id}/deletion`, { version: never.version });
      expect((await read()).plans.some((plan) => plan.id === never.id)).toBe(false);
      const request = requests.find((item) => item.kind === 'MANAGER')!;
      await put(`/payment-plans/requests/${request.id}`, { decision: 'APPROVED', reason: '', version: request.version });
      expect((await read()).requests.find((item) => item.id === request.id)?.decision).toBe('APPROVED');
    });
    it('records the result of a call, takes it back, and calls a campaign', async () => {
      const { targets } = await api(callsData, '/calls');
      const [target] = targets;
      const { sheet } = sheetOf({ ...newDraft(target!, '2026-12-24'), outcome: 'PROMISE_TO_PAY' }, target!, 'PROMISE_TO_PAY');
      const outcome = async () => (await api(callsData, '/calls')).targets.find((item) => item.caseId === target!.caseId)?.doneOutcome;
      await post(`/calls/${target!.caseId}/qualification`, sheet);
      expect(await outcome()).toBe('PROMISE_TO_PAY');
      await api(nothing, `/calls/${target!.caseId}/qualification`, { method: 'DELETE' });
      expect(await outcome()).toBeNull();
      const phone = target!.coordinates.find((item) => item.kind === 'PHONE')!;
      await put(`/cases/${target!.caseId}/coordinates/${phone.id}`, { status: 'VERIFIED' });
      const body = { name: 'Retards 90 j', minDaysLate: 90, minAmount: null, creditorId: null };
      const { id } = await api(z.object({ id: z.string() }), '/calls/campaigns', { method: 'POST', body });
      expect(await api(callsData, `/calls?campaign=${id}`)).toMatchObject({ campaign: 'Retards 90 j', campaignId: id });
      await expect(post('/calls/campaigns', body)).rejects.toMatchObject({ status: 409 });
      await put(`/calls/campaigns/${id}`, { archived: true });
      expect((await api(callCampaigns, '/calls/campaigns')).campaigns.some((item) => item.id === id)).toBe(false);
    });
    it('reads, answers, archives and forwards an e-mail, and writes a new one from a draft', async () => {
      const read = () => api(mailboxData, '/emails');
      const { threads } = await read();
      const mail = threads.find((item) => item.unread && item.source === 'EMAIL')!;
      const again = async () => (await read()).threads.find((item) => item.id === mail.id);
      await post(`/emails/${mail.id}/read`);
      await put(`/emails/${mail.id}/archive`, { archived: true });
      expect(await again()).toMatchObject({ unread: false, archived: true });
      await post(`/emails/${mail.id}/replies`, { text: 'Bonjour, bien reçu.', statement: false });
      expect((await again())?.replies.at(-1)).toMatchObject({ text: 'Bonjour, bien reçu.', status: 'SENT' });
      const { items } = await api(forwardRecipients, `/emails/${mail.id}/forward-recipients`);
      await post(`/emails/${mail.id}/forward`, { to: items[0]!.id, note: 'Pour information' });
      await expect(post(`/emails/${mail.id}/forward`, { address: mail.email })).rejects.toMatchObject({ code: 'DEBTOR_ADDRESS' });
      const found = await api(recipientSuggestions, '/emails/recipients', { method: 'POST', body: { query: 'batiplus' } });
      const known = found.items.find((item) => item.kind === 'DEBTOR')!;
      const message = { to: known.email, subject: 'Votre dossier', caseId: known.caseId };
      const { id } = await api(z.object({ id: z.string() }), '/emails/drafts', { method: 'POST', body: { ...message, text: 'Bonjour', creditorId: null } });
      expect((await read()).drafts.find((item) => item.id === id)).toMatchObject({ to: known.email, recipient: { reference: known.reference } });
      await post('/emails/messages', { ...message, paragraphs: ['Bonjour'], creditorId: null, statement: true });
      await api(nothing, `/emails/drafts/${id}`, { method: 'DELETE' });
      expect((await read()).drafts).toEqual([]);
      expect(await api(mailboxRefreshed, '/emails/refresh', { method: 'POST' })).toEqual({ queued: true });
    });
    it('reads and answers an SMS, lifts a STOP and links an unknown number', async () => {
      const { threads, portalLink, stopNotice } = await api(smsData, '/sms');
      const now = async (id: string) => (await api(smsData, '/sms')).threads.find((item) => item.id === id)!;
      const unread = threads.find((item) => item.linked && item.unread > 0)!;
      await post(`/sms/${unread.id}/read`);
      const { text } = composed('Bonjour, merci pour votre message.', portalLink, stopNotice);
      await post(`/sms/${unread.id}/messages`, { text });
      const answered = await now(unread.id);
      expect(answered).toMatchObject({ unread: 0 });
      expect(answered.messages.at(-1)).toMatchObject({ direction: 'OUT', text });
      await expect(post(`/sms/${unread.id}/messages`, { text: 'Règlement prévu le [DATE].' })).rejects.toMatchObject({ status: 422 });
      const stopped = threads.find((item) => item.canLift)!;
      await post(`/sms/${stopped.id}/stop-lift`, { debtorAsked: true });
      expect(await now(stopped.id)).toMatchObject({ stopped: false });
      const unknown = threads.find((item) => !item.linked)!;
      await post(`/sms/${unknown.id}/link`, { caseId: 'demo' });
      expect(await now(unknown.id)).toMatchObject({ linked: true, caseId: 'demo' });
    });
    it('describes a procedure, moves it on and closes it', async () => {
      const read = async (id: string) => (await api(litigationData, '/litigation')).cases.find((item) => item.id === id)!;
      const { cases } = await api(litigationData, '/litigation');
      const file = cases.find((item) => item.canAct && nextStage(item))!;
      await put(`/litigation/${file.id}`, { court: 'Tribunal de commerce de Lyon', partnerName: '', version: file.version });
      // The version shown before no longer stands.
      await expect(post(`/litigation/${file.id}/consent`, { version: file.version })).rejects.toMatchObject({ code: 'CHANGED' });
      await post(`/litigation/${file.id}/stage`, { stage: nextStage(file)!.code, version: file.version + 1 });
      const moved = await read(file.id);
      expect(moved).toMatchObject({ stage: file.stage + 1, court: 'Tribunal de commerce de Lyon', partnerName: '' });
      await post(`/litigation/${file.id}/stage`, { stage: 'CLOSED', expectedOutcome: outcomeOf(moved), version: moved.version });
      expect(await read(file.id)).toMatchObject({ canAct: false, stage: 3 });
    });
    it('completes a file of companies, gives it back and erases it', async () => {
      const file = { bytes: new TextEncoder().encode('Société;Ville\r\nMatériaux Delta;Lyon\r\n'), type: 'text/csv' };
      const sent = await api(enrichmentStarted, '/enrichment/jobs', { method: 'POST', file });
      expect(sent).toMatchObject({ total: 1, columns: { company: 'Société' } });
      const jobs = async () => (await api(enrichmentJobs, '/enrichment/jobs')).jobs;
      await jobs();
      expect((await jobs()).find((job) => job.id === sent.id)?.status).toBe('FINISHED');
      expect((await download(`/enrichment/jobs/${sent.id}/file`)).name).toBe('enrichissement.csv');
      await api(nothing, `/enrichment/jobs/${sent.id}`, { method: 'DELETE' });
      expect((await jobs()).some((job) => job.id === sent.id)).toBe(false);
      const unread = { bytes: new TextEncoder().encode('a;b\r\n1;2\r\n'), type: 'text/csv' };
      await expect(api(enrichmentStarted, '/enrichment/jobs', { method: 'POST', file: unread })).rejects.toMatchObject({ code: 'CSV_COLUMNS' });
    });
    it('gives the reports, their comment, their templates and what leaves by e-mail', async () => {
      const read = () => api(reportsData, '/reports?creditor=all');
      const reports = await read();
      expect(reports.periods[openingPeriod(reports)].bars.length).toBeGreaterThan(0);
      const path = '/reports/ai-comment?creditor=all&period=month';
      await post('/reports/ai-comment', { creditor: 'all', period: 'month' });
      const comment = await api(reportComment, path);
      await put(`/reports/ai-comment/${comment.last!.id}`, { decision: 'ACCEPTED' });
      expect((await api(reportComment, path)).last?.decision).toBe('ACCEPTED');
      const asked = await api(reportTemplateAsked, '/report-templates/ai', { method: 'POST', body: { request: 'Rapport mensuel avec la balance âgée' } });
      const { last } = await api(reportTemplateSuggestion, `/report-templates/ai/${asked.id}`);
      const { id } = await api(reportTemplateAsked, '/report-templates', { method: 'POST', body: last!.template });
      expect((await api(reportTemplatesData, '/report-templates')).templates.find((item) => item.id === id)?.editable).toBe(true);
      const pdf = await api(statementPdfAsked, '/reports/pdf', { method: 'POST', body: { creditor: 'all', period: 'month', template: id } });
      expect((await download(`/reports/pdfs/${pdf.id}/file`)).type).toContain('pdf');
      expect((await download(`/reports/export?creditor=all&period=month&template=${id}`)).bytes.length).toBeGreaterThan(0);
      const body = { title: 'Point du lundi', frequency: 'WEEKLY', recipients: [reports.scheduledRecipients![0]!.id], template: id };
      const made = await api(reportTemplateAsked, '/reports/scheduled', { method: 'POST', body });
      await put(`/reports/scheduled/${made.id}/settings`, { ...body, title: 'Point du mois', frequency: 'MONTHLY' });
      await put(`/reports/scheduled/${made.id}`, { active: false });
      expect((await read()).scheduled.find((item) => item.id === made.id)).toMatchObject({ title: 'Point du mois', frequency: 'MONTHLY', active: false });
      await expect(api(nothing, `/report-templates/${id}`, { method: 'DELETE' })).rejects.toMatchObject({ code: 'IN_USE' });
    });
    it('writes the report of a month to a creditor, then sends it once', async () => {
      await signIn('Directeur');
      const month = { creditor: 'md', month: '2026-11' };
      const read = () => api(creditorReport, '/creditor-reports?creditor=md&month=2026-11');
      await put('/creditor-reports', { ...month, synthesis: 'Bon mois.', actions: '', attention: '', recommendations: '' });
      const { version } = await read();
      await expect(post('/creditor-reports/send', { ...month, version: version + 1 })).rejects.toMatchObject({ code: 'CHANGED' });
      await post('/creditor-reports/send', { ...month, version });
      expect(await read()).toMatchObject({ status: 'SENT', parts: { synthesis: 'Bon mois.' } });
      await signIn('Responsable du recouvrement');
    });
    it('gives the team and its export, and changes the accounts of the firm', async () => {
      const team = await api(teamData, '/team?period=week');
      expect(team.agents.length).toBeGreaterThan(0);
      expect((await download('/team/export?period=week')).name).toContain('equipe');
      // Under the administrative delegation of the demonstration, everything but the extensions of 3CX.
      expect(await api(membersData, '/members')).toMatchObject({ canInvite: true, canDisable: true, canEditExtension: false });
      await signIn('Directeur');
      const members = async () => (await api(membersData, '/members')).members;
      const named = async (email: string) => (await members()).find((item) => item.email === email)!;
      await post('/members', { firstName: 'Zoé', lastName: 'Martin', email: 'zm@legarec.fr', role: 'CLAIMS_OFFICER' });
      const invited = await named('zm@legarec.fr');
      expect(invited.status).toBe('INVITED');
      expect((await api(handedInvitation, `/members/${invited.id}/invitation-link`, { method: 'POST' })).url).toContain('/activation/');
      await api(nothing, `/members/${invited.id}`, { method: 'DELETE' });
      expect(await named('zm@legarec.fr')).toBeUndefined();
      const twice = { firstName: 'Zoé', lastName: 'Martin', email: 'zm@legarec.fr', role: 'COLLECTION_MANAGER' };
      await expect(post('/members', twice)).rejects.toMatchObject({ status: 409, body: { holder: expect.any(String) } });
      const officer = (await members()).find((item) => item.role === 'CLAIMS_OFFICER' && item.status === 'ACTIVE')!;
      expect((await api(memberActivity, `/members/${officer.id}/activity`)).days.length).toBeGreaterThan(0);
      await put(`/members/${officer.id}/extension`, { extension: '199' });
      await put(`/members/${officer.id}`, { firstName: officer.firstName, lastName: 'Petit', email: officer.email });
      expect(await named(officer.email)).toMatchObject({ extension: '199', lastName: 'Petit' });
      await expect(post(`/members/${officer.id}/disable`, { reason: 'Départ', cases: officer.cases + 1 })).rejects.toMatchObject({ code: 'CHANGED' });
      await post(`/members/${officer.id}/disable`, { reason: 'Départ', cases: officer.cases });
      expect(await named(officer.email)).toMatchObject({ status: 'DISABLED', cases: 0 });
      await post(`/members/${officer.id}/enable`);
      await signIn('Responsable du recouvrement');
    });
    it('issues an invoice from a draft, notes what became of the others, and sends one', async () => {
      const read = () => api(billingData, '/billing');
      const named = async (id: string) => (await read()).documents.find((item) => item.id === id);
      expect((await api(billingStatistics, '/billing/statistics?period=year&back=0')).months).toHaveLength(12);
      const { clients } = await read();
      const { lines, totals } = readLines([{ ...TYPES.INVOICE.templates[0]!.lines[0]!, unitPrice: '450' }]);
      const invoice = { type: 'INVOICE', templateId: 'forfait', clientId: clients[0]!.id, lines, terms: [], draftId: null };
      const draft = await api(billingSaved, '/billing', { method: 'POST', body: { ...invoice, draft: true } });
      expect((await read()).drafts).toMatchObject([{ id: draft.id, amount: totals.gross }]);
      const body = { ...invoice, draftId: draft.id, draft: false, expectedGross: totals.gross };
      // The identity of the firm still holds values between brackets: nothing is numbered.
      await expect(post('/billing', body)).rejects.toMatchObject({ code: 'FIRM_INCOMPLETE' });
      for (const [field, value] of [
        ['address', '10 rue de la Paix, 75002 Paris'],
        ['siren', '732829007'],
        ['vat', 'FR44732829007'],
        ['rcs', 'SAS au capital de 10 000 €, RCS Paris 732 829 007'],
        ['lateRate', '10 %'],
        ['legalForm', 'SAS au capital de 10 000 €'],
      ] as const)
        setFirmText(field, value);
      const issued = await api(billingSaved, '/billing', { method: 'POST', body });
      expect((await read()).drafts).toEqual([]);
      const pdf = await api(billingPdfAsked, `/billing/${issued.id}/pdf`, { method: 'POST' });
      expect((await download(`/billing/pdfs/${pdf.id}/file`)).name).toBe(`facture-${issued.number}.pdf`);
      await post(`/billing/${issued.id}/settlement`, { paidOn: todayInParis(), method: 'TRANSFER', expectedLeft: totals.gross });
      expect(await named(issued.id)).toMatchObject({ status: 'Réglée' });
      const contract = (await read()).documents.find((item) => answersTo(item).includes('SIGNED'))!;
      await post(`/billing/${contract.id}/decision`, { decision: 'SIGNED', decidedOn: todayInParis() });
      expect(answersTo((await named(contract.id))!)).toEqual([]);
      const { contacts, number } = await api(billingRecipients, `/billing/${issued.id}/recipients`);
      const message = { to: contacts[0]!.email, subject: `Facture ${number}`, paragraphs: ['Bonjour'], caseId: null, creditorId: null, statement: false };
      await post('/emails/messages', { ...message, documentId: issued.id });
    });
    it('corrects an invoice by a credit note, once', async () => {
      const read = () => api(creditNotesData, '/credit-notes');
      const { invoices } = await read();
      const invoice = invoices.find((item) => item.settledOn !== null)!;
      const { lines, gross } = creditedLines(invoice, 'PARTIAL', { [invoice.lines[0]!.id]: '10' });
      const typed = {
        invoiceId: invoice.id,
        scope: 'PARTIAL',
        lines: lines.filter((item) => item.net > 0).map((item) => ({ lineId: item.line.id, net: item.net })),
        reason: 'Erreur de taux',
        followUp: 'NEXT_REMITTANCE',
      };
      const draft = await api(billingPdfAsked, '/credit-notes/drafts', { method: 'POST', body: typed });
      await put(`/credit-notes/drafts/${draft.id}`, { ...typed, reason: 'Erreur de taux sur octobre' });
      expect((await read()).drafts.find((item) => item.id === draft.id)?.reason).toBe('Erreur de taux sur octobre');
      const body = { ...typed, expectedLeft: invoice.left, draftId: draft.id };
      await api(billingPdfAsked, '/credit-notes', { method: 'POST', body });
      const after = await read();
      expect(after.items[0]).toMatchObject({ invoice: invoice.number, gross });
      expect(after.invoices.find((item) => item.id === invoice.id)?.left).toBe(invoice.left - gross);
      await expect(post('/credit-notes', { ...body, draftId: null })).rejects.toMatchObject({ code: 'CHANGED' });
    });
    it('validates a batch of remittances without the creditor kept out, then marks it paid', async () => {
      const draft = await api(remittanceDraft, '/remittances/draft');
      const kept = { creditorId: 'mt', reason: 'Compte à vérifier' };
      const { ready, toPay } = batchTotals(withRetained(draft.rows, [kept]));
      const { lines } = await api(remittanceLines, `/remittances/draft/${ready[0]!.creditorId}/lines`);
      expect(lineTotals(lines)).toEqual({ count: ready[0]!.payments, amount: ready[0]!.collected });
      expect((await api(remittanceClawbacks, '/remittances/clawbacks')).items[0]).toMatchObject({ takenOn: null, invoice: 'FA-2026-0116' });
      const expected = ready.map((row) => ({ creditorId: row.creditorId, toPay: row.toPay, accountId: row.accountId }));
      await expect(post('/remittances', { until: draft.until, expected, retained: [] })).rejects.toMatchObject({ code: 'CHANGED' });
      const body = { until: draft.until, expected, retained: [kept] };
      const { id } = await api(z.object({ id: z.string() }), '/remittances', { method: 'POST', body });
      const batch = await api(remittanceBatch, `/remittances/${id}`);
      expect(batch).toMatchObject({ status: 'VALIDATED', total: toPay, transfers: ready.length });
      expect(batch.rows.find((row) => row.creditorId === 'mt')).toMatchObject({ state: 'RETAINED', reason: 'Compte à vérifier' });
      await post(`/remittances/${id}/paid`, { paidOn: todayInParis(), expectedTotal: batch.total });
      const { items } = await api(remittanceBatches, '/remittances');
      const index = items.findIndex((item) => item.id === id);
      expect(items[index]?.paidOn).toBe(todayInParis());
      const creditorId = ready[0]!.creditorId;
      expect((await api(remittanceLines, `/remittances/${id}/lines/${creditorId}`)).lines[0]?.feeVat).not.toBeNull();
      const period = statementPeriod(
        items.map((item) => ({ on: dayOfBatch(item) })),
        index,
      );
      const asked = await api(statementPdfAsked, '/remittances/statements', { method: 'POST', body: { creditorId, ...period, batchId: id } });
      expect((await download(`/remittances/statements/${asked.id}/file`)).type).toContain('pdf');
    });
    it('issues the commission of a month with the totals shown', async () => {
      const [draft] = (await api(commissionData, '/accounting/commissions')).drafts;
      const path = `/accounting/commissions/${draft!.id}/issue`;
      await expect(post(path, { expectedGross: draft!.gross + 1, expectedLines: draft!.count })).rejects.toMatchObject({ code: 'CHANGED' });
      const body = { expectedGross: draft!.gross, expectedLines: draft!.count };
      const { number } = await api(commissionIssued, path, { method: 'POST', body });
      expect(await api(commissionData, '/accounting/commissions')).toMatchObject({ drafts: [], issued: [{ number }] });
    });
    it('points the credits of the bank, and takes back what was pointed', async () => {
      const read = async (id: string) => (await api(bankData, '/accounting/bank')).transactions.find((item) => item.id === id)!;
      const credits = async () => proposedCredits((await api(bankProposals, '/accounting/bank/proposals')).credits);
      const [first, second] = await credits();
      const proposal = first!.proposals[0]!;
      const at = `/accounting/bank/transactions/${first!.id}`;
      await api(bankMatched, `${at}/proposals/accept`, {
        method: 'POST',
        body: {
          caseId: proposal.caseId,
          invoiceIds: proposal.invoices.map((invoice) => invoice.id),
          rule: proposal.rule,
          mode: proposal.mode,
          expectedAmount: first!.amount,
          version: first!.version,
        },
      });
      expect(await read(first!.id)).toMatchObject({ status: 'PENDING', version: first!.version + 1 });
      await post(`${at}/undo`, { version: first!.version + 1 });
      expect((await read(first!.id)).status).toBe('TO_MATCH');
      const rejected = second!.proposals[0]!.caseId;
      await post(`/accounting/bank/transactions/${second!.id}/proposals/reject`, { caseId: rejected, version: second!.version });
      expect((await credits()).find((item) => item.id === second!.id)?.proposals.some((item) => item.caseId === rejected) ?? false).toBe(false);
      const { transactions } = await api(bankData, '/accounting/bank');
      const credit = operationsOf(transactions, 'TO_MATCH', await credits()).find((item) => item.amount > 0)!;
      const path = `/accounting/bank/transactions/${credit.id}`;
      await post(`${path}/out-of-scope`, { version: credit.version });
      await post(`${path}/restore`, { version: credit.version + 1 });
      const body = { caseId: 'demo', mode: 'RECORD', expectedAmount: credit.amount, version: credit.version + 2 };
      await api(bankMatched, `${path}/match`, { method: 'POST', body });
      expect((await read(credit.id)).match).toMatchObject({ caseId: 'demo', kind: 'MANUAL' });
    });
    it('reads the bank again, takes a statement, exports the pointing and disconnects', async () => {
      expect(await api(bankSynced, '/accounting/bank/sync', { method: 'POST', body: {} })).toEqual({ queued: true });
      const file = { bytes: new TextEncoder().encode('<Document/>'), type: 'text/xml' };
      expect((await api(bankImported, '/accounting/bank/imports', { method: 'POST', file })).added).toBe(0);
      expect((await download('/accounting/bank/export?from=2026-12-01&to=2026-12-24')).name).toMatch(/^rapprochement-.*\.csv$/u);
      const { connection } = await api(bankData, '/accounting/bank');
      await post('/accounting/bank/disconnection', { connectionId: connection!.id });
      await post('/accounting/bank/connection', { institution: 'LCL_CRLYFRPP' });
      expect((await api(bankData, '/accounting/bank')).connection).toMatchObject({ status: 'PENDING', institution: 'LCL_CRLYFRPP' });
    });
  });
  describe('account', () => {
    const read = () => api(accountData, '/account');
    beforeAll(() => signIn('Responsable du recouvrement'));
    it('keeps the profile, the absence, the notifications and the theme', async () => {
      await put('/account/profile', { personalMobile: '0612345678' });
      await put('/account/absence', { substituteId: 'hb', from: '2026-12-26', to: '2026-12-31', autoReply: true });
      await put('/account/notifications', { dailySummary: false });
      expect(await read()).toMatchObject({ personalMobile: '06 12 34 56 78', absence: { substituteId: 'hb', autoReply: true }, dailySummary: false });
      expect((await api(memberActivity, '/account/activity')).goals).toBeInstanceOf(Array);
      const session = await api(staffSessionAnswer, '/auth/session');
      if ('locked' in session) throw new Error('locked');
      await put('/auth/preferences', { ...session.preferences, theme: 'dark' });
      expect(await api(staffSessionAnswer, '/auth/session')).toMatchObject({ preferences: { density: session.preferences.density, theme: 'dark' } });
    });
    it('changes what protects the account', async () => {
      const long = 'cheval-pile-42';
      await expect(put('/account/password', { current: 'mauvais', next: long })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
      await put('/account/password', { current: 'x', next: long });
      await expect(put('/account/unlock-code', { code: '1234' })).rejects.toMatchObject({ status: 422 });
      await put('/account/unlock-code', { code: '2581' });
      expect((await api(totpSetup, '/account/two-factor/totp', { method: 'POST' })).key).toBeTruthy();
      await expect(post('/account/two-factor/totp/verify', { code: '000000' })).rejects.toMatchObject({ status: 422 });
      const { backupCodes: codes } = await api(backupCodes, '/account/two-factor/totp/verify', { method: 'POST', body: { code: '123456' } });
      expect(codes).toHaveLength(8);
      const { sessions, twoFactor, unlockCode } = await read();
      expect({ twoFactor: twoFactor.enabled, unlockCode: unlockCode.set }).toEqual({ twoFactor: true, unlockCode: true });
      await api(nothing, `/account/sessions/${sessions.find((item) => !item.current)!.id}`, { method: 'DELETE' });
      await api(nothing, '/account/sessions', { method: 'DELETE' });
      await api(nothing, '/account/two-factor', { method: 'DELETE' });
      expect((await read()).sessions).toHaveLength(1);
    });
    it('lets the Director alone give the delegation, and refuses to lose the last one', async () => {
      await expect(api(delegationsData, '/delegations')).rejects.toMatchObject({ status: 403 });
      await signIn('Directeur');
      await put('/delegations/manager/administrative', { active: false });
      expect((await api(delegationsData, '/delegations')).manager.administrative).toBe(false);
      await put('/delegations/manager/administrative', { active: true });
      await expect(put('/account/role', { role: 'CLAIMS_OFFICER' })).rejects.toMatchObject({ code: 'LAST_DIRECTOR' });
    });
  });
  describe('help', () => {
    beforeAll(() => signIn('Gestionnaire de créances'));
    it('reads the state of the services, and writes to the support', async () => {
      const { services } = await api(servicesStatus, '/services-status');
      expect(services.map(({ id }) => id)).toContain('MAILBOXES');
      const body = { subject: 'Accès et compte', message: 'Une question sur mon compte.' };
      expect((await api(ticketSent, '/support-tickets', { method: 'POST', body })).number).toBeTruthy();
    });
  });
  describe('settings', () => {
    const hub = (scope: string) => api(settingsHub, `/settings/${scope}`);
    const read = (path: string) => api(settingsSection, `/settings/${path}`);
    const fieldOf = async (path: string, id: string) => (await read(path)).blocks.flatMap(({ fields }) => fields).find((field) => field.id === id)!;
    it('opens every section that its hub lists', async () => {
      await signIn('Directeur');
      for (const scope of ['firm', 'techniques']) {
        const tiles = (await hub(scope)).groups.flatMap((group) => group.tiles);
        expect(tiles.length).toBeGreaterThan(5);
        for (const { id } of tiles) expect((await read(`${scope}/${id}`)).id).toBe(id);
      }
    });
    it.each([
      ['/firm-signature', firmSignature],
      ['/interest-rates', interestRates],
      ['/accounting/switch', commissionSwitch],
      ['/accounting/bank', bankData],
      ['/reminder-scenarios', reminderScenarios],
      ['/gdpr/requests', gdprRegistry],
      ['/members', membersData],
      ['/secrets', secretsData],
      ['/service-accounts', serviceAccountsData],
      ['/api-keys', apiKeysData],
      ['/mailboxes', mailboxesData],
      ['/ai/journal?page=1&size=25', aiJournal],
    ])('reads what its cards show: %s', async (path, schema) => expect(await api(schema as z.ZodType, path)).toBeTruthy());
    it('saves the settings of a section with its version, and gives them back', async () => {
      const { version } = await read('firm/regles');
      const field = (await read('firm/regles')).blocks.flatMap(({ fields }) => fields).find((item) => item.kind === 'switch' && !item.locked)!;
      await put(`/settings/firm/regles?version=${version}`, { [field.id]: !field.checked });
      expect((await fieldOf('firm/regles', field.id)).checked).toBe(!field.checked);
      await expect(put(`/settings/firm/regles?version=${version}`, { [field.id]: field.checked })).rejects.toMatchObject({ status: 409 });
      await put(`/settings/firm/regles?version=${(await read('firm/regles')).version}`, { [field.id]: field.checked });
      expect((await fieldOf('firm/regles', field.id)).checked).toBe(field.checked);
    });
    it('keeps the rates, and removes only the one that was shown', async () => {
      const rate = { kind: 'LEGAL_INDIVIDUAL', validFrom: '2027-01-01', rateBp: 712 };
      await put('/interest-rates', { ...rate, expected: null });
      const removal = (expected: number) => post('/interest-rates/removal', { kind: rate.kind, validFrom: rate.validFrom, expected });
      await expect(removal(700)).rejects.toMatchObject({ status: 409 });
      await removal(712);
      expect((await api(interestRates, '/interest-rates')).items.some((item) => item.validFrom === rate.validFrom && item.kind === rate.kind)).toBe(false);
    });
    it('writes a scenario, hides it and offers it again', async () => {
      const body = checkedScenario({ ...draftOf(null), name: 'Relances douces', steps: [{ ...stepOf(), day: '+7', title: 'Premier rappel' }] }).body!;
      const { id } = await api(reminderScenarioCreated, '/reminder-scenarios', { method: 'POST', body });
      const now = async () => (await api(reminderScenarios, '/reminder-scenarios')).items.find((item) => item.id === id)!;
      await put(`/reminder-scenarios/${id}/visibility`, { version: 1, hidden: true });
      expect(await now()).toMatchObject({ hidden: true, version: 2 });
      await put(`/reminder-scenarios/${id}/visibility`, { version: 2, hidden: false });
      const steps = [{ day: 10, channel: 'EMAIL', title: 'Rappel', active: true }];
      await put(`/reminder-scenarios/${id}`, { name: 'Relances douces', audience: 'BUSINESS', steps, version: 3 });
      expect((await now()).steps).toEqual(steps);
    });
    it('chooses who signs and when the commission is invoiced', async () => {
      const { directors, signer } = await api(firmSignature, '/firm-signature');
      const next = directors.find((item) => item.id !== signer?.id) ?? directors[0]!;
      await put('/firm-signature/signer', { directorId: next.id, current: signer!.id });
      expect((await api(firmSignature, '/firm-signature')).signer).toMatchObject({ id: next.id, chosen: true });
      const { switchOn } = await api(commissionSwitch, '/accounting/switch');
      await put('/accounting/switch', { switchOn: '2026-11-03', expected: switchOn });
      expect((await api(commissionSwitch, '/accounting/switch')).switchOn).toBe('2026-11-03');
      await put('/accounting/switch', { switchOn, expected: '2026-11-03' });
    });
    it('changes a mailbox, never showing a password', async () => {
      const boxes = async () => (await api(mailboxesData, '/mailboxes')).items;
      const box = (await boxes()).find((item) => !item.protected && item.connection !== 'REMOVING')!;
      const now = async () => (await boxes()).find((item) => item.id === box.id)!;
      await post(`/mailboxes/${box.id}/redirections`, { to: 'accueil@exemple.fr' });
      const added = (await now()).redirections.at(-1)!;
      expect(added.to).toBe('accueil@exemple.fr');
      await api(nothing, `/mailboxes/${box.id}/redirections/${added.id}`, { method: 'DELETE' });
      await put(`/mailboxes/${box.id}/auto-reply`, { text: 'Absent', until: null });
      expect((await now()).autoReply).toEqual({ text: 'Absent', until: null });
      await expect(attempt(post(`/mailboxes/${box.id}/remove`, { address: 'autre@legarec.fr' }))).rejects.toThrow(/adresse saisie|encore actif/u);
    });
    it('answers a request of the registry, and shows what an erasure would do', async () => {
      const items = async () => (await api(gdprRegistry, '/gdpr/requests')).items;
      await signIn('Responsable du recouvrement');
      await post('/gdpr/requests', { caseId: 'demo', kind: 'ERASURE', origin: 'Courrier' });
      await signIn('Directeur');
      const erasure = (await items()).find((item) => item.kind === 'ERASURE' && item.status === 'OPEN')!;
      expect(await api(gdprErasure, `/gdpr/requests/${erasure.id}/erasure`)).toBeTruthy();
      await put(`/gdpr/requests/${erasure.id}`, { status: 'REFUSED', reason: 'Créance à recouvrer' });
      expect((await items()).find((item) => item.id === erasure.id)).toMatchObject({ status: 'REFUSED' });
    });
    it('keeps the technical settings from the other roles, and the firm’s in reading', async () => {
      await signIn('Gestionnaire de créances');
      await expect(hub('techniques')).rejects.toMatchObject({ status: 403 });
      expect((await hub('firm')).canEdit).toBe(false);
      await expect(api(secretsData, '/secrets')).rejects.toMatchObject({ status: 403 });
    });
  });
  describe('templates', () => {
    const list = async () => (await api(templatesData, '/templates')).items;
    const read = (id: string) => api(templateDetail, `/templates/${id}`);
    it('reads every template and its preview', async () => {
      await signIn('Gestionnaire de créances');
      for (const { id } of await list()) {
        const item = await read(id);
        expect(item.canImport).toBe(false);
        const render = await api(templateRender, `/templates/${id}/render?version=current&sample=${item.samples[0]!.id}&highlight=0`);
        expect(render.segments.length > 0 || wordsOf(render.html)).toBeTruthy();
      }
      await expect(post('/templates/amiable/hide')).rejects.toMatchObject({ status: 403 });
    });
    it('writes a text, submits it, then publishes it', async () => {
      await signIn('Responsable du recouvrement');
      const item = await read('amiable');
      const [zone] = item.zones.filter(({ singleLine }) => !singleLine);
      const zones = { ...zonesOf(item), [zone!.name]: `${zone!.text}\n\nMerci de votre attention.` };
      const sample = item.samples[0]!.id;
      const draft = await api(templateDraft, '/templates/amiable/draft', { method: 'POST', body: { zones, sample, highlight: false } });
      expect(wordsOf(draft.render!.html)).toContain('Merci de votre attention.');
      await post('/templates/amiable/import', { fileName: nextFileName(item), zones });
      expect(await read('amiable')).toMatchObject({ status: 'IMPORTED', pending: { accepted: true, fileName: nextFileName(item) } });
      await api(nothing, '/templates/amiable/import', { method: 'DELETE' });
      await post('/templates/amiable/import/undo');
      await post('/templates/amiable/submit', { acknowledged: true });
      expect((await read('amiable')).status).toBe('WAITING');
      await signIn('Directeur');
      await post('/templates/amiable/review', { approved: true, reason: '' });
      expect(await read('amiable')).toMatchObject({ status: 'PUBLISHED', version: item.version + 1 });
      expect(zonesOf(await read('amiable'))[zone!.name]).toContain('Merci de votre attention.');
      const { id } = await api(templatePreviewAsked, '/templates/amiable/preview', { method: 'POST', body: { sample } });
      expect((await download(`/templates/previews/${id}/file`)).type).toContain('pdf');
    });
    it('adds a template, hides it, shows it again and removes it', async () => {
      const { id } = await api(templateCreated, '/templates', { method: 'POST', body: { name: 'Relance après appel', kind: 'SMS' } });
      await expect(post('/templates', { name: 'relance après appel', kind: 'SMS' })).rejects.toMatchObject({ status: 409 });
      await post(`/templates/${id}/hide`);
      expect((await list()).find((item) => item.id === id)).toMatchObject({ hidden: true, custom: true });
      await post(`/templates/${id}/show`);
      await api(nothing, `/templates/${id}`, { method: 'DELETE' });
      expect((await list()).some((item) => item.id === id)).toBe(false);
    });
    it('reads the e-mails that Legarec sends on its own, and brings the kit back', async () => {
      const { items } = await api(transactionalEmailsData, '/transactional-emails');
      const editable = items.find((item) => item.editable)!;
      const path = `/transactional-emails/${editable.id}`;
      expect(wordsOf((await api(transactionalEmailPreview, `${path}/preview`)).html).length).toBeGreaterThan(50);
      const { source, version } = await api(transactionalEmailDetail, path);
      await post(`${path}/import`, { fileName: 'essai.hbs', source });
      expect((await api(transactionalEmailDetail, path)).status).toBe('IMPORTED');
      await post(`${path}/submit`, { acknowledged: true });
      await post(`${path}/review`, { approved: true, reason: '' });
      expect((await api(transactionalEmailDetail, path)).version).toBe(version + 1);
      await post(`${path}/restore`, {});
      expect((await api(transactionalEmailDetail, path)).status).toBe('RESTORED');
      await api(nothing, `${path}/import`, { method: 'DELETE' });
    });
    it('keeps a sign-in in the vault: the list never holds its password', async () => {
      const list = async () => (await api(vaultEntries, '/account/vault')).items;
      const before = await list();
      const body = { name: 'Essai', site: 'https://essai.exemple.fr', login: 'moi', password: 'exemple-fictif', note: 'Une note' };
      await post('/account/vault', body);
      const { id } = (await list()).find((item) => item.name === 'Essai')!;
      expect(JSON.stringify(await list())).not.toContain(body.password);
      expect(await api(vaultSecret, `/account/vault/${id}/reveal`, { method: 'POST' })).toEqual({ password: body.password, note: body.note, totp: '' });
      await put(`/account/vault/${id}`, { ...body, login: 'autre' });
      expect((await list()).find((item) => item.id === id)?.login).toBe('autre');
      await api(nothing, `/account/vault/${id}`, { method: 'DELETE' });
      expect(await list()).toEqual(before);
    });
  });
});
