import { ApiError } from '@legarec/platform';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LimiteErreurs } from './LimiteErreurs';
import { axeViolations, renderUi } from './testing';

let broken = true;
function Screen() {
  if (broken) throw new Error('Cannot read properties of undefined (reading "montant") — dossier LGR-2026-00142');
  return <h1>Débiteurs</h1>;
}
const show = (portal: 'espace' | 'partenaires' | 'paiement' = 'espace') =>
  renderUi(
    <LimiteErreurs portal={portal}>
      <Screen />
    </LimiteErreurs>,
  );

// React writes the error it caught in the console: expected here.
beforeEach(() => {
  broken = true;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

it('shows the page of the incident when a screen fails, never a blank page nor the error', async () => {
  const { container } = show();
  expect(screen.getByRole('heading', { level: 1, name: 'Un incident technique est en cours' })).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Recharger la page' })).toBeVisible();
  // Nothing of the error, nor of what the screen was showing.
  expect(document.body.textContent).not.toMatch(/Cannot read|montant|LGR-2026|stack|at Screen/u);
  expect(screen.queryByText(/Référence/u)).toBeNull();
  expect(await axeViolations(container)).toEqual([]);
});

it('draws the screen again on « Réessayer », and shows the page again if it fails again', async () => {
  show();
  await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
  expect(screen.getByRole('heading', { name: 'Un incident technique est en cours' })).toBeVisible();
  broken = false;
  await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
  expect(screen.getByRole('heading', { name: 'Débiteurs' })).toBeVisible();
});

it('forgets the failure once on another page', async () => {
  renderUi(
    <LimiteErreurs portal="partenaires">
      <Routes>
        <Route path="/" element={<h1>Tableau de bord</h1>} />
        <Route path="/dossiers" element={<Screen />} />
      </Routes>
    </LimiteErreurs>,
    '/dossiers',
  );
  expect(screen.getByText('Erreur 500')).toBeVisible();
  await userEvent.click(screen.getByRole('link', { name: 'Retour au tableau de bord' }));
  expect(screen.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
});

it('says it in plain words to the debtors', () => {
  show('paiement');
  expect(screen.getByRole('heading', { level: 1, name: 'Un problème est survenu' })).toBeVisible();
  expect(screen.queryByText(/Erreur 500/u)).toBeNull();
});

it('gives the reference of the API when the failure came from it', () => {
  function Failing(): never {
    throw new ApiError(500, { code: 'INTERNAL', requestId: '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b' });
  }
  renderUi(
    <LimiteErreurs portal="espace">
      <Failing />
    </LimiteErreurs>,
  );
  expect(screen.getByText(/Référence à communiquer au support/u)).toHaveTextContent('6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b');
});
