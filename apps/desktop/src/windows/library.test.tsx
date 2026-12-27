import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { resetDocuments } from '@legarec/espace/src/mocks/routes/documents';
import { setAccount } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { setNativeHost, type MenuEntry, type NativeHost } from '@legarec/platform';
import { AffichageCompact } from '@legarec/ui';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../../packages/ui/src/testing';
import { DesktopFrame } from '../frame/DesktopFrame';
import { forgetNative } from '../testing/native';

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const main = windowOf('main');
  return { getCurrentWebviewWindow: () => main };
});
mockApi();
// jsdom draws nothing, so scrolls nowhere.
Element.prototype.scrollIntoView = vi.fn();

let choice: string | null = null;
const menu = vi.fn<(entries: MenuEntry[]) => Promise<string | null>>(() => Promise.resolve(choice));
const openFile = vi.fn<(blob: Blob, name: string) => Promise<void>>(() => Promise.resolve());
beforeEach(() => {
  choice = null;
  menu.mockClear();
  openFile.mockClear();
  setNativeHost({
    send: (path: string, init: RequestInit) => fetch(`/api${path}`, init),
    menu,
    openFile,
    portalOrigin: 'https://espace.legarec.fr',
  } as unknown as NativeHost);
});
afterEach(() => {
  resetDocuments();
  forgetNative();
  setNativeHost(null);
});
const open = async (account: Parameters<typeof setAccount>[0] = 'cl') => {
  setAccount(account);
  const { container } = render(
    <MemoryRouter initialEntries={['/documents']}>
      <HostContext value={{ Frame: DesktopFrame, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  );
  const table = within(await screen.findByRole('table', { name: 'Documents' }, { timeout: 5000 }));
  const rows = () => table.getAllByRole('button').filter((item) => item.dataset.document);
  await waitFor(() => expect(rows().length).toBeGreaterThan(5));
  return { container, rows, row: (name: string) => rows().find((item) => item.textContent?.includes(name))! };
};
const pane = () => within(screen.getByRole('complementary', { name: 'Aperçu du document' }));

describe('the library of the application (27/12/2026)', () => {
  it('keeps the view of the pane from one document to the next', async () => {
    const { rows } = await open();
    await userEvent.click(pane().getByRole('tab', { name: 'Détails' }));
    expect(pane().getByText('Antivirus')).toBeVisible();
    rows()[0]!.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(rows()[1]).toHaveFocus();
    expect(pane().getByRole('heading', { level: 2 })).toHaveTextContent('BL-2026-10-02 (contestation).pdf');
    expect(pane().getByText('Antivirus')).toBeVisible();
    await userEvent.click(pane().getByRole('tab', { name: 'Historique' }));
    expect(await pane().findByRole('list', { name: 'Historique du document' })).toBeVisible();
  });
  it('opens with Entrée, and gives by a right click what the pane gives', async () => {
    const { row } = await open();
    row('Relance n°2 – Bâtiplus SAS').focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(openFile).toHaveBeenCalledOnce());
    choice = 'share';
    fireEvent.contextMenu(row('Relance n°2 – Bâtiplus SAS'));
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Partager ce document au créancier ?' }));
    expect(menu.mock.calls[0]![0].map((entry) => entry.label).filter(Boolean)).toEqual([
      'Ouvrir',
      'Télécharger',
      'Voir le dossier du débiteur',
      'Partager au créancier…',
      'Envoyer…',
      'Supprimer…',
    ]);
    await userEvent.click(dialog.getByRole('button', { name: 'Partager' }));
    expect(await screen.findByText('Document partagé au créancier.')).toBeVisible();
  });
  it('checks several documents with Ctrl, Maj and Ctrl+A for the Director, and none for a manager', async () => {
    const { rows } = await open('ad');
    const user = userEvent.setup();
    await user.click(rows()[0]!);
    expect(screen.queryByRole('region', { name: 'Actions groupées' })).toBeNull();
    await user.keyboard('{Shift>}');
    await user.click(rows()[2]!);
    await user.keyboard('{/Shift}');
    const bar = () => within(screen.getByRole('region', { name: 'Actions groupées' }));
    expect(bar().getByText('3 sélectionnés')).toBeVisible();
    await user.keyboard('{Control>}');
    await user.click(rows()[1]!);
    await user.keyboard('{/Control}');
    expect(bar().getByText('2 sélectionnés')).toBeVisible();
    rows()[0]!.focus();
    await user.keyboard('{Control>}a{/Control}');
    expect(bar().getByText(`${rows().length} sélectionnés`)).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Actions groupées' })).toBeNull();
  });
  it('leaves Ctrl without effect on the checks of a manager', async () => {
    const { rows } = await open();
    const user = userEvent.setup();
    await user.keyboard('{Control>}');
    await user.click(rows()[1]!);
    await user.keyboard('{/Control}');
    expect(screen.queryByRole('region', { name: 'Actions groupées' })).toBeNull();
    expect(rows()[1]).toHaveAttribute('aria-pressed', 'true');
  });
  it('receives files brought over the window in the place of the document, and gives it back', async () => {
    const { rows } = await open();
    const file = new File(['%PDF-1.4'], 'facture.pdf', { type: 'application/pdf' });
    const carried = { dataTransfer: { files: [file], types: ['Files'] } };
    fireEvent.dragEnter(rows()[0]!, carried);
    const place = within(await screen.findByRole('region', { name: 'Importer des documents' }));
    expect(screen.queryByRole('complementary', { name: 'Aperçu du document' })).toBeNull();
    fireEvent.drop(rows()[0]!, carried);
    expect(await place.findByRole('button', { name: 'Importer (1)' })).toBeVisible();
    // Files wait: choosing a document does not hide them.
    await userEvent.click(rows()[2]!);
    expect(place.getByRole('button', { name: 'Importer (1)' })).toBeVisible();
    await userEvent.click(place.getAllByRole('button', { name: 'Fermer' })[0]!);
    expect(pane().getByRole('heading', { level: 2 })).toHaveTextContent('Quittance 12 500 €');
    // Kept, for whoever comes back to it.
    await userEvent.click(screen.getByRole('button', { name: 'Importer' }));
    expect(screen.getByRole('button', { name: 'Importer (1)' })).toBeVisible();
  });
  it('shows a folder, the trash, and the list alone', async () => {
    const { rows } = await open();
    const folders = within(screen.getByRole('navigation', { name: 'Catégories de documents' }));
    await userEvent.click(folders.getByRole('button', { name: /^Quittances/u }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Volet d’aperçu' }));
    expect(screen.queryByRole('complementary', { name: 'Aperçu du document' })).toBeNull();
    await userEvent.click(folders.getByRole('button', { name: 'Corbeille' }));
    expect(await screen.findByText('La corbeille est vide')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Liste des documents' })).toBeNull();
  });
  it('is readable by a screen reader', async () => {
    const { container } = await open('ad');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Importer' }));
    expect(await axeViolations(container)).toEqual([]);
  });
});
