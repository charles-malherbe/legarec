import { documentList } from '@legarec/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetDocuments } from '../../mocks/routes/documents';
import { setAccount } from '../../mocks/state';
import { call, mockApi, openAs } from '../../testing';
import { wholeText } from '../../../../../packages/ui/src/testing';

mockApi();
// A file dropped by a test is gone for the next one.
afterEach(() => resetDocuments());
const LABEL = 'Déposez des fichiers dans ce dossier';
const zone = () => screen.findByLabelText(LABEL);
/** As the tab sends it: the file alone, the case in the address. */
const drop = (account: string, caseId: string, type = 'application/pdf') => {
  setAccount(account);
  return fetch(`/api/documents/import?caseId=${caseId}`, { method: 'POST', headers: { 'content-type': type }, body: new Blob(['%PDF-1.4']) });
};
const listed = async (account: string, filters: string) =>
  documentList.parse(await (await call(account, `/documents/search?case=demo&${filters}`, { query: '' })).json()).items.map((item) => item.name);
/** Its name never leaves the browser: the API gives it one of its own. */
const IMPORTED = /^(?!Aperçu de |Télécharger |Supprimer ).*Document importé le \d{2}\/\d{2}\/\d{4}\.(?:pdf|png)/u;

/** « Déposez des fichiers dans ce dossier », in « Documents » of a case (13/12/2026). */
describe('files dropped in a case', () => {
  it('are not offered to whoever only reads the case, nor in a closed case; the API refuses them as well', async () => {
    // The Director reads the case of Camille Laurent without acting on it.
    const read = openAs('ad', '/debiteurs/demo?onglet=documents');
    expect(await screen.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS\.pdf/ })).toBeVisible();
    expect(screen.queryByLabelText(LABEL)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Déposer/ })).toBeNull();
    read.unmount();
    // Settled: nothing more goes in.
    const closedCase = openAs('hb', '/debiteurs/castel?onglet=documents');
    expect(await screen.findByRole('heading', { name: 'Documents du dossier' })).toBeVisible();
    expect(screen.queryByLabelText(LABEL)).toBeNull();
    closedCase.unmount();
    expect((await drop('ad', 'demo')).status).toBe(403);
    expect((await drop('hb', 'demo')).status).toBe(404);
    const closed = await drop('hb', 'castel');
    expect([closed.status, await closed.json()]).toEqual([409, { code: 'CASE_CLOSED' }]);
    expect((await drop('cl', 'demo', 'text/plain')).status).toBe(415);
  });

  it('deposits two files at once after a confirmation that sums them up, then lists them in the case', async () => {
    openAs('cl', '/debiteurs/demo?onglet=documents');
    await userEvent.upload(await zone(), [
      new File(['%PDF-1.4 Facture F-2026-0745'], 'facture-0745.pdf', { type: 'application/pdf' }),
      new File(['png'], 'bon-de-livraison.png', { type: 'image/png' }),
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Déposer (2)' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText('Déposer 2 fichiers dans ce dossier ?')).toBeVisible();
    expect(dialog.getByText(wholeText('Bâtiplus SAS · SIRET 512 334 871 00088'))).toBeVisible();
    expect(dialog.getByText('facture-0745.pdf · 1 Ko')).toBeVisible();
    expect(dialog.getByText('bon-de-livraison.png · 1 Ko')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Déposer' }));
    expect(await screen.findByText('2 fichiers déposés dans le dossier.', undefined, { timeout: 5_000 })).toBeVisible();
    const files = within(screen.getByRole('list', { name: 'Fichiers choisis' }));
    expect(files.getAllByText('Déposé')).toHaveLength(2);
    // Read again: the list of the case and the count of its tab.
    expect(await screen.findAllByRole('button', { name: IMPORTED })).toHaveLength(2);
    expect(await screen.findByRole('tab', { name: /^Documents\s*5$/u })).toBeVisible();
    // The file that names one invoice of the case goes with its invoices; the image with the evidence.
    expect(await listed('cl', 'category=INVOICE')).toContainEqual(expect.stringMatching(/^Document importé le .+\.pdf$/u));
    expect(await listed('cl', 'category=EVIDENCE')).toEqual([expect.stringMatching(/^Document importé le .+\.png$/u)]);
    // Deposited, they are never sent twice; the list is cleared at will.
    expect(screen.queryByRole('button', { name: /^Déposer \(/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Effacer les fichiers déposés' }));
    expect(screen.queryByRole('list', { name: 'Fichiers choisis' })).toBeNull();
  });

  it('refuses a file over 10 Mo before sending it, and says why the API refused another', async () => {
    const { container } = openAs('cl', '/debiteurs/demo?onglet=documents');
    await userEvent.upload(await zone(), [
      new File([new Uint8Array(10_500_000)], 'scan-complet.pdf', { type: 'application/pdf' }),
      new File(['%PDF-1.4'], 'releve.pdf', { type: 'application/pdf' }),
      // Announced as text by the browser: the API refuses it for what it is.
      new File(['Bonjour'], 'courrier.pdf', { type: 'text/plain' }),
    ]);
    expect(screen.getByText('« scan-complet.pdf » refusé : 10,5 Mo, au-delà de 10 Mo.')).toHaveAttribute('role', 'alert');
    expect(screen.queryByText('scan-complet.pdf')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Déposer (2)' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Déposer' }));
    expect(
      await screen.findByText('1 fichier déposé, 1 autre non déposé : la raison est indiquée dans la liste.', undefined, { timeout: 5_000 }),
    ).toBeVisible();
    const files = within(screen.getByRole('list', { name: 'Fichiers choisis' }));
    expect(files.getByText('Déposé')).toBeVisible();
    expect(files.getByText('Refusé : format non accepté')).toBeVisible();
    // A file refused for what it is is not sent again: it is removed from the list.
    expect(screen.queryByRole('button', { name: /^Déposer \(/ })).toBeNull();
    expect(files.getByRole('button', { name: 'Retirer courrier.pdf' })).toBeEnabled();
    await waitFor(() => expect(screen.getAllByRole('button', { name: IMPORTED })).toHaveLength(1));
    expect(await axeViolations(container)).toEqual([]);
  });
});
