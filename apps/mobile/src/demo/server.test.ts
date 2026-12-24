import { caseDetail, caseList, creditorDetail, creditorListItem, dashboard, loginResponse, searchHit, shellData, staffSessionAnswer } from '@legarec/contracts';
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

describe('demonstration', () => {
  it('starts signed out, and offers only accounts that one press opens', async () => {
    await expect(api(staffSessionAnswer, '/auth/session')).rejects.toMatchObject({ status: 401 });
    expect(DEMO_ACCOUNTS.map(({ role }) => role)).toContain('Directeur');
  });
  describe('signed in', () => {
    beforeAll(async () => {
      const { identifier, password } = DEMO_ACCOUNTS.find(({ role }) => role === 'Directeur')!;
      const answer = await api(loginResponse, '/auth/login', { method: 'POST', body: { identifier, password, portal: 'espace', remember: false } });
      expect(answer.status).toBe('OK');
    });
    it.each([
      ['/dashboard', dashboard],
      ['/shell', shellData],
      ['/creditors', z.array(creditorListItem).min(1)],
      ['/creditors/md', creditorDetail],
      ['/cases/demo', caseDetail],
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
});
