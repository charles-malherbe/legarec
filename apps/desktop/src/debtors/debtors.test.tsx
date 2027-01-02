import type { CaseListItem } from '@legarec/contracts';
import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { ALL_DELEGATIONS, setAccount, state } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { AffichageCompact } from '@legarec/ui';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../../packages/ui/src/testing';
import { DesktopFrame } from '../frame/DesktopFrame';
import { asked, forgetNative } from '../testing/native';
import { DebtorsWindow } from './DebtorsWindow';
import { moved, nextSort, sorted } from './rows';

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const main = windowOf('main');
  return { getCurrentWebviewWindow: () => main };
});
mockApi();
afterEach(forgetNative);

const open = (account = 'ad', path = '/debiteurs') => {
  setAccount(account);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HostContext value={{ Frame: DesktopFrame, Debtors: DebtorsWindow, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  ).container;
};
/** The rows of the debtors, without the one of the titles. */
const lines = () =>
  within(screen.getByRole('table', { name: 'Dossiers' }))
    .getAllByRole('row')
    .slice(1);
const namesShown = () => lines().map((row) => within(row).getByRole('link').textContent);
const pane = () => screen.findByRole('complementary', { name: 'Dossier sélectionné' });
const ready = () => screen.findByRole('link', { name: 'Bâtiplus SAS' }, { timeout: 5000 });

describe('the rules of the list', () => {
  const row = (id: string, name: string, amount: number, daysLate: number | null) => ({ id, name, amount, daysLate, bodaccScore: null }) as CaseListItem;
  const rows = [row('1', 'Écho', 300, 10), row('2', 'atelier', 300, null), row('3', 'Zéphyr', 900, 40)];
  it('sorts by the column chosen, and keeps the order of the service between equal rows', () => {
    expect(sorted(rows, null).map((item) => item.id)).toEqual(['1', '2', '3']);
    expect(sorted(rows, { key: 'name', down: false }).map((item) => item.id)).toEqual(['2', '1', '3']);
    expect(sorted(rows, { key: 'amount', down: true }).map((item) => item.id)).toEqual(['3', '1', '2']);
    expect(sorted(rows, { key: 'late', down: false }).map((item) => item.id)).toEqual(['2', '1', '3']);
  });
  it('goes from the most read order to the other, then back to the order of the service', () => {
    expect(nextSort(null, 'amount')).toEqual({ key: 'amount', down: true });
    expect(nextSort({ key: 'amount', down: true }, 'amount')).toEqual({ key: 'amount', down: false });
    expect(nextSort({ key: 'amount', down: false }, 'amount')).toBeNull();
    expect(nextSort({ key: 'amount', down: true }, 'name')).toEqual({ key: 'name', down: false });
  });
  it('moves with the keys of a list, never past its ends', () => {
    expect(moved(6, 0, 'ArrowDown')).toBe(1);
    expect(moved(6, 0, 'ArrowUp')).toBe(0);
    expect(moved(6, 2, 'End')).toBe(5);
    expect(moved(6, 4, 'Home')).toBe(0);
    expect(moved(30, 4, 'PageDown')).toBe(14);
    expect(moved(6, 4, 'PageDown')).toBe(5);
    expect(moved(6, 2, 'a')).toBeNull();
    expect(moved(0, 0, 'ArrowDown')).toBeNull();
  });
});

describe('« Débiteurs » in the desktop application', () => {
  it('shows one line a debtor, no field and no pages of its own, and the debtor chosen beside it', async () => {
    const container = open();
    await ready();
    const table = within(screen.getByRole('table', { name: 'Dossiers' }));
    expect(table.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(
      expect.arrayContaining(['Débiteur', 'Identifiant', 'Factures', 'Montant dû', 'Retard', 'Statut', 'Score de risque', 'Prochaine action', 'Suivi']),
    );
    expect(lines().length).toBeGreaterThan(3);
    // The first one is shown beside the list before anybody chooses.
    expect(lines()[0]).toHaveAttribute('aria-current', 'true');
    expect(within(await pane()).getByRole('heading', { name: 'Bâtiplus SAS' })).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Pagination des débiteurs' })).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(
      within(screen.getByRole('region', { name: 'Liste des dossiers' })).getByText(new RegExp(`${lines().length} (premiers )?débiteurs`, 'u')),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('chooses with a click or the arrows, and opens the case with Entrée or two clicks', async () => {
    open();
    await ready();
    await userEvent.click(screen.getByRole('link', { name: 'Groupe Hélio' }));
    expect(await within(await pane()).findByRole('heading', { name: 'Groupe Hélio' })).toBeVisible();
    // What the AI wrote about the case chosen is read beside the list, marked as such; it is asked again from the case.
    const summary = within(await within(await pane()).findByRole('region', { name: 'Synthèse du dossier' }));
    expect(summary.getByText('Rédigé par l’IA, à vérifier avant de s’y fier.')).toBeVisible();
    expect(summary.queryByRole('button')).toBeNull();
    const chosen = lines().find((row) => row.getAttribute('aria-current'))!;
    expect(within(chosen).getByRole('link')).toHaveTextContent('Groupe Hélio');
    // The arrows go on from the row chosen, which alone is reached by Tab.
    chosen.focus();
    const next = namesShown()[lines().indexOf(chosen) + 1]!;
    await userEvent.keyboard('{ArrowDown}');
    expect(await within(await pane()).findByRole('heading', { name: next })).toBeVisible();
    expect(document.activeElement).toHaveAttribute('aria-current', 'true');
    expect(lines().filter((row) => row.tabIndex === 0)).toHaveLength(1);
    await userEvent.keyboard('{Home}');
    expect(await within(await pane()).findByRole('heading', { name: 'Bâtiplus SAS' })).toBeVisible();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { level: 1, name: 'Bâtiplus SAS' }, { timeout: 5000 })).toBeVisible();
  });

  it('opens the case of the row clicked twice', async () => {
    open();
    await ready();
    fireEvent.doubleClick(lines()[1]!);
    expect(await screen.findByRole('heading', { level: 1, name: 'Groupe Hélio' }, { timeout: 5000 })).toBeVisible();
  });

  it('sorts by a column on a click on its title', async () => {
    open();
    await ready();
    const before = namesShown();
    const head = screen.getByRole('columnheader', { name: /Débiteur/u });
    await userEvent.click(within(head).getByRole('button'));
    expect(head).toHaveAttribute('aria-sort', 'ascending');
    expect(namesShown()).toEqual([...before].sort((a, b) => a!.localeCompare(b!, 'fr', { sensitivity: 'base' })));
    await userEvent.click(within(head).getByRole('button'));
    expect(head).toHaveAttribute('aria-sort', 'descending');
    await userEvent.click(within(head).getByRole('button'));
    expect(head).not.toHaveAttribute('aria-sort');
    expect(namesShown()).toEqual(before);
  });

  it('ticks with Espace, all with Ctrl + A, and acts on what is ticked as the web application does', async () => {
    open();
    await ready();
    // The Director ticks the cases he may act on: his own.
    const box = screen.getAllByRole('checkbox', { name: /^Sélectionner /u })[0]!;
    const own = box.closest('tr')!;
    await userEvent.click(own);
    own.focus();
    await userEvent.keyboard(' ');
    expect(box).toBeChecked();
    expect(own).toHaveAttribute('aria-selected', 'true');
    const bar = within(await screen.findByRole('region', { name: 'Actions groupées' }));
    expect(bar.getByText(/^1 sélectionné ·/u)).toBeVisible();
    expect(bar.getByRole('button', { name: 'Envoyer une relance' })).toBeVisible();
    expect(bar.getByRole('button', { name: 'Passer en contentieux' })).toBeVisible();
    await userEvent.keyboard('{Control>}a{/Control}');
    const boxes = screen.getAllByRole('checkbox', { name: /^Sélectionner /u });
    expect(boxes.every((item) => (item as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Tout sélectionner' })).toBeChecked();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Actions groupées' })).toBeNull());
  });

  it('keeps the figures of the portfolio behind « Statistiques », and the tabs of the statuses', async () => {
    open();
    await ready();
    expect(screen.queryByText('Encours total')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Statistiques' }));
    expect(await screen.findByText('Encours total')).toBeVisible();
    const bar = within(screen.getByRole('toolbar', { name: 'Filtrer les débiteurs' }));
    const before = lines().length;
    await userEvent.click(bar.getByRole('tab', { name: /En retard/u }));
    expect(bar.getByRole('tab', { name: /En retard/u })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(lines().length).toBeLessThan(before));
  });

  it('shows the filters and the new debtor by their icon, named on hover', async () => {
    open();
    await ready();
    const bar = within(screen.getByRole('toolbar', { name: 'Filtrer les débiteurs' }));
    expect(bar.getByRole('button', { name: 'Filtres' })).toHaveAttribute('title', 'Filtres');
    const create = bar.getByRole('link', { name: 'Nouveau débiteur' });
    expect(create).toHaveAttribute('href', '/debiteurs/nouveau');
    expect(create).toHaveAttribute('title', 'Nouveau débiteur (raccourci : N)');
  });

  it('gives a manager no box to tick, and the case of a row to the window of its own', async () => {
    // A manager without the administrative delegation acts on no group of cases.
    state.delegations = [];
    try {
      open('cl');
      await ready();
      expect(screen.queryByRole('checkbox')).toBeNull();
    } finally {
      state.delegations = [...ALL_DELEGATIONS];
    }
    await userEvent.click(within(await pane()).getByRole('button', { name: 'Ouvrir le dossier dans sa propre fenêtre' }));
    expect(asked.filter((item) => item.command === 'open_case')).toHaveLength(1);
    expect(within(await pane()).getByRole('link', { name: 'Ouvrir le dossier' })).toHaveAttribute('href', expect.stringMatching(/^\/debiteurs\//u));
  });
});
