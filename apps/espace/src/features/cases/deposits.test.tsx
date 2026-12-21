import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCases } from '../../mocks/routes/cases';
import { resetDeposits } from '../../mocks/routes/deposits';
import { call, mockApi, openAs, pick } from '../../testing';
import { linkedIdentifiers, wholeText } from '../../../../../packages/ui/src/testing';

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
    expect(within(table).getByText(wholeText('SIRET 512 334 871 00088'))).toBeVisible();
    expect(linkedIdentifiers(table)).toEqual([]);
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
    expect((await call('hb', '/deposits')).status).toBe(403);
    // The Developer reads them as the Director (19/12/2026).
    expect((await call('dev', '/deposits')).status).toBe(200);
  });
});

describe('the import of invoices by the Director (30/11/2026)', () => {
  it('reads the file for the creditor chosen, then opens the cases after a confirmation', async () => {
    const page = openAs('ad', '/debiteurs');
    expect(await screen.findByRole('link', { name: 'Importer des factures' })).toHaveAttribute('href', '/debiteurs/import');
    page.unmount();
    openAs('ad', '/debiteurs/import');
    await pick(await screen.findByLabelText(/^Créancier/), 'Matériaux Delta');
    await userEvent.upload(
      screen.getByLabelText('Déposez votre fichier CSV ou Excel'),
      new File(['debiteur;siret;email;telephone;adresse;numero_facture;date_emission;date_echeance;montant_ttc\r\n'], 'factures.csv', { type: 'text/csv' }),
    );
    expect(await screen.findByText('24 lignes analysées')).toBeVisible();
    expect(screen.queryByRole('heading', { name: '3. Colonnes du fichier' })).toBeNull();
    expect(screen.getByText('3 contacts supplémentaires')).toBeVisible();
    expect(screen.getByText('Ligne 7')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Importer les 22 factures' }));
    const box = await dialog();
    expect(box.getByText('Matériaux Delta')).toBeVisible();
    await userEvent.click(box.getByRole('button', { name: 'Ouvrir les dossiers' }));
    expect(await screen.findByText(/^22 factures importées : les dossiers sont ouverts/)).toBeVisible();
  });

  it('reads a file with other columns once they are chosen, helped by a proposal of the AI (06/12/2026)', async () => {
    openAs('ad', '/debiteurs/import?creancier=md');
    await userEvent.upload(
      await screen.findByLabelText('Déposez votre fichier CSV ou Excel'),
      new File(
        ['Client;N° facture;Émise le;Échéance;Montant TTC;Adresse postale\r\nFerme Aubry;A-1;01/09/2026;01/10/2026;150;2 route Haute\r\n'],
        'export.csv',
        {
          type: 'text/csv',
        },
      ),
    );
    const card = within((await screen.findByRole('heading', { name: '3. Colonnes du fichier' })).closest('section')!);
    expect(card.getByText(/n’a pas les colonnes du modèle/u)).toBeVisible();
    expect(card.getByRole('button', { name: 'Relire le fichier avec ces colonnes' })).toBeDisabled();
    await userEvent.click(card.getByRole('button', { name: 'Proposer avec l’IA' }));
    const proposal = within(await card.findByRole('region', { name: 'Correspondance des colonnes' }, { timeout: 5000 }));
    expect(proposal.getByText('Proposé par l’IA, à vérifier')).toBeVisible();
    await userEvent.click(proposal.getByRole('button', { name: 'Appliquer' }));
    expect(card.getByLabelText(/^Montant TTC/u)).toHaveValue('Montant TTC');
    expect(card.getByLabelText(/^Adresse/u)).toHaveValue('Adresse postale');
    await userEvent.click(card.getByRole('button', { name: 'Relire le fichier avec ces colonnes' }));
    expect(await screen.findByText('24 lignes analysées')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Importer les 22 factures' })).toBeEnabled();
  });

  it('starts from Créanciers or from a creditor’s page, with that creditor chosen (04/12/2026)', async () => {
    let page = openAs('ad', '/creanciers');
    expect(await screen.findByRole('link', { name: 'Importer des créances' })).toHaveAttribute('href', '/debiteurs/import');
    page.unmount();
    page = openAs('ad', '/creanciers/md');
    expect(await screen.findByRole('link', { name: 'Importer des factures (CSV)' })).toHaveAttribute('href', '/debiteurs/import?creancier=md');
    page.unmount();
    openAs('ad', '/debiteurs/import?creancier=md');
    await waitFor(async () => expect(await screen.findByLabelText(/^Créancier/)).toHaveDisplayValue('Matériaux Delta'));
  });

  it('is for the Director alone', async () => {
    let list = openAs('cl', '/creanciers');
    expect(await screen.findByRole('heading', { name: 'Créanciers' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Importer des créances' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Importer des créances' })).toBeNull();
    list.unmount();
    list = openAs('cl', '/creanciers/md');
    expect(await screen.findByRole('heading', { name: 'Matériaux Delta', level: 1 })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Importer des factures (CSV)' })).toBeNull();
    list.unmount();
    const page = openAs('cl', '/debiteurs');
    expect(await screen.findByRole('heading', { name: 'Débiteurs' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Importer des factures' })).toBeNull();
    page.unmount();
    openAs('cl', '/debiteurs/import');
    expect(await screen.findByRole('heading', { name: /accès|refusé/i })).toBeVisible();
  });
});
