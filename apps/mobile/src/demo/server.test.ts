import {
  accessCodeResponse,
  agenda,
  callCampaigns,
  callsData,
  caseChoices,
  caseCommentCreated,
  caseComments,
  caseDetail,
  caseList,
  creditorDetail,
  creditorListItem,
  dashboard,
  documentList,
  forwardRecipients,
  importedDocument,
  litigationData,
  loginResponse,
  mailboxData,
  mailboxRefreshed,
  plansData,
  planSignatureProof,
  planSimulation,
  recipientSuggestions,
  reminderPlanned,
  reminderTargets,
  searchHit,
  shellData,
  smsData,
  staffSessionAnswer,
  uncertainSendings,
} from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { newDraft, sheetOf } from '../features/calls/sheet';
import { composed } from '../features/sms/threads';
import { nextStage, outcomeOf } from '../features/litigation/procedure';
import { client } from '../lib/client';
import { DEMO_ACCOUNTS, demoFetch } from './server';

// As metro.config.cjs does for the phone.
vi.mock('../../../espace/node_modules/msw', () => import('./msw'));
vi.mock('expo-crypto', () => ({ randomUUID }));

const { api, download } = client({ send: demoFetch, key: randomUUID });
const nothing = z.undefined();
const signIn = async (role: string) => {
  const { identifier, password } = DEMO_ACCOUNTS.find((account) => account.role === role)!;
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
  });
});
