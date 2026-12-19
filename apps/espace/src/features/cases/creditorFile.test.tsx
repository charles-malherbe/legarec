import { creditorFileAsked } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetCaseComments } from '../../mocks/routes/caseComments';
import { resetDocuments } from '../../mocks/routes/documents';
import { call, mockApi, openAs } from '../../testing';

const server = mockApi();
afterEach(() => {
  resetDocuments();
  resetCaseComments();
});
const PREPARE = 'Préparer le dossier pour le créancier';
const INCLUDE = 'Inclure des commentaires internes';
const open = async (account = 'cl') => {
  const view = openAs(account, '/debiteurs/demo?onglet=documents');
  await userEvent.click(await screen.findByRole('button', { name: PREPARE }));
  return view;
};
const write = () => userEvent.click(screen.getByRole('button', { name: 'Préparer le PDF' }));

/** « Dossier remis au créancier » (question 485, 18/12/2026). */
describe('the file prepared for the creditor', () => {
  it('carries no internal comment by default, then opens unshared, never to be sent to the debtor', async () => {
    const { container } = await open();
    expect(screen.getByRole('checkbox', { name: new RegExp(INCLUDE, 'u') })).not.toBeChecked();
    expect(screen.queryByRole('list', { name: 'Commentaires à inclure' })).toBeNull();
    expect(screen.getByText('Aucun commentaire interne inclus')).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
    await write();
    expect(await screen.findByText('Dossier prêt : relisez-le, puis partagez-le au créancier.')).toBeVisible();
    const detail = within(await screen.findByRole('complementary', { name: 'Aperçu du document' }));
    expect(detail.getByRole('heading', { name: 'dossier-creancier-LGR-2026-00142.pdf' })).toBeVisible();
    expect(detail.getByText('Aucun commentaire interne inclus')).toBeVisible();
    expect(detail.getByText('Non partagé')).toBeVisible();
    expect(detail.queryByRole('button', { name: 'Envoyer' })).toBeNull();
    expect(detail.getByText('Dossier préparé pour le créancier : il ne part jamais au débiteur.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Préparer le PDF' })).toBeNull();
  });

  it('includes only the comments checked one by one, and says how many before it is shared', async () => {
    await open();
    await userEvent.click(screen.getByRole('checkbox', { name: new RegExp(INCLUDE, 'u') }));
    const list = within(await screen.findByRole('list', { name: 'Commentaires à inclure' }));
    const boxes = list.getAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    for (const box of boxes) expect(box).not.toBeChecked();
    expect(list.getByText(/préférer le téléphone le matin/u)).toBeVisible();
    await userEvent.click(list.getByRole('checkbox', { name: /Facture F-2026-0745/u }));
    expect(screen.getByText('1 commentaire interne inclus')).toBeVisible();
    await write();
    const detail = within(await screen.findByRole('complementary', { name: 'Aperçu du document' }));
    await userEvent.click(detail.getByRole('button', { name: 'Partager au créancier' }));
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Partager ce document au créancier ?' }));
    expect(dialog.getByText(/contient des commentaires internes : le créancier pourra les lire/u)).toBeVisible();
    expect(dialog.getByText('1 commentaire interne inclus')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Partager' }));
    expect(await screen.findByText('Document partagé au créancier.')).toBeVisible();
  });

  it('leaves the comments out again once the box is unchecked', async () => {
    await open();
    const include = screen.getByRole('checkbox', { name: new RegExp(INCLUDE, 'u') });
    await userEvent.click(include);
    await userEvent.click(within(await screen.findByRole('list', { name: 'Commentaires à inclure' })).getAllByRole('checkbox')[0]!);
    await userEvent.click(include);
    expect(screen.getByText('Aucun commentaire interne inclus')).toBeVisible();
    await write();
    expect(within(await screen.findByRole('complementary', { name: 'Aperçu du document' })).getByText('Aucun commentaire interne inclus')).toBeVisible();
  });

  it('asks to choose again when a comment changed, and says what the firm must complete', async () => {
    await open();
    await userEvent.click(screen.getByRole('checkbox', { name: new RegExp(INCLUDE, 'u') }));
    await userEvent.click(within(await screen.findByRole('list', { name: 'Commentaires à inclure' })).getAllByRole('checkbox')[0]!);
    server.use(http.post('/api/cases/:id/creditor-files', () => HttpResponse.json({ code: 'CHANGED' }, { status: 409 }), { once: true }));
    await write();
    expect(await screen.findByText(/a été modifié ou supprimé : relisez les commentaires/u)).toBeVisible();
    expect(screen.getByText('Aucun commentaire interne inclus')).toBeVisible();
    server.use(
      http.get('/api/cases/:id/creditor-files/:fileId', () => HttpResponse.json({ status: 'FAILED', failure: 'FIRM_INCOMPLETE', documentId: null }), {
        once: true,
      }),
    );
    await write();
    expect(await screen.findByText(/entre crochets \(Paramètres › Cabinet\)/u)).toBeVisible();
  });

  it('is offered to whoever acts on the case only, as the API answers', async () => {
    const read = openAs('ad', '/debiteurs/demo?onglet=documents');
    expect(await screen.findByRole('heading', { name: 'Documents du dossier' })).toBeVisible();
    expect(screen.queryByRole('button', { name: PREPARE })).toBeNull();
    read.unmount();
    const ask = (account: string, comments: object[] = []) => call(account, '/cases/demo/creditor-files', { comments });
    expect((await ask('ad')).status).toBe(403);
    expect((await ask('hb')).status).toBe(404);
    expect((await ask('cl', [{ id: 'cm-inconnu', editedAt: null }])).status).toBe(409);
    creditorFileAsked.parse(await (await ask('cl')).json());
  });
});
