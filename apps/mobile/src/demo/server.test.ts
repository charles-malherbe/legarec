import {
  agenda,
  caseChoices,
  caseDetail,
  caseList,
  creditorDetail,
  creditorListItem,
  dashboard,
  loginResponse,
  reminderPlanned,
  reminderTargets,
  searchHit,
  shellData,
  staffSessionAnswer,
  uncertainSendings,
} from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { client } from '../lib/client';
import { DEMO_ACCOUNTS, demoFetch } from './server';

// As metro.config.cjs does for the phone.
vi.mock('../../../espace/node_modules/msw', () => import('./msw'));
vi.mock('expo-crypto', () => ({ randomUUID }));

const { api } = client({ send: demoFetch, key: randomUUID });
const nothing = z.undefined();
const signIn = async (role: string) => {
  const { identifier, password } = DEMO_ACCOUNTS.find((account) => account.role === role)!;
  const answer = await api(loginResponse, '/auth/login', { method: 'POST', body: { identifier, password, portal: 'espace', remember: false } });
  expect(answer.status).toBe('OK');
};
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
    ])('answers every screen: %s', async (path, schema) => expect(await api(schema as z.ZodType, path)).toBeTruthy());
    it('finds a debtor from the list and from the search', async () => {
      const list = await api(caseList, '/cases/search?creditor=all&status=all&age=all&officer=all&page=1&size=25', {
        method: 'POST',
        body: { query: 'batiplus' },
      });
      expect(list.items.map((item) => item.name)).toContain('Bâtiplus SAS');
      expect(await api(z.array(searchHit).min(1), '/search', { method: 'POST', body: { query: 'batiplus' } })).toBeTruthy();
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
  });
});
