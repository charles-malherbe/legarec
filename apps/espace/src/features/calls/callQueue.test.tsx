import { setNativeHost, startCall, type MenuEntry, type NativeHost } from '@legarec/platform';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callState, resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
import { mockApi, openAs } from '../../testing';

vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
mockApi();
beforeEach(() => {
  // Wide enough for the queue to be open.
  window.innerWidth = 1440;
  resetCalls();
  resetCases();
  vi.mocked(startCall).mockClear();
});
const onLine = async () => within(await screen.findByRole('region', { name: 'Appel en cours' }));
const queue = () => within(screen.getByRole('region', { name: "File d'appels" }));

describe('the queue of calls (26/12/2026)', () => {
  it('really dials the call prepared after a sheet is saved', async () => {
    openAs('cl', '/appels');
    await screen.findByRole('heading', { name: "Qualifier l'appel" });
    await userEvent.keyboard('6');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await screen.findByText('Composition prévisualisée · 3CX');
    expect(startCall).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Appeler maintenant' }));
    expect(startCall).toHaveBeenCalledTimes(1);
    const line = await onLine();
    expect(line.getByText('En communication')).toBeVisible();
    expect(line.queryByText('Bâtiplus SAS')).toBeNull();
  });

  it('never drops a call not noted yet without asking', async () => {
    openAs('cl', '/appels');
    const line = await onLine();
    expect(line.getByText('Bâtiplus SAS')).toBeVisible();
    await userEvent.click(queue().getByRole('button', { name: /Groupe Hélio/u }));
    const dialog = within(await screen.findByRole('alertdialog'));
    await userEvent.click(dialog.getByRole('button', { name: 'Rester sur la fiche' }));
    expect(line.getByText('Bâtiplus SAS')).toBeVisible();
    await userEvent.click(queue().getByRole('button', { name: /Groupe Hélio/u }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Changer de débiteur' }));
    expect(await line.findByText('Groupe Hélio')).toBeVisible();
  });

  it('goes through its lines with the arrows, without calling anybody', async () => {
    callState.active = false;
    openAs('cl', '/appels');
    await onLine();
    const lines = queue().getAllByRole('button', { name: /€/u });
    act(() => lines[0]!.focus());
    await userEvent.keyboard('{ArrowDown}');
    expect(lines[1]).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(lines.at(-1)).toHaveFocus();
    expect(startCall).not.toHaveBeenCalled();
  });

  it('shows the figures of the day when asked for, as the API gives them, and nothing made up', async () => {
    callState.active = false;
    openAs('cl', '/appels');
    const asked = await screen.findByRole('button', { name: 'Statistiques' });
    expect(asked).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: "Ma session d'appels" })).toBeNull();
    await userEvent.click(asked);
    expect(asked).toHaveAttribute('aria-expanded', 'true');
    const day = within(screen.getByRole('region', { name: "Ma session d'appels" }));
    expect(day.getByText(/appels restants/u)).toBeVisible();
    expect(day.queryByText(/18:00|Équipe|à contrôler|dont 1 e-mail/u)).toBeNull();
    await userEvent.click(asked);
    expect(screen.queryByRole('region', { name: "Ma session d'appels" })).toBeNull();
  });
});

describe('in the desktop application', () => {
  afterEach(() => setNativeHost(null));
  it('calls and opens the case from the menu of the system', async () => {
    callState.active = false;
    let chosen = 'call';
    const shown: MenuEntry[][] = [];
    setNativeHost({
      send: (path: string, init: RequestInit) => fetch(`/api${path}`, init),
      identifier: () => null,
      menu: (entries: MenuEntry[]) => {
        shown.push(entries);
        return Promise.resolve(chosen);
      },
    } as unknown as NativeHost);
    openAs('cl', '/appels');
    const line = await onLine();
    fireEvent.contextMenu(queue().getByRole('button', { name: /Groupe Hélio/u }));
    expect(await line.findByText('Groupe Hélio')).toBeVisible();
    expect(startCall).toHaveBeenCalledTimes(1);
    expect(shown[0]!.filter((entry) => entry.id).map((entry) => entry.label)).toEqual(['Appeler', 'Copier le numéro', 'Voir le dossier du débiteur']);
    chosen = 'case';
    fireEvent.contextMenu(queue().getByRole('button', { name: /Bâtiplus SAS/u }));
    expect(await screen.findByRole('heading', { name: 'Bâtiplus SAS' })).toBeVisible();
    // Not a second call while one is on the line.
    expect(shown[1]!.find((entry) => entry.id === 'call')?.off).toBe(true);
  });
});

describe('the page rewritten (27/12/2026)', () => {
  it('folds the queue on a small screen, and folds it again once a debtor is chosen', async () => {
    window.innerWidth = 390;
    callState.active = false;
    openAs('cl', '/appels');
    const line = await onLine();
    await userEvent.click(screen.getByRole('button', { name: /Afficher la file d'appels$/u }));
    await userEvent.click(queue().getByRole('button', { name: /Groupe Hélio/u }));
    expect(await line.findByText('Groupe Hélio')).toBeVisible();
    expect(screen.queryByRole('region', { name: "File d'appels" })).toBeNull();
  });

  it('shows mute, hold and transfer during a call only, and one button to go to the next debtor', async () => {
    callState.active = false;
    openAs('cl', '/appels');
    const line = await onLine();
    expect(line.queryByRole('button', { name: 'Muet' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /appel suivant/iu })).toHaveLength(1);
    await userEvent.click(line.getByRole('button', { name: 'Appeler' }));
    for (const name of ['Muet', 'Attente', 'Transférer', 'Raccrocher']) expect(line.getByRole('button', { name })).toBeEnabled();
  });

  it('still saves the sheet with N', async () => {
    callState.active = false;
    openAs('cl', '/appels');
    await onLine();
    await userEvent.keyboard('n');
    // No result chosen yet: what is missing is said, nothing is saved.
    expect(await screen.findByText("À compléter avant d'enregistrer :")).toBeVisible();
  });
});
