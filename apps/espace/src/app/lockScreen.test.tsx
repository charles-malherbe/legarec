import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACCOUNTS } from '../mocks/accounts';
import { mockApi, openAs } from '../testing';
import { wholeText } from '../../../../packages/ui/src/testing';

/** What a debtor is told by in the list: the SIRET (26/12/2026). */
const BATIPLUS = wholeText('SIRET 512 334 871 00088');

/** Lock screen of the espace (12/12/2026), as the API answers it. */
const server = mockApi();
const marie = ACCOUNTS.find((account) => account.userId === 'ad')!;
let locked = false;
let told = 0;
let tabs: BroadcastChannel;
beforeEach(() => {
  locked = false;
  told = 0;
  // Another tab of the same portal.
  tabs = new BroadcastChannel('legarec-session');
  tabs.onmessage = () => void (told += 1);
  server.use(
    http.get('/api/auth/session', () => HttpResponse.json(locked ? { locked: true, firstName: 'Marie', initials: 'MD' } : { ...marie, unlockCode: true })),
    http.post('/api/auth/lock', () => {
      locked = true;
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('/api/auth/unlock', async ({ request }) => {
      const { code } = (await request.json()) as { code: string };
      if (code !== '2580') return HttpResponse.json({ code: 'INVALID_CODE', attemptsLeft: 4 }, { status: 422 });
      locked = false;
      return new HttpResponse(null, { status: 204 });
    }),
    // Behind the lock, the API answers nothing else, background requests included.
    http.all('/api/*', () => (locked ? HttpResponse.json({ code: 'LOCKED', session: 'LOCKED' }, { status: 423 }) : undefined)),
  );
});
afterEach(() => tabs.close());

describe('the lock screen', () => {
  it('comes with « Verrouiller », leaves nothing of the page behind it, and is told to the other tabs', async () => {
    openAs('ad', '/debiteurs');
    expect(await screen.findByText(BATIPLUS)).toBeVisible();
    // In the account menu, opened by the avatar (14/12/2026).
    await userEvent.click(screen.getByRole('button', { name: /^Compte de Marie DUBREUIL/ }));
    await userEvent.click(await screen.findByRole('button', { name: /^Verrouiller/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Espace verrouillé' })).toBeVisible();
    expect(screen.queryByText(BATIPLUS)).toBeNull();
    expect(screen.queryByRole('navigation', { name: /Menu principal/ })).toBeNull();
    await waitFor(() => expect(told).toBeGreaterThan(0));
  });

  it('comes with the first request refused by the API, and opens again with the right code alone', async () => {
    openAs('ad', '/debiteurs');
    expect(await screen.findByText(BATIPLUS)).toBeVisible();
    // Locked by another tab, or after thirty minutes.
    locked = true;
    await userEvent.click(screen.getByRole('link', { name: 'Échéanciers' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Espace verrouillé' })).toBeVisible();
    expect(screen.getByText(/Bonjour Marie/u)).toBeVisible();
    await userEvent.keyboard('1470');
    expect(await screen.findByText('Code incorrect. 4 essais restants avant la déconnexion.')).toBeVisible();
    await userEvent.keyboard('2580');
    // The page is asked again, as it is now.
    expect(await screen.findByRole('heading', { level: 1, name: 'Échéanciers' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Espace verrouillé' })).toBeNull();
    expect(told).toBeGreaterThan(0);
  });

  it('is offered in the menu of the account once a code is chosen, no longer in the bar (14/12/2026)', async () => {
    openAs('ad', '/');
    await screen.findByRole('heading', { name: 'Bonjour Marie' });
    expect(screen.queryByRole('button', { name: /^Verrouiller/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Compte de Marie DUBREUIL/ }));
    expect(await screen.findByText('Se déconnecter')).toBeVisible();
    expect(within(screen.getByRole('region', { name: 'Compte' })).getAllByRole('button', { name: /^Verrouiller/ })).toHaveLength(1);
  });
});
