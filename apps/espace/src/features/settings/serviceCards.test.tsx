import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetSettings } from '../../mocks/routes/settings';
import { mockApi, openAs } from '../../testing';

const server = mockApi();
const status = (id: string, state: string, reason: string | null) =>
  http.get('/api/services-status', () => HttpResponse.json({ checkedAt: '2026-12-19T09:00:00.000Z', services: [{ id, state, reason }] }));
const secrets = (...names: string[]) =>
  http.get('/api/secrets', () =>
    HttpResponse.json({
      items: names.map((name) => ({ id: name, name, internal: false, service: '', environment: '', used: '', rotated: '', status: 'VALID' })),
    }),
  );
const line = (list: HTMLElement, label: string) => within(list).getByText(label, { exact: true }).closest('li')!;

it('says what the letters still need, and warns only about the key in use (19/12/2026)', async () => {
  server.use(status('LETTERS', 'SIMULATED', 'NOT_IN_PRODUCTION'), secrets('MYSENDINGBOX_TEST_API_KEY'));
  const { container } = openAs('dev', '/parametres/techniques/courriers');
  expect(await screen.findByText('Pas en production : rien ne part vraiment')).toBeVisible();
  const needs = screen.getByRole('list', { name: 'Ce qu’il faut pour envoyer pour de bon' });
  expect(await within(needs).findByText('Enregistrée')).toBeVisible();
  expect(line(needs, 'Mode du serveur')).toHaveTextContent('Test');
  expect(line(needs, 'Choix du Directeur')).toHaveTextContent('Aussi nécessaire');
  expect(line(needs, 'Clé de production MySendingBox')).toHaveTextContent('Non saisie');
  expect(screen.getByRole('table', { name: 'Courriers selon les deux modes' })).toBeVisible();
  expect(await axeViolations(container)).toEqual([]);
});

it('measures a text as the page SMS counts it', async () => {
  openAs('dev', '/parametres/techniques/smspartner');
  const field = await screen.findByLabelText('Texte à mesurer');
  expect(screen.getByText('92 caractères · 1 SMS')).toBeVisible();
  await userEvent.clear(field);
  await userEvent.type(field, 'Reçu, être payé');
  expect(screen.getByText('15 caractères · 1 SMS')).toBeVisible();
  expect(screen.getByText(/À cause de « ç », « ê », un SMS ne compte que 70 caractères au lieu de 160\./u)).toBeVisible();
});

it('says where the reading of the bank stands, and how a transfer is pointed', async () => {
  server.use(secrets('GOCARDLESS_SECRET_ID'));
  openAs('dev', '/parametres/techniques/banque');
  const needs = await screen.findByRole('list', { name: 'Ce qu’il faut pour lire le compte dédié' });
  expect(await within(needs).findByText('Incomplet')).toBeVisible();
  expect(await within(needs).findByText('Connectée')).toBeVisible();
  expect(line(needs, 'Pointage des virements')).toHaveTextContent('Désactivé');
  expect(within(screen.getByRole('table', { name: 'Pointage d’un virement selon le cas' })).getAllByRole('row')).toHaveLength(6);
});

it('says what 3CX still needs, and where each option that Legarec does not read is decided', async () => {
  server.use(status('TELEPHONY', 'NOT_CONFIGURED', 'NO_KEY'), secrets('TCX_API_CLIENT_ID'));
  const { container } = openAs('dev', '/parametres/techniques/telephonie');
  expect(await screen.findByText('Clé du prestataire absente')).toBeVisible();
  const needs = screen.getByRole('list', { name: 'Ce qu’il faut pour relier 3CX' });
  expect(await within(needs).findByText('Incomplet')).toBeVisible();
  expect(await within(needs).findByText(/^\d+ sur \d+$/u)).toBeVisible();
  expect(line(needs, 'Adresse du standard')).toHaveTextContent('Non saisie');
  // The options that Legarec does not read are no longer switches: only where each is decided.
  expect(screen.queryByRole('switch')).toBeNull();
  expect(within(screen.getByRole('table', { name: 'Où se règle le reste de la téléphonie' })).getAllByRole('row')).toHaveLength(5);
  const mode = screen.getByRole('radiogroup', { name: 'Mode de la téléphonie' });
  expect(within(mode).getByRole('radio', { name: /^Simulé/u })).toBeChecked();
  expect(within(mode).getByRole('radio', { name: /^Production/u })).not.toBeChecked();
  expect(screen.getByRole('table', { name: 'Codes de qualification' })).toBeVisible();
  expect(document.body.textContent).not.toMatch(/envoyés? à 3CX/u);
  expect(await axeViolations(container)).toEqual([]);
});

it('asks neither the keys nor the address of 3CX with the licence of 4 extensions, and says what it does not do (19/12/2026)', async () => {
  server.use(secrets());
  openAs('dev', '/parametres/techniques/telephonie');
  const needs = await screen.findByRole('list', { name: 'Ce qu’il faut pour relier 3CX' });
  // The licence with the API until it is changed: as before.
  const licence = () => screen.getByRole('radiogroup', { name: 'Licence 3CX' });
  expect(within(licence()).getByRole('radio', { name: /^8 postes, avec clé d’API/u })).toBeChecked();
  expect(line(needs, 'Deux clés de l’API 3CX')).toHaveTextContent('la licence 8 postes, qui donne l’API Call Control');
  expect(document.body.textContent).not.toMatch(/Enterprise d’au moins 8 appels simultanés/u);
  expect(within(licence()).getAllByRole('img', { name: 'Non compris :' })).toHaveLength(4);
  await userEvent.click(within(licence()).getByRole('radio', { name: /^4 postes, sans clé d’API/u }));
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Passer à la licence 4 postes, sans clé d’API ?' });
  expect(within(dialog).getByText(/aucun enregistrement ne sera cherché ni écouté depuis Legarec/u)).toBeVisible();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Confirmer' }));
  await waitFor(() => expect(within(licence()).getByRole('radio', { name: /^4 postes, sans clé d’API ?En place/u })).toBeChecked());
  const after = screen.getByRole('list', { name: 'Ce qu’il faut pour relier 3CX' });
  expect(line(after, 'Deux clés de l’API 3CX')).toHaveTextContent('Non utilisées avec cette licence');
  expect(line(after, 'Adresse du standard')).toHaveTextContent('Non utilisée avec cette licence');
  expect(after.textContent).not.toMatch(/À saisir/u);
  // The state of the service says no key is missing.
  expect(await screen.findByText('Licence 4 postes, sans clé d’API : les appels partent de l’application 3CX, Legarec ne les suit pas')).toBeVisible();
  expect(screen.queryByText('Clé du prestataire absente')).toBeNull();
  resetSettings();
});
