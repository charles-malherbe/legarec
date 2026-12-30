import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { numberOf } from '@legarec/espace/src/features/sms/SmsPane';
import { resetMessages } from '@legarec/espace/src/mocks/routes/messages';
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

let choice: string | null = null;
const menu = vi.fn<(entries: MenuEntry[]) => Promise<string | null>>(() => Promise.resolve(choice));
/** The conversations read, as the API was told. */
let read: string[] = [];
beforeEach(() => {
  choice = null;
  read = [];
  menu.mockClear();
  setNativeHost({
    send: (path: string, init: RequestInit) => {
      const of = /^\/(?:\w+\/)?sms\/([^/]+)\/read$/u.exec(path)?.[1];
      if (of) read.push(of);
      return fetch(`/api${path}`, init);
    },
    menu,
    portalOrigin: 'https://espace.legarec.fr',
  } as unknown as NativeHost);
});
afterEach(() => {
  resetMessages();
  forgetNative();
  setNativeHost(null);
});
const open = async () => {
  setAccount('cl');
  const { container } = render(
    <MemoryRouter initialEntries={['/sms']}>
      <HostContext value={{ Frame: DesktopFrame, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  );
  const list = await screen.findByRole('list', { name: 'Liste des conversations' }, { timeout: 5000 });
  return { container, rows: () => within(list).getAllByRole('button') };
};
const pane = () => within(screen.getByRole('region', { name: 'Conversation' }));
const answer = () => screen.getByRole('textbox', { name: 'Votre SMS' });

describe('the SMS of the application (27/12/2026)', () => {
  it('keeps what is being written from one conversation to the next', async () => {
    const { rows } = await open();
    await userEvent.keyboard('r');
    await waitFor(() => expect(answer()).toHaveFocus());
    await userEvent.keyboard('Bonjour');
    await userEvent.click(rows()[1]!);
    expect(answer()).toHaveValue('');
    await userEvent.click(rows()[0]!);
    expect(answer()).toHaveValue('Bonjour');
  });
  it('shows each conversation as the arrows pass, and reads the one they stop on', async () => {
    const { rows } = await open();
    rows()[0]!.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(rows()[1]).toHaveAttribute('aria-current', 'true');
    expect(pane().getByRole('heading', { name: 'Julie Mercier' })).toBeVisible();
    expect(read).toEqual([]);
    await waitFor(() => expect(read).toEqual([rows()[1]!.dataset.id]), { timeout: 3000 });
  });
  it('fills the answer with a quick text, and asks before it leaves', async () => {
    await open();
    await userEvent.click(pane().getByRole('combobox', { name: 'Réponse rapide' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Demander un rappel' }));
    expect(answer()).toHaveValue('Pouvez-vous nous rappeler au 01 87 88 02 98 (lun-ven 9h-19h) ? Merci.');
    await userEvent.click(answer());
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByRole('alertdialog', { name: /^Envoyer ce SMS à M\. Marc Durand/ })).toBeVisible();
  });
  it('gives by a right click what is possible, and opens the plan on the case itself', async () => {
    const { rows } = await open();
    choice = 'plan';
    fireEvent.contextMenu(rows()[0]!);
    expect(menu.mock.calls[0]![0].map((entry) => entry.label).filter(Boolean)).toEqual([
      'Répondre',
      'Appeler',
      'Proposer un échéancier',
      'Voir le dossier du débiteur',
    ]);
    expect(await screen.findByRole('dialog', { name: /échéancier/i }, { timeout: 5000 })).toBeVisible();
  });
  it('finds the number that wrote among those of the case, or none', () => {
    expect(numberOf('06 12 •• •• 48', ['0140000048', '06 12 34 56 48'])).toBe('06 12 34 56 48');
    expect(numberOf('06 12 •• •• 48', ['0140000048'])).toBeUndefined();
    expect(numberOf('+336 •• •• 48', ['0612345648'])).toBeUndefined();
  });
  it('is readable by a screen reader', async () => {
    const { container } = await open();
    expect(await axeViolations(container)).toEqual([]);
  });
});
