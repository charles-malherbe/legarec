import { ApiError } from '@legarec/platform';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { PageErreur, referenceErreur, type ErrorKind, type ErrorPortal } from './PageErreur';
import { axeViolations, renderUi } from './testing';

/** The buttons and links of the card, as [name, href] (a button has none). */
const actions = () =>
  [...(screen.getByRole('region').querySelectorAll('a, button') as NodeListOf<HTMLElement>)].map((item) => [
    item.textContent?.trim(),
    item.getAttribute('href'),
  ]);

describe('the error pages of the three portals (14/12/2026)', () => {
  it('give the team the dashboard, the search, the help and the support', () => {
    renderUi(<PageErreur portal="espace" kind="not-found" />);
    expect(screen.getByText('Erreur 404')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
    expect(actions()).toEqual([
      ['Retour au tableau de bord', '/'],
      ['Rechercher un dossier', null],
      ['Centre d’aide', '/aide'],
      ['support@legarec.fr', 'mailto:support@legarec.fr?subject=Page%20introuvable'],
    ]);
  });

  it('tell the team whom to ask for a page reserved to other roles', () => {
    renderUi(<PageErreur portal="espace" kind="forbidden" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Accès réservé' })).toBeVisible();
    expect(actions()).toEqual([
      ['Retour au tableau de bord', '/'],
      ['Voir mes droits', '/compte?onglet=profil'],
      ['Rôles et permissions', '/aide/roles-et-permissions'],
    ]);
  });

  it('offer « Réessayer » and « Recharger la page » after an incident, and « État des services » to the team', async () => {
    const retry = vi.fn();
    renderUi(<PageErreur portal="espace" kind="error" onRetry={retry} />);
    expect(screen.getByText('Erreur 500')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Un incident technique est en cours' })).toBeVisible();
    expect(actions()).toEqual([
      ['Réessayer', null],
      ['Recharger la page', null],
      ['Retour au tableau de bord', '/'],
      ['État des services', '/aide#etat-des-services'],
      ['support@legarec.fr', 'mailto:support@legarec.fr?subject=Un%20incident%20technique%20est%20en%20cours'],
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('give the creditors their dashboard and the firm, by e-mail and by phone', () => {
    const view = renderUi(<PageErreur portal="partenaires" kind="not-found" />);
    expect(actions()[0]).toEqual(['Se connecter', '/connexion']);
    view.unmount();
    renderUi(<PageErreur portal="partenaires" kind="not-found" signedIn />);
    expect(screen.getByText('Erreur 404')).toBeVisible();
    expect(actions()).toEqual([
      ['Retour au tableau de bord', '/'],
      ['Écrire au cabinet', 'mailto:recouvrement@legarec.fr'],
      ['01 87 88 02 98', 'tel:+33187880298'],
    ]);
  });

  it('give the debtors, in plain words, their space or the access page, and the firm', () => {
    const view = renderUi(<PageErreur portal="paiement" kind="not-found" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
    expect(actions()).toEqual([
      ['Accéder à mon dossier', '/'],
      ['Écrire au cabinet', '/acces-limite'],
      ['01 87 88 02 98', 'tel:+33187880298'],
    ]);
    view.unmount();
    renderUi(<PageErreur portal="paiement" kind="not-found" signedIn />);
    expect(actions()).toEqual([
      ['Retour à mon espace', '/espace'],
      ['Écrire au cabinet', '/espace/messages'],
      ['01 87 88 02 98', 'tel:+33187880298'],
    ]);
  });

  it('never tell a debtor a technical code nor an internal word', () => {
    for (const kind of ['not-found', 'error', 'session'] as const) {
      const view = renderUi(<PageErreur portal="paiement" kind={kind} reference="6f1c2a9e-3b4d" />);
      expect(document.body.textContent).not.toMatch(/Erreur \d|404|500|session|support|incident|serveur|API/u);
      view.unmount();
    }
  });

  it('show the reference given by the API, and never one of their own', () => {
    const view = renderUi(<PageErreur portal="espace" kind="session" />);
    expect(screen.queryByText(/Référence/u)).toBeNull();
    view.unmount();
    renderUi(<PageErreur portal="espace" kind="session" reference="6f1c2a9e-3b4d-4e5f" />);
    expect(screen.getByText(/Référence à communiquer au support/u)).toHaveTextContent('Référence à communiquer au support : 6f1c2a9e-3b4d-4e5f');
    expect(screen.getByRole('link', { name: 'support@legarec.fr' })).toHaveAttribute(
      'href',
      `mailto:support@legarec.fr?subject=${encodeURIComponent('Le service ne répond pas · référence 6f1c2a9e-3b4d-4e5f')}`,
    );
  });

  it('read the reference from a failure of the API only', () => {
    expect(referenceErreur(new ApiError(500, { code: 'INTERNAL', requestId: '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b' }))).toBe(
      '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b',
    );
    expect(referenceErreur(new ApiError(502, '<html>Bad gateway</html>'))).toBeNull();
    expect(referenceErreur(new ApiError(500, { requestId: '<script>' }))).toBeNull();
    expect(referenceErreur(new Error('requestId 6f1c2a9e'))).toBeNull();
  });

  it('put the focus on their title as soon as they show, and name the tab after it', () => {
    renderUi(<PageErreur portal="partenaires" kind="error" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(document.title).toBe('Un incident technique est en cours · Legarec');
  });

  it('keep the focus where it is inside the espace when the person is elsewhere (the search)', () => {
    renderUi(
      <>
        <input aria-label="Rechercher" autoFocus />
        <main>
          <PageErreur portal="espace" kind="forbidden" embedded />
        </main>
      </>,
    );
    expect(screen.getByRole('textbox', { name: 'Rechercher' })).toHaveFocus();
    // Inside the shell: neither header nor footer of their own.
    expect(screen.queryByRole('banner')).toBeNull();
    expect(screen.queryByRole('contentinfo')).toBeNull();
  });

  it('open the search of the espace over the dashboard', async () => {
    function Dashboard() {
      const { state } = useLocation();
      return <p>Tableau de bord {JSON.stringify(state)}</p>;
    }
    renderUi(
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="*" element={<PageErreur portal="espace" kind="not-found" />} />
      </Routes>,
      '/ancienne-page',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Rechercher un dossier' }));
    expect(screen.getByText('Tableau de bord {"search":true}')).toBeVisible();
  });

  it('pass axe, with the brand, the display buttons and the footer', async () => {
    const pages: [ErrorPortal, ErrorKind][] = [
      ['espace', 'not-found'],
      ['espace', 'forbidden'],
      ['espace', 'error'],
      ['espace', 'session'],
      ['partenaires', 'not-found'],
      ['partenaires', 'error'],
      ['partenaires', 'session'],
      ['paiement', 'not-found'],
      ['paiement', 'error'],
      ['paiement', 'session'],
    ];
    for (const [portal, kind] of pages) {
      const view = renderUi(<PageErreur portal={portal} kind={kind} reference="6f1c2a9e-3b4d" />);
      expect(within(screen.getByRole('banner')).getByRole('group', { name: 'Affichage' })).toBeVisible();
      expect(screen.getByRole('contentinfo')).toBeVisible();
      expect(await axeViolations(view.container), `${portal} ${kind}`).toEqual([]);
      view.unmount();
    }
  });
});
