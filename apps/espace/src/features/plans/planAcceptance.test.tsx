import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';
import { resetCollection } from '../../mocks/routes/collection';
import { mockApi, openAs } from '../../testing';

mockApi();
beforeEach(resetCollection);
/** No electronic signature (question 76, 25/11/2026): the debtor accepts a plan in their space, a contract is signed on paper. */
const SIGNED_ONLINE = /signature électronique|signer électroniquement|pour signature/u;

it('validates a plan: it is proposed to the debtor, who accepts it in their space', async () => {
  openAs('cl', '/echeanciers');
  await userEvent.click(await screen.findByRole('button', { name: 'Valider l’échéancier de Garage Valmont' }));
  const dialog = within(await screen.findByRole('alertdialog'));
  expect(dialog.getByText(/qui le signe dans son espace de paiement \(« Signer l’échéancier »\)/u)).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Valider l’échéancier' }));
  expect(await screen.findByText('Échéancier de Garage Valmont validé et proposé au débiteur.')).toBeVisible();
  expect(await screen.findByText('Validé · plan proposé au débiteur')).toBeVisible();
  expect(document.body.textContent).not.toMatch(SIGNED_ONLINE);
});

it('shows a contract signed on paper, by both parties', async () => {
  openAs('cl', '/parametres/modeles/con-convention');
  await screen.findByRole('heading', { name: 'Convention de recouvrement amiable', level: 1 });
  // The preview is the contract as it prints (13/12/2026): a box « Date et signature » for the firm and for the creditor.
  const frame = await screen.findByTitle('Aperçu du modèle');
  const printed = (frame.getAttribute('srcdoc') ?? '').replace(/<[^>]*>/gu, ' ').replace(/\s+/gu, ' ');
  expect(printed).toMatch(/Pour .+ Date et signature Pour le créancier .*Date et signature/u);
  expect(printed).not.toMatch(SIGNED_ONLINE);
  expect(document.body.textContent).not.toMatch(SIGNED_ONLINE);
});
