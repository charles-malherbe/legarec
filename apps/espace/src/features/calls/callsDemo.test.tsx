import { startCall } from '@legarec/platform';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { callState, resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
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
    expect(await screen.findByRole('button', { name: 'Raccrocher' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Raccrocher' }));
    expect(startCall).not.toHaveBeenCalled();
    expect(written).toEqual([]);
    server.events.removeAllListeners();
  });

  it('shows the queue of the firm otherwise, without the notice', async () => {
    openAs('hb', '/appels');
    await screen.findByRole('heading', { name: "Qualifier l'appel" });
    expect(screen.queryByText('Démonstration')).toBeNull();
  });
});
