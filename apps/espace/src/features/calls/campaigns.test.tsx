import { startCall } from '@legarec/platform';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { ALL_DELEGATIONS, state } from '../../mocks/state';
import { call, mockApi, openAs, pick } from '../../testing';

vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
const server = mockApi();
beforeEach(() => {
  vi.mocked(startCall).mockClear();
  resetCalls();
  resetCases();
});
const header = async () => (await screen.findByText(/^Campagne « [^»]* »(?: · poste \d+)?$/u)).closest('header') ?? document.body;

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

describe('no call left (22/12/2026)', () => {
  const emptyQueue = (campaign: string | null) => ({
    campaign: campaign ? 'Retards 60 j +' : 'Appels du jour',
    campaignId: campaign,
    line: '01 87 88 02 98',
    extension: '101',
    pbxUrl: null,
    tcx: 'CONNECTED',
    licence: 'WITH_API',
    aiAfterCall: false,
    targets: [],
    active: null,
    colleagues: [],
    stats: { calls: 2, target: 0, reached: 1, promises: '1 · 500 €', duration: '2 min 10', corrected: 0 },
    demo: false,
  });

  it('offers a campaign, the next calls and the other tasks instead of an empty page', async () => {
    const asked: (string | null)[] = [];
    server.use(
      http.get('/api/calls', ({ request }) => {
        const campaign = new URL(request.url).searchParams.get('campaign');
        asked.push(campaign);
        return HttpResponse.json(emptyQueue(campaign));
      }),
    );
    const { container } = openAs('cl', '/appels');
    expect(await screen.findByRole('heading', { name: 'File d’appels terminée' })).toBeVisible();
    expect(screen.getByText(/Aujourd’hui : 2 appels, 1 débiteur joint, promesses : 1 · 500 €\./u)).toBeVisible();
    const next = await screen.findByRole('list', { name: 'Prochains appels' });
    expect(within(next).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(await screen.findByRole('list', { name: 'À faire en attendant' })).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(await screen.findByRole('button', { name: 'Appeler la campagne Retards 60 j +' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Revenir aux appels du jour' }));
    expect(await screen.findByRole('button', { name: 'Appeler la campagne Retards 60 j +' })).toBeVisible();
    expect(asked[0]).toBeNull();
    expect(asked.some((id) => id !== null)).toBe(true);
  });

  it('dials a number on the keys or from the keyboard while the queue is empty', async () => {
    server.use(http.get('/api/calls', () => HttpResponse.json(emptyQueue(null))));
    openAs('cl', '/appels');
    const field = await screen.findByRole('textbox', { name: 'Numéro à appeler' });
    const keys = within(screen.getByRole('group', { name: 'Clavier téléphonique' }));
    for (const key of ['0', '6', '1', '2']) await userEvent.click(keys.getByRole('button', { name: key }));
    // Not a number yet: said, and nothing is called.
    await userEvent.click(screen.getByRole('button', { name: 'Appeler' }));
    expect(screen.getByText('Saisissez un numéro complet, par exemple 06 12 34 56 78.')).toBeVisible();
    expect(startCall).not.toHaveBeenCalled();
    await userEvent.click(keys.getByRole('button', { name: 'Effacer le dernier chiffre' }));
    expect(field).toHaveValue('061');
    // Typed from anywhere on the page: the field takes the focus, and Enter calls.
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard('2345678{Enter}');
    expect(field).toHaveFocus();
    expect(vi.mocked(startCall).mock.calls.map(([number]) => number.replace(/\D/gu, ''))).toEqual(['0612345678']);
  });

  it('calls nothing from the keys while 3CX is out of reach', async () => {
    server.use(http.get('/api/calls', () => HttpResponse.json({ ...emptyQueue(null), tcx: 'DOWN' })));
    openAs('cl', '/appels');
    await userEvent.type(await screen.findByRole('textbox', { name: 'Numéro à appeler' }), '0612345678{Enter}');
    expect(screen.getByRole('button', { name: 'Appeler' })).toBeDisabled();
    expect(startCall).not.toHaveBeenCalled();
  });

  it('leads back to the whole queue from a filter without any call', async () => {
    const queue = (await (await call('cl', '/calls')).json()) as { targets: { kind: string }[] };
    const targets = queue.targets.filter((item) => item.kind !== 'CALLBACK');
    expect(targets.length).toBeGreaterThan(0);
    server.use(http.get('/api/calls', () => HttpResponse.json({ ...queue, targets, active: null })));
    openAs('cl', '/appels');
    await screen.findByPlaceholderText('Débiteur, SIRET, numéro…');
    const rail = screen.queryByRole('button', { name: /Afficher la file d'appels$/u });
    if (rail) await userEvent.click(rail);
    await userEvent.click(screen.getByRole('tab', { name: /^Rappels/u }));
    expect(await screen.findByText('Aucun appel dans ce filtre')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: `Voir toute la file (${targets.length})` }));
    expect(screen.queryByText('Aucun appel dans ce filtre')).toBeNull();
  });
});
