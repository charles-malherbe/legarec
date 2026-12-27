import { startCall } from '@legarec/platform';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callState, resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
import { resetSettings } from '../../mocks/routes/settings';
import { setAccount } from '../../mocks/state';
import { mockApi, openAs } from '../../testing';

vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
const server = mockApi();
beforeEach(() => {
  resetCalls();
  resetCases();
  vi.mocked(startCall).mockClear();
});

describe('the page Appels while the telephony is « Simulé » in production (11/12/2026)', () => {
  it('shows its examples under a notice, dials nothing and sends nothing about a case', async () => {
    callState.demo = true;
    const written: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method !== 'GET' && new URL(request.url).pathname.startsWith('/api/calls/')) written.push(new URL(request.url).pathname);
    });
    openAs('hb', '/appels');
    expect(await screen.findByText(/les débiteurs ci-dessous sont des exemples/u)).toBeVisible();
    expect(screen.getByText('Démonstration')).toBeVisible();
    await userEvent.click(await screen.findByRole('button', { name: 'Appeler' }));
    expect(await screen.findByRole('button', { name: 'Appel terminé' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Appel terminé' }));
    expect(startCall).not.toHaveBeenCalled();
    expect(written).toEqual([]);
    server.events.removeAllListeners();
  });

  // The mock-up of 13/12/2026: the firm's licence, 3CX with 4 extensions and no API key (14/12/2026).
  it('shows the call as 3CX without an API key would leave it: timed by Legarec, mute, hold and transfer in 3CX', async () => {
    callState.demo = true;
    openAs('hb', '/appels');
    await userEvent.click(await screen.findByRole('button', { name: 'En savoir plus' }));
    expect(screen.getByText('Licence 3CX 4 postes, sans clé API')).toBeVisible();
    expect(screen.getByText('3CX sans clé API · statut des postes non disponible')).toBeVisible();
    expect(screen.queryByRole('tab', { name: /Manqués/u })).toBeNull();
    expect(screen.getByText('Code gardé dans Legarec')).toBeVisible();
    expect(screen.getByText('Transcription et résumé : après l’appel')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Appeler' }));
    expect(await screen.findByText('Appel en cours')).toBeVisible();
    expect(screen.getByText('chronomètre Legarec')).toBeVisible();
    expect(screen.getByText('Muet, attente et transfert se font dans l’application 3CX : sans clé API, Legarec ne pilote pas l’appel.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Muet' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Transférer' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Pas de réponse' }));
    expect(await screen.findByRole('button', { name: 'Appeler' })).toBeVisible();
    expect(screen.getByRole('button', { name: /Pas de réponse/u, pressed: true })).toBeVisible();
    expect(screen.getByText(/chronomètre Legarec, remplacée par la durée de l’enregistrement à son arrivée/u)).toBeVisible();
    expect(startCall).not.toHaveBeenCalled();
  });

  it('lists the recordings 3CX would drop on the FTP server, to listen to, read, attach and qualify, writing nothing', async () => {
    callState.demo = true;
    const written: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method !== 'GET') written.push(new URL(request.url).pathname);
    });
    openAs('cl', '/appels');
    await userEvent.click(await screen.findByRole('tab', { name: /Appels enregistrés/u }));
    expect(await screen.findByText('Dernier dépôt de 3CX : 14:37 · 4 postes')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Appel de 14:32 · poste 101' })).toBeVisible();
    expect(screen.getByText('Transcription (3CX)')).toBeVisible();
    expect(screen.getAllByRole('button', { name: /^Écouter : appel de/u }).length).toBe(7);
    await userEvent.click(screen.getByRole('tab', { name: /À rattacher/u }));
    await userEvent.click(screen.getByRole('button', { name: 'Rattacher l’appel de 13:48' }));
    expect(screen.getByRole('heading', { name: 'Appel de 13:48 · poste 101' })).toHaveFocus();
    // Nobody has that number: no case is chosen in advance (22/12/2026).
    expect(screen.getByRole('button', { name: 'Rattacher' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Dossier à rattacher/u }), 'demo');
    await userEvent.click(screen.getByRole('button', { name: 'Rattacher' }));
    expect(await screen.findByText(/Enregistrement de 13:48 rattaché à Bâtiplus SAS/u)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Rattacher l’appel de 13:48' })).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: /Sans fiche d’appel/u }));
    await userEvent.click(screen.getByRole('button', { name: 'Qualifier l’appel de 09:12' }));
    expect(await screen.findByRole('heading', { name: "Qualifier l'appel" })).toBeVisible();
    expect(screen.getByText(/Cabinet Orsay · /u)).toBeVisible();
    expect(written).toEqual([]);
    server.events.removeAllListeners();
  });

  it('moves in a recording, changes its speed, goes from call to call and follows the period (22/12/2026)', async () => {
    callState.demo = true;
    openAs('cl', '/appels?onglet=enregistres');
    const track = await screen.findByRole('slider', { name: 'Position dans l’enregistrement' });
    expect(track).toHaveAttribute('aria-valuetext', '0 s sur 4 min 32 s');
    act(() => track.focus());
    await userEvent.keyboard('{PageUp>6/}{ArrowRight>5/}');
    await userEvent.click(screen.getByRole('button', { name: 'Avancer 10 s' }));
    expect(track).toHaveAttribute('aria-valuetext', '1 min 15 s sur 4 min 32 s');
    await userEvent.click(screen.getByRole('button', { name: 'Vitesse 1 ×, passer à 1,25 ×' }));
    expect(screen.getByRole('button', { name: 'Vitesse 1,25 ×, passer à 1,5 ×' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Appel suivant' }));
    expect(screen.getByRole('heading', { name: 'Appel de 14:05 · poste 102' })).toBeVisible();
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', '0 s sur 2 min 47 s');
    // « 30 jours » adds the older calls; a number one debtor has is proposed, to check.
    expect(screen.queryByText(/il y a 12 jours/u)).toBeNull();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Période/u }), 'month');
    await userEvent.click(screen.getByText(/il y a 12 jours/u));
    expect(screen.getByText('Numéro connu : Groupe Hélio. À vérifier avant de rattacher.')).toBeVisible();
    expect(screen.getByRole('combobox', { name: /Dossier à rattacher/u })).toHaveValue('helio');
  });

  it('keeps the listening and the transcription to the Director and the Responsable du recouvrement', async () => {
    callState.demo = true;
    openAs('hb', '/appels?onglet=enregistres');
    expect(await screen.findByText('Dernier dépôt de 3CX : 14:37 · 4 postes')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Écouter/u })).toBeNull();
    expect(screen.queryByText('Transcription (3CX)')).toBeNull();
    expect(screen.getByText('Résumé proposé par l’IA, à vérifier')).toBeVisible();
  });

  it('shows the queue of the firm otherwise, without the notice', async () => {
    openAs('hb', '/appels');
    await screen.findByRole('heading', { name: "Qualifier l'appel" });
    expect(screen.queryByText('Démonstration')).toBeNull();
    expect(screen.queryByRole('tab', { name: /Appels enregistrés/u })).toBeNull();
    expect(screen.queryByText('Licence 3CX 4 postes, sans clé API')).toBeNull();
    expect(screen.getByRole('tab', { name: /Manqués/u })).toBeVisible();
  });
});

// « Licence 3CX » of Paramètres techniques › Téléphonie (request of the user, 19/12/2026).
describe('the page Appels with the licence of 4 extensions, without the API of 3CX', () => {
  afterEach(() => resetSettings());
  const chooseLicence = async (licence: string) => {
    setAccount('dev');
    const section = (await (await fetch('/api/settings/techniques/telephonie')).json()) as { version: number };
    const saved = await fetch(`/api/settings/techniques/telephonie?version=${section.version}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ licence }),
    });
    expect(saved.status).toBe(204);
  };

  it('says once, plainly, that the call leaves from 3CX and that Legarec follows nothing of it, then dials by the 3CX app', async () => {
    await chooseLicence('Licence 4 postes, sans clé d’API');
    const written: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method !== 'GET' && new URL(request.url).pathname.startsWith('/api/calls/')) written.push(new URL(request.url).pathname);
    });
    openAs('hb', '/appels');
    await userEvent.click(await screen.findByRole('button', { name: 'En savoir plus' }));
    expect(screen.getByText('Licence 3CX 4 postes, sans clé d’API')).toBeVisible();
    expect(screen.getAllByText(/aucun enregistrement n’est cherché ni écouté depuis Legarec/u)).toHaveLength(1);
    // Not the demonstration: neither its notice, nor its recordings, nor its examples' FTP server.
    expect(screen.queryByText('Démonstration')).toBeNull();
    expect(screen.queryByRole('tab', { name: /Appels enregistrés/u })).toBeNull();
    expect(screen.queryByText('Transcription et résumé : après l’appel')).toBeNull();
    expect(screen.queryByText(/serveur FTP/u)).toBeNull();
    // No error: neither « 3CX injoignable » nor missed calls, mute, hold or transfer.
    expect(screen.queryByText('3CX injoignable')).toBeNull();
    expect(screen.getByText('3CX sans clé API · statut des postes non disponible')).toBeVisible();
    expect(screen.queryByRole('tab', { name: /Manqués/u })).toBeNull();
    expect(screen.getByText(/l’enregistrement reste dans 3CX : Legarec ne le cherche pas et ne l’écoute pas/u)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Appeler' }));
    // The `tel:` link of `packages/platform`, which goes to the 3CX app.
    expect(startCall).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Lancé dans l’application 3CX/u)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Muet' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Appel terminé' }));
    // Noted in Legarec only: the API asks nothing of 3CX.
    expect(written).toEqual([expect.stringMatching(/\/hangup$/u)]);
    server.events.removeAllListeners();
  });

  it('answers as the API: nothing rings, nothing is summarized, the service is in service without its keys', async () => {
    await chooseLicence('Licence 4 postes, sans clé d’API');
    callState.incoming = true;
    setAccount('hb');
    const calls = (await (await fetch('/api/calls')).json()) as { licence: string; tcx: string; aiAfterCall: boolean; targets: { caseId: string }[] };
    expect(calls).toMatchObject({ licence: 'WITHOUT_API', tcx: 'CONNECTED', aiAfterCall: false });
    expect(await (await fetch('/api/calls/incoming')).json()).toEqual({ call: null });
    const summary = await fetch(`/api/calls/${calls.targets[0]!.caseId}/ai-summary`, { method: 'POST' });
    expect(summary.status).toBe(409);
    const status = (await (await fetch('/api/services-status')).json()) as { services: { id: string; state: string; reason: string | null }[] };
    expect(status.services.find((item) => item.id === 'TELEPHONY')).toEqual({ id: 'TELEPHONY', state: 'OPERATIONAL', reason: 'NO_API_LICENCE' });
  });

  it('keeps the licence with the API until it is changed: nothing changes', async () => {
    setAccount('hb');
    expect(await (await fetch('/api/calls')).json()).toMatchObject({ licence: 'WITH_API' });
  });
});
