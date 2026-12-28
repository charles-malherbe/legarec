import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { setAccount } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { AffichageCompact } from '@legarec/ui';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
afterEach(forgetNative);

const open = (path: string, account = 'ad') => {
  setAccount(account);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HostContext value={{ Frame: DesktopFrame, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  ).container;
};
const column = async (name: string) => within(await screen.findByRole('navigation', { name }, { timeout: 5000 }));

describe('the sections of a page beside it, in the application', () => {
  it('goes from one setting to another without coming back to the list', async () => {
    const container = open('/parametres');
    const nav = await column('Paramètres du cabinet');
    const links = nav.getAllByRole('link');
    expect(links[0]).toHaveAttribute('aria-current', 'page');
    const [, first, second] = links;
    await userEvent.click(first!);
    expect(first).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('heading', { level: 1, name: first!.title })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Tous les paramètres/u })).toBeNull();
    await userEvent.click(second!);
    expect(second).toHaveAttribute('aria-current', 'page');
    expect(first).not.toHaveAttribute('aria-current');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('finds a setting from the column, and leads to the technical ones', async () => {
    open('/parametres');
    const nav = await column('Paramètres du cabinet');
    const before = nav.getAllByRole('link').length;
    await userEvent.type(nav.getByRole('searchbox', { name: 'Rechercher un paramètre' }), 'logo');
    expect(nav.getAllByRole('link').length).toBeLessThan(before);
    await userEvent.click(nav.getByRole('link', { name: 'Paramètres techniques' }));
    expect(await screen.findByRole('navigation', { name: 'Paramètres techniques' })).toBeVisible();
  });

  it('keeps the sections of the account beside it', async () => {
    const container = open('/compte');
    const nav = await column('Sections du compte');
    expect(nav.getByRole('button', { name: 'Profil' })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(nav.getByRole('button', { name: 'Préférences' }));
    expect(nav.getByRole('button', { name: 'Préférences' })).toHaveAttribute('aria-current', 'page');
    expect(nav.getByRole('button', { name: 'Profil' })).not.toHaveAttribute('aria-current');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('reads the help with its themes beside the article', async () => {
    const container = open('/aide');
    const nav = await column('Thèmes de l’aide');
    await userEvent.click(nav.getByRole('link', { name: 'Facturation' }));
    const list = await screen.findByRole('heading', { level: 2, name: 'Facturation' });
    expect(list).toBeVisible();
    await userEvent.type(nav.getByRole('searchbox'), 'zzzz');
    expect(await screen.findByText('Aucun article ne correspond')).toBeVisible();
    // What was looked for goes with the request.
    await userEvent.click(screen.getByRole('button', { name: 'Contacter le support' }));
    expect(await screen.findByLabelText('Message')).toHaveValue('Je n’ai pas trouvé d’article sur « zzzz ».\n\n');
    expect(nav.getByRole('link', { name: 'Contacter le support' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Envoyer la demande' })).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('opens an article under its theme', async () => {
    open('/aide/decouvrir-legarec');
    const nav = await column('Thèmes de l’aide');
    expect(nav.getByRole('link', { name: 'Prise en main' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 1, name: 'Découvrir Legarec en 10 minutes' })).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Fil de l’aide' })).toBeNull();
  });

  it('sorts the notifications by kind from the column', async () => {
    const container = open('/notifications');
    const nav = await column('Catégories');
    const all = nav.getByRole('button', { name: /^Toutes/u });
    expect(all).toHaveAttribute('aria-current', 'page');
    const before = (await screen.findAllByRole('button', { name: /^Marquer comme (non )?lue/u })).length;
    await userEvent.click(nav.getByRole('button', { name: /^Paiements/u }));
    expect(all).not.toHaveAttribute('aria-current');
    expect(screen.getAllByRole('button', { name: /^Marquer comme (non )?lue/u }).length).toBeLessThan(before);
    expect(await axeViolations(container)).toEqual([]);
  });
});
