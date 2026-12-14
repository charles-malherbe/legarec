import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Screen from '../features/HomePage';
import { axeViolations } from '../../../../packages/ui/src/testing';
import { handlers, openSession, resetDebtors } from '../mocks/handlers';
import { App } from './App';

/** The first page of the space, made to fail on demand. */
const crash = vi.hoisted(() => ({ on: false }));
vi.mock('../features/HomePage', async (importOriginal) => {
  const original = await importOriginal<typeof Screen>();
  return {
    ...original,
    HomePage: () => {
      if (crash.on) throw new Error('Cannot read properties of undefined (reading "balance") for Monsieur Durand');
      return <original.HomePage />;
    },
  };
});

const server = setupServer(...handlers);
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
beforeEach(() => resetDebtors());
afterEach(() => {
  server.resetHandlers();
  crash.on = false;
  vi.restoreAllMocks();
});
afterAll(() => server.close());
const open = (path = '/', debtor: string | null = null) => {
  openSession(debtor);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
};
/** Neither a technical code nor a word of the firm's tools: the debtors are told in plain words. */
const JARGON = /Erreur \d|404|500|session|support|incident|serveur|API/u;

describe('the error pages of the debtors (14/12/2026)', () => {
  it('give an address that leads nowhere a page of its own, back to the access page, and pass axe', async () => {
    const { container } = open('/espace/ancienne-page');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page introuvable' })).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Accéder à mon dossier' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Écrire au cabinet' })).toHaveAttribute('href', '/acces-limite');
    expect(screen.getByRole('link', { name: '01 87 88 02 98' })).toHaveAttribute('href', 'tel:+33187880298');
    expect(container.textContent).not.toMatch(JARGON);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lead whoever has opened their space back to it', async () => {
    open('/espace/ancienne-page', 'durand');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Écrire au cabinet' })).toHaveAttribute('href', '/espace/messages');
    await userEvent.click(screen.getByRole('link', { name: 'Retour à mon espace' }));
    expect(await screen.findByRole('heading', { name: 'Bonjour Monsieur Durand' })).toBeVisible();
  });

  it('still open the access page from the link of a letter', async () => {
    open('/kxpm7c2a');
    expect(await screen.findByRole('heading', { level: 1, name: 'Accéder à mon dossier' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Page introuvable' })).toBeNull();
  });

  it('say in plain words that the space cannot open when the session cannot be read', async () => {
    server.use(
      http.get('/api/debtor/session', () => HttpResponse.json({ code: 'INTERNAL', requestId: '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b' }, { status: 500 })),
    );
    const { container } = open('/espace', 'durand');
    expect(await screen.findByRole('heading', { level: 1, name: 'Le service ne répond pas' })).toBeVisible();
    expect(screen.getByText(/Référence à donner si vous nous appelez/u)).toHaveTextContent('6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b');
    expect(container.textContent?.replace('Le service ne répond pas', '')).not.toMatch(/session|support|incident|serveur|API/u);
    server.resetHandlers();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByRole('heading', { name: 'Bonjour Monsieur Durand' })).toBeVisible();
  });

  it('show « Un problème est survenu » when a screen fails, never a blank page nor the error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    crash.on = true;
    const { container } = open('/espace', 'durand');
    expect(await screen.findByRole('heading', { level: 1, name: 'Un problème est survenu' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Recharger la page' })).toBeVisible();
    expect(container.textContent).not.toMatch(/Cannot read|balance|Durand/u);
    expect(container.textContent).not.toMatch(JARGON);
    expect(await axeViolations(container)).toEqual([]);
    crash.on = false;
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByRole('heading', { name: 'Bonjour Monsieur Durand' })).toBeVisible();
  });
});
