import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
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
import { answers, forgetNative } from '../testing/native';
import { OwnMailbox } from './OwnMailbox';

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
      const of = /^\/(?:\w+\/)?emails\/([^/]+)\/read$/u.exec(path)?.[1];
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
    <MemoryRouter initialEntries={['/e-mails']}>
      <HostContext value={{ Frame: DesktopFrame, quiet: true, OwnMailbox, ownUnread: 3 }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  );
  const list = await screen.findByRole('region', { name: 'Liste des e-mails' }, { timeout: 5000 });
  const rows = () =>
    within(list)
      .getAllByRole('button')
      .filter((item) => item.dataset.id);
  await waitFor(() => expect(rows().length).toBeGreaterThan(3));
  return { container, rows };
};
const pane = () => within(screen.getByRole('article'));
const title = () => pane().getByRole('heading', { level: 2 }).textContent;
const answer = () => screen.queryByRole('textbox', { name: 'Votre réponse' });

describe('the e-mails of the application (27/12/2026)', () => {
  it('writes the answer under the message, on demand, and keeps it from one message to the next', async () => {
    const { rows } = await open();
    const at = rows().findIndex((item) => !!item.textContent);
    await userEvent.click(rows()[at]!);
    expect(answer()).toBeNull();
    await userEvent.keyboard('r');
    await waitFor(() => expect(answer()).toHaveFocus());
    await userEvent.keyboard('Bonjour');
    expect(pane().getByRole('region', { name: 'Message' })).toBeVisible();
    await userEvent.click(rows()[at + 1]!);
    expect(answer()).toBeNull();
    await userEvent.click(rows()[at]!);
    expect(answer()).toHaveTextContent('Bonjour');
    await userEvent.click(screen.getByRole('button', { name: 'Réduire la réponse' }));
    expect(answer()).toBeNull();
    await userEvent.click(pane().getByRole('button', { name: /^Répondre/ }));
    expect(answer()).toHaveTextContent('Bonjour');
  });
  it('shows each message as the arrows pass, and reads the one they stop on', async () => {
    const { rows } = await open();
    const from = rows().findIndex((item, at) => at > 0 && item.textContent?.includes('(non lu)')) - 1;
    expect(from).toBeGreaterThanOrEqual(0);
    rows()[from]!.focus();
    await userEvent.keyboard('{ArrowDown}');
    const { id } = rows()[from + 1]!.dataset;
    expect(rows()[from + 1]).toHaveAttribute('aria-current', 'true');
    expect(rows()[from + 1]!.textContent).toContain(title());
    expect(read).not.toContain(id);
    await waitFor(() => expect(read).toContain(id), { timeout: 3000 });
  });
  it('keeps in « Non lus » the message being read', async () => {
    const { rows } = await open();
    await userEvent.click(screen.getByRole('tab', { name: /^Non lus/ }));
    const row = rows()[1]!;
    const { id } = row.dataset;
    await userEvent.click(row);
    await waitFor(() => expect(rows().find((item) => item.dataset.id === id)?.textContent).not.toContain('(non lu)'));
    expect(rows().find((item) => item.dataset.id === id)).toHaveAttribute('aria-current', 'true');
    await userEvent.click(rows().find((item) => item.dataset.id !== id)!);
    await waitFor(() => expect(rows().some((item) => item.dataset.id === id)).toBe(false));
  });
  it('gives by a right click what is possible on a message', async () => {
    const { rows } = await open();
    choice = 'reply';
    const row = rows()[0]!;
    fireEvent.contextMenu(row);
    await waitFor(() => expect(answer()).toBeVisible());
    expect(menu.mock.calls[0]![0].map((entry) => entry.label).filter(Boolean)).toEqual(['Répondre', 'Transférer', 'Archiver', 'Voir le dossier du débiteur']);
    choice = 'archive';
    fireEvent.contextMenu(row);
    expect(await screen.findByText('Message archivé.')).toBeVisible();
  });
  it('holds the mailbox of the firm and one’s own in the same column', async () => {
    answers.mail_accounts = () => [
      { address: 'moi@exemple.fr', firstName: 'Camille', lastName: 'LAURENT', imap: 'i', smtp: 's', signature: '', signReplies: false, card: null },
    ];
    answers.mail_page = () => ({ total: 0, rows: [] });
    await open();
    expect(screen.queryByRole('tab', { name: /^Mes messageries/ })).toBeNull();
    const folders = within(screen.getByRole('navigation', { name: 'Dossiers de messagerie' }));
    await userEvent.click(folders.getByRole('button', { name: 'Brouillons' }));
    expect(await screen.findByRole('region', { name: 'Brouillons' })).toBeVisible();
    await userEvent.click(folders.getByRole('button', { name: /^Mes messageries/ }));
    const places = within(await screen.findByRole('navigation', { name: 'Messageries' }));
    expect(places.getByRole('button', { name: 'moi@exemple.fr' })).toHaveAttribute('aria-current', 'true');
    await userEvent.click(places.getByRole('button', { name: /^Messagerie du cabinet/ }));
    expect(await screen.findByRole('region', { name: 'Brouillons' })).toBeVisible();
  });
  it('puts the messages under their day, each with its hour of yesterday, the subject whole for who asks', async () => {
    const { rows } = await open();
    const list = within(screen.getByRole('region', { name: 'Liste des e-mails' }));
    expect(list.getAllByRole('heading', { level: 3 }).map((day) => day.textContent)).toEqual(['Aujourd’hui', 'Hier', 'Plus ancien']);
    const yesterday = rows().find((row) => row.textContent?.includes('17:20'))!;
    expect(yesterday).toHaveTextContent('Bâtiplus SAS');
    expect(yesterday).not.toHaveTextContent('Hier');
    expect(within(yesterday).getByTitle('Message de l’espace paiement')).toBeVisible();
  });
  it('is readable by a screen reader', async () => {
    const { container } = await open();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.keyboard('r');
    await waitFor(() => expect(answer()).toBeVisible());
    expect(await axeViolations(container)).toEqual([]);
  });
});
