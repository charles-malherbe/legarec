import { caseComments, creditorFileAsked } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { resetCaseComments } from '../../mocks/routes/caseComments';
import { resetDocuments } from '../../mocks/routes/documents';
import { call, mockApi, openAs } from '../../testing';

mockApi();
afterEach(() => {
  resetDocuments();
  resetCaseComments();
});

/** « Dossier remis au créancier » (question 485): no longer prepared from the page (21/12/2026), those already filed stay. */
describe('the file prepared for the creditor', () => {
  it('is no longer offered in the documents of the case', async () => {
    openAs('cl', '/debiteurs/demo?onglet=documents');
    expect(await screen.findByRole('heading', { name: 'Documents du dossier' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Préparer le dossier pour le créancier' })).toBeNull();
  });

  it('once filed, never goes to the debtor and says its internal comments before it is shared', async () => {
    const { items } = caseComments.parse(await (await call('cl', '/cases/demo/comments')).json());
    const comments = items.slice(0, 1).map(({ id, editedAt }) => ({ id, editedAt }));
    creditorFileAsked.parse(await (await call('cl', '/cases/demo/creditor-files', { comments })).json());
    openAs('cl', '/debiteurs/demo?onglet=documents');
    await userEvent.click(await screen.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*dossier-creancier-LGR-2026-00142\.pdf/u }));
    const detail = within(await screen.findByRole('complementary', { name: 'Aperçu du document' }));
    expect(detail.getByText('Dossier préparé pour le créancier : il ne part jamais au débiteur.')).toBeVisible();
    expect(detail.queryByRole('button', { name: 'Envoyer' })).toBeNull();
    await userEvent.click(detail.getByRole('button', { name: 'Partager au créancier' }));
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Partager ce document au créancier ?' }));
    expect(dialog.getByText(/contient des commentaires internes : le créancier pourra les lire/u)).toBeVisible();
    expect(dialog.getByText('1 commentaire interne inclus')).toBeVisible();
  });

  it('is refused to whoever does not act on the case, as the API answers', async () => {
    const ask = (account: string, comments: object[] = []) => call(account, '/cases/demo/creditor-files', { comments });
    expect((await ask('ad')).status).toBe(403);
    expect((await ask('hb')).status).toBe(404);
    expect((await ask('cl', [{ id: 'cm-inconnu', editedAt: null }])).status).toBe(409);
  });
});
