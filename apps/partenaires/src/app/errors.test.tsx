import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Screen from '../features/DashboardPage';
import { axeViolations } from '../../../../packages/ui/src/testing';
import { handlers, resetPortal, setPartner } from '../mocks/handlers';
import { App } from './App';

/** The dashboard, made to fail on demand. */
const crash = vi.hoisted(() => ({ on: false }));
vi.mock('../features/DashboardPage', async (importOriginal) => {
  const original = await importOriginal<typeof Screen>();
  return {
    ...original,
    DashboardPage: () => {
      if (crash.on) throw new Error('Cannot read properties of undefined (reading "recovered") for Bâtiplus SAS');
      return <original.DashboardPage />;
    },
  };
});

const server = setupServer(...handlers);
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
beforeEach(() => resetPortal());
afterEach(() => {
  server.resetHandlers();
  crash.on = false;
  vi.restoreAllMocks();
});
afterAll(() => server.close());
const openAs = (account: string, path = '/') => {
  setPartner(account);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
};

describe('the error pages of the creditors (14/12/2026)', () => {
  it('give an address that leads nowhere a page of its own, back to the dashboard, and pass axe', async () => {
    const { container } = openAs('cb', '/ancienne-page');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page introuvable' })).toHaveFocus();
    expect(screen.getByText('Erreur 404')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Retour au tableau de bord' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Écrire au cabinet' })).toHaveAttribute('href', 'mailto:recouvrement@legarec.fr');
    expect(screen.getByRole('link', { name: '01 87 88 02 98' })).toHaveAttribute('href', 'tel:+33187880298');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('link', { name: 'Retour au tableau de bord' }));
    expect(await screen.findByRole('heading', { name: 'Bonjour Claire' })).toBeVisible();
  });

  it('offer the sign-in to whoever has not signed in', async () => {
    openAs('none', '/ancienne-page');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', '/connexion');
  });

  it('say that the service does not answer when the session cannot be read, and come back on « Réessayer »', async () => {
    server.use(
      http.get('/api/auth/session', () => HttpResponse.json({ code: 'INTERNAL', requestId: '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b' }, { status: 500 })),
    );
    openAs('cb', '/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Le service ne répond pas' })).toBeVisible();
    expect(screen.getByText(/Référence à communiquer au cabinet/u)).toHaveTextContent('6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b');
    server.resetHandlers();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByRole('heading', { name: 'Bonjour Claire' })).toBeVisible();
  });

  it('show the page of the incident when a screen fails, never a blank page nor the error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    crash.on = true;
    const { container } = openAs('cb', '/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Un incident technique est en cours' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Recharger la page' })).toBeVisible();
    expect(container.textContent).not.toMatch(/Cannot read|recovered|Bâtiplus/u);
    expect(await axeViolations(container)).toEqual([]);
    crash.on = false;
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByRole('heading', { name: 'Bonjour Claire' })).toBeVisible();
  });
});
