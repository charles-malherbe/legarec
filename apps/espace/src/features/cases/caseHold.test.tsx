import { caseDetail } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';
import { resetCases } from '../../mocks/routes/cases';
import { call, mockApi, openAs } from '../../testing';

mockApi();
beforeEach(() => resetCases());
const detail = async (account = 'cl') => caseDetail.parse(await (await call(account, '/cases/demo')).json());

it('holds a case for its creditor, with a reason, then gives it back the status it had (21/12/2026)', async () => {
  const before = await detail();
  openAs('cl', '/debiteurs/demo');
  await userEvent.click(await screen.findByRole('button', { name: 'Autres actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Suspendre à la demande du créancier' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Suspendre le dossier' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Suspendre ce dossier ?' });
  expect(dialog).toHaveTextContent('Négociation directe avec le débiteur');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Suspendre le dossier' }));
  expect(await screen.findByText('Dossier suspendu à la demande du créancier', { selector: ':not(li *)' })).toBeVisible();
  expect(await detail()).toMatchObject({ status: 'ON_HOLD', statusLabel: 'Suspendu' });
  // Nothing leaves meanwhile, and it is not held twice.
  const reminder = await call('cl', '/cases/demo/reminders', {
    channel: 'EMAIL',
    template: 'FRIENDLY',
    recipient: before.mainContact.email,
    message: 'Bonjour',
  });
  expect([reminder.status, await reminder.json()]).toEqual([409, { code: 'CASE_ON_HOLD' }]);
  expect((await call('cl', '/cases/demo/hold', { reason: 'Geste commercial en cours' })).status).toBe(409);
  expect(screen.queryByRole('button', { name: 'Autres actions' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Reprendre le recouvrement' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Reprendre le recouvrement' }));
  expect(await screen.findByText('Recouvrement repris.')).toBeVisible();
  expect((await detail()).status).toBe(before.status);
});

it('is not offered to the Director on the case of someone else', async () => {
  openAs('ad', '/debiteurs/demo');
  await screen.findByText('Lecture seule');
  expect(screen.queryByRole('button', { name: 'Autres actions' })).toBeNull();
  expect((await call('ad', '/cases/demo/hold', { reason: 'Geste commercial en cours' })).status).toBe(403);
});
