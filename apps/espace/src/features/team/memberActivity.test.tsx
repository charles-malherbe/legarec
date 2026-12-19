import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { call, mockApi, openAs } from '../../testing';

mockApi();
describe('the activity of a collaborator (11/12/2026)', () => {
  it('is read by each one in their account', async () => {
    openAs('hb', '/compte?onglet=activite');
    expect(await screen.findByRole('tab', { name: 'Activité', selected: true })).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'Activité des six derniers mois' })).toBeVisible();
    expect(screen.getByText('Promesses tenues')).toBeVisible();
  });
  it('is offered to the Developer as to the Director (19/12/2026), never to an officer for another', async () => {
    openAs('dev', '/compte?onglet=activite');
    expect(await screen.findByRole('tab', { name: 'Activité', selected: true })).toBeVisible();
    expect((await call('dev', '/account/activity')).status).toBe(200);
    expect((await call('dev', '/members/hb/activity')).status).toBe(200);
    expect((await call('dev', '/members/dev/activity')).status).toBe(404);
    expect((await call('hb', '/members/hb/activity')).status).toBe(403);
    expect((await call('ad', '/members/ad/activity')).status).toBe(404);
  });
  it('shows on the sheet of a collaborator', async () => {
    openAs('cl', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Hugo BENALI' }));
    const sheet = within(await screen.findByRole('region', { name: 'Compte de Hugo BENALI' }));
    expect(await sheet.findByRole('heading', { name: 'Activité des six derniers mois' })).toBeVisible();
  });
});
