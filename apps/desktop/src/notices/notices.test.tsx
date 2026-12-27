import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { setAccount } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { setNativeHost } from '@legarec/platform';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { use } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopFrame } from '../frame/DesktopFrame';
import type { Notice } from '../native/bridge';
import { answers, asked, forgetNative, say } from '../testing/native';
import { AboutContext, useAbout } from '../frame/about';
import { Quiet } from './NoticeCentre';
import { quietChoices, quietText } from './kinds';
import { NoticeSettings } from './NoticeSettings';

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const main = windowOf('main');
  return { getCurrentWebviewWindow: () => main };
});
mockApi();
const commands = (command: string) => asked.filter((item) => item.command === command).map((item) => item.args);
const paid: Notice = { id: 'n9', kind: 'PAYMENT', title: 'Atelier Mistral a versé 600 €', body: 'Matériaux Delta', page: '/debiteurs/1', reads: ['n9'] };
const emails: Notice = { id: 'emails', kind: 'EMAIL', title: '2 nouveaux e-mails', body: 'Dans la messagerie du cabinet.', page: '/e-mails', reads: [] };
const open = async (path = '/creanciers') => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <HostContext value={{ Frame: DesktopFrame, NoticeSettings, ownIncomingCall: true, quiet: true }}>
        <App />
      </HostContext>
    </MemoryRouter>,
  );
  await screen.findByText(/espace\.legarec\.fr · connecté/u);
};
beforeEach(() => setAccount('cl'));
afterEach(() => {
  forgetNative();
  setNativeHost(null);
});

describe('a notification in the window that is looked at (26/12/2026)', () => {
  it('says its subject, and gives back what is chosen', async () => {
    await open();
    act(() => say('notice', paid));
    const card = screen.getByRole('article', { name: /Paiements : Atelier Mistral/u });
    await userEvent.click(within(card).getByRole('button', { name: 'Plus tard' }));
    expect(card).not.toBeInTheDocument();
    act(() => say('notice', paid));
    await userEvent.click(screen.getByRole('button', { name: 'Marquer comme lue' }));
    act(() => say('notice', paid));
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le dossier' }));
    expect(commands('notice_act')).toEqual(['later', 'read', 'open'].map((what) => ({ id: 'n9', act: what })));
  });
  it('replaces the one of the same subject, and goes when it was read elsewhere', async () => {
    await open();
    act(() => say('notice', { ...emails, title: 'Nouvel e-mail' }));
    act(() => say('notice', emails));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    // Nothing in the bell to mark for a count of e-mails.
    expect(screen.queryByRole('button', { name: 'Marquer comme lue' })).toBeNull();
    act(() => say('notice-gone', 'emails'));
    expect(screen.queryByRole('article')).toBeNull();
  });
  it('closes without a word to the native side: it stays unread', async () => {
    await open();
    act(() => say('notice', paid));
    await userEvent.click(within(screen.getByRole('article')).getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('article')).toBeNull();
    expect(commands('notice_act')).toEqual([]);
  });
});

describe('the notification centre', () => {
  const show = async () => {
    await userEvent.click(await screen.findByRole('button', { name: /^Notifications/u }));
    return screen.findByRole('region', { name: 'Notifications' });
  };
  it('lists them by day, and marks them as read', async () => {
    await open();
    const centre = await show();
    const rows = await within(centre).findAllByRole('listitem');
    expect(within(centre).getByRole('heading', { name: 'Aujourd’hui' })).toBeVisible();
    await userEvent.click(within(centre).getByRole('button', { name: /^Non lues/u }));
    const unread = within(centre).getAllByRole('listitem');
    expect(unread.length).toBeLessThan(rows.length);
    await userEvent.click(within(unread[0]!).getByRole('button', { name: /^Marquer comme lue/u }));
    await waitFor(() => expect(within(centre).getAllByRole('listitem')).toHaveLength(unread.length - 1));
    await userEvent.click(within(centre).getByRole('button', { name: 'Tout marquer comme lu' }));
    expect(await within(centre).findByText('Tout est lu')).toBeVisible();
  });
  it('closes on Escape, and chooses « Ne pas déranger »', async () => {
    await open();
    const centre = await show();
    await userEvent.click(within(centre).getByRole('button', { name: 'Ne pas déranger : 1 heure' }));
    await userEvent.click(within(centre).getByRole('button', { name: 'Ne pas déranger : sans limite' }));
    expect(commands('quiet')).toEqual([
      { on: true, until: expect.any(Number) as number },
      { on: true, until: null },
    ]);
    await userEvent.keyboard('{Escape}');
    expect(centre).not.toBeInTheDocument();
  });
});

describe('the settings of this computer', () => {
  it('keeps a choice for each subject, and says when the system blocks them', async () => {
    answers.notice_allowed = () => false;
    answers.notice_try = () => true;
    await open('/compte?onglet=notifications');
    expect(await screen.findByText('Windows bloque les notifications de Legarec')).toBeVisible();
    await userEvent.selectOptions(await screen.findByLabelText('Paiements'), 'off');
    await userEvent.click(screen.getByRole('switch', { name: 'Afficher les noms et les montants' }));
    const [ways, details] = commands('notice_choices') as { choices: { ways: object; details: boolean } }[];
    expect(ways!.choices.ways).toEqual({ CALL: 'centre', PAYMENT: 'off' });
    expect(details!.choices.details).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Essayer' }));
    expect(await screen.findByText(/^Notification envoyée/u)).toBeVisible();
  });
  it('starts from the latest choices when it opens later', () => {
    const { result } = renderHook(() => use(AboutContext));
    const Root = ({ open: shown }: { open: boolean }) => <AboutContext value={useAbout(result.current)}>{shown && <Quiet />}</AboutContext>;
    const { rerender } = render(<Root open={false} />);
    act(() => say('preferences', { ...result.current.preferences, doNotDisturb: true }));
    rerender(<Root open />);
    expect(screen.getByRole('button', { name: 'Reprendre' })).toBeVisible();
  });
  it('says until when nothing disturbs', () => {
    const now = new Date(2026, 11, 26, 14, 0);
    const [hour, tomorrow, always] = quietChoices(now);
    expect([hour, tomorrow, always].map((choice) => quietText(choice!.until, now))).toEqual([
      'Ne pas déranger jusqu’à 15:00',
      'Ne pas déranger jusqu’à dimanche 08:00',
      'Ne pas déranger',
    ]);
  });
});
