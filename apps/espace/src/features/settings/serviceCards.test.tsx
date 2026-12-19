import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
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
  expect(screen.getAllByText('Se règle dans 3CX')).toHaveLength(2);
  expect(within(screen.getByRole('table', { name: 'Où se décide chaque option de la téléphonie' })).getAllByRole('row')).toHaveLength(6);
  expect(screen.getByRole('table', { name: 'Codes de qualification' })).toBeVisible();
  expect(document.body.textContent).not.toMatch(/envoyés? à 3CX/u);
  expect(await axeViolations(container)).toEqual([]);
});
