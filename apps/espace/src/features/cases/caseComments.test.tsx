import { caseComments } from '@legarec/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetCaseComments } from '../../mocks/routes/caseComments';
import { setAccount } from '../../mocks/state';
import { mockApi, openAs } from '../../testing';

mockApi();
afterEach(() => resetCaseComments());
const list = () => within(screen.getByRole('list', { name: 'Commentaires du dossier' }));
const read = async (account: string, caseId = 'demo') => {
  setAccount(account);
  const answer = await fetch(`/api/cases/${caseId}/comments`);
  return { status: answer.status, body: answer.ok ? caseComments.parse(await answer.json()) : null };
};

/** The tab « Commentaires » of a case (17/12/2026). */
describe('internal comments of a case', () => {
  it('lists them with their target, author and date, counted in the tab, with no axe violation', async () => {
    const view = openAs('cl', '/debiteurs/demo?onglet=commentaires');
    expect(await screen.findByRole('heading', { name: 'Commentaires internes' })).toBeVisible();
    expect(await screen.findByRole('tab', { name: /^Commentaires\s*2$/u })).toHaveAttribute('aria-selected', 'true');
    const shown = within(await screen.findByRole('list', { name: 'Commentaires du dossier' })).getAllByRole('listitem');
    expect(shown.map((item) => within(item).getByText(/^(Facture|Le débiteur)/u).textContent)).toEqual(['Facture F-2026-0745', 'Le débiteur']);
    expect(list().getByText(/Nora PETIT · .* · pour le compte du Directeur Marie DUBREUIL/u)).toBeVisible();
    expect(list().getByText(/préférer le téléphone le matin/u)).toBeVisible();
    // Only the author changes their own: Camille Laurent's, not the Developer's.
    expect(list().getAllByRole('button', { name: /^Modifier le commentaire/u })).toHaveLength(1);
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it('adds one on an invoice, filters by target, and opens the tab filtered from the table of invoices', async () => {
    openAs('cl', '/debiteurs/demo?onglet=commentaires');
    const form = within(await screen.findByRole('form', { name: 'Ajouter un commentaire' }));
    await userEvent.selectOptions(form.getByLabelText('Concerne'), 'Facture F-2026-0712');
    await userEvent.click(form.getByRole('button', { name: 'Ajouter le commentaire' }));
    expect(await form.findByText('Écrivez le commentaire.')).toBeVisible();
    await userEvent.type(form.getByLabelText(/^Commentaire/u), 'Litige sur la livraison du 12/08.');
    expect(form.getByText(/^33 \/ 2\s000 caractères\. « @ » cite un collègue/u)).toBeVisible();
    await userEvent.click(form.getByRole('button', { name: 'Ajouter le commentaire' }));
    expect(await screen.findByText('Commentaire ajouté. Il reste interne à l’équipe.')).toBeVisible();
    expect(await list().findByText('Litige sur la livraison du 12/08.')).toBeVisible();
    expect(await screen.findByRole('tab', { name: /^Commentaires\s*3$/u })).toBeVisible();
    // « Afficher »: the debtor only.
    await userEvent.selectOptions(screen.getByLabelText('Afficher'), 'Le débiteur (1)');
    expect(list().queryByText('Litige sur la livraison du 12/08.')).toBeNull();
    expect(list().getByText(/préférer le téléphone le matin/u)).toBeVisible();
    // From the invoices: « 1 commentaire » on F-2026-0712 opens the tab on that invoice.
    await userEvent.click(screen.getByRole('tab', { name: /^Factures/u }));
    await userEvent.click(await screen.findByRole('button', { name: '1 commentaire sur la facture F-2026-0712' }));
    expect(await list().findByText('Litige sur la livraison du 12/08.')).toBeVisible();
    expect(screen.getByLabelText('Afficher')).toHaveDisplayValue('Facture F-2026-0712 (1)');
    expect(list().getAllByRole('listitem')).toHaveLength(1);
  });

  it('cites a colleague with « @ », who is told (19/12/2026)', async () => {
    openAs('cl', '/debiteurs/demo?onglet=commentaires');
    const form = within(await screen.findByRole('form', { name: 'Ajouter un commentaire' }));
    await userEvent.type(form.getByLabelText(/^Commentaire/u), 'Voir avec @mar');
    // The list is drawn under the caret, which jsdom does not place: picked with the keyboard, as a person may.
    await waitFor(() => expect(document.querySelector('[role="option"][data-combobox-selected]')?.textContent).toBe('Marie Dubreuil'));
    await userEvent.keyboard('{Enter}');
    expect(form.getByLabelText(/^Commentaire/u)).toHaveValue('Voir avec @Marie Dubreuil');
    // Oneself is never offered.
    await userEvent.type(form.getByLabelText(/^Commentaire/u), ' @cam');
    expect([...document.querySelectorAll('[role="option"]')].map((option) => option.textContent)).not.toContain('Camille Laurent');
    await userEvent.type(form.getByLabelText(/^Commentaire/u), '{Escape}');
    await userEvent.click(form.getByRole('button', { name: 'Ajouter le commentaire' }));
    expect(await screen.findByText('Commentaire ajouté. Les collègues cités sont prévenus.')).toBeVisible();
    expect(await list().findByText(/^Voir avec @Marie Dubreuil/u)).toBeVisible();
  });

  it('lets its author change it, delete it and take it back with « Annuler »', async () => {
    openAs('cl', '/debiteurs/demo?onglet=commentaires');
    await userEvent.click(await screen.findByRole('button', { name: /^Modifier le commentaire/u }));
    const edit = within(screen.getByRole('form', { name: /^Modifier le commentaire/u }));
    await userEvent.clear(edit.getByLabelText(/^Commentaire/u));
    await userEvent.type(edit.getByLabelText(/^Commentaire/u), 'Appeler avant 10 h.');
    await userEvent.click(edit.getByRole('button', { name: 'Enregistrer' }));
    expect(await list().findByText('Appeler avant 10 h.')).toBeVisible();
    expect(list().getByText(/modifié le/u)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /^Supprimer le commentaire/u }));
    expect(await screen.findByText('Commentaire supprimé.')).toBeVisible();
    await waitFor(() => expect(list().queryByText('Appeler avant 10 h.')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(await list().findByText('Appeler avant 10 h.')).toBeVisible();
  });

  it('is read-only for the Director on a case of someone else, and closed to whoever does not read the case', async () => {
    openAs('ad', '/debiteurs/demo?onglet=commentaires');
    expect(await screen.findByRole('heading', { name: 'Commentaires internes' })).toBeVisible();
    expect(within(await screen.findByRole('list', { name: 'Commentaires du dossier' })).getByText(/préférer le téléphone le matin/u)).toBeVisible();
    expect(screen.queryByRole('form', { name: 'Ajouter un commentaire' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Modifier le commentaire|^Supprimer le commentaire/u })).toBeNull();
    // As the API: the Director reads without writing, Hugo Benali does not read this case, the Developer's is his own.
    expect((await read('ad')).body?.canWrite).toBe(false);
    expect((await read('hb')).status).toBe(404);
    setAccount('ad');
    const refused = await fetch('/api/cases/demo/comments', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ invoiceId: null, text: 'Du Directeur' }),
    });
    expect(refused.status).toBe(403);
    setAccount('cl');
    const other = await fetch('/api/cases/demo/comments/cm-demo-2', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Par Camille' }),
    });
    expect(other.status).toBe(403);
  });
});
