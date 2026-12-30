import { caseDetail, formatCents, formatDate, invoiceReferenceText, setCentsSeparator } from '@legarec/contracts';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetCases } from '../../mocks/routes/cases';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { call, mockApi, openAs } from '../../testing';
import { euros } from './amounts';

mockApi();
beforeEach(() => resetCases());
afterEach(() => setCentsSeparator('point'));
const detailOf = async (account: string) => caseDetail.parse(await (await call(account, '/cases/demo')).json());

describe('the statuses of the invoices (17/12/2026)', () => {
  it('shows each invoice with its reference and its status, changed from its line, and back with « Annuler »', async () => {
    openAs('cl', '/debiteurs/demo?onglet=factures');
    const table = await screen.findByRole('table', { name: 'Factures du dossier' });
    const before = await detailOf('cl');
    const first = before.invoices[0]!;
    expect(within(table).getByText(invoiceReferenceText(first.reference))).toBeVisible();
    // The pill of its status opens a menu of those it can be given, the current one ticked (20/12/2026).
    await userEvent.click(within(table).getByRole('button', { name: `Statut de la facture ${first.number} : Promesse de paiement` }));
    const menu = await screen.findByRole('menu', { name: new RegExp(`^Statut de la facture ${first.number}`, 'u') });
    // In the words of the user; « Partiellement réglée » since this one received a payment (21/12/2026).
    expect(
      within(menu)
        .getAllByRole('menuitemradio')
        .map((item) => item.textContent),
    ).toEqual([
      'À traiter',
      'En cours de traitement',
      'Partiellement réglée',
      'Facture réglée',
      'Promesse de paiement',
      'Échéancier',
      'Demande de duplicata',
      'Contestée',
      'Annulée par avoir',
      'Irrécouvrable',
    ]);
    expect(within(menu).getByRole('menuitemradio', { name: 'Promesse de paiement' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(within(menu).getByRole('menuitemradio', { name: 'Demande de duplicata' }));
    expect(await screen.findByText(/Demande de duplicata\.$/u)).toBeVisible();
    expect((await detailOf('cl')).invoices[0]?.state).toBe('DUPLICATE_REQUEST');
    expect((await detailOf('cl')).history[0]).toMatchObject({ title: 'Statut de facture modifié' });
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    await screen.findByText(/Promesse de paiement\.$/u);
    expect((await detailOf('cl')).invoices[0]?.state).toBe('PROMISE');
  });

  it('takes an invoice cancelled or written off out of what is owed, after a confirmation, and gives it back (21/12/2026)', async () => {
    openAs('cl', '/debiteurs/demo?onglet=factures');
    const table = await screen.findByRole('table', { name: 'Factures du dossier' });
    const before = await detailOf('cl');
    const first = before.invoices[0]!;
    await userEvent.click(within(table).getByRole('button', { name: new RegExp(`^Statut de la facture ${first.number}`, 'u') }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Irrécouvrable' }));
    const dialog = await screen.findByRole('alertdialog', { name: `Classer la facture ${first.number} irrécouvrable ?` });
    expect(dialog).toHaveTextContent(euros(first.amount).replace(/\s/gu, ' '));
    expect((await detailOf('cl')).invoices[0]?.state).toBe('PROMISE');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Classer irrécouvrable' }));
    await screen.findByText(/Irrécouvrable\.$/u);
    const after = await detailOf('cl');
    expect(after.invoices[0]).toMatchObject({ state: 'WRITTEN_OFF', amount: 0, waived: first.amount });
    expect(after.invoices[0]?.figures.left).toBe(0);
    expect(after.totals.left).toBe(before.totals.left - first.figures.left);
    expect(await screen.findByText(`${euros(first.amount)} retirés`.replace(/\s/gu, ' '))).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    await screen.findByText(/Promesse de paiement\.$/u);
    expect((await detailOf('cl')).totals).toEqual(before.totals);
  });

  it('shows the debtor « Contesté » for one disputed invoice, without anything to lift (27/12/2026)', async () => {
    const [first] = (await detailOf('cl')).invoices;
    expect((await call('cl', `/cases/demo/invoices/${first!.id}/state`, { state: 'DISPUTED' }, 'PUT')).ok).toBe(true);
    expect(await detailOf('cl')).toMatchObject({ status: 'DISPUTE', statusLabel: 'Contesté', disputeHeld: false });
    openAs('cl', '/debiteurs/demo');
    expect(await screen.findByText('Facture contestée')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Lever la contestation' })).toBeNull();
  });

  it('lists the principal, then the total to pay as the sum under the list, with what is left once something was paid (23/12/2026)', async () => {
    openAs('cl', '/debiteurs/demo?onglet=factures');
    const table = await screen.findByRole('table', { name: 'Factures du dossier' });
    expect(within(table).getByRole('columnheader', { name: /Montant principal/u })).toBeVisible();
    expect(within(table).getByRole('columnheader', { name: /Total à payer/u })).toBeVisible();
    expect(within(table).queryByRole('columnheader', { name: /Reste à payer/u })).toBeNull();
    const { invoices } = await detailOf('cl');
    const text = (value: string) => value.replace(/\s/gu, ' ');
    for (const { number, figures } of invoices) {
      const row = text(within(table).getByText(number).closest('tr')!.textContent);
      expect(row).toContain(text(euros(figures.principal)));
      expect(row).toContain(text(euros(figures.total)));
      expect(row.includes('reste ')).toBe(figures.paid > 0);
      if (figures.paid > 0) expect(row).toContain(text(`reste ${euros(figures.left)}`));
    }
  });

  it('filters the invoices by status', async () => {
    openAs('cl', '/debiteurs/demo?onglet=factures');
    const table = await screen.findByRole('table', { name: 'Factures du dossier' });
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    // A filter of coloured pills, one pressed at a time (17/12/2026).
    const filter = screen.getByRole('group', { name: 'Statut des factures' });
    expect(within(filter).getByRole('button', { name: 'Tous les statuts' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(filter).getByRole('button', { name: 'En cours de traitement' }));
    expect(within(filter).getByRole('button', { name: 'En cours de traitement' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('table', { name: 'Factures du dossier' })).getAllByRole('row')).toHaveLength(2);
    // Only the statuses of the case are offered (22/12/2026).
    expect(within(filter).queryByRole('button', { name: 'Facture réglée' })).toBeNull();
    await userEvent.click(within(filter).getByRole('button', { name: 'Tous les statuts' }));
    expect(within(screen.getByRole('table', { name: 'Factures du dossier' })).getAllByRole('row')).toHaveLength(4);
  });

  it('is read only for the Director on the case of someone else, and refused by the simulation as by the API', async () => {
    openAs('ad', '/debiteurs/demo?onglet=factures');
    const table = await screen.findByRole('table', { name: 'Factures du dossier' });
    expect(within(table).queryByRole('combobox')).toBeNull();
    expect(within(table).getByText('Promesse de paiement')).toBeVisible();
    const { invoices } = await detailOf('ad');
    expect((await call('ad', `/cases/demo/invoices/${invoices[0]!.id}/state`, { state: 'SETTLED' }, 'PUT')).status).toBe(403);
    expect((await call('cl', `/cases/demo/invoices/${invoices[0]!.id}/state`, { state: 'PAID' }, 'PUT')).status).toBe(422);
    expect((await call('cl', '/cases/demo/invoices/inconnue/state', { state: 'PLAN' }, 'PUT')).status).toBe(404);
  });
});

describe('the amounts of the debtor page (17/12/2026)', () => {
  it('ends with the last invoice: no total of the case under the list, its amounts are in the window of each (27/12/2026)', async () => {
    openAs('cl', '/debiteurs/demo?onglet=factures');
    const { totals, invoices } = await detailOf('cl');
    expect(totals.total).toBe(totals.principal + totals.interest + totals.fees);
    expect(totals.left).toBe(totals.total - totals.paid);
    const table = await screen.findByRole('table', { name: 'Factures du dossier' });
    expect(within(table).getAllByRole('row')).toHaveLength(invoices.length + 1);
    expect(screen.queryByRole('table', { name: /^Total des/u })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Montants du dossier' })).toBeNull();
  });

  it('opens the detail of an invoice in a window, then goes from one to the next (23/12/2026)', async () => {
    openAs('cl', '/debiteurs/demo?onglet=factures');
    const { invoices } = await detailOf('cl');
    const [first, second] = invoices;
    // A click anywhere on the row does the same as « Détail ».
    const table = await screen.findByRole('table', { name: 'Factures du dossier' });
    await userEvent.click(within(table).getByText(formatDate(first!.due)));
    const detail = within(await screen.findByRole('dialog', { name: `Facture ${first!.number}` }));
    expect(detail.getByText('Date d’émission').nextElementSibling).toHaveTextContent(formatDate(first!.issued));
    expect(detail.getByText(`Réf. facture ${invoiceReferenceText(first!.reference)}`)).toBeVisible();
    expect(detail.getByText('Promesse de paiement')).toBeVisible();
    if (first!.figures.paid > 0) expect(detail.getByRole('progressbar')).toBeVisible();
    expect(detail.getByRole('button', { name: 'Précédente' })).toBeDisabled();
    await userEvent.click(detail.getByRole('button', { name: 'Suivante' }));
    const next = within(await screen.findByRole('dialog', { name: `Facture ${second!.number}` }));
    expect(next.getByText(`Facture 2 sur ${invoices.length}`)).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    // From the keyboard: the button opens it, and has the focus again once it is closed.
    const button = within(table).getByRole('button', { name: `Voir le détail de la facture ${second!.number}` });
    button.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Fermer' }));
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('opens the ticket of an invoice, its amounts aligned, under the separator of the firm', async () => {
    setCentsSeparator('comma');
    openAs('cl', '/debiteurs/demo?onglet=factures');
    const { invoices } = await detailOf('cl');
    const first = invoices[0]!;
    await userEvent.click(await screen.findByRole('button', { name: `Voir le détail de la facture ${first.number}` }));
    const ticket = await screen.findByRole('dialog', { name: `Facture ${first.number}` });
    const value = (label: string) => within(ticket).getByRole('rowheader', { name: label }).parentElement!.lastElementChild!.textContent;
    expect(value('Montant principal')).toBe(formatCents(first.figures.principal, { decimals: 'always', separator: 'comma' }));
    expect(value('Intérêts')).toBe(formatCents(first.figures.interest, { decimals: 'always', separator: 'comma' }));
    expect(value('Frais')).toBe(formatCents(first.figures.fees, { decimals: 'always', separator: 'comma' }));
    expect(value('Total à payer')).toBe(formatCents(first.figures.total, { decimals: 'always', separator: 'comma' }));
    expect(value('Total payé')).toBe(formatCents(first.figures.paid, { decimals: 'always', separator: 'comma' }));
    expect(value('Reste à payer')).toBe(formatCents(first.figures.left, { decimals: 'always', separator: 'comma' }));
    expect(value('Frais')).toMatch(/,\d{2}\u00a0€$/u);
    expect(await axeViolations(ticket)).toEqual([]);
  });

  it('keeps « Appeler » and « Enregistrer un paiement » beside the menu of the other actions', async () => {
    openAs('cl', '/debiteurs/demo');
    const header = await screen.findByRole('region', { name: 'Débiteur' });
    expect(within(header).getAllByRole('button', { name: 'Enregistrer un paiement' })).toHaveLength(1);
    await userEvent.click(within(header).getByRole('button', { name: /Plus d’actions/u }));
    // Drawn at once, shown after its transition.
    const menu = await screen.findByRole('menu', { hidden: true });
    expect(
      within(menu)
        .getAllByRole('menuitem', { hidden: true })
        .map((item) => item.textContent),
    ).toEqual([
      'Proposer un échéancier',
      'Envoyer une relance',
      'Envoyer un lien de paiement',
      'Rédiger un courrier',
      'Modifier le débiteur',
      'Suspendre à la demande du créancier',
    ]);
    // The SIRET alone names a company in the subtitle (30/12/2026), the other facts each under its label.
    expect(header).toHaveTextContent(/SIRET 512\s334\s871/u);
    expect(within(header).queryByText(/LGR-/u)).toBeNull();
    const facts = within(header).getByText('Gestionnaire').closest('dl')!;
    expect(within(facts).getByText('Réf. créancier').nextElementSibling).toHaveTextContent('CLI-08812');
  });
});

describe('the invoices in the list of debtors (20/12/2026)', () => {
  it('opens each invoice of a debtor in place: the number, the reference Legarec, its due date, what is left and its state', async () => {
    openAs('cl', '/debiteurs');
    const { invoices } = await detailOf('cl');
    await userEvent.click(await screen.findByRole('button', { name: /^\d+ factures? de Bâtiplus SAS$/u }));
    const bubble = await screen.findByRole('dialog', { name: 'Factures de Bâtiplus SAS' });
    const first = invoices[0]!;
    expect(await within(bubble).findByText(first.number)).toBeVisible();
    expect(within(bubble).getByText(`Réf. ${invoiceReferenceText(first.reference)}`)).toBeVisible();
    expect(bubble).toHaveTextContent(/Échéance \d\d\/\d\d\/\d{4}/u);
    expect(bubble).toHaveTextContent(/\d\.\d\d\s€/u);
    expect(within(bubble).getByRole('link', { name: 'Ouvrir les factures du dossier' })).toHaveAttribute('href', expect.stringMatching(/\?onglet=factures$/u));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
