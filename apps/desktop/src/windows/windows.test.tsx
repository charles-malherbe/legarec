import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { LOW_VISION_PRESET } from '@legarec/contracts';
import { currentSession, setAccount, state } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { axeViolations } from '../../../../packages/ui/src/testing';
import { copySecret, setNativeHost, startCall } from '@legarec/platform';
import { AffichageCompact } from '@legarec/ui';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter, MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountWindow } from '../account/AccountWindow';
import { DebtorsWindow } from '../debtors/DebtorsWindow';
import { DesktopFrame } from '../frame/DesktopFrame';
import type { Goal } from '../native/bridge';
import { LockFigures } from '../frame/LockFigures';
import { LockSettings } from '../frame/LockSettings';
import { StatusBar } from '../frame/StatusBar';
import { WindowControls } from '../frame/WindowControls';
import { installHost } from '../native/host';
import { answerOf, answers, asked, forgetNative, say } from '../testing/native';
import { CallWindow } from './CallWindow';
import { QuickSearch } from './QuickSearch';
import { UpdateWindow } from './UpdateWindow';

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const main = windowOf('main');
  return { getCurrentWebviewWindow: () => main };
});
mockApi();
const goal = (page: string | undefined, letter: Goal['letter'] = null) => (page ? { page, letter } : null);
/** A menu, a notification or a link asks for a page: it waits on the native side until the window takes it. */
const lead = (page: string, letter?: Goal['letter']) => {
  const pages = [page];
  answers.take_page = () => goal(pages.shift(), letter);
  act(() => say('go'));
};
const commands = (command: string) => asked.filter((item) => item.command === command).map((item) => item.args);
beforeEach(() => setAccount('cl'));
afterEach(() => {
  forgetNative();
  setNativeHost(null);
});

const openApplication = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <HostContext value={{ Frame: DesktopFrame, Debtors: DebtorsWindow, Account: AccountWindow, LockFigures, ownIncomingCall: true, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  );

describe('the lock of the application (26/12/2026)', () => {
  const locks = () => screen.findByRole('heading', { name: /verrouillé/u });
  afterEach(() => state.unlockCodes.clear());
  it('locks with the computer, once a code is set', async () => {
    state.unlockCodes.set(currentSession()!.userId, '2580');
    openApplication('/debiteurs');
    await screen.findByText(/api\.legarec\.fr · connecté/u);
    act(() => say('lock'));
    expect(await locks()).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
    // Nothing was read before the lock: no numbers rather than zeros.
    expect(screen.queryByRole('region', { name: 'À traiter à votre retour' })).toBeNull();
  });
  it('counts what waits over the lock screen, in numbers alone (27/12/2026)', async () => {
    state.unlockCodes.set(currentSession()!.userId, '2580');
    const at = Date.parse('2026-12-27T10:05:00Z') / 1000;
    answers.locked_day = () => ({ remindersToday: 7, callQueue: 1240, unreadEmails: 3, unreadSms: 0, litigationUrgent: 1, at });
    openApplication('/debiteurs');
    await screen.findByText(/api\.legarec\.fr · connecté/u);
    act(() => say('lock'));
    const waiting = await screen.findByRole('region', { name: 'À traiter à votre retour' });
    const lines = within(waiting).getAllByRole('listitem');
    expect(lines.map((line) => line.textContent.replace(/\s/gu, ' '))).toEqual([
      '7Relances du jour',
      '1 240Appels en file',
      '3E-mails non lus',
      '0SMS non lus',
      '1Contentieux',
    ]);
    expect(waiting).toHaveTextContent(/Relevé à 11\sh\s05/u);
    // The code comes first for the keyboard, and nothing here leads anywhere.
    expect(within(waiting).queryByRole('button')).toBeNull();
    expect(screen.getByLabelText('Chiffre 1 du code de verrouillage')).toHaveFocus();
    expect(await axeViolations(document.body)).toEqual([]);
  });
  it('locks by Ctrl + L', async () => {
    state.unlockCodes.set(currentSession()!.userId, '2580');
    openApplication('/debiteurs');
    await screen.findByText(/api\.legarec\.fr · connecté/u);
    await userEvent.keyboard('{Control>}l{/Control}');
    expect(await locks()).toBeVisible();
  });
  it('never signs out with the computer when no code is set, and leads to its choice when asked', async () => {
    openApplication('/debiteurs');
    await screen.findByText(/api\.legarec\.fr · connecté/u);
    act(() => say('lock'));
    expect(screen.getByText(/api\.legarec\.fr · connecté/u)).toBeVisible();
    act(() => say('do', 'lock'));
    expect(commands('open_page')).toEqual([{ page: '/compte?onglet=securite' }]);
  });
  it('is set on this computer, once a code can open it again', async () => {
    const { rerender } = render(<LockSettings code={false} />);
    expect(screen.getByRole('switch', { name: /en même temps que l’ordinateur/u })).toBeDisabled();
    rerender(<LockSettings code />);
    await userEvent.click(screen.getByRole('switch', { name: /en même temps que l’ordinateur/u }));
    expect(commands('lock_after')).toEqual([{ minutes: 30, withComputer: false, figures: true }]);
    // Windows may be locked without a code: the numbers have their own choice.
    rerender(<LockSettings code={false} />);
    await userEvent.click(screen.getByRole('switch', { name: /chiffres du jour/u }));
    expect(commands('lock_after').at(-1)).toEqual({ minutes: 30, withComputer: true, figures: false });
  });
});

describe('the main window', () => {
  it('shows the debtor chosen beside the list, and opens it in its own window', async () => {
    openApplication('/debiteurs');
    const pane = await screen.findByRole('complementary', { name: 'Dossier sélectionné' });
    expect(within(pane).getByRole('heading', { name: 'Bâtiplus SAS' })).toBeVisible();
    // Nobody has chosen it: the case itself is not read.
    expect(within(pane).queryByText('Dernier échange')).toBeNull();
    await userEvent.click(await screen.findByRole('link', { name: 'Groupe Hélio' }));
    expect(await within(pane).findByRole('heading', { name: 'Groupe Hélio' })).toBeVisible();
    expect(await within(pane).findByText('Dernier échange')).toBeVisible();
    await userEvent.click(within(pane).getByRole('button', { name: 'Ouvrir le dossier dans sa propre fenêtre' }));
    expect(commands('open_case')).toHaveLength(1);
  });
  it('goes back and forth from the title bar, only where there is a page to reach', async () => {
    // The pages before and after are those of the window itself.
    window.history.replaceState(null, '', '/debiteurs');
    render(
      <BrowserRouter>
        <HostContext value={{ Frame: DesktopFrame, Debtors: DebtorsWindow, Account: AccountWindow, ownIncomingCall: true, quiet: true }}>
          <AffichageCompact value>
            <App />
          </AffichageCompact>
        </HostContext>
      </BrowserRouter>,
    );
    const bar = within(await screen.findByRole('banner'));
    const [back, forward] = [await bar.findByRole('button', { name: 'Page précédente' }), bar.getByRole('button', { name: 'Page suivante' })];
    expect(back).toBeDisabled();
    expect(forward).toBeDisabled();
    const menu = within(screen.getByRole('navigation', { name: 'Navigation principale' }));
    await userEvent.click(menu.getByRole('link', { name: /^Échéanciers/ }));
    await waitFor(() => expect(window.location.pathname).toBe('/echeanciers'));
    expect(within(bar.getByRole('navigation', { name: "Fil d'Ariane" })).getByText('Échéanciers')).toHaveAttribute('aria-current', 'page');
    await userEvent.click(back);
    await waitFor(() => expect(window.location.pathname).toBe('/debiteurs'));
    await waitFor(() => expect(forward).toBeEnabled());
    await userEvent.click(forward);
    // The address changes first, the buttons with the page.
    await waitFor(() => expect(forward).toBeDisabled());
    expect(window.location.pathname).toBe('/echeanciers');
    expect(back).toBeEnabled();
  });
  it('says where one is in the menu, on the name of the group once it is closed (27/12/2026)', async () => {
    openApplication('/debiteurs');
    const menu = within(await screen.findByRole('navigation', { name: 'Navigation principale' }));
    const current = () => [...menu.getAllByRole('link'), ...menu.getAllByRole('button')].filter((entry) => entry.hasAttribute('aria-current'));
    expect(current()).toEqual([menu.getByRole('link', { name: 'Débiteurs' })]);
    await userEvent.click(menu.getByRole('button', { name: 'Recouvrement' }));
    expect(current()).toEqual([menu.getByRole('button', { name: 'Recouvrement' })]);
    await userEvent.click(menu.getByRole('button', { name: 'Recouvrement' }));
    expect(current()).toEqual([menu.getByRole('link', { name: 'Débiteurs' })]);
  });
  it('folds its menu to the icons, from the title bar or by Ctrl + B, and moves in it with the arrows', async () => {
    openApplication('/debiteurs');
    const menu = within(await screen.findByRole('navigation', { name: 'Navigation principale' }));
    // The same entries in the same order as in the web application.
    expect(menu.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/',
      '/rapports',
      '/debiteurs',
      '/relances',
      '/appels',
      '/echeanciers',
      '/contentieux',
      '/e-mails',
      '/sms',
      '/documents/rediger',
      '/documents/courriers',
      '/documents',
      '/facturation',
      '/tresorerie',
      '/parametres',
    ]);
    menu.getByRole('link', { name: /^Débiteurs/ }).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(menu.getByRole('link', { name: /^Relances/ })).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(menu.getByRole('link', { name: 'Paramètres' })).toHaveFocus();
    // A group closes on its title, never the one of the page shown at the next page.
    await userEvent.click(menu.getByRole('button', { name: 'Finances' }));
    expect(menu.queryByRole('link', { name: 'Trésorerie' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Réduire le menu' }));
    expect(menu.queryByRole('button', { name: 'Finances' })).toBeNull();
    // Folded, every icon says its name and its number.
    expect(menu.getByRole('link', { name: 'Trésorerie' })).toBeVisible();
    expect(menu.getByRole('link', { name: /^E-mails, \d+ e-mails non lus$/ })).toBeVisible();
    await userEvent.keyboard('{Control>}b{/Control}');
    expect(await screen.findByRole('button', { name: 'Réduire le menu' })).toHaveAttribute('aria-expanded', 'true');
    expect(await axeViolations(document.body)).toEqual([]);
  });
  it('says the state of the link, of the extension and « Ne pas déranger »', async () => {
    openApplication('/debiteurs');
    expect(await screen.findByText(/api\.legarec\.fr · connecté/u)).toBeVisible();
    expect(screen.getByText(/3CX · poste \d+ · disponible/u)).toBeVisible();
    act(() => say('preferences', { doNotDisturb: true, startup: false }));
    expect(screen.getByText(/ne pas déranger/u)).toBeVisible();
  });
  it('goes where a notification or a menu leads', async () => {
    openApplication('/debiteurs');
    await screen.findByRole('heading', { level: 1, name: 'Débiteurs' });
    lead('/creanciers');
    expect(await screen.findByRole('heading', { level: 1, name: 'Créanciers' })).toBeVisible();
    act(() => say('do', 'search'));
    expect(await screen.findByRole('dialog')).toBeVisible();
  });
});

describe('a link that starts the application', () => {
  it('opens its page once the window is there to show it', async () => {
    const pages = ['/creanciers'];
    answers.take_page = () => goal(pages.shift());
    openApplication('/debiteurs');
    expect(await screen.findByRole('heading', { level: 1, name: 'Créanciers' })).toBeVisible();
  });
});

describe('the pages of the application', () => {
  const width = window.innerWidth;
  afterEach(() => {
    window.innerWidth = width;
  });
  it('keeps what waits on one line above the calendar, opened on demand', async () => {
    openApplication('/relances');
    await userEvent.click(await screen.findByRole('button', { name: 'Vérifier' }));
    expect(screen.getByRole('button', { name: 'Masquer' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Voir les limites' })).toHaveAttribute('href', '/parametres/relances');
  });
  it('opens the case itself when the window has no room for the pane', async () => {
    window.innerWidth = 900;
    openApplication('/debiteurs');
    await userEvent.click(await screen.findByRole('link', { name: 'Groupe Hélio' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Groupe Hélio' })).toBeVisible();
  });
  it('groups the filters of the payment plans', async () => {
    openApplication('/echeanciers');
    await userEvent.click(await screen.findByRole('button', { name: 'Filtres' }));
    expect(within(screen.getByRole('dialog', { name: 'Filtres' })).getByRole('combobox', { name: 'Gestionnaire' })).toBeVisible();
  });
});

describe('the button « Agrandir » on Windows 11', () => {
  it('is known by the system, which says what the mouse does there', () => {
    render(<WindowControls mac={false} />);
    expect(commands('place_maximize')[0]).toEqual({ place: [0, 0, 0, 0] });
    act(() => say('maximize', 'hover'));
    expect(screen.getByRole('button', { name: 'Agrandir' })).toHaveAttribute('data-mouse', 'hover');
    act(() => say('maximize', ''));
    expect(screen.getByRole('button', { name: 'Agrandir' })).not.toHaveAttribute('data-mouse');
  });
  it('is not in the main window, which has one size: it is reduced and closed only (26/12/2026)', () => {
    render(<WindowControls mac={false} whole />);
    expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Réduire', 'Fermer']);
    expect(document.querySelector('[data-tauri-drag-region]')).toBeNull();
    expect(commands('place_maximize')).toHaveLength(0);
  });
  it('is that of macOS on a Mac', () => {
    render(<WindowControls mac />);
    expect(commands('place_maximize')).toHaveLength(0);
  });
});

describe('the keys of a software, on Windows', () => {
  it('go back and forth, open the preferences and close the window', async () => {
    openApplication('/debiteurs');
    await screen.findByRole('heading', { level: 1, name: 'Débiteurs' });
    lead('/creanciers');
    await screen.findByRole('heading', { level: 1, name: 'Créanciers' });
    await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}');
    expect(await screen.findByRole('heading', { level: 1, name: 'Débiteurs' })).toBeVisible();
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expect(await screen.findByRole('heading', { level: 1, name: 'Créanciers' })).toBeVisible();
    await userEvent.keyboard('{Control>},{/Control}');
    expect(commands('open_page')).toEqual([{ page: '/compte?onglet=preferences' }]);
    await userEvent.keyboard('{Control>}w{/Control}');
    expect(commands('close')).toHaveLength(1);
  });
});

describe('the sign-in', () => {
  it('has nothing of a site: no presentation, no other portal, no legal foot', async () => {
    setAccount('none');
    installHost();
    answers.request = () => answerOf(401, { code: 'UNAUTHENTICATED' });
    openApplication('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Connexion à l’espace Legarec' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Aide à la connexion' })).toBeVisible();
    expect(screen.queryByText(/partenaires\.legarec\.fr/u)).toBeNull();
    expect(screen.queryByText('Appels, relances et dossiers, au même endroit.')).toBeNull();
    expect(screen.queryByText('Mentions légales')).toBeNull();
    expect(screen.queryByText(/Vous avez reçu une invitation/u)).toBeNull();
    // The time and the date belong to the lock screen.
    expect(document.querySelector('time')).toBeNull();
  });
  const signedOut = (path: string, known: string | null = null) => {
    setAccount('none');
    installHost(known);
    answers.request = (body, options) => {
      const route = options!.headers['x-path'];
      sent.push([route!, body]);
      if (route === '/auth/login') return answerOf(401, { code: 'INVALID_CREDENTIALS', attemptsLeft: 4 });
      return route === '/auth/forgot-password' ? answerOf(204) : answerOf(401, { code: 'UNAUTHENTICATED' });
    };
    openApplication(path);
  };
  let sent: [string, unknown][] = [];
  beforeEach(() => {
    sent = [];
  });
  it('offers neither « Mode malvoyant » nor a theme, and puts the keyboard in the first empty field', async () => {
    signedOut('/connexion');
    expect(await screen.findByLabelText('Identifiant')).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Mode malvoyant' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mode sombre' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Rester connecté' })).not.toBeChecked();
  });
  it('proposes whoever chose « Rester connecté », and keeps nothing of a refused sign-in', async () => {
    signedOut('/connexion', 'camille.laurent');
    // Shown, not typed again: only the password is asked.
    expect(await screen.findByRole('group', { name: 'Identifiant' })).toHaveTextContent('CLcamille.laurent');
    expect(screen.getByRole('checkbox', { name: 'Rester connecté' })).toBeChecked();
    expect(screen.getByLabelText('Mot de passe')).toHaveFocus();
    await userEvent.keyboard('faux{Enter}');
    expect(await screen.findByText(/Il vous reste 4 tentatives/u)).toBeVisible();
    expect(commands('keep_identifier')).toEqual([]);
    // Refused: the password is selected, ready to be typed again.
    const password = screen.getByLabelText<HTMLInputElement>('Mot de passe');
    expect(password).toHaveFocus();
    expect([password.selectionStart, password.selectionEnd]).toEqual([0, 4]);
    expect(await axeViolations(document.body)).toEqual([]);
    // Someone else on this computer.
    await userEvent.click(screen.getByRole('button', { name: 'Changer d’identifiant' }));
    expect(screen.getByLabelText('Identifiant')).toHaveFocus();
    expect(screen.getByLabelText('Identifiant')).toHaveValue('');
    expect(screen.queryByText(/Il vous reste/u)).toBeNull();
  });
  it('keeps the « Identifiant » with « Rester connecté », and forgets it without', async () => {
    signedOut('/connexion');
    answers.request = () => answerOf(200, { status: 'TWO_FACTOR', methods: ['TOTP'] });
    await userEvent.type(await screen.findByLabelText('Identifiant'), 'camille.laurent');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'un-mot-de-passe');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Rester connecté' }));
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Retour' }));
    expect(commands('keep_identifier')).toEqual([{ identifier: 'camille.laurent' }]);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Rester connecté' }));
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    await screen.findByRole('heading', { name: 'Vérification en deux étapes' });
    expect(commands('keep_identifier')).toEqual([{ identifier: 'camille.laurent' }, { identifier: null }]);
  });
  it('says what to do once the link is sent, and takes the « Identifiant » from a screen to the next', async () => {
    signedOut('/connexion');
    await userEvent.type(await screen.findByLabelText('Identifiant'), 'camille.laurent');
    await userEvent.click(screen.getByRole('link', { name: 'Mot de passe oublié ?' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Mot de passe oublié' })).toBeVisible();
    expect(screen.getByLabelText(/^Identifiant/u)).toHaveValue('camille.laurent');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Consultez votre messagerie' })).toHaveFocus();
    expect(sent.filter(([route]) => route === '/auth/forgot-password')).toHaveLength(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('button', { name: /^Renvoyer le lien dans \d+ s$/u })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Corriger l’identifiant' }));
    expect(screen.getByLabelText(/^Identifiant/u)).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Revenir à la connexion' }));
    expect(await screen.findByLabelText('Identifiant')).toHaveValue('camille.laurent');
    expect(screen.getByLabelText('Mot de passe')).toHaveFocus();
  });
});

describe('the display, once signed in', () => {
  const open = async (path: string) => {
    installHost();
    // The screens of the portal, over its simulated API, as a browser would ask it.
    answers.request = async (body, options) => {
      const { 'x-path': route, 'x-method': method, 'x-kind': kind } = options!.headers;
      const response = await fetch(`/api${route}`, { method, ...(method !== 'GET' && { body, headers: { 'content-type': kind! } }) });
      const text = await response.text();
      return answerOf(response.status, text ? JSON.parse(text) : null);
    };
    openApplication(path);
  };
  it('has the theme, without « Mode malvoyant », and leaves the one of the profile as it is', async () => {
    const { userId } = currentSession()!;
    const mine = { ...currentSession()!.preferences, theme: 'light' as const, display: LOW_VISION_PRESET, displayChosen: true };
    state.preferences.set(userId, mine);
    await open('/compte?onglet=preferences');
    const theme = within(await screen.findByRole('radiogroup', { name: 'Thème' }));
    expect(screen.queryByText('Mode malvoyant')).toBeNull();
    expect(document.documentElement.dataset.textSize).toBe('100');
    await userEvent.click(theme.getByRole('radio', { name: 'Sombre' }));
    await waitFor(() => expect(state.preferences.get(userId)).toMatchObject({ theme: 'dark', display: LOW_VISION_PRESET }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    await userEvent.click(screen.getByRole('button', { name: /^Compte de/u }));
    expect(within(screen.getByRole('region', { name: 'Compte' })).getByRole('radiogroup', { name: 'Thème' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Mode malvoyant/u })).toBeNull();
  });
});

describe('the quick search', () => {
  it('finds a debtor and opens it in the main window', async () => {
    render(<QuickSearch mac={false} />);
    expect(screen.getByText(/Ctrl \+ Alt \+ L ouvre cette recherche/u)).toBeVisible();
    await userEvent.type(screen.getByRole('combobox', { name: 'Rechercher un débiteur' }), 'bati');
    expect(await screen.findByRole('option', { name: /Bâtiplus SAS/u })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Enter}');
    expect(commands('open_page')).toEqual([{ page: expect.stringMatching(/^\/debiteurs\//u) }]);
    // Opened again, nothing of the last search is left.
    act(() => say('shown'));
    expect(screen.queryByRole('option')).toBeNull();
  });
  it('says that nothing was found, and leaves with Échap', async () => {
    render(<QuickSearch mac />);
    await userEvent.type(screen.getByRole('combobox'), 'zzzz');
    expect(await screen.findByText('Aucun débiteur ne correspond. Essayez un nom ou un SIRET.')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(commands('dismiss')).toHaveLength(1);
  });
});

describe('the window of a call', () => {
  const call = { caseId: '1', name: 'Julien Ferrand', company: 'Bâtiplus SAS', phone: '0472184590', reference: 'LGR-1', creditor: 'Delta', last: '' };
  it('rings, is answered, then waits for the announcement before a result', async () => {
    render(<CallWindow />);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    act(() => say('call', call));
    expect(await screen.findByRole('alertdialog', { name: 'Bâtiplus SAS' })).toHaveTextContent('Appel entrant');
    await userEvent.click(screen.getByRole('button', { name: 'Décrocher' }));
    expect(commands('take_call')).toEqual([{ answered: true }]);
    await userEvent.click(screen.getByRole('button', { name: 'Raccrocher' }));
    expect(screen.getByRole('button', { name: /^Absent/u })).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /Annonce de l’enregistrement/u }));
    expect(screen.getByRole('button', { name: /^Absent/u })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Noter dans le dossier' }));
    expect(commands('open_page')).toEqual([{ page: '/debiteurs/1' }]);
    expect(commands('end_call')).toHaveLength(1);
  });
  it('is declined', async () => {
    answers.current_call = () => call;
    render(<CallWindow />);
    await userEvent.click(await screen.findByRole('button', { name: 'Refuser' }));
    expect(commands('take_call')).toEqual([{ answered: false }]);
  });
});

describe('the calls with the 3CX of this computer', () => {
  const told = {
    caseId: '1',
    name: 'Julien Ferrand',
    company: 'Bâtiplus SAS',
    phone: '04 72 18 45 90',
    reference: 'LGR-1',
    creditor: 'Delta',
    last: 'Aucun échange',
  };
  beforeEach(() => installHost());

  it('opens the case of a number that rings, answered in 3CX', async () => {
    answers.current_call = () => ({ ...told, source: 'extension' });
    render(<CallWindow />);
    expect(await screen.findByRole('alertdialog', { name: 'Bâtiplus SAS' })).toHaveTextContent('Décrochez dans 3CX');
    expect(screen.queryByRole('button', { name: 'Décrocher' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le dossier' }));
    expect(commands('open_page')).toEqual([{ page: '/debiteurs/1' }]);
    expect(commands('take_call')).toEqual([{ answered: true }]);
    await userEvent.click(screen.getByRole('button', { name: 'Appel terminé' }));
    expect(screen.getByRole('button', { name: /^Promesse/u })).toBeEnabled();
  });
  it('leaves a call alone without telling 3CX anything', async () => {
    answers.current_call = () => ({ ...told, source: 'extension' });
    render(<CallWindow />);
    await userEvent.click(await screen.findByRole('button', { name: 'Ignorer' }));
    expect(commands('take_call')).toHaveLength(0);
    expect(commands('end_call')).toHaveLength(1);
  });
  it('says a number that no case has, and looks for it', async () => {
    answers.current_call = () => ({ ...told, caseId: '', company: '', name: '', phone: '+33612345678', source: 'extension' });
    render(<CallWindow />);
    expect(await screen.findByRole('alertdialog', { name: '06 12 34 56 78' })).toHaveTextContent('Aucun dossier ne porte ce numéro.');
    await userEvent.click(screen.getByRole('button', { name: 'Rechercher' }));
    expect(commands('search')).toHaveLength(1);
  });
  it('follows a call placed from a case, from its first second', async () => {
    answers.current_call = () => ({ ...told, source: 'placed' });
    answers.request = () => answerOf(204);
    render(<CallWindow />);
    expect(await screen.findByRole('alertdialog', { name: 'Bâtiplus SAS' })).toHaveTextContent('Appel sortant');
    await userEvent.click(screen.getByRole('button', { name: 'Appel terminé' }));
    // Nobody answered: nothing could be announced. A wrong number did answer.
    expect(screen.getByRole('button', { name: /^Mauvais numéro/u })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /^Pas de réponse/u }));
    await waitFor(() => expect(commands('end_call')).toHaveLength(1));
  });
  it('notes any result from its own window, by its key, and sends nothing', async () => {
    const sent: unknown[] = [];
    answers.current_call = () => ({ ...told, source: 'placed' });
    answers.request = (body: Uint8Array, options) => {
      if (!options?.headers['x-path']?.endsWith('/qualification')) return answerOf(204);
      sent.push(JSON.parse(new TextDecoder().decode(body)));
      return answerOf(204);
    };
    render(<CallWindow />);
    await userEvent.click(await screen.findByRole('button', { name: 'Appel terminé' }));
    await userEvent.keyboard('3');
    const sheet = within(await screen.findByRole('form', { name: 'Rappel demandé' }));
    expect(sheet.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /Annonce de l’enregistrement/u }));
    // A figure typed in the notes chooses no other result.
    await userEvent.type(sheet.getByRole('textbox', { name: "Notes d'appel" }), 'Après 14 h');
    await userEvent.click(sheet.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(commands('end_call')).toHaveLength(1));
    expect(sent).toEqual([expect.objectContaining({ outcome: 'CALLBACK', recall: 'tomorrow', notes: 'Après 14 h', announced: true, sendRecap: false })]);
  });
  it('notes a promise with the invoices of the case, and keeps what is typed when it is refused', async () => {
    let status = 500;
    answers.current_call = () => ({ ...told, caseId: 'demo', source: 'placed' });
    answers.request = async (_: Uint8Array, options) => {
      const path = options?.headers['x-path'] ?? '';
      if (path === '/cases/demo') return answerOf(200, await (await fetch('/api/cases/demo')).json());
      return answerOf(path.endsWith('/qualification') ? status : 204);
    };
    render(<CallWindow />);
    await userEvent.click(await screen.findByRole('button', { name: 'Appel terminé' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Annonce de l’enregistrement/u }));
    await userEvent.click(screen.getByRole('button', { name: /^Promesse/u }));
    const amount = await screen.findByRole('textbox', { name: /Montant promis/u });
    expect(within(screen.getByRole('group', { name: 'Factures concernées' })).getAllByRole('checkbox', { checked: true })).toHaveLength(1);
    await userEvent.clear(amount);
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
    await userEvent.type(amount, '500');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('n’a pas été enregistré');
    expect(amount).toHaveValue('500');
    status = 204;
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(commands('end_call')).toHaveLength(1));
  });
  it('gives the number and its case to the native side', () => {
    const from = { caseId: '1', name: 'Julien Ferrand', company: 'Bâtiplus SAS', reference: 'LGR-1', creditor: 'Delta' };
    startCall('04 72 18 45 90', from);
    startCall('0612345678');
    expect(commands('dial')).toEqual([
      { phone: '+33472184590', call: { ...from, phone: '04 72 18 45 90', last: '', source: 'placed' } },
      { phone: '+33612345678', call: null },
    ]);
  });
  it('finds a case by its number, and dials it', async () => {
    answers.request = (_, options) =>
      options?.headers['x-path'] === '/calls/incoming' ? answerOf(200, { call: { ...told, reference: 'LGR-2026-00142' } }) : answerOf(200, []);
    render(<QuickSearch mac={false} />);
    await userEvent.type(screen.getByRole('combobox'), '0472184590');
    expect(await screen.findByRole('option', { name: /Bâtiplus SAS/u, selected: true })).toBeVisible();
    await userEvent.click(screen.getByRole('option', { name: /Appeler le 04 72 18 45 90/u }));
    expect(commands('dial')).toMatchObject([{ phone: '+33472184590', call: { caseId: '1', source: 'placed' } }]);
    expect(commands('dismiss')).toHaveLength(1);
  });
  it('dials a number no case has, even when the API does not know the question', async () => {
    answers.request = () => answerOf(404, { code: 'NOT_FOUND' });
    render(<QuickSearch mac={false} />);
    await userEvent.type(screen.getByRole('combobox'), '0612345678');
    expect(await screen.findByRole('option', { name: /Appeler le 06 12 34 56 78/u, selected: true })).toBeVisible();
    await userEvent.keyboard('{Enter}');
    expect(commands('dial')).toEqual([{ phone: '+33612345678', call: null }]);
  });
  it('says what 3CX needs, and tries a number', async () => {
    const program = String.raw`C:\Users\Accueil\AppData\Local\Legarec\Legarec.exe`;
    answers.phone = () => ({ handler: 'Microsoft Teams', program, toldAt: null });
    answers.try_call = () => 'unknown';
    render(<StatusBar extension="104" presence="dispo" page={null} />);
    await userEvent.click(screen.getByRole('button', { name: /3CX · poste 104/u }));
    const settings = await screen.findByRole('dialog', { name: 'Appels avec 3CX' });
    expect(await within(settings).findByText('Vos appels s’ouvrent avec « Microsoft Teams »')).toBeVisible();
    expect(within(settings).getByText(program)).toBeVisible();
    expect(within(settings).getByText('legarec://appel/%CallerNumber%')).toBeVisible();
    await userEvent.click(within(settings).getByRole('button', { name: 'Ouvrir les réglages de Windows' }));
    expect(commands('choose_phone_app')).toHaveLength(1);
    await userEvent.type(within(settings).getByLabelText(/Numéro d’un débiteur/u), '0612345678');
    await userEvent.click(within(settings).getByRole('button', { name: 'Essayer' }));
    expect(await within(settings).findByText(/Aucun dossier ouvert ne porte ce numéro/u)).toBeVisible();
    expect(commands('try_call')).toEqual([{ phone: '+33612345678' }]);
  });
});

describe('an e-mail to write', () => {
  const letter = { to: 'compta@batiplus.fr', subject: 'Votre règlement', text: 'Bonjour,' };
  it('opens the form of a link of another application, filled in and not sent', async () => {
    openApplication('/debiteurs');
    await screen.findByRole('heading', { level: 1, name: 'Débiteurs' });
    lead('/e-mails', letter);
    expect(await screen.findByLabelText(/^Destinataire/u)).toHaveValue(letter.to);
    expect(screen.getByRole('textbox', { name: /^Objet/u })).toHaveValue(letter.subject);
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveTextContent(letter.text);
    // Another link while this one is being written: it stays.
    lead('/e-mails', { ...letter, to: 'autre@exemple.fr' });
    expect(await screen.findByText(/Un message est déjà en cours/u)).toBeVisible();
    expect(screen.getByLabelText(/^Destinataire/u)).toHaveValue(letter.to);
  });
  it('opens it on the page already shown', async () => {
    openApplication('/e-mails');
    await screen.findByRole('button', { name: /Rédiger/u });
    lead('/e-mails', letter);
    expect(await screen.findByLabelText(/^Destinataire/u)).toHaveValue(letter.to);
  });
  it('offers the address typed in the quick search, without asking the API', async () => {
    render(<QuickSearch mac={false} />);
    await userEvent.type(screen.getByRole('combobox'), 'compta@batiplus.fr');
    await userEvent.click(await screen.findByRole('option', { name: /Écrire à compta@batiplus\.fr/u }));
    expect(commands('write_to')).toEqual([{ address: 'compta@batiplus.fr' }]);
  });
  it('keeps a password out of the clipboard history, and says when it could not', async () => {
    installHost();
    answers.copy_secret = () => true;
    await copySecret('secret');
    expect(commands('copy_secret')).toEqual([{ value: 'secret' }]);
    answers.copy_secret = () => false;
    await expect(copySecret('secret')).rejects.toThrow('clipboard');
  });
});

describe('an update', () => {
  it('is offered, downloaded, then installed, each on a click', async () => {
    answers.check_update = () => ({ version: '1.1.0' });
    render(<UpdateWindow />);
    act(() => say('do', 'update'));
    expect(await screen.findByRole('dialog', { name: 'Une mise à jour est disponible' })).toHaveTextContent('Version 1.1.0 · signée par Legarec');
    expect(commands('download_update')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Installer' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Redémarrer' }));
    await waitFor(() => expect(commands('install_update')).toHaveLength(1));
  });
  it('is looked for once when the API refuses this version, however often it says so', async () => {
    answers.check_update = () => ({ version: '1.1.0' });
    render(<UpdateWindow />);
    act(() => say('outdated'));
    await userEvent.click(await screen.findByRole('button', { name: 'Installer' }));
    expect(await screen.findByRole('button', { name: 'Redémarrer' })).toBeVisible();
    act(() => say('outdated'));
    act(() => say('outdated'));
    expect(commands('check_update')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Plus tard' }));
    act(() => say('outdated'));
    expect(await screen.findByRole('dialog', { name: 'Une mise à jour est disponible' })).toBeVisible();
    expect(commands('check_update')).toHaveLength(2);
  });
  it('is looked for each hour, and when the window comes back to the front', async () => {
    vi.useFakeTimers();
    try {
      answers.check_update = () => null;
      render(<UpdateWindow />);
      const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
      const back = () => act(async () => void window.dispatchEvent(new Event('focus')));
      await back();
      expect(commands('check_update')).toHaveLength(0);
      await wait(20_000);
      expect(commands('check_update')).toHaveLength(1);
      await back();
      expect(commands('check_update')).toHaveLength(1);
      await wait(16 * 60_000);
      await back();
      expect(commands('check_update')).toHaveLength(2);
      await wait(44 * 60_000);
      expect(commands('check_update')).toHaveLength(3);
      expect(screen.queryByRole('dialog')).toBeNull();
      // Without the network nothing was looked for: the next return tries again at once.
      answers.check_update = () => Promise.reject('FAILED');
      await wait(60 * 60_000);
      answers.check_update = () => ({ version: '1.1.0' });
      await back();
      expect(screen.getByRole('dialog', { name: 'Une mise à jour est disponible' })).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });
  it('leaves alone for six hours whoever answered « Plus tard », unless asked or for another version', async () => {
    vi.useFakeTimers();
    try {
      answers.check_update = () => ({ version: '1.1.0' });
      render(<UpdateWindow />);
      const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
      const later = () => act(async () => screen.getByRole('button', { name: 'Plus tard' }).click());
      await wait(20_000);
      await later();
      await wait(5 * 60 * 60_000);
      expect(screen.queryByRole('dialog')).toBeNull();
      await act(async () => say('do', 'update'));
      expect(screen.getByRole('dialog')).toBeVisible();
      await later();
      await wait(7 * 60 * 60_000);
      expect(screen.getByRole('dialog')).toBeVisible();
      await later();
      answers.check_update = () => ({ version: '1.2.0' });
      await wait(60 * 60_000);
      expect(screen.getByRole('dialog')).toHaveTextContent('Version 1.2.0');
    } finally {
      vi.useRealTimers();
    }
  });
  it('is looked for from the status bar, and says how it went', async () => {
    let answer: (found: { version: string } | null) => void = () => undefined;
    answers.check_update = () => new Promise((resolve) => (answer = resolve));
    render(
      <>
        <StatusBar extension="104" presence="dispo" page={null} />
        <UpdateWindow />
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Rechercher une mise à jour' }));
    expect(await screen.findByRole('dialog', { name: 'Recherche d’une mise à jour…' })).toBeVisible();
    await act(async () => answer(null));
    expect(await screen.findByRole('dialog', { name: 'Legarec est à jour' })).toBeVisible();
    await userEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: /^Fermer/u })[0]!);
    // Closed while it looks: « à jour » does not open the window again, an update found does.
    await userEvent.click(screen.getByRole('button', { name: 'Rechercher une mise à jour' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getAllByRole('button', { name: /^Fermer/u })[0]!);
    await act(async () => answer(null));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Rechercher une mise à jour' }));
    await act(async () => answer({ version: '1.1.0' }));
    expect(await screen.findByRole('dialog', { name: 'Une mise à jour est disponible' })).toBeVisible();
  });
  it('says when this copy cannot look for one', async () => {
    answers.check_update = () => Promise.reject('OFF');
    render(<UpdateWindow />);
    act(() => say('do', 'update'));
    expect(await screen.findByRole('dialog', { name: 'Mises à jour automatiques indisponibles' })).toBeVisible();
  });
});
