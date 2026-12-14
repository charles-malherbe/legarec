import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { mockApi, openAs } from '../../testing';
import { wholeText } from '../../../../../packages/ui/src/testing';

const server = mockApi();
const form = async () => within((await screen.findByRole('heading', { name: 'Contacter le support' })).closest('#contact') as HTMLElement);

it('sends a question to the support after a summary, then empties the form', async () => {
  openAs('cl', '/aide');
  const card = await form();
  await userEvent.click(card.getByRole('button', { name: 'Envoyer la demande' }));
  expect(card.getByText('Décrivez votre question en quelques mots.')).toBeVisible();
  await userEvent.type(card.getByLabelText(/^Message/), 'Où se règle le délai des relances ?');
  expect(card.queryByText('Décrivez votre question en quelques mots.')).toBeNull();
  expect(card.getByText(/^35 \/ 5\s000 caractères/u)).toBeVisible();
  await userEvent.click(card.getByRole('button', { name: 'Envoyer la demande' }));
  const dialog = within(await screen.findByRole('alertdialog'));
  expect(dialog.getByText('Où se règle le délai des relances ?')).toBeVisible();
  expect(dialog.getByText('cl@legarec.fr')).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la demande' }));
  expect(await card.findByText(wholeText('Demande n° 2026-1184 envoyée. Vous recevrez la réponse par e-mail.'))).toBeVisible();
  expect(card.getByLabelText(/^Message/)).toHaveValue('');
});

it('says plainly when too many requests were sent in the hour', async () => {
  server.use(http.post('/api/support-tickets', () => HttpResponse.json({ code: 'RATE_LIMITED' }, { status: 429 })));
  openAs('cl', '/aide');
  const card = await form();
  await userEvent.type(card.getByLabelText(/^Message/), 'Une question de plus pour le support.');
  await userEvent.click(card.getByRole('button', { name: 'Envoyer la demande' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Envoyer la demande' }));
  expect(await card.findByText(/beaucoup de demandes cette heure-ci/)).toBeVisible();
});

it('starts the message with the search that found no article', async () => {
  openAs('cl', '/aide');
  await userEvent.type(await screen.findByRole('searchbox', { name: /Rechercher/ }), 'xyzzy');
  await userEvent.click(await screen.findByRole('link', { name: 'Contactez le support' }));
  const message = (await form()).getByLabelText(/^Message/);
  expect(message).toHaveValue('Je n’ai pas trouvé d’article sur « xyzzy ».\n\n');
  expect(message).toHaveFocus();
});
