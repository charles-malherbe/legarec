import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { setAccount } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { setNativeHost } from '@legarec/platform';
import { AffichageCompact } from '@legarec/ui';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CasePane } from '../frame/CasePane';
import { DesktopFrame } from '../frame/DesktopFrame';
import { hasCasePane } from '../frame/pane';
import { SidePane } from '../frame/SidePane';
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
/** A menu, a notification or a link asks for a page: it waits on the native side until the window takes it. */
const lead = (page: string) => {
  const pages = [page];
  answers.take_page = () => pages.shift() ?? null;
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
      <HostContext value={{ Frame: DesktopFrame, CasePane, SidePane, hasCasePane, ownIncomingCall: true, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  );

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
  it('says the state of the link, of the extension and « Ne pas déranger »', async () => {
    openApplication('/debiteurs');
    expect(await screen.findByText(/espace\.legarec\.fr · connecté/u)).toBeVisible();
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
    answers.take_page = () => pages.shift() ?? null;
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
  it('follows a procedure beside the board in a wide window, under it otherwise', async () => {
    window.innerWidth = 1600;
    openApplication('/contentieux');
    const pane = await screen.findByRole('complementary', { name: 'Suivi du dossier' });
    expect(within(pane).getByText('Historique de la procédure')).toBeVisible();
    act(() => {
      window.innerWidth = 1280;
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.queryByRole('complementary', { name: 'Suivi du dossier' })).toBeNull();
    expect(screen.getByText('Historique de la procédure')).toBeVisible();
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
    expect(screen.getByRole('button', { name: 'Absent' })).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /Annonce de l’enregistrement/u }));
    expect(screen.getByRole('button', { name: 'Absent' })).toBeEnabled();
    // A promise is detailed in the case.
    await userEvent.click(screen.getByRole('button', { name: 'Promesse de paiement' }));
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
  it('says when this copy cannot look for one', async () => {
    answers.check_update = () => Promise.reject('OFF');
    render(<UpdateWindow />);
    act(() => say('do', 'update'));
    expect(await screen.findByRole('dialog', { name: 'Mises à jour automatiques indisponibles' })).toBeVisible();
  });
});
