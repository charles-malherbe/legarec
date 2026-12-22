import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, expect, it, vi } from 'vitest';
import { resetCases } from '../../mocks/routes/cases';
import { mockApi, openAs } from '../../testing';

// Question 385: the recording of a call is listened to from the case too, by the Director and the manager, as from
// Équipe › Appels passés (`GET /calls/recordings/:id`, each listening in the audit).
const server = mockApi();
beforeEach(() => resetCases());
const LISTEN = 'Écouter : appel sortant · 4 min 32, 21/11 09:00';

it('plays the recording of a call from the exchanges of the case', async () => {
  const played: string[] = [];
  const asked: string[] = [];
  server.events.on('request:start', ({ request }) => {
    if (request.url.includes('/calls/recordings/')) asked.push(request.url);
  });
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:enregistrement');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    played.push(this.src);
    this.dispatchEvent(new Event('play'));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event('pause'));
  });
  openAs('cl', '/debiteurs/demo?onglet=echanges');
  await userEvent.click(await screen.findByRole('button', { name: LISTEN }));
  expect(await screen.findByRole('button', { name: 'Pause : appel sortant · 4 min 32, 21/11 09:00' })).toHaveAttribute('aria-pressed', 'true');
  expect(played).toEqual(['blob:enregistrement']);
  // Paused, then played again where it was (22/12/2026): the API is asked once, one listening in the audit.
  expect(screen.getByRole('group', { name: 'Lecteur : appel sortant · 4 min 32, 21/11 09:00' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Mettre en pause' }));
  await userEvent.click(await screen.findByRole('button', { name: LISTEN }));
  expect(await screen.findByRole('button', { name: 'Mettre en pause' })).toBeVisible();
  expect(played).toHaveLength(2);
  expect(asked).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: 'Fermer le lecteur' }));
  expect(screen.queryByRole('group', { name: /^Lecteur/u })).toBeNull();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
});

it('says when the recording cannot be read', async () => {
  server.use(http.get('/api/calls/recordings/:id', () => HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 })));
  openAs('ad', '/debiteurs/demo?onglet=echanges');
  await userEvent.click(await screen.findByRole('button', { name: LISTEN }));
  expect(await screen.findByText('Enregistrement indisponible.')).toBeVisible();
});

it('is not offered to a claims officer, even on a case of their own', async () => {
  openAs('hb', '/debiteurs/mistral?onglet=echanges');
  expect(await screen.findByText('Appel sortant · 4 min 32')).toBeVisible();
  expect(screen.queryByRole('button', { name: LISTEN })).toBeNull();
});

// Question 396 (11/12/2026): the transcription kept is read beside « Écouter », in a window, by the same two roles.
it('opens the transcription of a call in a window, for the Director and the manager alone', async () => {
  openAs('cl', '/debiteurs/demo?onglet=echanges');
  await userEvent.click(await screen.findByRole('button', { name: 'Lire la transcription : appel sortant · 4 min 32, 21/11 09:00' }));
  expect(await screen.findByText(/Nous réglerons 18 600 € le 28\/11/u)).toBeVisible();
});

it('offers no transcription to a claims officer', async () => {
  openAs('hb', '/debiteurs/mistral?onglet=echanges');
  expect(await screen.findByText('Appel sortant · 4 min 32')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Lire la transcription/u })).toBeNull();
});
