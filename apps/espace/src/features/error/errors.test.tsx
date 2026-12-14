import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Screen from '../dashboard/DashboardPage';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { mockApi, openAs } from '../../testing';

/** The dashboard, made to fail on demand: a screen that throws while it is drawn. */
const crash = vi.hoisted(() => ({ on: false }));
vi.mock('../dashboard/DashboardPage', async (importOriginal) => {
  const original = await importOriginal<typeof Screen>();
  return {
    ...original,
    DashboardPage: () => {
      if (crash.on) throw new Error('Cannot read properties of undefined (reading "balance") in LGR-2026-00142');
      return <original.DashboardPage />;
    },
  };
});

const server = mockApi();
afterEach(() => {
  crash.on = false;
  vi.restoreAllMocks();
});

describe('the error pages of the espace (14/12/2026)', () => {
  it('give an address that leads nowhere a page of its own, its title focused, and pass axe', async () => {
    const { container } = openAs('cl', '/ancienne-page');
    const title = await screen.findByRole('heading', { level: 1, name: 'Page introuvable' });
    expect(title).toHaveFocus();
    expect(document.title).toBe('Page introuvable · Legarec');
    expect(screen.getByText('Erreur 404')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Retour au tableau de bord' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('button', { name: 'Rechercher un dossier' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Centre d’aide' })).toHaveAttribute('href', '/aide');
    expect(screen.getByRole('link', { name: 'support@legarec.fr' })).toHaveAttribute('href', 'mailto:support@legarec.fr?subject=Page%20introuvable');
    // No reference was given by the API: none is made up.
    expect(screen.queryByText(/Référence/u)).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('open the search over the dashboard from « Rechercher un dossier »', async () => {
    openAs('cl', '/ancienne-page');
    await userEvent.click(await screen.findByRole('button', { name: 'Rechercher un dossier' }));
    expect(await screen.findByRole('heading', { name: 'Bonjour Camille' })).toBeVisible();
    expect(await screen.findByRole('dialog', { name: 'Rechercher dans Legarec' })).toBeVisible();
    expect(await screen.findByPlaceholderText('Débiteur, SIRET, SIREN, facture…')).toHaveFocus();
  });

  it('show each error of the demonstration route', async () => {
    const view = openAs('cl', '/erreur-demo?code=403');
    expect(await screen.findByRole('heading', { level: 1, name: 'Accès réservé' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voir mes droits' })).toHaveAttribute('href', '/compte?onglet=profil');
    expect(screen.getByRole('link', { name: 'Rôles et permissions' })).toHaveAttribute('href', '/aide/roles-et-permissions');
    view.unmount();
    openAs('cl', '/erreur-demo?code=500');
    expect(await screen.findByRole('heading', { level: 1, name: 'Un incident technique est en cours' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'État des services' })).toHaveAttribute('href', '/aide#etat-des-services');
  });

  it('keep the shell around a page refused to the role, with whom to ask', async () => {
    openAs('hb', '/facturation/reversements');
    const title = await screen.findByRole('heading', { level: 1, name: 'Accès réservé' });
    expect(screen.getByRole('navigation', { name: 'Navigation principale' })).toBeInTheDocument();
    const card = title.closest('section') as HTMLElement;
    expect(within(card).getByText('Erreur 403')).toBeVisible();
    expect(within(card).getByRole('link', { name: 'Retour au tableau de bord' })).toHaveAttribute('href', '/');
    expect(within(card).getByRole('link', { name: 'Voir mes droits' })).toHaveAttribute('href', '/compte?onglet=profil');
    // Inside the shell, neither a second header nor a second footer.
    expect(screen.queryAllByRole('contentinfo').length).toBeLessThanOrEqual(1);
    expect(screen.queryAllByRole('banner').length).toBeLessThanOrEqual(1);
  });

  it('show the page of the incident when a screen fails, never a blank page nor the error, and draw it again on « Réessayer »', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    crash.on = true;
    const { container } = openAs('cl', '/');
    const title = await screen.findByRole('heading', { level: 1, name: 'Un incident technique est en cours' });
    expect(title).toHaveFocus();
    expect(screen.getByText('Erreur 500')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Recharger la page' })).toBeVisible();
    expect(container.textContent).not.toMatch(/Cannot read|balance|LGR-2026|DashboardPage/u);
    expect(await axeViolations(container)).toEqual([]);
    crash.on = false;
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByRole('heading', { name: 'Bonjour Camille' })).toBeVisible();
  });

  it('say that the service does not answer when the session cannot be read, with the reference of the API', async () => {
    server.use(
      http.get('/api/auth/session', () => HttpResponse.json({ code: 'INTERNAL', requestId: '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b' }, { status: 500 })),
    );
    openAs('cl', '/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Le service ne répond pas' })).toBeVisible();
    expect(screen.getByText(/Référence à communiquer au support/u)).toHaveTextContent('6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b');
    server.resetHandlers();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByRole('heading', { name: 'Bonjour Camille' })).toBeVisible();
  });
});
