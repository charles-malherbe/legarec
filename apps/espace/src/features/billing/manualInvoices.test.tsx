import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetSettings, setFirmText } from '../../mocks/routes/settings';
import { resetSteering } from '../../mocks/routes/steering';
import { call, mockApi, openAs, previewText } from '../../testing';
import { wholeText } from '../../../../../packages/ui/src/testing';

mockApi();
beforeEach(() => {
  resetSteering();
  resetSettings();
});
const inDialog = async () => within(await screen.findByRole('alertdialog'));
const fillFirm = () => {
  setFirmText('address', '10 rue de la Paix, 75002 Paris');
  setFirmText('siren', '732829007');
  setFirmText('vat', 'FR44732829007');
  setFirmText('rcs', 'SAS au capital de 10 000 €, RCS Paris 732 829 007');
};
/** The one line an invoice starts with, filled in. */
const fillLine = async (label: string, price: string) => {
  const name = await screen.findByLabelText('Désignation, ligne 1');
  await userEvent.clear(name);
  await userEvent.type(name, label);
  await userEvent.clear(screen.getByLabelText('Prix unitaire HT, ligne 1'));
  await userEvent.type(screen.getByLabelText('Prix unitaire HT, ligne 1'), price);
};
const invoices = async () => screen.findByRole('table', { name: 'Documents' });

describe('invoices typed by hand (question 298)', () => {
  it('saves a draft without a number, takes it up again, then issues it with its number and due day', async () => {
    fillFirm();
    openAs('ad', '/facturation');
    // One template for each type (24/12/2026): nothing to choose, and no amount given as an example to issue by mistake.
    expect(await screen.findByRole('radio', { name: /^Facture/u })).toBeChecked();
    expect(screen.queryByRole('radiogroup', { name: '2. Modèle' })).toBeNull();
    expect(screen.getByRole('combobox', { name: '2. Client' })).toBeVisible();
    expect(screen.getByText(/le reversement émet sa facture/u)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Émettre la facture' })).toBeDisabled();
    await fillLine('Frais de greffe · requête en injonction de payer', '35.21');
    await waitFor(() => expect(previewText()).toContain('Frais de greffe · requête en injonction de payer'));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }));
    expect(await screen.findByText(/Brouillon de facture enregistré pour Matériaux Delta : sans numéro, visible de vous seul\./u)).toBeVisible();
    const draft = await within(await invoices()).findByRole('row', { name: /Brouillon/u });
    expect(draft).toHaveTextContent('Matériaux Delta');
    await userEvent.click(within(draft).getByRole('button', { name: 'Reprendre le brouillon de facture pour Matériaux Delta' }));
    expect(await screen.findByDisplayValue('Frais de greffe · requête en injonction de payer')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Émettre la facture' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Échéance')).toBeVisible();
    expect(dialog.getByText(/toute correction passera par un avoir/u)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Émettre la facture' }));
    expect(await screen.findByText(wholeText('Facture FA-2026-0118 émise.'))).toBeVisible();
    // The draft became the invoice: it is no longer listed.
    const row = await within(await invoices()).findByRole('row', { name: /FA-2026-0118/u });
    expect(row).toHaveTextContent('Émise');
    expect(within(await invoices()).queryByRole('row', { name: /Brouillon/u })).toBeNull();
  });

  it('says what is missing of the firm, and issues nothing', async () => {
    openAs('ad', '/facturation');
    await fillLine('Forfait', '450');
    await userEvent.click(await screen.findByRole('button', { name: 'Émettre la facture' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Émettre la facture' }));
    expect(await screen.findByText(/Identité du cabinet incomplète .* Aucune facture n’a été émise\./u)).toBeVisible();
  });

  it('removes a draft after confirmation', async () => {
    openAs('ad', '/facturation');
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer le brouillon' }));
    const draft = await within(await invoices()).findByRole('row', { name: /Brouillon/u });
    await userEvent.click(within(draft).getByRole('button', { name: 'Supprimer le brouillon de facture pour Matériaux Delta' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Supprimer le brouillon' }));
    expect(await screen.findByText('Brouillon supprimé.')).toBeVisible();
    expect(within(await invoices()).queryByRole('row', { name: /Brouillon/u })).toBeNull();
  });

  it('marks an invoice settled, by cheque, once', async () => {
    openAs('cl', '/facturation');
    const late = await within(await invoices()).findByRole('row', { name: /FA-2026-0114/u });
    expect(late).toHaveTextContent('En retard');
    await userEvent.click(within(late).getByRole('button', { name: 'Marquer réglée FA-2026-0114' }));
    await userEvent.selectOptions(await screen.findByLabelText('Mode de règlement'), 'CHEQUE');
    await userEvent.click(screen.getByRole('button', { name: 'Marquer réglée' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Chèque')).toBeVisible();
    expect(dialog.getByText(/1\s284\.00\s€/u)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Marquer réglée' }));
    expect(await screen.findByText(wholeText('Facture FA-2026-0114 marquée réglée.'))).toBeVisible();
    const settled = await within(await invoices()).findByRole('row', { name: /FA-2026-0114/u });
    expect(await within(settled).findByText('Réglée')).toBeVisible();
    expect(within(settled).queryByRole('button', { name: 'Marquer réglée FA-2026-0114' })).toBeNull();
    expect((await call('hb', '/billing/FA-2026-0114/settlement', { paidOn: '2026-12-01', method: 'CHEQUE', expectedLeft: 128_400 })).status).toBe(403);
  });
});
