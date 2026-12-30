import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { setAccount } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { AffichageCompact } from '@legarec/ui';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
afterEach(forgetNative);

const open = (path: string, account = 'cl') => {
  setAccount(account);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HostContext value={{ Frame: DesktopFrame, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  ).container;
};
const pane = (name: string) => screen.queryByRole('complementary', { name });

describe('a list and what is chosen in it, in the application', () => {
  it('follows a procedure beside the board, and gives its room back', async () => {
    const container = open('/contentieux');
    const board = within(await screen.findByRole('group', { name: 'Étapes de la procédure' }, { timeout: 5000 }));
    expect(pane('Suivi du dossier')).toBeNull();
    const card = board.getAllByRole('button').find((item) => item.hasAttribute('aria-pressed'))!;
    await userEvent.click(card);
    expect(card).toHaveAttribute('aria-pressed', 'true');
    expect(within(pane('Suivi du dossier')!).getByText('Historique de la procédure')).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Fermer le volet' }));
    expect(pane('Suivi du dossier')).toBeNull();
  });

  it('shows a payment plan beside the list, whatever the view', async () => {
    const container = open('/echeanciers');
    const table = within(await screen.findByRole('table', { name: 'Plans de paiement' }, { timeout: 5000 }));
    // The table is there before its rows.
    const [first, second] = await table.findAllByRole('button', { pressed: false });
    expect(second).toBeDefined();
    await userEvent.click(first!);
    expect(within(pane('Détail de l’échéancier')!).getByRole('list', { name: 'Mensualités' })).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(second!);
    expect(first).toHaveAttribute('aria-pressed', 'false');
    expect(second).toHaveAttribute('aria-pressed', 'true');
    pane('Détail de l’échéancier')!.querySelector('button')!.focus();
    await userEvent.keyboard('{Escape}');
    expect(pane('Détail de l’échéancier')).toBeNull();
  });

  it('reads the follow-up of a letter beside the list', async () => {
    const container = open('/documents/courriers');
    const table = within(await screen.findByRole('table', { name: 'Courriers envoyés' }, { timeout: 5000 }));
    const [first] = await table.findAllByRole('button', { pressed: false });
    await userEvent.click(first!);
    const beside = within(pane('Courrier choisi')!);
    expect(beside.getByRole('link', { name: 'Ouvrir le dossier' })).toHaveAttribute('href', expect.stringContaining('onglet=echanges'));
    expect(beside.getByText('Créancier')).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lists the creditors in a table whose heads sort it', async () => {
    const container = open('/creanciers');
    const table = within(await screen.findByRole('table', { name: 'Liste des créanciers' }, { timeout: 5000 }));
    expect(screen.queryByText('Trier par')).toBeNull();
    await table.findByRole('link', { name: 'Énergies Rhône' });
    const names = () => table.getAllByRole('link').map((item) => item.textContent);
    await userEvent.click(table.getByRole('button', { name: /^Créancier/u }));
    expect(names()).toEqual([...names()].sort((a, b) => a!.localeCompare(b!, 'fr')));
    expect(await axeViolations(container)).toEqual([]);
  });
});
