import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetRemittances } from '../../mocks/routes/remittances';
import { call, mockApi, openAs } from '../../testing';

mockApi();
beforeEach(resetRemittances);
const inDialog = async () => within(await screen.findByRole('alertdialog'));

describe('remittances', () => {
  it('validates the batch as computed, after a creditor is retained with its reason', async () => {
    openAs('ad', '/facturation/reversements');
    expect(await screen.findByRole('row', { name: /Médiatel/u })).toBeVisible();
    // Kept out of the batch: no account confirmed by phone.
    expect(screen.getByText('TransAlp Leasing : compte manquant')).toBeVisible();
    const médiatel = screen.getByRole('row', { name: /Médiatel/u });
    await userEvent.click(within(médiatel).getByRole('button', { name: 'Retenir' }));
    let dialog = await inDialog();
    expect(dialog.getByRole('button', { name: 'Retenir le créancier' })).toBeDisabled();
    await userEvent.type(dialog.getByLabelText('Motif de la retenue'), 'Litige sur le mandat');
    await userEvent.click(dialog.getByRole('button', { name: 'Retenir le créancier' }));
    await userEvent.click(await screen.findByRole('button', { name: /Valider le lot/u }));
    dialog = await inDialog();
    expect(dialog.getByText('Retenus')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Valider le lot' }));
    expect(await screen.findByText(/Lot validé : 2 virements à faire/u)).toBeVisible();
    await userEvent.click(await screen.findByRole('button', { name: 'Marquer comme versés' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Marquer comme versés' }));
    expect(await screen.findByText(/marqués comme versés le/u)).toBeVisible();
    expect(document.body.textContent).not.toMatch(/SEPA|Carte bancaire/u);
  });

  it('details the payments behind a row of the batch to validate', async () => {
    openAs('ad', '/facturation/reversements');
    const lot = await screen.findByRole('table', { name: 'Reversements du lot à valider' });
    const delta = await within(lot).findByRole('row', { name: /Matériaux Delta/u });
    await userEvent.click(within(delta).getByRole('button', { name: 'Détail : encaissements de Matériaux Delta' }));
    const table = await screen.findByRole('table', { name: 'Encaissements de Matériaux Delta' });
    // As many payments as the row counts, the tax left to the invoice of the validation.
    await screen.findAllByText(/^LGR-2026-/u);
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(within(table).getByRole('columnheader', { name: 'Honoraires HT' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('table', { name: 'Encaissements de Matériaux Delta' })).toBeNull();
  });

  it('prepares the credit note of a remittance paid, on its invoice, in Facturation', async () => {
    openAs('ad', '/facturation/reversements');
    await userEvent.click(await screen.findByRole('tab', { name: /Versés/u }));
    const delta = await screen.findByRole('row', { name: /Matériaux Delta/u });
    await userEvent.click(within(delta).getByRole('button', { name: 'Détail : encaissements de Matériaux Delta' }));
    const detail = await screen.findByRole('table', { name: 'Encaissements de Matériaux Delta' });
    expect(within(detail).getByRole('columnheader', { name: 'Honoraires TTC' })).toBeVisible();
    await userEvent.click(within(delta).getByRole('button', { name: 'Préparer l’avoir sur FA-2026-0116 (Matériaux Delta)' }));
    // Facturation, the credit note on that invoice, its reason naming the remittance: nothing written yet.
    expect(await screen.findByRole('heading', { name: 'Facturation' })).toBeVisible();
    expect(await screen.findByDisplayValue('Correction du reversement du 15/11/2026 (paiements jusqu’au 01/11/2026)')).toBeVisible();
    expect(screen.getByLabelText(/Facture à corriger/u)).toHaveValue('FA-2026-0116');
  });

  it('takes back a cheque unpaid after its remittance, and prepares the credit note of its commission', async () => {
    openAs('ad', '/facturation/reversements');
    const lot = await screen.findByRole('table', { name: 'Reversements du lot à valider' });
    expect(await within(lot).findByRole('row', { name: /Matériaux Delta/u })).toHaveTextContent(/après 1\s200\.00\s€ de reprise/u);
    const reprises = await screen.findByRole('table', { name: 'Reprises sur les reversements' });
    const row = await within(reprises).findByRole('row', { name: /LGR-2026-01218/u });
    expect(row).toHaveTextContent('À reprendre');
    expect(row).toHaveTextContent(/− 1\s200\.00\s€/u);
    // The reprise is in the summary of the validation.
    await userEvent.click(await screen.findByRole('button', { name: /Valider le lot/u }));
    expect((await inDialog()).getByText('Reprises')).toBeVisible();
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Annuler' }));
    await userEvent.click(within(row).getByRole('button', { name: 'Préparer l’avoir sur FA-2026-0116 : chèque impayé du dossier LGR-2026-01218' }));
    // Facturation, the credit note of the commission billed on that cheque, before tax: nothing written yet (R6).
    expect(await screen.findByRole('heading', { name: 'Facturation' })).toBeVisible();
    expect(await screen.findByDisplayValue('Chèque impayé n° 0004512 du dossier LGR-2026-01218, reversé le 15/11/2026')).toBeVisible();
    expect(screen.getByLabelText(/Facture à corriger/u)).toHaveValue('FA-2026-0116');
    expect(screen.getByDisplayValue('96.00')).toBeVisible();
  });

  it('is closed to the Claims officer and to the manager without the delegation', async () => {
    expect((await call('hb', '/remittances/draft')).status).toBe(403);
    openAs('hb', '/facturation/reversements');
    expect(await screen.findByRole('heading', { name: 'Accès réservé' })).toBeVisible();
  });
});
