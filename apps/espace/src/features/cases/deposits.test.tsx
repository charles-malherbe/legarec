import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCases } from '../../mocks/routes/cases';
import { resetDeposits } from '../../mocks/routes/deposits';
import { call, mockApi, openAs } from '../../testing';

mockApi();
beforeEach(() => {
  resetCases();
  resetDeposits();
});
const dialog = async () => within(await screen.findByRole('alertdialog'));

describe('claims deposited by creditors (question 155)', () => {
  it('wait in their own tab for the manager, who refuses one with a reason', async () => {
    openAs('cl', '/debiteurs?onglet=depots');
    const table = await screen.findByRole('region', { name: 'Créances déposées à valider' });
    expect(await within(table).findByText('Menuiserie Arnal')).toBeVisible();
    expect(within(table).getByText('SIRET 512 334 871 00088')).toBeVisible();
    await userEvent.click(within(table).getByRole('button', { name: 'Refuser la créance de Menuiserie Arnal' }));
    const box = await dialog();
    expect(box.getByText('Matériaux Delta')).toBeVisible();
    await userEvent.type(box.getByLabelText(/Motif du refus/), 'Facture déjà réglée selon le créancier');
    await userEvent.click(box.getByRole('button', { name: 'Refuser la créance' }));
    expect(await screen.findByText('Créance refusée.')).toBeVisible();
    expect(screen.queryByText('Menuiserie Arnal')).toBeNull();
  });

  it('become a case once the manager opens it, after a confirmation', async () => {
    openAs('cl', '/debiteurs?onglet=depots');
    await userEvent.click(await screen.findByRole('button', { name: 'Ouvrir le dossier de Studio Pixelia' }));
    await userEvent.click((await dialog()).getByRole('button', { name: 'Ouvrir le dossier' }));
    expect(await screen.findByText('Dossier ouvert.')).toBeVisible();
  });

  it('are told on the dashboard of the manager, never to an officer', async () => {
    const first = openAs('cl', '/');
    expect(await screen.findByText('2 créances déposées à valider')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voir les dépôts' })).toHaveAttribute('href', '/debiteurs?onglet=depots');
    first.unmount();
    openAs('hb', '/debiteurs');
    expect(await screen.findByRole('heading', { name: 'Débiteurs' })).toBeVisible();
    expect(screen.queryByText('Dépôts à valider')).toBeNull();
    for (const account of ['hb', 'dev']) expect((await call(account, '/deposits')).status).toBe(403);
  });
});

describe('the import of invoices by the Director (30/11/2026)', () => {
  it('reads the file for the creditor chosen, then opens the cases after a confirmation', async () => {
    const page = openAs('ad', '/debiteurs');
    expect(await screen.findByRole('link', { name: 'Importer des factures' })).toHaveAttribute('href', '/debiteurs/import');
    page.unmount();
    openAs('ad', '/debiteurs/import');
    await userEvent.selectOptions(await screen.findByLabelText(/^Créancier/), 'Matériaux Delta');
    await userEvent.upload(
      screen.getByLabelText('Déposez votre fichier CSV ou Excel'),
      new File(['debiteur;siret\r\n'], 'factures.csv', { type: 'text/csv' }),
    );
    expect(await screen.findByText('24 lignes analysées')).toBeVisible();
    expect(screen.getByText('3 contacts supplémentaires')).toBeVisible();
    expect(screen.getByText('Ligne 7')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Importer les 22 factures' }));
    const box = await dialog();
    expect(box.getByText('Matériaux Delta')).toBeVisible();
    await userEvent.click(box.getByRole('button', { name: 'Ouvrir les dossiers' }));
    expect(await screen.findByText(/^22 factures importées : les dossiers sont ouverts/)).toBeVisible();
  });

  it('starts from the page of a creditor, chosen already', async () => {
    const page = openAs('ad', '/creanciers/md');
    const link = await screen.findByRole('link', { name: 'Importer des factures (CSV)' });
    expect(link).toHaveAttribute('href', '/debiteurs/import?creancier=md');
    page.unmount();
    openAs('ad', '/debiteurs/import?creancier=md');
    await screen.findByRole('option', { name: 'Matériaux Delta' });
    expect(screen.getByLabelText(/^Créancier/)).toHaveValue('md');
    const other = openAs('cl', '/creanciers/md');
    expect(await within(other.container).findByRole('heading', { name: 'Matériaux Delta' })).toBeVisible();
    expect(within(other.container).queryByRole('link', { name: 'Importer des factures (CSV)' })).toBeNull();
  });

  it('is for the Director alone', async () => {
    const page = openAs('cl', '/debiteurs');
    expect(await screen.findByRole('heading', { name: 'Débiteurs' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Importer des factures' })).toBeNull();
    page.unmount();
    openAs('cl', '/debiteurs/import');
    expect(await screen.findByRole('heading', { name: /accès|refusé/i })).toBeVisible();
  });
});
