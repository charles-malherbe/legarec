import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetCases } from '../../mocks/routes/cases';
import { resetEmailImports } from '../../mocks/routes/emailImports';
import { mockApi, openAs } from '../../testing';

mockApi();
afterEach(() => {
  resetEmailImports();
  resetCases();
});
const importAll = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Importer depuis Resend' }));
  await userEvent.click(screen.getByRole('button', { name: 'Importer…' }));
  const dialog = within(await screen.findByRole('alertdialog'));
  expect(dialog.getByText('Objet, date et état ; jamais le texte du message')).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Importer' }));
};

it('adds the e-mails sent by Resend to the history of the debtors, and says what became of them', async () => {
  const { container } = openAs('cl', '/e-mails?boite=relances-auto');
  await importAll();
  expect(await screen.findByText(/2 e-mails depuis le .*, dont 1 ajouté à l’historique des débiteurs, 1 sans débiteur correspondant\./u)).toBeVisible();
  expect(await axeViolations(container)).toEqual([]);
  await importAll();
  expect(await screen.findByText(/dont 0 ajouté à l’historique des débiteurs, 1 déjà dans Legarec/u)).toBeVisible();
});

it('shows them among the exchanges of the case', async () => {
  openAs('cl', '/e-mails?boite=relances-auto');
  await importAll();
  await screen.findByText('Dernier import de Resend');
  document.body.innerHTML = '';
  openAs('cl', '/debiteurs/demo?onglet=echanges');
  expect(await screen.findByText('Votre dossier en cours')).toBeVisible();
});

it('is not offered to an officer', async () => {
  openAs('hb', '/e-mails?boite=relances-auto');
  expect(await screen.findByRole('region', { name: 'Relances automatiques' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Importer depuis Resend' })).not.toBeInTheDocument();
});
