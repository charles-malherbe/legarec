import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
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

/** The line that the menu of the system answers, and the lines it was asked to show. */
let choice: string | null = null;
const menu = vi.fn<(entries: MenuEntry[]) => Promise<string | null>>(() => Promise.resolve(choice));
beforeEach(() => {
  setAccount('cl');
  choice = null;
  menu.mockClear();
  setNativeHost({
    send: (path: string, init: RequestInit) => fetch(`/api${path}`, init),
    menu,
    portalOrigin: 'https://espace.legarec.fr',
  } as unknown as NativeHost);
});
afterEach(() => {
  forgetNative();
  setNativeHost(null);
});
const open = async () => {
  render(
    <MemoryRouter initialEntries={['/relances']}>
      <HostContext value={{ Frame: DesktopFrame, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  );
  const calendar = await screen.findByRole('region', { name: 'Calendrier' }, { timeout: 5000 });
  return { calendar, day: within(screen.getByRole('complementary', { name: 'Relances du jour' })) };
};

describe('the agenda of the application (27/12/2026)', () => {
  it('goes from day to day with the arrows, and to the reminders with Entrée', async () => {
    const { calendar, day } = await open();
    expect(day.getByRole('heading', { name: 'Samedi 21 novembre' })).toBeVisible();
    calendar.focus();
    await userEvent.keyboard('{ArrowDown}{ArrowLeft}');
    expect(day.getByRole('heading', { name: 'Vendredi 27 novembre' })).toBeVisible();
    await userEvent.keyboard('{PageDown}');
    expect(day.getByRole('heading', { name: 'Dimanche 27 décembre' })).toBeVisible();
    expect(screen.getByText('Décembre 2026')).toBeVisible();
    await userEvent.keyboard('{Home}{Enter}');
    expect(day.getByRole('heading', { name: 'Samedi 21 novembre' })).toBeVisible();
    expect(screen.getByRole('complementary', { name: 'Relances du jour' })).toContainElement(document.activeElement as HTMLElement);
  });
  it('goes by week in the week view', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Semaine' }));
    expect(await screen.findByText('16 – 22 nov. 2026')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Semaine suivante' }));
    expect(await screen.findByText('23 – 29 nov. 2026')).toBeVisible();
  });
  it('plans beside the calendar, on the day chosen there, without a window over it', async () => {
    const { calendar, day } = await open();
    await userEvent.click(screen.getByRole('button', { name: /^Planifier une relance/u }));
    expect(await day.findByLabelText('Débiteur')).toBeVisible();
    expect(day.getByLabelText('Date')).toHaveValue('21/11/2026');
    calendar.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(day.getByLabelText('Date')).toHaveValue('28/11/2026');
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(day.getByRole('button', { name: 'Annuler' }));
    expect(await day.findByRole('heading', { name: 'Samedi 28 novembre' })).toBeVisible();
  });
  it('changes a reminder in the same place', async () => {
    const { day } = await open();
    await userEvent.click(day.getAllByRole('button', { name: /^Modifier la relance : /u })[0]!);
    const form = within(day.getByRole('form', { name: 'Modifier la relance' }));
    await userEvent.clear(form.getByLabelText(/^Objet/u));
    await userEvent.type(form.getByLabelText(/^Objet/u), 'Point sur le solde');
    await userEvent.click(form.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Relance modifiée.')).toBeVisible();
    expect(await day.findByText(/Point sur le solde/u)).toBeVisible();
  });
  it('offers on a right click what the buttons do, and no more', async () => {
    const { day } = await open();
    const card = day.getByRole('button', { name: 'Reporter : Fromagerie Durand' }).closest('li')!;
    choice = 'postpone';
    fireEvent.contextMenu(card);
    expect(await screen.findByText(/reportée au 22\/11\/2026/u)).toBeVisible();
    // An automatic send is neither changed nor deleted.
    const off = menu.mock.calls[0]![0].filter((entry) => entry.off).map((entry) => entry.id);
    expect(off).toEqual(expect.arrayContaining(['edit', 'remove']));
    expect(off).not.toContain('open');
  });
  it('notes as done without sending, from the same menu', async () => {
    const { day } = await open();
    choice = 'finish';
    fireEvent.contextMenu(day.getByRole('button', { name: 'Envoyer : Atelier Mistral' }).closest('li')!);
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText(/^Rien n’est envoyé/u)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Marquer comme faite' }));
    expect(await screen.findByText('Relance marquée comme faite.')).toBeVisible();
  });
  it('plans from a right click on a day, never a past one', async () => {
    const { calendar, day } = await open();
    const cell = (date: string) => calendar.querySelector(`[data-date="${date}"]`)!;
    fireEvent.contextMenu(cell('2026-11-18'));
    await waitFor(() => expect(menu).toHaveBeenCalledOnce());
    expect(menu.mock.calls[0]![0].find((entry) => entry.id === 'plan')).toMatchObject({ off: true });
    choice = 'plan';
    fireEvent.contextMenu(cell('2026-11-25'));
    expect(await day.findByLabelText('Date')).toHaveValue('25/11/2026');
  });
  it('is readable by a screen reader', async () => {
    const { calendar } = await open();
    expect(await axeViolations(calendar.closest('main')!)).toEqual([]);
  });
});
