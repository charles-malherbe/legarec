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
  expect(dialog.getByText(/qui l’accepte dans son espace de paiement \(« Accepter cet échéancier »\)/u)).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Valider l’échéancier' }));
  expect(await screen.findByText('Échéancier de Garage Valmont validé et proposé au débiteur.')).toBeVisible();
  expect(await screen.findByText('Validé · plan proposé au débiteur')).toBeVisible();
  expect(document.body.textContent).not.toMatch(SIGNED_ONLINE);
});

it('shows a contract signed on paper, in two copies', async () => {
  openAs('cl', '/parametres/modeles/con-convention');
  await screen.findByRole('heading', { name: 'Convention de recouvrement amiable', level: 1 });
  // The day is a merge field, drawn apart: the paragraph is read whole.
  const closing = await screen.findByText(
    (_, element) => element?.tagName === 'P' && /^Fait à Paris, le .+, en deux exemplaires\.$/u.test(element.textContent ?? ''),
  );
  expect(closing).toBeVisible();
  expect(document.body.textContent).not.toMatch(SIGNED_ONLINE);
});
