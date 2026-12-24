import {
  accessCodeResponse,
  caseCommentCreated,
  caseComments,
  caseDetail,
  caseList,
  creditorDetail,
  documentList,
  importedDocument,
  planSimulation,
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
import { client } from '../lib/client';
import { DEMO_ACCOUNTS, demoFetch } from './server';

// As metro.config.cjs does for the phone.
vi.mock('../../../espace/node_modules/msw', () => import('./msw'));
vi.mock('expo-crypto', () => ({ randomUUID }));

const { api, download } = client({ send: demoFetch, key: randomUUID });
const nothing = z.undefined();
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
