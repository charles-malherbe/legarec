import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetAccounting } from '../../mocks/routes/accounting';
import { mockApi, openAs } from '../../testing';

mockApi();
beforeEach(resetAccounting);
const inDialog = async () => within(await screen.findByRole('alertdialog'));

describe('Comptabilité (17/12/2026)', () => {
  it('sits in « Pilotage » right after « Facturation »', async () => {
    openAs('ad', '/comptabilite');
    expect(await screen.findByRole('heading', { name: 'Comptabilité', level: 1 })).toBeVisible();
    const links = screen.getAllByRole('link').map((link) => link.textContent ?? '');
    const billing = links.findIndex((text) => text.startsWith('Facturation'));
    expect(links[billing + 1]).toMatch(/^Comptabilité/u);
  });

  it('issues the commission draft of a creditor, as confirmed with its totals', async () => {
    openAs('ad', '/comptabilite');
    const draft = await screen.findByRole('table', { name: 'Brouillon de commission de Matériaux Delta' });
    expect(within(draft).getAllByText('LGR-2026-00142')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Émettre la facture' }));
    const dialog = await inDialog();
    expect(dialog.getByText('TVA 20 %')).toBeVisible();
    expect(dialog.getByText('30 jours')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Émettre la facture' }));
    expect(await screen.findByText(/émise : elle est dans Facturation/u)).toBeVisible();
    expect(await screen.findByRole('row', { name: /FA-2026-0088/u })).toBeVisible();
  });

  it('shows the bank: one credit associated by itself, one proposed, one without a case', async () => {
    openAs('ad', '/comptabilite?onglet=banque');
    expect(await screen.findByText('Connexion à la banque')).toBeVisible();
    const table = await screen.findByRole('table', { name: /à associer/u });
    expect(within(table).getByText('GROUPE HELIO')).toBeVisible();
    expect(within(table).getByText(/Montant d’une échéance, Nom proche du débiteur/u)).toBeVisible();
    expect(within(table).getByText('M OU MME LEROY')).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: /^Rapproché/u }));
    expect(await screen.findByText('Rapproché automatiquement')).toBeVisible();
    expect(document.body.textContent).not.toMatch(/SEPA|Carte bancaire/u);
  });

  it('associates a proposed credit, then cancels it from the message', async () => {
    openAs('cl', '/comptabilite?onglet=banque');
    await userEvent.click(await screen.findByRole('button', { name: 'Associer au dossier LGR-2026-00151' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Associer' }));
    expect(await screen.findByText(/^Crédit associé à/u)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByRole('button', { name: 'Associer au dossier LGR-2026-00151' })).toBeVisible();
  });

  it('is refused to a claims officer', async () => {
    openAs('hb', '/comptabilite');
    expect(await screen.findByRole('heading', { name: 'Accès réservé' })).toBeVisible();
  });
});
