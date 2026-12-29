import { mockApi } from '@legarec/espace/src/testing';
import { setAccount } from '@legarec/espace/src/mocks/state';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../../packages/ui/src/testing';
import type { About, Preferences } from '../native/bridge';
import { asked, forgetNative, say } from '../testing/native';
import { DayWidget, shortEuros } from './DayWidget';

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const widget = windowOf('widget');
  return { getCurrentWebviewWindow: () => widget };
});
const server = mockApi();
const preferences: Preferences = {
  doNotDisturb: false,
  quietUntil: null,
  notices: { ways: {}, sound: true, details: true, later: 10 },
  startup: true,
  lockAfter: 30,
  locksWithComputer: true,
  lockFigures: true,
  widget: true,
  widgetOnTop: true,
  widgetAmounts: false,
};
const about: About = { version: '1.0.12', mac: false, identifier: null, signedIn: true, preferences };
const commands = (command: string) => asked.filter((item) => item.command === command).map((item) => item.args);
beforeEach(() => setAccount('cl'));
afterEach(forgetNative);

describe('the widget (26/12/2026)', () => {
  it('counts without any amount until they are asked for on this computer', async () => {
    const { container } = render(<DayWidget about={about} />);
    const month = within(await screen.findByRole('region', { name: 'Mon équipe' }));
    expect(month.getByText('Débiteurs')).toBeVisible();
    expect(container.textContent).not.toMatch(/€/u);
    await userEvent.click(screen.getByRole('button', { name: 'Montrer les montants' }));
    expect(commands('widget')).toEqual([{ shown: true, onTop: true, amounts: true }]);
    act(() => say('preferences', { ...preferences, widgetAmounts: true }));
    expect(month.getByText('Encours')).toBeVisible();
    expect(container.textContent).toMatch(/€/u);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('opens the page of a figure in the main window, and names no debtor', async () => {
    const { container } = render(<DayWidget about={about} />);
    const todo = within(await screen.findByRole('navigation', { name: 'À traiter' }));
    await userEvent.click(todo.getByRole('button', { name: /Relances du jour/u }));
    expect(commands('open_page')).toEqual([{ page: '/relances' }]);
    expect(container.textContent).not.toMatch(/Bâtiplus|SAS|SARL/u);
  });

  it.each([
    ['ad', 'Le cabinet', true],
    ['cl', 'Mon équipe', true],
    ['hb', 'Mes dossiers', false],
  ])('says whose figures they are, as the API gives them (%s)', async (account, title, validates) => {
    setAccount(account);
    render(<DayWidget about={about} />);
    expect(await screen.findByRole('heading', { name: title })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Dépôts à valider/u }) !== null).toBe(validates);
  });

  it('asks in the background: a widget left open keeps no session alive', async () => {
    const background: (string | null)[] = [];
    server.events.on('request:start', ({ request }) => void background.push(request.headers.get('x-background')));
    render(<DayWidget about={about} />);
    await screen.findByRole('region', { name: 'Mon équipe' });
    expect(background).toEqual(['1', '1']);
  });

  it('says that the figures could not be read', async () => {
    server.use(http.get('*/dashboard', () => HttpResponse.error()));
    render(<DayWidget about={about} />);
    expect(await screen.findByText(/n’ont pas pu être lus/u)).toBeVisible();
  });

  it('counts the large ones and the small ones once each, and opens the search', async () => {
    render(<DayWidget about={about} />);
    const todo = within(await screen.findByRole('navigation', { name: 'À traiter' }));
    expect(todo.getAllByRole('button').map((button) => button.getAttribute('aria-label')?.replace(/ : \d+$/u, ''))).toEqual([
      'Relances du jour',
      'Dépôts à valider',
      'Appels en file',
      'E-mails non lus',
      'SMS non lus',
      'Contentieux',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Rechercher un débiteur' }));
    expect(commands('search')).toHaveLength(1);
  });

  it('closes from its own button', async () => {
    render(<DayWidget about={about} />);
    await userEvent.click(screen.getByRole('button', { name: 'Fermer le widget' }));
    expect(commands('widget')).toEqual([{ shown: false, onTop: true, amounts: false }]);
  });

  it('writes large amounts in few digits', () => {
    expect([842_000, 31_240_000, 131_000_000].map((cents) => shortEuros(cents).replace(/\s/gu, ' '))).toEqual(['8 420 €', '312 k€', '1,3 M€']);
  });
});
