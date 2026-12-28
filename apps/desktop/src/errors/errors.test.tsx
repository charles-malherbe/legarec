import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { setAccount } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { ApiError, setNativeHost } from '@legarec/platform';
import { AffichageCompact } from '@legarec/ui';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../../packages/ui/src/testing';
import { AboutContext } from '../frame/about';
import { DesktopFrame } from '../frame/DesktopFrame';
import { asked, forgetNative } from '../testing/native';
import { actionsFor, CONTENTS, detailsOf, failed } from './cases';
import { CaseFailure, Failure } from './Failure';
import { leftText, MaintenanceWindow } from './MaintenanceWindow';

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const main = windowOf('main');
  return { getCurrentWebviewWindow: () => main };
});
mockApi();
beforeEach(() => setAccount('cl'));
afterEach(() => {
  vi.useRealTimers();
  forgetNative();
  setNativeHost(null);
});

const alone = (ui: React.ReactNode, path = '/quelque-part') => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);
const openApplication = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <HostContext value={{ Frame: DesktopFrame, Failure, Maintenance: MaintenanceWindow, ownIncomingCall: true, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  );

describe('what happened, from what failed', () => {
  it('reads the answer of the service', () => {
    const cases = [
      [403, 'forbidden'],
      [404, 'not-found'],
      [429, 'busy'],
      [500, 'server'],
      [501, 'not-ready'],
      [502, 'unavailable'],
      [503, 'unavailable'],
      [504, 'unavailable'],
    ] as const;
    for (const [status, name] of cases) expect(failed('session', new ApiError(status, null)), String(status)).toEqual({ name, status });
  });
  it('tells a missing network from a service that does not answer, and a screen that broke from both', () => {
    expect(failed('session', new TypeError('Failed to fetch'))).toEqual({ name: 'network', status: null });
    expect(failed('session')).toEqual({ name: 'session', status: null });
    expect(failed('error', new TypeError('x is not a function'))).toEqual({ name: 'screen', status: null });
    expect(failed('error', new ApiError(500, { requestId: 'abc' }))).toEqual({ name: 'server', status: 500 });
  });
  it('keeps what the portal already knows', () => {
    expect(failed('forbidden')).toEqual({ name: 'forbidden', status: 403 });
    expect(failed('not-found', new ApiError(500, null))).toEqual({ name: 'not-found', status: 404 });
  });
  it('offers only what can be opened from where it is shown', () => {
    const labels = (place: { framed: boolean; detached: boolean }, name: keyof typeof CONTENTS) => {
      const { actions, links } = actionsFor(CONTENTS[name], place);
      return [...actions, ...links].map((action) => action.label);
    };
    expect(labels({ framed: true, detached: false }, 'not-found')).toEqual(['Retour au tableau de bord', 'Rechercher un dossier', 'Centre d’aide']);
    // Nobody is known to be signed in: no page of the portal, which would only lead to the sign-in.
    expect(labels({ framed: false, detached: false }, 'not-found')).toEqual(['Réessayer']);
    expect(labels({ framed: false, detached: false }, 'server')).toEqual(['Réessayer', 'Recharger la fenêtre']);
    // The window of a case keeps to its case.
    expect(labels({ framed: true, detached: true }, 'not-found')).toEqual(['Fermer la fenêtre']);
    expect(labels({ framed: true, detached: true }, 'screen')).toEqual(['Réessayer', 'Recharger la fenêtre', 'Fermer la fenêtre']);
  });
  it('writes the details for the support without anything of a case', () => {
    const at = new Date('2026-12-28T09:41:00Z');
    expect(detailsOf({ version: '1.0.11', title: 'Le service est momentanément indisponible', status: 503, reference: 'req-123456', at })).toBe(
      'Legarec 1.0.11 · Le service est momentanément indisponible · erreur 503 · référence req-123456 · 28/12/2026 10:41',
    );
    expect(detailsOf({ version: '1.0.11', title: 'Connexion impossible', status: null, reference: null, at })).toBe(
      'Legarec 1.0.11 · Connexion impossible · 28/12/2026 10:41',
    );
  });
});

describe('an error screen of the application', () => {
  it('says a missing page in the place of the page, with nothing of a site around it', async () => {
    const { container } = alone(<Failure kind="not-found" framed />);
    expect(screen.getByRole('heading', { level: 1, name: 'Page introuvable' })).toHaveFocus();
    expect(screen.getByText('Erreur 404')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Retour au tableau de bord' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('button', { name: 'Rechercher un dossier' })).toBeVisible();
    expect(screen.queryByRole('banner')).toBeNull();
    expect(screen.queryByRole('contentinfo')).toBeNull();
    expect(screen.queryByText(/Mentions légales|Recharger la page/u)).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
  it('says a role refused with whom to ask, and what the screen knows better', () => {
    alone(<Failure kind="forbidden" framed text="Ce dossier est suivi par un autre collaborateur." />);
    expect(screen.getByRole('heading', { name: 'Accès réservé' })).toBeVisible();
    expect(screen.getByText('Ce dossier est suivi par un autre collaborateur.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voir mes droits' })).toHaveAttribute('href', '/compte?onglet=profil');
    expect(screen.queryByText(/Écrivez au support/u)).toBeNull();
  });
  it('stands alone on the navy while the service cannot be reached, and asks again on « Réessayer »', async () => {
    const retry = vi.fn();
    const { container } = alone(<Failure kind="session" error={new TypeError('Failed to fetch')} onRetry={retry} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Connexion impossible' })).toHaveFocus();
    expect(within(screen.getByRole('main')).getByText(/connexion à Internet de cet ordinateur/u)).toBeVisible();
    expect(screen.queryByText(/^Erreur \d/u)).toBeNull();
    expect(screen.queryByRole('link', { name: /tableau de bord|aide/iu })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(document.title).toContain('Connexion impossible');
    expect(await axeViolations(container)).toEqual([]);
  });
  it('shows the answer of the service and the number of its request, and copies them for the support', async () => {
    const write = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: write } });
    render(
      <MemoryRouter>
        <AboutContext value={{ version: '1.0.11', mac: false, identifier: null, signedIn: true, preferences: {} as never }}>
          <Failure kind="session" error={new ApiError(503, { requestId: 'req-123456' })} />
        </AboutContext>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Le service est momentanément indisponible' })).toBeVisible();
    expect(screen.getByText('Erreur 503')).toBeVisible();
    expect(screen.getByText('req-123456')).toBeVisible();
    expect(screen.getByRole('link', { name: 'support@legarec.fr' })).toHaveAttribute('href', expect.stringContaining('req-123456'));
    await userEvent.click(screen.getByRole('button', { name: 'Copier les détails' }));
    expect(write).toHaveBeenCalledWith(
      expect.stringMatching(/^Legarec 1\.0\.11 · Le service est momentanément indisponible · erreur 503 · référence req-123456 · /u),
    );
    expect(await screen.findByRole('button', { name: 'Détails copiés' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Détails copiés dans le presse-papiers.');
    vi.unstubAllGlobals();
  });
  it('closes the window of a case, which has no other page to offer', async () => {
    alone(<CaseFailure kind="not-found" framed />);
    expect(screen.queryByRole('link', { name: 'Retour au tableau de bord' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Fermer la fenêtre' }));
    expect(asked.map((item) => item.command)).toContain('close');
  });
});

describe('inside the application', () => {
  it('keeps the menu and the bars around an address that leads nowhere', async () => {
    openApplication('/une-page-qui-n-existe-pas');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
    expect(screen.getByText(/api\.legarec\.fr · connecté/u)).toBeVisible();
    expect(screen.getByRole('link', { name: /Débiteurs/u })).toBeVisible();
    // The bar names the page as the screen does, not the dashboard.
    expect(within(screen.getByRole('banner')).getByText('Page introuvable')).toBeVisible();
    // Nothing of the page of a site: the status bar is the only footer.
    expect(screen.queryByText(/Mentions légales|Recharger la page/u)).toBeNull();
    // The way out is the menu itself: the dashboard opens in the same frame.
    await userEvent.click(screen.getByRole('link', { name: 'Retour au tableau de bord' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Page introuvable' })).toBeNull());
    expect(screen.getByText(/api\.legarec\.fr · connecté/u)).toBeVisible();
  });
  it('says a case that is not found inside the frame', async () => {
    openApplication('/debiteurs/dossier-inconnu');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
    expect(screen.getByText('Erreur 404')).toBeVisible();
    expect(screen.getByText(/api\.legarec\.fr · connecté/u)).toBeVisible();
  });
});

describe('the maintenance of the service', () => {
  it('says what is left as a software does', () => {
    const now = Date.parse('2026-12-28T10:00:00Z');
    expect(leftText(now + 30_000, now)).toBe('dans moins d’une minute');
    expect(leftText(now + 25 * 60_000, now)).toBe('dans 25 min');
    expect(leftText(now + 125 * 60_000, now)).toBe('dans 2 h 05');
    expect(leftText(now + 3 * 24 * 3_600_000, now)).toBe('dans 3 jours');
  });
  it('shows what the firm wrote and when the service comes back, on the navy of the sign-in', async () => {
    // Noon in Paris: from 23:35 on, « dans 25 min » would fall on the next day. Only the clock is held, the timers run.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T11:00:00Z') });
    const retry = vi.fn();
    const endsAt = new Date(Date.now() + 25 * 60_000).toISOString();
    const { container } = alone(<MaintenanceWindow onRetry={retry} endsAt={endsAt} message="Mise à jour de la base, retour dans la matinée." />);
    expect(screen.getByRole('heading', { level: 1, name: 'Legarec est en maintenance' })).toHaveFocus();
    expect(screen.getByText('Mise à jour de la base, retour dans la matinée.')).toBeVisible();
    expect(screen.getByText(/Retour prévu aujourd’hui à/u)).toBeVisible();
    expect(screen.getByText('dans 25 min')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Appeler le 01 87 88 02 98' })).toHaveAttribute('href', expect.stringMatching(/^tel:/u));
    expect(screen.queryByRole('contentinfo')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(await axeViolations(container)).toEqual([]);
  });
  it('asks by itself once the time said has come', () => {
    const retry = vi.fn();
    alone(<MaintenanceWindow onRetry={retry} endsAt={new Date(Date.now() - 60_000).toISOString()} />);
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole('status')).toHaveTextContent(/prend un peu plus de temps/u);
    act(() => undefined);
  });
});
