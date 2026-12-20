import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
import { ALL_DELEGATIONS, state } from '../../mocks/state';
import { call, mockApi, openAs, pick } from '../../testing';

vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
mockApi();
beforeEach(() => {
  resetCalls();
  resetCases();
});
const header = async () => (await screen.findByText(/^Campagne « .* » · téléphonie|^Campagne « [^»]* »$/u)).closest('header') ?? document.body;

describe('the campaigns of calls (question 242)', () => {
  it('are chosen with « Changer de campagne », whose cases follow the calls of the day', async () => {
    openAs('cl', '/appels');
    expect(await screen.findByText(/^Campagne « Appels du jour »/u)).toBeVisible();
    expect(screen.queryByText('Campagne')).toBeNull();
    await userEvent.click(within(await header()).getByRole('button', { name: 'Changer de campagne' }));
    // In a window over the page (20/12/2026), which a choice closes.
    const dialog = await screen.findByRole('dialog', { name: 'Changer de campagne' });
    const list = await within(dialog).findByRole('list', { name: 'Campagnes d’appels' });
    expect(within(list).getByRole('button', { name: /^Appels du jour/u })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(list).getByRole('button', { name: /^Retards 60 j \+/u }));
    expect(screen.queryByRole('dialog', { name: 'Changer de campagne' })).toBeNull();
    expect(await screen.findByText(/^Campagne « Retards 60 j \+ »/u)).toBeVisible();
    const rail = screen.queryByRole('button', { name: /Afficher la file d'appels$/u });
    if (rail) await userEvent.click(rail);
    expect((await screen.findAllByText(/^Campagne « Retards 60 j \+ » · \d+ jours de retard$/u)).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Campagne').length).toBeGreaterThan(0);
    // Back to the calls of the day.
    await userEvent.click(within(await header()).getByRole('button', { name: 'Changer de campagne' }));
    await userEvent.click(within(await screen.findByRole('list', { name: 'Campagnes d’appels' })).getByRole('button', { name: /^Appels du jour/u }));
    expect(await screen.findByText(/^Campagne « Appels du jour »/u)).toBeVisible();
  });

  it('are chosen, created and archived by a claims officer too (question 427)', async () => {
    openAs('hb', '/appels');
    await userEvent.click(within(await header()).getByRole('button', { name: 'Changer de campagne' }));
    const list = await screen.findByRole('list', { name: 'Campagnes d’appels' });
    expect(within(list).getByRole('button', { name: /^Retards 60 j \+/u })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Nouvelle campagne' })).toBeVisible();
    expect(within(list).getAllByRole('button', { name: /^Archiver/u }).length).toBeGreaterThan(0);
  });

  it('are created and archived by the Responsable du recouvrement, archiving undone by its toast', async () => {
    openAs('cl', '/appels');
    await userEvent.click(within(await header()).getByRole('button', { name: 'Changer de campagne' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Nouvelle campagne' }));
    await userEvent.click(screen.getByRole('button', { name: 'Créer la campagne' }));
    expect(await screen.findByText('Donnez un nom à la campagne.')).toBeVisible();
    await userEvent.type(screen.getByLabelText(/^Nom de la campagne/u), 'retards 60 j +');
    await userEvent.click(screen.getByRole('button', { name: 'Créer la campagne' }));
    expect(await screen.findByText('Une campagne proposée porte déjà ce nom.')).toBeVisible();
    await userEvent.clear(screen.getByLabelText(/^Nom de la campagne/u));
    await userEvent.type(screen.getByLabelText(/^Nom de la campagne/u), 'Gros retards');
    await userEvent.clear(screen.getByLabelText(/^Retard minimal/u));
    await userEvent.type(screen.getByLabelText(/^Retard minimal/u), '90');
    await userEvent.type(screen.getByLabelText(/^Montant dû minimal/u), '5 000');
    await pick(screen.getByLabelText(/^Créancier/u), 'TransAlp Leasing');
    await userEvent.click(screen.getByRole('button', { name: 'Créer la campagne' }));
    expect(await screen.findByText(/^Campagne « Gros retards »/u)).toBeVisible();

    await userEvent.click(within(await header()).getByRole('button', { name: 'Changer de campagne' }));
    const list = await screen.findByRole('list', { name: 'Campagnes d’appels' });
    expect(within(list).getByText(/^90 jours de retard ou plus · 5\s000\s€ dus ou plus · TransAlp Leasing$/u)).toBeVisible();
    await userEvent.click(within(list).getByRole('button', { name: 'Archiver la campagne Gros retards' }));
    expect(await screen.findByText('Campagne « Gros retards » archivée : elle n’est plus proposée.')).toBeVisible();
    // Archived while chosen: back to the calls of the day.
    expect(await screen.findByText(/^Campagne « Appels du jour »/u)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    await vi.waitFor(async () =>
      expect(((await (await call('cl', '/calls/campaigns')).json()) as { campaigns: { name: string }[] }).campaigns.map((item) => item.name)).toContain(
        'Gros retards',
      ),
    );
  });

  it('are created by whoever calls, the Developer in his own name (19/12/2026), in the simulation as in the API', async () => {
    const body = { name: 'Essai', minDaysLate: 30, minAmount: null, creditorId: null };
    expect((await call('hb', '/calls/campaigns', body)).status).toBe(201);
    expect((await call('ad', '/calls/campaigns', { ...body, name: 'Essai bis' })).status).toBe(201);
    // As the Director, without any delegation: his name alone, never « pour le compte de ».
    const listed = (await (await call('dev', '/calls/campaigns')).json()) as { canManage: boolean };
    expect(listed.canManage).toBe(true);
    expect((await call('dev', '/calls/campaigns', { ...body, name: 'Autre essai' })).status).toBe(201);
    const { campaigns } = (await (await call('dev', '/calls/campaigns')).json()) as { campaigns: { name: string; author: string }[] };
    expect(campaigns.find((item) => item.name === 'Autre essai')?.author).toBe('Nora PETIT');
    // Every delegation withdrawn, he still creates them.
    state.delegations = [];
    try {
      expect((await call('dev', '/calls/campaigns', { ...body, name: 'Encore un essai' })).status).toBe(201);
    } finally {
      state.delegations = [...ALL_DELEGATIONS];
    }
  });
});
