import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetCases } from '../../mocks/routes/cases';
import { resetLetterImports } from '../../mocks/routes/letterImports';
import { call, mockApi, openAs } from '../../testing';

mockApi();
afterEach(() => {
  resetLetterImports();
  resetCases();
});
const inDialog = async () => within(await screen.findByRole('alertdialog'));
const pending = () => screen.findByRole('list', { name: 'Courriers importés à rattacher' });

/** « Importer depuis MySendingBox », as the manager: the recap of the confirmation, then what the import found. */
async function importAs(account: string) {
  openAs(account, '/documents/courriers');
  await userEvent.click(await screen.findByRole('button', { name: 'Importer depuis MySendingBox' }));
  expect(screen.getByRole('textbox', { name: /Depuis le/ })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Importer…' }));
  const dialog = await inDialog();
  expect(dialog.getByText('Envoyés en production seulement : courriers simples et LRAR')).toBeVisible();
  expect(dialog.getByText('Jamais repris : ni ceux envoyés par Legarec, ni ceux déjà importés')).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Importer' }));
  expect(await screen.findByText(/Import demandé/)).toBeVisible();
}

it('imports the letters sent outside Legarec after a confirmation, and matches by itself the one of a single case', async () => {
  await importAs('cl');
  expect(await screen.findByRole('heading', { name: 'Courriers importés à rattacher (2)' })).toBeVisible();
  const waiting = within(await pending());
  expect(waiting.getByText('Ets Valmont')).toBeVisible();
  expect(waiting.getByText('8 avenue Jean Jaurès, 69007 Lyon')).toBeVisible();
  expect(waiting.getByText('Société Nouvelle de Transports')).toBeVisible();
  expect(waiting.getByText(/Envoyé le 22\/09\/2026 · distribué le 25\/09\/2026 · N° de suivi 1A09876543210/)).toBeVisible();
  // Bâtiplus SAS, alone of its name at that postal code: in the list, with its badge and « Dissocier ».
  const row = (await screen.findByRole('button', { name: /Dissocier du dossier Bâtiplus SAS/ })).closest('tr')!;
  expect(within(row).getByText('Importé')).toBeVisible();
  expect(within(row).getByText('Courrier recommandé importé de MySendingBox')).toBeVisible();
  expect(await axeViolations(document.body)).toEqual([]);
});

it('matches a letter with a case proposed, after a confirmation, and ignores another until « Annuler »', async () => {
  await importAs('cl');
  const waiting = within(await pending());
  await userEvent.click(waiting.getByRole('button', { name: 'Rattacher à un dossier : courrier à Ets Valmont du 04/11/2026' }));
  const proposed = within(await screen.findByRole('list', { name: 'Dossiers proposés' }));
  await userEvent.click(proposed.getAllByRole('button')[0]!);
  const dialog = await inDialog();
  expect(dialog.getByText('Courrier simple du 04/11/2026')).toBeVisible();
  expect(dialog.getByText('Ets Valmont · 69007 Lyon')).toBeVisible();
  expect(dialog.getByText('Garage Valmont · LGR-2026-00098')).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Rattacher' }));
  expect(await screen.findByText('Courrier rattaché au dossier Garage Valmont.')).toBeVisible();
  expect(await screen.findByRole('heading', { name: 'Courriers importés à rattacher (1)' })).toBeVisible();
  expect(await screen.findByRole('button', { name: /Dissocier du dossier Garage Valmont/ })).toBeVisible();
  // « Ignorer », then « Annuler »: back among those to match.
  await userEvent.click(screen.getByRole('button', { name: 'Ignorer : courrier à Société Nouvelle de Transports du 22/09/2026' }));
  expect(await screen.findByText('Courrier à Société Nouvelle de Transports ignoré : il n’est plus proposé.')).toBeVisible();
  await waitFor(() => expect(screen.queryByRole('heading', { name: /Courriers importés à rattacher/ })).toBeNull());
  await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(await screen.findByRole('heading', { name: 'Courriers importés à rattacher (1)' })).toBeVisible();
});

it('finds another case one acts on, and dissociates a letter until « Annuler »', async () => {
  await importAs('cl');
  const waiting = within(await pending());
  await userEvent.click(waiting.getByRole('button', { name: 'Rattacher à un dossier : courrier à Société Nouvelle de Transports du 22/09/2026' }));
  expect(await screen.findByText('Aucun de vos dossiers n’a ce code postal : cherchez le dossier.')).toBeVisible();
  await userEvent.type(screen.getByRole('searchbox', { name: /Autre dossier/ }), 'Nordis');
  const found = within(await screen.findByRole('list', { name: 'Dossiers trouvés' }));
  await userEvent.click(found.getByRole('button', { name: /Rattacher au dossier Nordis Logistique/ }));
  await userEvent.click((await inDialog()).getByRole('button', { name: 'Rattacher' }));
  expect(await screen.findByText('Courrier rattaché au dossier Nordis Logistique.')).toBeVisible();
  // « Dissocier », then « Annuler »: matched again with the same case.
  await userEvent.click(await screen.findByRole('button', { name: /Dissocier du dossier Nordis Logistique/ }));
  expect(await screen.findByText('Courrier dissocié du dossier Nordis Logistique : il attend de nouveau d’être rattaché.')).toBeVisible();
  await waitFor(() => expect(screen.queryByRole('button', { name: /Dissocier du dossier Nordis Logistique/ })).toBeNull());
  await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(await screen.findByRole('button', { name: /Dissocier du dossier Nordis Logistique/ })).toBeVisible();
});

it('offers neither the import nor the letters to match to a claims officer, and the Director acts on his cases only', async () => {
  await call('cl', '/letters/imports', { since: '2026-01-01' });
  openAs('hb', '/documents/courriers');
  expect(await screen.findByRole('heading', { name: 'Suivi des courriers' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Importer depuis MySendingBox' })).toBeNull();
  expect(screen.queryByRole('heading', { name: /Courriers importés à rattacher/ })).toBeNull();
  expect((await call('hb', '/letters/imports')).status).toBe(403);
  // The Director reads the letter matched with a case of the manager, without « Dissocier ».
  const { items } = (await (await call('ad', '/cases/exchanges?channel=POSTAL', { query: '' })).json()) as {
    items: { imported?: boolean; importId?: string }[];
  };
  expect(items.filter((item) => item.imported)).toEqual([expect.not.objectContaining({ importId: expect.anything() })]);
  const [waiting] = ((await (await call('ad', '/letters/imports')).json()) as { items: { id: string }[] }).items;
  expect((await call('ad', `/letters/imports/${waiting!.id}`, { caseId: 'demo' }, 'PUT')).status).toBe(403);
});
